// What the console's shell knows of the modules wherever the owner is: whether one needs him (modulesWire.ts's
// ModulesAttention), for the dot on the Modules entry at the foot of the rail and, on a phone, on the bar's page button
// and on the entry in the list of pages. Red when something is broken or stopped, the server's news or this browser's
// own (a module's page half that failed to load, or was left out for a claim: modulesPage/joined.ts's pageNeed, as the
// Modules page says them), amber when only a restart is waiting, none otherwise. It asks MODULE_LIST_API as the console opens and again each time the tab comes back into view (as
// Events' Sources re-reads its route), so the dot is true on every page, not only on the Modules page. A read that fails
// shows no dot and says nothing: the Modules page itself says a read failed when he opens it.
//
// The public demo answers it as it answers the console's other routes, from what its build recorded (tools/demo/
// record.ts's recordCore), so the shell asks there as anywhere.

import { useEffect, useState } from "react";
import { pageHalfOutcomes, type PageHalfOutcome } from "../modules.ts";
import { pageNeed } from "../modulesPage/joined.ts";
import { MODULE_LIST_API, type ModulesAnswer, type ModulesAttention } from "../modulesWire.ts";

/** What a screen reader says of the dot after the entry's name, a sentence for each tone: written once, said wherever the dot is. */
export const ATTENTION_WORDS: Readonly<Record<Exclude<ModulesAttention, "none">, string>> = {
  broken: "something needs attention",
  restart: "a restart is waiting",
};

/** The Modules entry's name as a screen reader says it with its dot: "Modules, something needs attention"; its name alone with none. */
export const attentionName = (label: string, attention: ModulesAttention): string => (attention === "none" ? label : `${label}, ${ATTENTION_WORDS[attention]}`);

const TONES: readonly ModulesAttention[] = ["broken", "restart", "none"];

/**
 * What needs him: the answer at MODULE_LIST_API, asked with `get`, joined with what became of this browser's page halves
 * (`pageHalves`), one that failed or was left out broken as the server's news is; none for a read that failed or an
 * answer not of its shape.
 */
export async function readAttention(get: typeof fetch = globalThis.fetch, pageHalves: () => Readonly<Record<string, PageHalfOutcome>> = pageHalfOutcomes): Promise<ModulesAttention> {
  try {
    const res = await get(MODULE_LIST_API, { cache: "no-store" });
    if (!res.ok) return "none";
    const { attention, modules } = (await res.json()) as Partial<ModulesAnswer>;
    if (!TONES.includes(attention as ModulesAttention)) return "none";
    const halves = pageHalves();
    const pageBroken = Array.isArray(modules) && modules.some((module) => pageNeed(module, halves[module.id]) !== null);
    return pageBroken ? "broken" : (attention as ModulesAttention);
  } catch {
    return "none";
  }
}

/**
 * Whether a module needs him, as the server last said: read as the console opens and each time the tab comes back into
 * view, the latest read's answer kept (one that fails is none).
 */
export function useModulesAttention(read: () => Promise<ModulesAttention> = readAttention): ModulesAttention {
  const [attention, setAttention] = useState<ModulesAttention>("none");
  useEffect(() => {
    let asked = 0;
    let live = true;
    const ask = () => {
      const mine = ++asked;
      void read().then((said) => live && mine === asked && setAttention(said));
    };
    ask();
    const back = () => document.hidden || ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, [read]);
  return attention;
}
