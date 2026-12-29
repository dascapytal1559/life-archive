// What `npm run modules -- list` says (docs/modules.md's "The module manager"): the base, every module in this
// checkout with whether it is on in this archive and the version it states, the owner's own modules, the broken with
// why, and a switch that names nothing. A module kept beside the checkout (installed.ts's MODULES_BESIDE_ENV) is listed
// with the others, and said again with the folder it is kept in. A first-party module that is not in this checkout's
// modules/ (installed.ts's saidAbsent) has no row, and is said in a line of its own.
// Whether one is on is the loader's own rule (src/pages.ts's pageOn), and so is whether one that is on is refused for
// the SDK it was written for (modules/judged.ts's sdkRefusal): read from the manifests and the settings, and
// nothing of the archive's data.

import { pageOn, type Mark, type PageChoice } from "../../src/pages.ts";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { absentLineOf, MODULES_BESIDE_ENV, type BrokenModule, type FoundModule, type KeptBeside } from "../modules/installed.ts";
import { sdkRefusal } from "../modules/judged.ts";

/** A module in this checkout as the list has it: on or off in this archive, or broken (its manifest unreadable, or on and not run by this SDK). */
export interface ListedModule {
  readonly id: string;
  readonly state: "on" | "off" | "broken";
  /** Its mark; null for a private module, which says none, and for one whose manifest could not be read. */
  readonly mark: Mark | null;
  readonly name?: string;
  readonly tracks?: string;
  /** The version it states. */
  readonly version?: string;
  /** The range of the SDK's versions it says it runs on, as written. */
  readonly sdk?: string;
  /** Why it is broken; and, for one that is off, why it would not run here if switched on. */
  readonly problem?: string;
  /** The folder it is kept in, when that is beside the checkout (one its owner named in MODULES_BESIDE_ENV). */
  readonly beside?: string;
}

export interface ModuleList {
  /** This life archive's SDK's version. */
  readonly sdk: string;
  readonly modules: readonly ListedModule[];
  /** The settings' switches that name no module here: they switch nothing. */
  readonly strangers: readonly string[];
  /** The first-party modules that are not in this checkout's modules/, by id; left out where none is absent. */
  readonly absentFirstParty?: readonly string[];
}

/** The list for an archive whose settings are `switches` and `pages`, over the modules found in the checkout and beside it. */
export function listModules(
  modules: ReadonlyArray<(FoundModule | BrokenModule) & KeptBeside>,
  { switches, pages, sdk = SDK_VERSION, absent = [] }: { switches: Readonly<Record<string, boolean>>; pages: PageChoice; sdk?: string; absent?: readonly string[] },
): ModuleList {
  const listed = [...modules]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((module): ListedModule => {
      const beside = module.beside ? { beside: module.folder } : {};
      if ("problem" in module) return { id: module.id, state: "broken", mark: null, problem: module.problem, ...beside };
      const on = pageOn(module.mark, switches[module.id], pages);
      // One that is on and that this SDK does not run is refused by the loader; one switched off is off, and told why it would not run.
      const outside = sdkRefusal(module, { version: sdk });
      return {
        id: module.id,
        state: on ? (outside ? "broken" : "on") : "off",
        mark: module.mark,
        ...(module.lines.name ? { name: module.lines.name } : {}),
        ...(module.lines.tracks ? { tracks: module.lines.tracks } : {}),
        ...(module.version ? { version: module.version } : {}),
        ...(module.sdk ? { sdk: module.sdk.text } : {}),
        ...(outside ? { problem: outside } : {}),
        ...beside,
      };
    });
  const found = new Map(modules.map((module) => [module.id, module]));
  const strangers = Object.keys(switches).filter((id) => !found.has(id)).sort();
  return { sdk, modules: listed, strangers, ...(absent.length === 0 ? {} : { absentFirstParty: absent }) };
}

const ORDER = { ready: 0, unfinished: 1 } as const;

/** The list as `npm run modules -- list` prints it, for an archive whose settings are in `settingsFile`. */
export function listText({ sdk, modules, strangers, absentFirstParty = [] }: ModuleList, { settingsFile }: { settingsFile: string }): string {
  const running = modules.filter((p) => p.state !== "broken");
  const base = running.filter((p) => p.mark === "base");
  const marked = running.flatMap((p) => (p.mark === "ready" || p.mark === "unfinished" ? [{ ...p, mark: p.mark }] : [])).sort((a, b) => ORDER[a.mark] - ORDER[b.mark]);
  const own = running.filter((p) => p.mark === null);
  const broken = modules.filter((p) => p.state === "broken");
  const idWidth = Math.max(0, ...modules.map((p) => p.id.length));
  const versionWidth = Math.max(0, ...modules.map((p) => (p.version ?? "").length));
  const row = (state: string, id: string, version: string, words: string) => `  ${state.padEnd(6)} ${id.padEnd(idWidth)}  ${versionWidth ? `${version.padEnd(versionWidth)}  ` : ""}${words}`.trimEnd();
  // One that is off and would not run here if switched on is told so, before anyone switches it on.
  const wouldNot = (p: ListedModule) => (p.state === "off" && p.problem ? ` (it would not run here: ${p.problem})` : "");
  const lines = [
    `The base, on in every archive: Events${base.map((b) => `, ${b.name ?? b.id}${b.state === "on" ? "" : " (switched off here)"}`).join("")}.`,
    "",
    "Modules (MODULES.md says what each tracks, when to suggest it and what it needs):",
    ...marked.map((p) => row(p.state, p.id, p.version ?? "", `${p.name ?? p.id}${p.mark === "unfinished" ? " (unfinished)" : ""}: ${p.tracks ?? "its package.json's lifeArchive says nothing of what it tracks"}${wouldNot(p)}`)),
  ];
  if (own.length) lines.push("", "Your own modules:", ...own.map((p) => row(p.state, p.id, p.version ?? "", `a private module (docs/modules.md)${wouldNot(p)}`)));
  if (broken.length) lines.push("", "Broken, so off:", ...broken.map((p) => row("broken", p.id, p.version ?? "", p.problem ?? "")));
  // Each kept beside the checkout, listed above with the others, with the folder it is kept in.
  const beside = modules.filter((p) => p.beside !== undefined);
  if (beside.length) {
    lines.push("", `Kept beside this checkout (${MODULES_BESIDE_ENV}), each in a folder of its own, which its owner changes there:`, ...beside.map((p) => `  ${p.id.padEnd(idWidth)}  ${p.beside}`));
  }
  const absent = absentLineOf(absentFirstParty);
  if (absent !== null) lines.push("", absent);
  if (strangers.length) {
    lines.push("", `The settings' modules name ${strangers.map((id) => `"${id}"`).join(", ")}, of a module this checkout does not have, so ${strangers.length === 1 ? "it switches" : "they switch"} nothing here.`);
  }
  lines.push(
    "",
    `To switch one on or off: npm run modules -- on <id> (or off <id>), which writes its switch into ${settingsFile}; then restart the archive's server.`,
    `This life archive's SDK is ${sdk}: npm run modules -- check says whether each module here would run on it.`,
  );
  return `${lines.join("\n")}\n`;
}
