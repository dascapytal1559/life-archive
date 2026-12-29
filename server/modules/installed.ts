// Which modules are installed (docs/modules.md): each folder modules/<id>/ in the checkout whose package.json has a
// `lifeArchive` (true, or its mark, its lines for the registry, its pages in the menu and the range of the SDK's versions
// it runs on: manifestOf), and beside it, at the top level, npm's own `version`, the module's version; the folder's name
// is the module's id, which has one form (isModuleId). A folder whose name is not of that form is no module, whatever it
// holds: a dot-folder, or a name with a capital, an underscore or a space, is passed over without a word, so a stray
// folder is never listed, imported or switched on, and every reader of the modules (the loader, the settings, the
// commands) agrees. Only what is on disk, nothing imported, so the settings (settings.ts, which takes a key naming an
// installed module as that module's own) can ask before any module loads, and the page is told each module's pages
// whether its page half loads or not; loader.ts loads them, and holds each to its range before it imports its code. A
// package.json that says what this life archive cannot read is judged by its range first (moduleAt): a module written
// for a later SDK may say what this one does not know, and what to do then is update the life archive.
//
// A module may also be kept in a folder of its own outside the checkout (a clone of its own repository) and named to
// this checkout, in the environment or its .env.local (MODULES_BESIDE_ENV): it is found with the checkout's own, takes the place of the
// checkout's own module of its id, and takes its id from its package.json's name (idOfName), since its folder need not
// be named by it. Such a folder is joined to one life archive, by a link in its own node_modules (joined.ts): one the
// environment or .env.local names to this checkout whose link leads to another checkout is broken, saying where it leads, since its
// code would run on that one's SDK and packages (joinedElsewhere). This file answers the one list every reader
// follows: the loader, the settings, the commands, the
// page's list (server/moduleList.ts) and the made-up settings (server/fixtures/testingSettings.ts).
//
// Which of them are this project's own, the first-party modules, is said by the checkout's .gitignore, which ignores
// every folder under modules/ but those it names to be tracked (firstPartyModules). Every other module is a private one.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { MARKS, type Mark } from "../../src/pages.ts";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { parseRange, placeIn, type VersionRange } from "../../src/versionRange.ts";
import { MODULE_PAGES, VIEWER_BASE, VITE_TREES, type MenuPage } from "../../viewer/wire.ts";
import { expandTilde, ownArchiveSetting, REPO } from "../dataHome.ts";
import { joinCommand, joinedTo, realOf } from "./joined.ts";

/** Where the modules are, from the repository's root. */
export const MODULES_DIR = "modules";

/**
 * Set in the environment, the folder the modules of this checkout are installed in, in place of its modules/: for a
 * test that starts the archive's own processes (its server, its commands) with the made-up module alone
 * (server/fixtures/garden.ts), as the core's tests pass with no real module present (tools/checks/coreAlone.ts).
 * Read from this process's environment alone, never .env.local, and only for this checkout: a root given by name keeps
 * its own modules/.
 */
export const MODULES_FOLDER_ENV = "LIFE_ARCHIVE_MODULES";

/**
 * Set in the environment or in this checkout's .env.local, the folders of the modules kept beside this checkout, joined as the folders of PATH are
 * (path.delimiter): each one module's own folder, outside the checkout, loaded as well as the checkout's own modules.
 * Its folder's name does not matter: its id is what its package.json's name gives (idOfName). One of the id of a module
 * the checkout has takes that one's place. Read only for this checkout, and from .env.local only on the archive that
 * file names (dataHome.ts's ownArchiveSetting), so testing data and the tests never load what the real archive keeps;
 * not read at all where MODULES_FOLDER_ENV is set, which says "these modules only".
 */
export const MODULES_BESIDE_ENV = "LIFE_ARCHIVE_MODULES_BESIDE";

/** Whether `root` is this checkout, the only one the two variables speak of. */
const isThisCheckout = (root: string): boolean => resolve(root) === resolve(REPO);

/**
 * The folder the modules of the checkout at `root` are installed in: its modules/, or for this checkout the folder
 * MODULES_FOLDER_ENV names. The one folder the module manager writes to.
 */
export function modulesFolder(root = REPO): string {
  const named = process.env[MODULES_FOLDER_ENV];
  return named && isThisCheckout(root) ? resolve(named) : join(root, MODULES_DIR);
}

/**
 * The folders MODULES_BESIDE_ENV names for the checkout at `root`, each once, in the order they are named: a relative
 * one from the working folder when the environment names it, and from the checkout when its .env.local does.
 */
export function namedBeside(env: NodeJS.ProcessEnv = process.env, root = REPO): string[] {
  const from = env[MODULES_BESIDE_ENV] === undefined ? root : process.cwd();
  const named = (ownArchiveSetting(MODULES_BESIDE_ENV, { root, env }) ?? "").split(delimiter).filter((folder) => folder.trim() !== "");
  return [...new Set(named.map((folder) => resolve(from, expandTilde(folder))))];
}

/**
 * The folders of the modules kept beside the checkout at `root`: those MODULES_BESIDE_ENV names, for this checkout
 * where MODULES_FOLDER_ENV is not set, and none otherwise (a root given by name has its own modules/ alone, and a
 * process told "these modules only" gets no other).
 */
export function besideFolders(root = REPO): string[] {
  return isThisCheckout(root) && !process.env[MODULES_FOLDER_ENV] ? namedBeside() : [];
}

/**
 * A module's id is its folder's name under modules/: lower-case words (letters and digits) joined by dashes, a letter
 * first (a name that is all digits would not keep its place among a settings file's keys, where a module's switch and
 * section are written by it). The one rule: installedModules lists no other folder, the privacy check's names reader loads no other folder's file
 * (server/privacyScan/moduleNames.ts), and a page's key is of the same form.
 */
export const isModuleId = (text: string): boolean => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(text);

/**
 * The id a package.json's `name` gives a module: the name without a scope and without a `life-archive-` start
 * ("@someone/life-archive-herb-bed" is herb-bed). The one rule, for a module kept beside the
 * checkout (MODULES_BESIDE_ENV); whether what it gives is an id is isModuleId's to say.
 */
export const idOfName = (name: string): string => name.replace(/^@[^/]*\//, "").replace(/^life-archive-/, "");

/** A module found for the checkout: its id (its folder's name, or for one kept beside the checkout what its package.json's name gives) and its folder. */
export interface InstalledModule {
  readonly id: string;
  readonly folder: string;
}

/** What is known besides of a module kept beside the checkout (MODULES_BESIDE_ENV); nothing of one in the checkout's own modules folder. */
export interface KeptBeside {
  /** That it is kept in a folder of its own outside the checkout, which its owner named. */
  readonly beside?: true;
  /** The checkout's own folder of a module of the same id, whose place it takes. */
  readonly inPlaceOf?: string;
}

/** A module as installedModules lists it: found or broken, and where it is kept when that is beside the checkout. */
export type ListedModule = (FoundModule | BrokenModule) & KeptBeside;

/** What a module says of itself for the registry (MODULES.md, server/modules/registry.ts): each line a module this repository ships must state. */
export interface ModuleLines {
  /** Its name as a person would say it ("Friend Map"). */
  readonly name?: string;
  /** What it keeps, in a sentence. */
  readonly tracks?: string;
  /** When an agent should suggest it, in the words a person would use ("keep a habit"). */
  readonly suggestWhen?: readonly string[];
  /** What it needs before it is any use (an export, an account, a Mac); none for a module that needs nothing. */
  readonly needs?: readonly string[];
}

/** A module whose package.json was read: its mark (src/pages.ts), its lines for the registry, its pages in the menu, its SDK's range and its version. */
export interface FoundModule extends InstalledModule {
  /** Its package.json's `lifeArchive.mark`; null for a private module, which says none (`"lifeArchive": true`, or no `mark`) and is on. */
  readonly mark: Mark | null;
  readonly lines: ModuleLines;
  /**
   * Its pages in the menu, in its own order (its `lifeArchive.pages`): an empty list for a module that says it has no
   * page of its own, and left out for one whose manifest says nothing of its pages (a private module's
   * `"lifeArchive": true`), which has no page half: one with a viewer.tsx that says nothing of them is refused (moduleIn).
   */
  readonly pages?: readonly MenuPage[];
  /**
   * The range of the SDK's versions it runs on (its `lifeArchive.sdk`, as npm writes a range: "^1.0.0";
   * src/versionRange.ts), which the loader holds it to; left out for one that says none (a private module may), which is
   * taken as written for the SDK it finds.
   */
  readonly sdk?: VersionRange;
  /**
   * Its package.json's own `version` (npm's, at the top level, never a key of its `lifeArchive`, which a life archive
   * before it would refuse as a key it does not know), as written, when it states one (statedVersion): a private module
   * may state none. Nothing here judges it: loading a module does not turn on its version, and npm writes forms
   * ("1.0.0-beta.1") that the SDK's own versions never take.
   */
  readonly version?: string;
}

/**
 * Where a module that could not be loaded stopped, in the order a module goes from a folder to running: its
 * package.json (`manifest`); the range of the SDK's versions it says (`range`); its module.ts as it is imported
 * (`import`); what that declares (`declarations`); what it claims that the life archive or another module holds already
 * (`claims`, claims.ts); its database (`database`, store.ts); and what it answers as it starts (`hooks`: its events,
 * services, routes, agents, edits, viewerSettings and work). One word for each, so whoever says a broken module (the
 * log, the module manager's list, the agents' door, the Modules page) can say what to do about it in its own words.
 */
export type BrokenStage = "manifest" | "range" | "import" | "declarations" | "claims" | "database" | "hooks";

/**
 * Each step as a person reads where a module stopped, after "at" (the server's log, loader.ts's modulesLine; the agents'
 * door): the plain sentence for each, and what to do about it, are the Modules page's.
 */
export const STAGE_WORDS: Record<BrokenStage, string> = {
  manifest: "its package.json",
  range: "its SDK range",
  import: "loading its code",
  declarations: "what it declares",
  claims: "what it claims",
  database: "its database",
  hooks: "its start",
};

/** A module that could not be loaded: where it stopped, and why. */
export interface BrokenModule extends InstalledModule {
  readonly stage: BrokenStage;
  readonly problem: string;
  /**
   * What happened as a person reads it on the Modules page, where the reason is one that can be said so whole (a claim
   * another holds: claims.ts's refusalPlain). Left out for every other, whose plain words are the step's (words.ts) with
   * `problem` as the detail.
   */
  readonly says?: string;
  /** The paths outside MODULES_API it would answer (its `mounts` and its page's path), when it loaded but broke at its database or its start: answered 503 with the problem. */
  readonly paths?: readonly string[];
}

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
/** A page's key as the console writes it in an address (viewer/console/address.ts's isSlug): lower-case words joined by dashes, a module's id's form. */
const isKey = (value: unknown): value is string => typeof value === "string" && isModuleId(value);

/** The step under the console's address the modules' pages of their own are under (MODULE_PAGES): no page of the console's may be keyed so. */
const PAGES_STEP = MODULE_PAGES.slice(VIEWER_BASE.length + 1);

/** The step under the console's address a built demo keeps every page's built files under (tools/demo/vite.ts, Vite's assets folder): no page of the console's may be keyed so. */
const ASSETS_STEP = "assets";

/** What is wrong with a manifest's `pages`, each in words; nothing for a sound list (or none). */
function pagesWrong(pages: unknown): string[] {
  if (pages === undefined) return [];
  if (!Array.isArray(pages)) return ["its pages are not a list"];
  const keys = new Set<string>();
  return pages.flatMap((page: unknown, at): string[] => {
    if (typeof page !== "object" || page === null || Array.isArray(page)) return [`its page ${at + 1} is not a page (such as {"key": "garden", "order": 2})`];
    const { key, order, ...rest } = page as Record<string, unknown>;
    const named = isKey(key) ? key : `${at + 1}`;
    const wrong = [
      ...isKey(key) ? [] : [`its page ${at + 1}'s key is ${JSON.stringify(key)}, not lower-case words joined by dashes`],
      ...isKey(key) && keys.has(key) ? [`it names its page ${key} twice`] : [],
      ...key === PAGES_STEP ? [`its page ${key}'s address would be ${MODULE_PAGES}, where the modules' pages of their own are served`] : [],
      ...key === ASSETS_STEP ? [`its page ${key}'s address would be ${VIEWER_BASE}/${ASSETS_STEP}, where a built demo keeps its pages' files`] : [],
      ...typeof key === "string" && VITE_TREES.includes(key) ? [`its page ${key}'s address would be ${VIEWER_BASE}/${key}, from where Vite serves the console's own files`] : [],
      ...order === undefined || (typeof order === "number" && Number.isFinite(order)) ? [] : [`its page ${named}'s order is ${JSON.stringify(order)}, not a number`],
      ...Object.keys(rest).map((name) => `its page ${named} says ${JSON.stringify(name)}, which nothing reads`),
    ];
    if (isKey(key)) keys.add(key);
    return wrong;
  });
}

/**
 * Why the module `module` cannot run on the SDK whose version is `version` (this life archive's, unless given), when
 * its manifest says a range of the SDK's versions it runs on (its `sdk`) that the version is outside: a sentence for
 * the server's log and the module manager's list, with what to do (update the life archive when the range asks for a
 * later SDK, the module when an earlier one, either when it cannot be told). Null when the version is in the range, or
 * the manifest says none. The loader asks before it imports the module's code, which may not even load on this SDK, and
 * moduleAt before it says what else in a package.json is wrong, so a module written for a later SDK is said so whatever
 * else it says; the one sentence, wherever a module is refused for its range.
 */
export function sdkOutside(module: Pick<FoundModule, "folder" | "sdk">, version: string = SDK_VERSION): string | null {
  if (!module.sdk) return null;
  const place = placeIn(version, module.sdk);
  if (place === "in") return null;
  const update = place === "below" ? "the life archive" : place === "above" ? "the module" : "the module or the life archive";
  return `${join(module.folder, "package.json")} says it runs on SDK ${module.sdk.text}, and this life archive's SDK is ${version}: update ${update}`;
}

/**
 * A package.json's `lifeArchive`, which makes its folder a module: `true` (a private module saying nothing more), or
 * `{ "sdk": ..., "mark": ..., "name": ..., "tracks": ..., "suggestWhen": [...], "needs": [...], "pages": [{ "key": ..., "order": ... }] }`,
 * every key optional here (the registry holds a shipped module to its lines, and shipped/src/pages.test.ts to its mark
 * and shipped/server/modules/loader.test.ts to its range; a private module may say its pages and no mark). `sdk` is the
 * range of the SDK's versions it runs on, as npm writes a range ("^1.0.0"; src/versionRange.ts), which the loader holds
 * it to. `pages` are its pages in the menu, each its key and, if it says, where it would like to sit
 * (viewer/console/registry.ts's railOrder: the smaller first, one with none after every one with one); a module with no
 * page of its own says none. Null when it says the folder is no module; a string, what is wrong with it. The module's
 * version is not here: it is npm's own `version`, beside `lifeArchive` at the package.json's top level (moduleAt).
 */
export function manifestOf(lifeArchive: unknown): { mark: Mark | null; lines: ModuleLines; pages?: MenuPage[]; sdk?: VersionRange } | string | null {
  if (lifeArchive === true) return { mark: null, lines: {} };
  if (typeof lifeArchive !== "object" || lifeArchive === null || Array.isArray(lifeArchive)) return null;
  const { sdk, mark, name, tracks, suggestWhen, needs, pages, ...rest } = lifeArchive as Record<string, unknown>;
  // A range that cannot be read is refused, never taken for one that matches.
  const range = typeof sdk === "string" ? parseRange(sdk) : null;
  const wrong = [
    ...sdk === undefined || range ? [] : [`its sdk is ${JSON.stringify(sdk)}, not a range of versions this life archive reads (such as "^1.0.0")`],
    ...mark === undefined || (MARKS as readonly unknown[]).includes(mark) ? [] : [`its mark is ${JSON.stringify(mark)}, not one of ${MARKS.join(", ")}`],
    ...[["name", name], ["tracks", tracks]].flatMap(([key, value]) => (value === undefined || isText(value) ? [] : [`its ${key} is not words`])),
    ...[["suggestWhen", suggestWhen], ["needs", needs]].flatMap(([key, value]) => (value === undefined || isTexts(value) ? [] : [`its ${key} is not a list of words`])),
    ...pagesWrong(pages),
    ...Object.keys(rest).map((key) => `it says ${JSON.stringify(key)}, which nothing reads`),
  ];
  if (wrong.length > 0) return `its lifeArchive is not a module's: ${wrong.join("; ")} (docs/modules.md's "Marks")`;
  const lines: ModuleLines = { ...(name === undefined ? {} : { name: name as string }), ...(tracks === undefined ? {} : { tracks: tracks as string }), ...(suggestWhen === undefined ? {} : { suggestWhen: suggestWhen as string[] }), ...(needs === undefined ? {} : { needs: needs as string[] }) };
  // Stated or not is kept apart: a module that says none has none, and one that says nothing has not said.
  const listed = pages === undefined ? undefined : (pages as Array<{ key: string; order?: number }>).map(({ key, order }) => (order === undefined ? { key } : { key, order }));
  return { mark: (mark ?? null) as Mark | null, lines, ...(listed === undefined ? {} : { pages: listed }), ...(range ? { sdk: range } : {}) };
}

/**
 * The pages in the menu of each of `modules` whose manifest was read, by its id, as the page is told them
 * (viewer/wire.ts's PageSettings' menuPages; loader.ts's moduleMenuPages): each module whose manifest states its
 * pages, an empty list for one that says it has none; one whose manifest says nothing of them, or could not be read,
 * is left out.
 */
export function pagesByModule(modules: ReadonlyArray<InstalledModule & { readonly pages?: readonly MenuPage[] }>): Record<string, readonly MenuPage[]> {
  return Object.fromEntries(modules.flatMap((m) => (m.pages ? [[m.id, m.pages] as const] : [])));
}

/** A package.json's `version` as a module's version: what is written, when it is a word (no space in it, as npm writes one); none otherwise. */
export function statedVersion(version: unknown): string | undefined {
  return typeof version === "string" && /^\S+$/.test(version) ? version : undefined;
}

/** The range of the SDK's versions a `lifeArchive` says, when it says one this life archive reads, whatever else in it is wrong. */
function statedRange(lifeArchive: unknown): VersionRange | null {
  const sdk = typeof lifeArchive === "object" && lifeArchive !== null ? (lifeArchive as { sdk?: unknown }).sdk : undefined;
  return typeof sdk === "string" ? parseRange(sdk) : null;
}

/**
 * The folder `id` under `dir`: a module, one broken as its package.json cannot be read or says what no module says, or
 * null if it says it is none. One that says what this life archive cannot read, and a range of the SDK's versions this
 * SDK is outside, is broken for its range (sdkOutside), as the loader says it of a sound one: a module written for a
 * later SDK may well say what this one does not know.
 */
export function moduleAt(dir: string, id: string): FoundModule | BrokenModule | null {
  return moduleIn(join(dir, id), id);
}

/** The folder `folder` as the module `id`, whatever the folder is called: what moduleAt answers of it. */
function moduleIn(folder: string, id: string): FoundModule | BrokenModule | null {
  const file = join(folder, "package.json");
  let written: { lifeArchive?: unknown; lifeArchiveReady?: unknown; version?: unknown } | null;
  try {
    written = JSON.parse(readFileSync(file, "utf8")) as typeof written;
  } catch (error) {
    return { id, folder, stage: "manifest", problem: `${file} could not be read: ${(error as Error).message}` };
  }
  const manifest = manifestOf(written?.lifeArchive);
  if (manifest === null) return null;
  if (typeof manifest === "string") {
    const range = statedRange(written?.lifeArchive);
    const outside = range && sdkOutside({ folder, sdk: range });
    return outside ? { id, folder, stage: "range", problem: outside } : { id, folder, stage: "manifest", problem: `${file}: ${manifest}` };
  }
  // The server answers the console's page at its pages' addresses alone (server/archive/server.ts's consoleAnswers), and
  // knows a module's from its manifest: one whose page half draws in the console says them, or none.
  if (manifest.pages === undefined && existsSync(join(folder, "viewer.tsx"))) {
    return { id, folder, stage: "manifest", problem: `${file} says nothing of its pages, and it has a page half (viewer.tsx): name them in its lifeArchive.pages, as [{ "key": "${id}" }], or [] for none, since the server answers a page of the console's only at an address it knows` };
  }
  const version = statedVersion(written?.version);
  // The mark before marks: a private module that said `"lifeArchiveReady": false` was off until every page was asked for, as an unfinished one is.
  return { id, folder, ...manifest, mark: manifest.mark ?? (written?.lifeArchiveReady === false ? "unfinished" : null), ...(version ? { version } : {}) };
}

/**
 * The file at a checkout's root that names its first-party modules, the modules this project makes, which a demo anyone
 * may see may hold, the written documents describe and the repository's checks read: each a line `!/modules/<id>/`,
 * which tracks that folder where `/modules/*` ignores the rest. Everything else about a module is read from its own
 * manifest; a module the file does not name is a private one (docs/modules.md's "Private modules").
 */
export const FIRST_PARTY_FILE = ".gitignore";

/** A line of FIRST_PARTY_FILE that names a module; its one group is the id. */
export const FIRST_PARTY_LINE = /^!\/modules\/([^/\s]+)\/\s*$/;

/** The ids FIRST_PARTY_FILE of the checkout at `root` names, sorted: null where there is no file. */
export function readFirstParty(root = REPO): readonly string[] | null {
  const file = join(root, FIRST_PARTY_FILE);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw new Error(`${file} could not be read: ${(error as Error).message}`);
  }
  const ids = text.split("\n").flatMap((line) => FIRST_PARTY_LINE.exec(line)?.[1] ?? []).filter(isModuleId);
  return [...new Set(ids)].sort();
}

/** The lines of FIRST_PARTY_FILE that name `ids`, the ids sorted, each once. */
export const firstPartyText = (ids: readonly string[]): string => [...new Set(ids)].sort().map((id) => `!/${MODULES_DIR}/${id}/\n`).join("");

/**
 * The first-party modules of the checkout at `root`, by id (FIRST_PARTY_FILE): this project's own, present in the
 * checkout or not. None where the checkout has no such file; throws for one that cannot be read.
 * The one answer to "is it ours", for the demo, the documents, the checks and the module manager.
 */
export function firstPartyModules(root = REPO): readonly string[] {
  return readFirstParty(root) ?? [];
}

/**
 * Set in the environment (to anything), only the first-party modules in the checkout's own modules folder are
 * installed: for a build anyone may see (the demo's, tools/demo/build.ts), whose made-up folder, server and pages would
 * otherwise carry a private module's code, name and database. It fails closed: where there is no FIRST_PARTY_FILE or it
 * cannot be read, installedModules throws, saying why, and none is installed.
 */
export const FIRST_PARTY_ONLY = "LIFE_ARCHIVE_FIRST_PARTY_ONLY";

/** The first-party ids a build held to them (FIRST_PARTY_ONLY) may install from the checkout at `root`: throws, saying why, where they cannot be read. */
function onlyFirstParty(root: string): ReadonlySet<string> {
  const ids = readFirstParty(root);
  if (ids === null) throw new Error(`${join(root, FIRST_PARTY_FILE)} is not there, and ${FIRST_PARTY_ONLY} is set, which holds what is installed to the modules it names, so none is installed: write it, a line !/${MODULES_DIR}/<id>/ for each first-party module.`);
  return new Set(ids);
}

/** A package.json's `name` when it is words, else none. */
const nameIn = (written: unknown): string | undefined => {
  const name = typeof written === "object" && written !== null && !Array.isArray(written) ? (written as { name?: unknown }).name : undefined;
  return isText(name) ? name : undefined;
};

/**
 * The module kept in `folder`, the entry `at` of the folders named beside the checkout: found under the id its
 * package.json's name gives, or broken at its manifest, saying why in a sentence, when its package.json cannot be read,
 * gives no id, or says the folder is no module (its owner named it as one, so it is said, never passed over). One with
 * no id of its own is listed as `beside-<its place in the list>`, so it has a line of its own wherever the broken are said.
 */
function besideModule(folder: string, at: number): ListedModule {
  const file = join(folder, "package.json");
  const broken = (id: string, problem: string): ListedModule => ({ id, folder, beside: true, stage: "manifest", problem });
  const unnamed = `beside-${at + 1}`;
  let written: unknown;
  try {
    written = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return broken(unnamed, `${file} could not be read, and ${MODULES_BESIDE_ENV} names its folder as a module's: ${(error as Error).message}`);
  }
  const name = nameIn(written);
  if (name === undefined) return broken(unnamed, `${file} has no name, and a module kept outside ${MODULES_DIR}/ takes its id from it (its name without a scope and without a life-archive- start)`);
  const id = idOfName(name);
  if (!isModuleId(id)) {
    return broken(unnamed, `${file} names it ${JSON.stringify(name)}, which gives ${JSON.stringify(id)}, and that is no module's id (lower-case words of letters and digits joined by dashes, a letter first): a module kept outside ${MODULES_DIR}/ takes its id from its name`);
  }
  const module = moduleIn(folder, id);
  if (module === null) return broken(id, `${file} says nothing of the life archive ("lifeArchive"), so the folder ${MODULES_BESIDE_ENV} names holds no module`);
  return { ...module, beside: true };
}

/** The modules kept in `folders`, each one module's own folder: one an id, and an id two of them give broken at its manifest, naming every folder that gives it. */
function besideModules(folders: readonly string[]): ListedModule[] {
  const byId = new Map<string, ListedModule[]>();
  [...new Set(folders.map((folder) => resolve(folder)))].forEach((folder, at) => {
    const module = besideModule(folder, at);
    byId.set(module.id, [...(byId.get(module.id) ?? []), module]);
  });
  return [...byId].map(([id, same]): ListedModule => {
    if (same.length === 1) return same[0]!;
    const named = same.map((module) => module.folder);
    return { id, folder: named[0]!, beside: true, stage: "manifest", problem: `${MODULES_BESIDE_ENV} names ${named.length === 2 ? "two" : named.length} folders for the module ${id}, ${named.slice(0, -1).join(", ")} and ${named.at(-1)}: a module is kept in one folder, so name one of them` };
  });
}

/**
 * What the package.json in `folder` states of itself: the id its name gives, and whether it says it is a module's
 * ("lifeArchive", rightly written or not). Undefined when it cannot be read or has no name.
 */
export function statedIn(folder: string): { readonly id: string; readonly saysModule: boolean } | undefined {
  let written: unknown;
  try {
    written = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  } catch {
    // Unreadable is no statement: the caller must not take it for a module's.
    return undefined;
  }
  const name = nameIn(written);
  return name === undefined ? undefined : { id: idOfName(name), saysModule: manifestOf((written as { lifeArchive?: unknown }).lifeArchive) !== null };
}

/**
 * A module kept beside the checkout at `root`, held to its join: broken at its manifest, in one sentence that says
 * where its link leads and the command that joins it here, when the link by which its code finds the life archive
 * (its node_modules/life-archive, joined.ts) leads to another checkout than this one. Its code would then load that
 * checkout's SDK and packages inside this one's server, which nothing else says. One with no link at all is left as
 * found: its code may reach the SDK another way (a test's made-up module, by its file), and one that reaches it by
 * name fails as it is imported, saying the SDK cannot be found. One already broken is left as it is.
 */
export function joinedElsewhere(module: ListedModule, root = REPO): ListedModule {
  if ("problem" in module) return module;
  const leads = joinedTo(module.folder);
  if (leads === null || leads === realOf(root)) return module;
  return {
    id: module.id,
    folder: module.folder,
    beside: true,
    stage: "manifest",
    problem: `${module.folder} is joined to another life archive: its link to the life archive (node_modules/life-archive) leads to ${leads}, not to this checkout (${resolve(root)}), so its code would run on that one's SDK and packages. Join it here (${joinCommand(root)}, run in that folder), or take it out of ${MODULES_BESIDE_ENV}`,
  };
}

/**
 * The modules installed for the checkout at `root`, by id: each folder under its modules/ (modulesFolder) whose name is
 * an id (isModuleId) and whose package.json has a `lifeArchive`, or cannot be read or says what no module says; and each
 * module kept beside the checkout (`beside`: for this checkout the folders MODULES_BESIDE_ENV names, besideFolders),
 * marked as such, which takes the place of the checkout's own module of the same id and says whose place it took
 * (`inPlaceOf`). The first-party ones in the checkout's own modules folder alone when the environment `env` sets
 * FIRST_PARTY_ONLY (tracked by the checkout's git or not, each with its manifest there): no private module, and none
 * kept beside the checkout, a first-party one's included, whose code is no part of the checkout. A folder under
 * modules/ whose name is no id is no module, whatever it holds, and is said nowhere: it is not this archive's business,
 * and nothing of it is read. The folders named for this checkout (no `beside` given) are held to their join
 * (joinedElsewhere), as they are what this checkout's server would load; folders given by name are read as they are
 * (a command asking what one folder holds, before it joins it: tools/module/folder.ts).
 */
export function installedModules(root = REPO, env: NodeJS.ProcessEnv = process.env, beside?: readonly string[]): ListedModule[] {
  const named = beside ?? besideFolders(root);
  const dir = modulesFolder(root);
  let entries: string[] | null;
  try {
    entries = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isModuleId(entry.name)).map((entry) => entry.name);
  } catch {
    entries = null;
  }
  if (entries === null && named.length === 0) return [];
  const only = env[FIRST_PARTY_ONLY] ? onlyFirstParty(root) : null;
  // Held to the first-party ones, a folder with no manifest is not one that is here (absentFirstParty), only what an install left of it.
  const own = (entries ?? []).flatMap((id) => (only && !(only.has(id) && hasModuleCode(dir, id)) ? [] : (moduleAt(dir, id) ?? [])));
  const kept = only ? [] : besideModules(named).map((module) => (beside === undefined ? joinedElsewhere(module, root) : module));
  const ownIds = new Set(own.map((module) => module.id));
  const keptIds = new Set(kept.map((module) => module.id));
  return [
    ...own.filter((module) => !keptIds.has(module.id)),
    ...kept.map((module) => (ownIds.has(module.id) ? { ...module, inPlaceOf: join(dir, module.id) } : module)),
  ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The folder the module `id` is kept in beside the checkout at `root`, when it is: the folder its owner named.
 */
export function keptBeside(id: string, root = REPO, beside: readonly string[] = besideFolders(root)): string | undefined {
  return besideModules(beside).find((module) => module.id === id)?.folder;
}

/** Whether `dir` holds module `id`'s code: its manifest, not only a folder of that name (one an install or a build left behind, its node_modules). */
export const hasModuleCode = (dir: string, id: string): boolean => existsSync(join(dir, id, "package.json"));

/**
 * The first-party modules the checkout at `root` does not have in its own modules/ (no folder with a manifest there,
 * or one whose manifest makes it no module): none in a whole checkout, every one in a copy of the core alone
 * (tools/checks/coreAlone.ts). The one answer to "is it here" for everything that reads the first-party modules
 * together: the type check of shipped/, the written documents, a demo and the checks of the repository as a whole,
 * which hold for what is here. A module kept beside the checkout (MODULES_BESIDE_ENV) and not in modules/ is absent:
 * the server loads it, but none of those reads it.
 */
export function absentFirstParty(root = REPO): string[] {
  const dir = join(root, MODULES_DIR);
  return firstPartyModules(root).filter((id) => !hasModuleCode(dir, id) || moduleAt(dir, id) === null);
}

/**
 * What is said of the first-party modules `absent` from a checkout's modules/, wherever it is said, as words a
 * sentence goes on from or ends with (no closing stop). Null for none.
 */
export function absentWords(absent: readonly string[]): string | null {
  if (absent.length === 0) return null;
  const one = absent.length === 1;
  const named = one ? absent[0]! : `${absent.slice(0, -1).join(", ")} and ${absent.at(-1)}`;
  return `${named} ${one ? "is a first-party module" : "are first-party modules"} (${FIRST_PARTY_FILE}) not in this checkout's ${MODULES_DIR}/`;
}

/**
 * The first-party modules said as absent of the checkout at `root`, where something goes on without them:
 * absentFirstParty, but none where the environment gives this checkout another folder of modules in place of its own
 * (MODULES_FOLDER_ENV, "these modules only": a test's made-up module), which is not asked about the checkout's own.
 */
export function saidAbsent(root = REPO): string[] {
  return modulesFolder(root) === join(root, MODULES_DIR) ? absentFirstParty(root) : [];
}

/**
 * saidAbsent, for what goes on whatever the checkout's list of first-party modules says (the server as it starts, the
 * module manager's list), which never throws: where the list does not read (it cannot be opened, say) none
 * is said absent, and `unread` says why in a sentence of its own for the caller to say, so a list those do not need
 * never stops them. Null where the list reads.
 */
export function saidAbsentOrWhy(root = REPO): { readonly absent: readonly string[]; readonly unread: string | null } {
  try {
    return { absent: saidAbsent(root), unread: null };
  } catch (error) {
    return { absent: [], unread: `${(error as Error).message}. Which first-party modules are not in this checkout's ${MODULES_DIR}/ is not said until it reads.` };
  }
}

/** The line said of the first-party modules `absent` where something goes on without them (absentWords, as a line of its own); null for none. */
export function absentLineOf(absent: readonly string[]): string | null {
  const words = absentWords(absent);
  return words === null ? null : `Not here: ${words}.`;
}

/** That line for the checkout at `root` (of saidAbsent); null where none is said. */
export const absentLine = (root = REPO): string | null => absentLineOf(saidAbsent(root));
