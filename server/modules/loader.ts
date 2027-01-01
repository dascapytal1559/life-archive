// How the core finds and loads the modules (docs/modules.md; viewer/modules.ts is the page's half): each a folder
// modules/<id>/ in the checkout whose package.json has a `lifeArchive` (installed.ts), with module.ts, its server half
// (sdk/server.ts's defineModule), and viewer.tsx, its page half. The folder's name is the module's id. A module kept
// in a folder of its own beside the checkout (installed.ts's MODULES_BESIDE_ENV) is found and loaded with them, under
// the id its package.json's name gives, in place of the checkout's own module of that id, which is said as it loads.
//
// Which are on (src/pages.ts): each module this repository ships carries a mark in its package.json, and only the base's
// are on in a new archive; a ready or unfinished one is off until switched on by name, or by settings.json's `pages`
// ("ready" for every ready one, "all" for every one); a private module, which carries no mark, is on. settings.json's `modules` switches one on or off by name ({"health": false}; docs/settings.md): off, it is listed but not loaded. A key
// naming no installed module is said so and switches nothing, as settings.json is every checkout's and may switch a
// private module another checkout has. A folder
// whose package.json cannot be read, a module whose package.json says a range of the SDK's versions this core's
// (SDK_VERSION) is outside, or that was written for another major version (judged.ts), a module
// whose module.ts cannot be imported, or which names another id than its folder, or which declares for its connectors a kind of event the core checks
// itself (the envelope's), or which declares what it installs outside the server in any shape but sdk/server.ts's
// OutsideThing, or one of whose tables names another module as its
// own (a table reads its own module's rows alone: server/viewer/sourceTab.ts), is broken: listed, said so, and
// skipped, as a broken connector manifest is (connectors/host.ts); its page half is not shown. So is one whose database cannot be opened (store.ts),
// and one whose hooks throw or answer what the core cannot take as it starts (compose.ts).
// The range and the major are held before module.ts is imported, as a module's code may not even load on
// an SDK it was not written for; one switched off is not held to them, as it is not loaded. A module names no major of
// the SDK: what it declares as `sdk` (written before 5.7.0) is read by nothing.
// The NAS backup, which loads them with `all`, takes the folder of one that does not load whole, as plain files, and
// fails at its end saying so (archive/nasKept.ts's modulesKept); its
// nightly work before the snapshot is that of those on, as the server has them, and both are of one reading of the
// checkout, made as the run starts (nightlyModules, archive/nasNight.ts).
//
// The server loads the modules on (serverLayer.ts: their databases, their connectors with the archive's host, then
// their hooks called once, compose.ts, their services built and their work run, running.ts, and their routes at
// MODULES_API/<id>); the written documents and the testing data load every installed one, switched off or not (`all`), and
// the written documents the first-party ones, since a module's privacy lines and made-up data are about what the archive
// may hold, not what runs. What a module is given as its hooks are called is compose.ts's.

import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { MODULE_PAGES, MODULES_API, VIEWER_BASE, type MenuPage } from "../../viewer/wire.ts";
import { type AnyModuleDefinition, type AppliedSource, type ModuleConnectors, type ModulePrivacy, type OutsideThing } from "../../sdk/server.ts";
import { isEnvelopeKind, type OwnEvent } from "../connectors/contract.ts";
import type { CalendarRow } from "../calendar/rows.ts";
import type { ConnectorLedger, RegisteredConnector } from "../connectors/host.ts";
import { REPO } from "../dataHome.ts";
import { ARCHIVE_LAUNCHD_LABEL, CORE_LAUNCHD_LABELS } from "../jobs.ts";
import { sendJson, type ApiHandler } from "../jsonApi.ts";
import { pageOn, type PageChoice } from "../../src/pages.ts";
import type { Tab } from "../viewer/tab.ts";
import type { ReadyModule } from "./compose.ts";
import { sdkRefusal } from "./judged.ts";
import { moduleDatabaseFile, type ModuleStore, type ModuleStores } from "./store.ts";
import type { ModuleReads } from "../viewer/connection.ts";
import { installedModules, MODULES_BESIDE_ENV, pagesByModule, STAGE_WORDS, type BrokenModule, type FoundModule, type InstalledModule, type ListedModule, type KeptBeside } from "./installed.ts";

export { FIRST_PARTY_ONLY, installedModules, MODULES_DIR, type BrokenModule, type BrokenStage, type FoundModule, type InstalledModule, type ListedModule, type ModuleLines } from "./installed.ts";

/**
 * A module loaded: what its package.json said as it was found (installed.ts's FoundModule: its mark, its lines, its pages
 * in the menu, the SDK's range it runs on, its version), so the server can say
 * what it runs without reading the manifest again, which may have changed since; and what its module.ts declares. One
 * loaded from its definition alone (sdk/testing.ts's testing archive) has no manifest: no mark, no lines, no pages.
 */
export interface LoadedModule extends FoundModule, KeptBeside {
  readonly definition: AnyModuleDefinition;
  /** Its name as a person would say it, when its package.json states one (its lines' `name`: "AI usage"). */
  readonly name?: string;
}

/** The modules, as the loader found them: loaded, switched off (as found, their marks and lines with them), and broken. */
export interface Modules {
  readonly on: readonly LoadedModule[];
  readonly off: ReadonlyArray<FoundModule | BrokenModule>;
  readonly broken: readonly BrokenModule[];
}

/**
 * A switch naming no installed module, said so: settings.json is every checkout's, so it may switch a module another
 * checkout has (a private module), and a value misspelled would otherwise switch nothing off without a word.
 */
function checkSwitches(switches: Readonly<Record<string, boolean>>, installed: readonly InstalledModule[], warn: (line: string) => void): void {
  const ids = new Set(installed.map((m) => m.id));
  const absent = Object.keys(switches).filter((id) => !ids.has(id));
  if (absent.length === 0) return;
  const have = installed.length === 0 ? "none is installed" : `the installed modules are ${installed.map((m) => m.id).join(", ")}`;
  warn(`the settings' modules name ${absent.map((id) => `"${id}"`).join(", ")}, of a module this checkout does not have, so ${absent.length === 1 ? "it switches" : "they switch"} nothing here (${have}; docs/modules.md)`);
}

/**
 * A module kept beside the checkout that took the place of the checkout's own of the same id, said so: which folder it
 * is taken from and which it replaces, as the code that runs is then not the code in modules/.
 */
function sayReplaced(installed: readonly ListedModule[], warn: (line: string) => void): void {
  for (const module of installed) {
    if (module.inPlaceOf) warn(`the module ${module.id} is taken from ${module.folder}, which ${MODULES_BESIDE_ENV} names, in place of this checkout's own (${module.inPlaceOf})`);
  }
}

/** Whether `module` is switched on by `switches` and `pages`: one whose package.json cannot be read is on unless switched off by name. */
export const switchedOn = (module: FoundModule | BrokenModule, switches: Readonly<Record<string, boolean>>, pages: PageChoice): boolean =>
  "problem" in module ? switches[module.id] !== false : pageOn(module.mark, switches[module.id], pages);

/**
 * Loads the modules installed under `root`: those on by `switches` (settings.json's `modules`), else by their mark and
 * `pages` (settings.json's; src/pages.ts's pageOn), or every one with `all`. A module that
 * cannot be loaded is broken, not an error: the caller says so and goes on without it (the NAS backup too, which
 * cannot tell what the module keeps, so takes its folder whole and fails at its end: archive/nasKept.ts). A switch naming no
 * installed module, and a module kept beside the checkout that took the place of the checkout's own, are said through
 * `warn` (standard error unless given).
 */
export async function loadModules({ root = REPO, switches = {}, pages = "added", all = false, env = process.env, warn = console.error }: { root?: string; switches?: Readonly<Record<string, boolean>>; pages?: PageChoice; all?: boolean; env?: NodeJS.ProcessEnv; warn?: (line: string) => void } = {}): Promise<Modules> {
  return loadListed(installedModules(root, env), { switches, pages, all, warn });
}

/**
 * Loads the modules `installed`, a checkout's list (installed.ts's installedModules): loadModules' work, for a caller
 * that has the list already (a made-up checkout with a module kept beside it, which the environment names for this
 * checkout alone).
 */
export async function loadListed(installed: readonly ListedModule[], { switches = {}, pages = "added", all = false, warn = console.error }: { switches?: Readonly<Record<string, boolean>>; pages?: PageChoice; all?: boolean; warn?: (line: string) => void } = {}): Promise<Modules> {
  checkSwitches(switches, installed, warn);
  sayReplaced(installed, warn);
  const on: LoadedModule[] = [];
  const off: Array<FoundModule | BrokenModule> = [];
  const broken: BrokenModule[] = [];
  for (const module of installed) {
    // A package.json that cannot be read says nothing of its mark: unless switched off, the module is broken, and said so, rather than off.
    const wanted = switchedOn(module, switches, pages);
    if (!all && !wanted) {
      off.push(module);
      continue;
    }
    if ("problem" in module) {
      broken.push(module);
      continue;
    }
    const outside = sdkRefusal(module);
    if (outside) {
      broken.push({ id: module.id, folder: module.folder, stage: "range", problem: outside });
      continue;
    }
    const loaded = await loadModule(module);
    if ("problem" in loaded) broken.push(loaded);
    else on.push({ ...loaded, ...(module.lines.name ? { name: module.lines.name } : {}) });
  }
  return { on, off, broken };
}

/** Imports one module's module.ts and checks what it declares against its id (its folder's name, or its package.json's for one kept beside the checkout) and this SDK. */
async function loadModule(module: FoundModule & KeptBeside): Promise<LoadedModule | BrokenModule> {
  const file = join(module.folder, "module.ts");
  let definition: unknown;
  try {
    definition = ((await import(pathToFileURL(file).href)) as { default?: unknown }).default;
  } catch (error) {
    return { id: module.id, folder: module.folder, stage: "import", problem: `${file} could not be loaded: ${(error as Error).message}` };
  }
  if (typeof definition !== "object" || definition === null || typeof (definition as AnyModuleDefinition).id !== "string") {
    return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} does not export a module (its default export is not defineModule's)` };
  }
  const declared = definition as AnyModuleDefinition;
  if (declared.id !== module.id) return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} says it is module "${declared.id}", but its ${module.beside ? "package.json names it" : "folder is"} ${module.id}` };
  const unknown = Object.keys(declared.privacy ?? {}).filter((key) => !Object.hasOwn(PRIVACY_KEYS, key));
  if (unknown.length > 0) {
    return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} declares privacy lines under ${unknown.map((key) => `"${key}"`).join(", ")}, which no tier reads: its lines go under ${Object.keys(PRIVACY_KEYS).join(", ")}` };
  }
  const lists = listsProblem(declared);
  if (lists) return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} ${lists}` };
  const kinds = kindsProblem(declared.connectors?.kinds ?? {});
  if (kinds) return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} ${kinds}` };
  const outside = outsideProblem((declared as { outside?: unknown }).outside);
  if (outside) return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} ${outside}` };
  const page = pagePathProblem(declared.page?.path);
  if (page) return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} ${page}` };
  // A table over its own module's database (sourceTab's `over: "own"`) has nothing to read in a module with none.
  const ownTables = (declared.tabs ?? []).filter((tab) => tab.readsOwn).map((tab) => tab.spec.kind);
  if (ownTables.length > 0 && !declared.database) {
    return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} declares tables over its own database (${ownTables.join(", ")}), and no database` };
  }
  // A table is the module's that declares it: the module it names (sourceTab's `module`) is whose rows it reads and whose
  // owner names their people, so one naming another module would read that one's rows as its own.
  const another = (declared.tabs ?? []).find((tab) => tab.spec.module !== undefined && tab.spec.module !== module.id);
  if (another) {
    return { id: module.id, folder: module.folder, stage: "declarations", problem: `${file} declares its table ${another.spec.kind} as module "${another.spec.module}"'s, but it is module "${module.id}", and a table reads its own module's rows alone` };
  }
  return { ...module, definition: declared };
}

/** The declarations a module gives as lists, each by where it stands in its definition. */
const LISTS: ReadonlyArray<readonly [string, (d: AnyModuleDefinition) => unknown]> = [
  ["calendar", (d) => d.calendar],
  ["tabs", (d) => d.tabs],
  ["mounts", (d) => d.mounts],
  ["commands.names", (d) => d.commands?.names],
  ["connectors.connectors", (d) => d.connectors?.connectors],
  ["sources.jobs", (d) => d.sources?.jobs],
  ["sources.exports", (d) => d.sources?.exports],
  ["documents", (d) => d.documents],
];

/** What a module declares as something other than a list where the core reads a list, in words to follow its file's name, or null. */
function listsProblem(declared: AnyModuleDefinition): string | null {
  const wrong = LISTS.filter(([, of]) => of(declared) !== undefined && !Array.isArray(of(declared))).map(([name]) => name);
  return wrong.length === 0 ? null : `declares ${wrong.join(", ")} as something other than a list (sdk/server.ts's ModuleDefinition)`;
}

/**
 * What is wrong with the kinds of event a module declares for its connectors (sdk/server.ts's ModuleConnectors
 * `kinds`), in words to follow its file's name, or null. The core checks the envelope's kinds itself, so a module's own
 * check of one would never run: each is refused, naming the kind, and so is a kind with no check.
 */
function kindsProblem(kinds: Readonly<Record<string, unknown>>): string | null {
  for (const [kind, check] of Object.entries(kinds)) {
    if (kind === "") return "declares a kind of event for its connectors with no name";
    if (isEnvelopeKind(kind)) {
      return `declares the kind of event "${kind}" for its connectors, which is the envelope's: every connector may write it, and the core checks it`;
    }
    if (typeof check !== "function") return `declares the kind of event "${kind}" for its connectors with no check (a function of the event)`;
  }
  return null;
}

/**
 * What is wrong with the path a module's page of its own is served at (sdk/server.ts's `page`), in words to follow its
 * file's name, or null (for none): one step under MODULE_PAGES, a slug (/life-archive/pages/friend-map), so it never
 * shares an address with a page of the console's, each a step under VIEWER_BASE.
 */
export function pagePathProblem(path: unknown): string | null {
  if (path === undefined) return null;
  const step = typeof path === "string" && path.startsWith(`${MODULE_PAGES}/`) ? path.slice(MODULE_PAGES.length + 1) : "";
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(step)) return null;
  return `declares its page at ${JSON.stringify(path)}: a module's page is one step under ${MODULE_PAGES}/, at a slug (as ${MODULE_PAGES}/garden), never beside the console's pages under ${VIEWER_BASE}/`;
}


/** The keys each kind of thing a module installs outside the server takes (sdk/server.ts's OutsideThing). */
const OUTSIDE_KEYS: Record<OutsideThing["kind"], readonly string[]> = { launchd: ["kind", "label", "files"], "by-hand": ["kind", "what"] };

/**
 * What is wrong with what a module declares it installs outside the server (sdk/server.ts's OutsideThing), in words to
 * follow its file's name, or null. The core acts on it when the module is removed: it removes each launchd agent's plist
 * and files by these names, so a label is one launchd takes and makes no path of more than one file, a file is one
 * file's own path from the root or the home folder, and a key the core does not read (a file list misspelt, which would
 * leave the files behind) is refused rather than passed over.
 */
function outsideProblem(outside: unknown): string | null {
  if (outside === undefined) return null;
  if (!Array.isArray(outside)) return "declares what it installs outside the server as something other than a list (sdk/server.ts's OutsideThing)";
  for (const thing of outside as unknown[]) {
    const kind = typeof thing === "object" && thing !== null ? (thing as { kind?: unknown }).kind : undefined;
    if (kind !== "launchd" && kind !== "by-hand") {
      return `declares a thing it installs outside the server of ${typeof kind === "string" ? `kind "${kind}"` : "no kind"}, which the core does not know: the kinds are launchd and by-hand`;
    }
    const given = thing as Record<string, unknown>;
    if (kind === "by-hand") {
      if (typeof given.what !== "string" || given.what.trim() === "") return "declares a thing to undo by hand with no words for what it is";
    } else {
      const { label, files } = given;
      // The archive's one rule for its agents' labels (jobs.ts's ARCHIVE_LAUNCHD_LABEL), which its start-up refusals know them by.
      if (typeof label !== "string" || !ARCHIVE_LAUNCHD_LABEL.test(label)) {
        return `declares the launchd agent ${typeof label === "string" ? `"${label}"` : "with no label"}, which is no label of the life archive's agents: local., then words of letters, digits, hyphens and underscores joined by dots (local.life-archive-nas-backup)`;
      }
      if (CORE_LAUNCHD_LABELS.includes(label)) return `declares the launchd agent ${label}, which is the life archive's own: a module declares only what it installed itself, as removing it undoes each`;
      if (files !== undefined && !Array.isArray(files)) return `declares the files of its launchd agent ${label} as something other than a list`;
      for (const path of (files ?? []) as unknown[]) {
        if (typeof path !== "string" || !(isAbsolute(path) || path.startsWith("~/"))) {
          return `declares the file ${typeof path === "string" ? `"${path}"` : "that is no path"} for its launchd agent ${label}, which is neither absolute nor under the home folder (~/), as a file the core removes must be`;
        }
        const steps = path.replace(/^~\//, "").split("/").slice(isAbsolute(path) ? 1 : 0);
        if (steps.some((step) => step === "" || step === "." || step === "..")) {
          return `declares the file "${path}" for its launchd agent ${label}, which is not one file's own path: no step of it may be empty, "." or "..", and it may not end in /`;
        }
      }
    }
    const unread = Object.keys(given).filter((key) => !OUTSIDE_KEYS[kind].includes(key));
    if (unread.length > 0) {
      const which = kind === "launchd" ? `the launchd agent ${String(given.label)}` : "a thing to undo by hand";
      return `declares ${which} with ${unread.map((key) => `"${key}"`).join(", ")}, which nothing reads: it takes ${OUTSIDE_KEYS[kind].join(", ")}`;
    }
  }
  return null;
}

/** The keys a module's privacy lines go under (sdk/server.ts's ModulePrivacy): one under any other would be counted nowhere. */
const PRIVACY_KEYS: Record<keyof ModulePrivacy, true> = { sensitive: true, sensitiveGuards: true, personal: true, heldBack: true, open: true, guards: true };

/** Each module's switch as the page is told it (viewer/wire.ts's PageSettings): on, or off (switched off, or broken). */
export function moduleSwitches({ on, off, broken }: Modules): Record<string, boolean> {
  return Object.fromEntries([...on.map((m) => [m.id, true] as const), ...off.map((m) => [m.id, false] as const), ...broken.map((m) => [m.id, false] as const)]);
}

/**
 * What each module on is called, by its id, as the page is told it (viewer/wire.ts's PageSettings' moduleNames): the
 * name its package.json states; a module that states none (a private one) is left out, and the page names it itself.
 */
export function moduleNames({ on }: Modules): Record<string, string> {
  return Object.fromEntries(on.flatMap((m) => (m.name ? [[m.id, m.name] as const] : [])));
}

/**
 * Each module's pages in the menu, by its id, as the page is told them (viewer/wire.ts's PageSettings' menuPages): the
 * pages its package.json states, of each module on or switched off, so the rail places them (viewer/console/registry.ts's
 * railOrder) and a module whose page half does not load says so at them (moduleStandIn). A broken one, which the page
 * shows nothing of, is left out; so is a module with no page, which the page reads as none.
 */
export const moduleMenuPages = ({ on, off }: Modules): Record<string, readonly MenuPage[]> => pagesByModule([...on, ...off]);

/**
 * What the NAS backup takes of each installed module's folder beyond a database the core opens (sdk/server.ts's `backup`),
 * by module id: the databases it keeps itself, what to leave out, and its folders kept for ever.
 */
export function moduleBackups({ on }: Modules): Array<{ id: string; databases: readonly string[]; exclude: readonly string[]; forever: readonly string[] }> {
  return on.flatMap((m) => {
    const backup = m.definition.backup;
    return backup ? [{ id: m.id, databases: backup.databases, exclude: backup.exclude ?? [], forever: backup.forever ?? [] }] : [];
  });
}

/** The modules with nightly work, and every installed module, switched off or not, of the same reading of the checkout. */
export interface NightlyModules extends Modules {
  readonly installed: Modules;
}

/**
 * The modules with nightly work (sdk/server.ts's `nightly`), as the server has them (those `switches` and
 * `pages` leave on, settings.json's), for the NAS backup to run before its snapshot (archive/nasNight.ts): those on
 * that declare it, in the modules' order, and every module on that is broken, since whether it has any cannot be told.
 * Every installed module is loaded with them (`installed`), for the snapshot to know what each keeps
 * (archive/nasKept.ts). The nightly work takes many minutes, and a merge into the checkout meanwhile changes its files
 * under this process, whose SDK stays the one it started on: a module read again after that would be refused as written
 * for another SDK, so the night reads the checkout this once.
 * A switch naming no installed module is not said here: the server says it, and the backup's log is not the place.
 */
export async function nightlyModules({ root = REPO, switches = {}, pages = "added" }: { root?: string; switches?: Readonly<Record<string, boolean>>; pages?: PageChoice } = {}): Promise<NightlyModules> {
  const found = installedModules(root);
  const installed = await loadListed(found, { all: true });
  const off = found.filter((m) => !switchedOn(m, switches, pages));
  const isOff = new Set(off.map((m) => m.id));
  return { on: installed.on.filter((m) => !isOff.has(m.id) && m.definition.nightly), off, broken: installed.broken.filter((m) => !isOff.has(m.id)), installed };
}

/** Each module's privacy lines, in the modules' order. */
export function modulePrivacy({ on }: Modules): ModulePrivacy[] {
  return on.flatMap((m) => (m.definition.privacy ? [m.definition.privacy] : []));
}

/** The tables the modules on declare (those running, for the server), in the modules' order, each saying whose it is (KindSpec's module); those off and broken have none here, given or not. */
export function moduleTabs({ on }: Pick<Modules, "on"> & Partial<Pick<Modules, "off" | "broken">>): Tab[] {
  return on.flatMap((m) => (m.definition.tabs ?? []).map((tab) => ({ ...tab, spec: { ...tab.spec, module: m.id } })));
}

/** The connectors the modules declare, as the host registers them (server/connectors/host.ts), each in its module's ledger. */
export function moduleConnectors({ on }: Modules): RegisteredConnector[] {
  return on.flatMap((m) => (m.definition.connectors?.connectors ?? []).map(({ manifest, main }) => ({ id: manifest.id, main, manifest, loadError: null, ledger: m.id })));
}

/** What of a module's rows a replace makes these and no others (sdk/server.ts's ModuleCalendar `replace`). */
export type CalendarScope = { readonly kinds?: readonly string[]; readonly days?: readonly string[] };

/**
 * Each module's ledger for the host (server/connectors/host.ts): its database, where the host keeps its connectors' runs,
 * how an import's events are applied to it, and where its connectors that keep copies keep them (its `copies`, given
 * the archive's folder `folder`; the host's modules/<id>/copies when it declares none); what the module's apply gives
 * back is pushed into the calendar through `push` once the transaction has committed, with its `replace` scope when it
 * answers one (the rows are then all of the module's there).
 */
export function moduleLedgers(
  stores: ModuleStores,
  folder: string,
  push: (module: string, rows: readonly CalendarRow[], replace?: CalendarScope) => void,
  { quiet = false }: { quiet?: boolean } = {},
): Map<string, ConnectorLedger> {
  return new Map(
    stores.on.flatMap((store) => {
      // As the core holds every module's: the host hands its apply the envelope's tallies and the events of the kinds it
      // declares, each passed by its check (connectors/host.ts), which are the module's own kinds whatever its type named them.
      const connectors = store.definition.connectors as ModuleConnectors<OwnEvent> | undefined;
      if (!connectors || !store.db) return [];
      const db = store.db;
      const told = (source: AppliedSource): AppliedSource => (quiet ? { ...source, rehearsal: true } : source);
      const ledger: ConnectorLedger = {
        db,
        kinds: connectors.kinds ?? {},
        // Asked at each run: the module's answer may change (its settings, say).
        ...(connectors.copies ? { copies: () => connectors.copies!(folder) } : {}),
        ...(connectors.mediaFolder ? { mediaFolder: () => connectors.mediaFolder!(folder) } : {}),
        // A dry run keeps no file, and its rows name none that is there.
        ...(connectors.keepFiles && !quiet ? { keepFiles: (events, source) => connectors.keepFiles!(events, db, source) } : {}),
        ...(connectors.alreadyHeld ? { alreadyHeld: (source) => connectors.alreadyHeld!(db, told(source)) } : {}),
        apply: (events, source) => {
          const { counts, rows, replace, afterCommit } = connectors.apply(events, db, told(source));
          return {
            counts,
            afterCommit: () => {
              // A replace with no rows still forgets the module's others in its scope.
              if (replace) push(store.id, rows, replace);
              else if (rows.length > 0) push(store.id, rows);
              // A dry run's (`quiet`) import tells the module nothing: its copy is no store of its.
              if (!quiet) afterCommit?.();
            },
          };
        },
        settings: () => connectors.settings?.(db) ?? {},
        before: (connector) => connectors.before?.(connector, db) ?? null,
      };
      return [[store.id, ledger] as const];
    }),
  );
}

/**
 * The privacy lines of the modules installed under `root` (as `env` says which: the first-party alone under
 * FIRST_PARTY_ONLY), switched off or not, of `only` those ids when given. It
 * fails closed: a module broken (one whose module.ts cannot be imported, say) has lines nobody can read, and what
 * holds them (the written documents) would otherwise go on without them counted, friend map's
 * messages, photos and hangout notes among them; so it throws, naming each.
 */
export async function installedPrivacy({ root = REPO, only, env = process.env }: { root?: string; only?: ReadonlySet<string>; env?: NodeJS.ProcessEnv } = {}): Promise<ModulePrivacy[]> {
  const modules = await loadModules({ root, all: true, env });
  const wanted = (module: InstalledModule) => only === undefined || only.has(module.id);
  const broken = modules.broken.filter(wanted);
  if (broken.length > 0) {
    throw new Error(`the privacy lines of ${broken.length === 1 ? "a module" : `${broken.length} modules`} could not be read, so nothing that counts them can go on: ${broken.map((m) => `${m.id} (${m.problem})`).join("; ")}`);
  }
  return modulePrivacy({ ...modules, on: modules.on.filter(wanted) });
}

/** The id a request under MODULES_API names: /life-archive/api/m/health/anything is "health"; "" when none. */
export function moduleOf(pathname: string): string {
  return pathname.startsWith(`${MODULES_API}/`) ? pathname.slice(MODULES_API.length + 1).split("/")[0]! : "";
}

/**
 * The modules' routes as one handler at MODULES_API: each request goes to the module its path names (`handlers`, by
 * id), and one naming no module answering, switched off or not there, is answered 404.
 */
export function moduleRoutes(handlers: ReadonlyMap<string, ApiHandler>): ApiHandler {
  return async (req, res) => {
    const id = moduleOf(new URL(req.url ?? "/", "http://localhost").pathname);
    const handler = handlers.get(id);
    if (handler) return handler(req, res);
    sendJson(res, 404, { error: id ? `no module ${id} answers here` : `a module's routes are under ${MODULES_API}/<module>` });
  };
}

/** A line saying what the loader found (or the server ran: those on, switched off and broken), for the server's log: each broken one with the step it stopped at and why. */
export function modulesLine({ on, off, broken }: Pick<Modules, "on" | "off" | "broken">): string {
  const parts = [
    on.length ? `on: ${on.map((m) => m.id).join(", ")}` : "none on",
    ...(off.length ? [`off: ${off.map((m) => m.id).join(", ")}`] : []),
    ...(broken.length ? [`broken: ${broken.map((m) => `${m.id}, at ${STAGE_WORDS[m.stage]} (${m.problem})`).join("; ")}`] : []),
  ];
  return `Modules ${parts.join("; ")}`;
}

/** How the viewer opens each on module's database for its tables (server/viewer/connection.ts), by id: its file and its own opener. */
export function moduleReads({ on }: Pick<ModuleStores, "on">, folder: string): Map<string, ModuleReads> {
  return new Map(on.flatMap((m) => (m.db && m.definition.database ? [[m.id, { file: moduleDatabaseFile(folder, m.id, m.definition.database), open: m.definition.database.reads }] as const] : [])));
}

/** Who answers the command `name` (sdk/server.ts's `commands`): the first module running that names it, or none. */
export function moduleCommand(modules: readonly ReadyModule[], name: string): ReadyModule | undefined {
  return modules.find((m) => m.definition.commands?.names.includes(name));
}
