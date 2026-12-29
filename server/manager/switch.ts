// Switching a module on or off in this archive, as `npm run modules -- on <id>` and `off <id>` do (docs/modules.md's
// "The module manager"): the module's switch under `modules` in the archive's settings.json, written under the
// manager's lock (archiveFiles.ts), which the server reads as it starts. Switching on is refused for a module the
// loader would refuse (its manifest unreadable, this life archive's SDK outside the range it says, or written for another major of it), with why, rather
// than written and found broken at the next start; switching off is never refused for one that is here. Nothing of the
// module's code runs, and nothing but that one switch is written.

import { pageOn, type PageChoice } from "../../src/pages.ts";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { type BrokenModule, type FoundModule } from "../modules/installed.ts";
import { sdkRefusal } from "../modules/judged.ts";
import { changeSettings, withManagerLock, withSwitch } from "./archiveFiles.ts";

/** What switching a module would do: refused, with why; nothing, as it is so already; or the switch written. */
export type SwitchPlan =
  | { readonly kind: "refused"; readonly words: string }
  | { readonly kind: "already"; readonly words: string }
  | { readonly kind: "write"; readonly words: string };

const named = (module: FoundModule | BrokenModule): string => ("problem" in module ? module.id : (module.lines.name ?? module.id));

/**
 * What switching `id` to `on` would do in an archive whose settings are `switches` and `pages`, over the modules found
 * in the checkout, on the SDK whose version is `sdk` (this life archive's, unless given).
 */
export function switchPlan(
  modules: ReadonlyArray<FoundModule | BrokenModule>,
  id: string,
  on: boolean,
  { switches, pages, sdk = SDK_VERSION }: { switches: Readonly<Record<string, boolean>>; pages: PageChoice; sdk?: string },
): SwitchPlan {
  const module = modules.find((m) => m.id === id);
  if (!module) {
    const have = modules.length === 0 ? "none is installed" : `the modules here are ${modules.map((m) => m.id).join(", ")}`;
    return { kind: "refused", words: `No module ${id} is in this checkout (${have}).` };
  }
  const written = switches[id];
  if (!on) {
    if (written === false) return { kind: "already", words: `${named(module)} (${id}) is switched off already.` };
    return { kind: "write", words: `${named(module)} (${id}) is switched off.` };
  }
  if ("problem" in module) return { kind: "refused", words: `${id} cannot be switched on: ${module.problem}.` };
  const outside = sdkRefusal(module, { version: sdk });
  if (outside) return { kind: "refused", words: `${named(module)} (${id}) cannot be switched on, as it would not run here: ${outside}.` };
  if (written === true) return { kind: "already", words: `${named(module)} (${id}) is switched on already.` };
  // On without a switch of its own (the base's, a private module's, or every one under "pages": "all"): nothing to write.
  if (written === undefined && pageOn(module.mark, undefined, pages)) return { kind: "already", words: `${named(module)} (${id}) is on already, with no switch of its own.` };
  return { kind: "write", words: `${named(module)} (${id}) is switched on.` };
}

/** Writes the switch of `id` in the archive in `archiveFolder`, under the manager's lock; true when the file changed. */
export function writeSwitch(archiveFolder: string, id: string, on: boolean): boolean {
  return withManagerLock(archiveFolder, () => changeSettings(archiveFolder, (written) => withSwitch(written, id, on)));
}

/** What to say after a switch is written: where, and that the server reads it as it starts. */
export const RESTART = "Restart the archive's server for it to take effect: it reads its settings as it starts.";
