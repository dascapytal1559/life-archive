// What the NAS backup (nasBackup.ts; docs/data.md's "The NAS copy") takes of what the installed modules keep in the
// archive's folder, as their own declarations say it (sdk/server.ts's `backup`): the databases a module keeps itself
// in its folder, sent as checked copies, what of its folder to leave out, the folders it keeps for ever, and the
// folders it keeps elsewhere in the archive's folder; with what the core leaves out itself (ARCHIVE_EXCLUDES).
// Every installed module is loaded for all four, switched off or not, as its data is in the archive's folder either
// way: off means the server and `npm run archive` do not run it, not that what it declares of its data stops being so.
// A run loads them once, as it starts, and asks everything here of those (loader.ts's nightlyModules says why).
//
// A module that cannot be loaded (its manifest broken, this life archive's SDK outside the range it says, its code
// throwing as it is imported) declares nothing, so what it keeps cannot be told. The backup does not stop for it, which
// would leave everything else without a snapshot that night; it treats the unknown the safe way, keeping more rather than
// less. Its folder, modules/<id>/, is taken whole as plain files with nothing in it left out (the databases the core
// opens for every module, modules/<id>/*.sqlite, still go as checked copies, as the core knows them without the
// module), and the folder goes whole into the snapshot that is never forgotten, in place of the folders it would keep
// for ever. Then the run keeps every snapshot that night and fails, saying so (unloadableFailure). A database it keeps
// itself goes as its live file, which may not open if it was written while it was copied: that folder is never called
// a verified backup.

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, isAbsolute, join, matchesGlob, normalize, relative } from "node:path";
import { CALENDAR_FILE } from "../calendar/db.ts";
import { BROWSER_FOLDER } from "../exportBrowser/browser.ts";
import { CORE_FILE } from "./coreDb.ts";
import { loadModules, moduleBackups, type Modules } from "../modules/loader.ts";
import { MODULES_FOLDER } from "../modules/store.ts";
import { MANAGER_LOCK_FILE } from "../manager/archiveFiles.ts";
import { settings, type Settings } from "../settings.ts";

/**
 * The hidden file server/files.ts's atomic writers make beside a file for an instant (.settings.json.1a2b3c4d.tmp, its
 * name's eight hex digits), renamed over the file or removed straight after.
 */
export const ATOMIC_TEMPORARY = `.*.${"[0-9a-f]".repeat(8)}.tmp`;

/**
 * What a snapshot leaves out of the archive's folder that is the core's to say, relative to it (core.sqlite,
 * calendar.sqlite and each module's database, modules/<id>/*.sqlite, go in as checked copies, a module's in the mirror
 * of modules/; what a module keeps itself, modulesKept, is left out the same way; archive.sqlite is the root one from
 * before friend map was a module, which archiveUnready refuses). Two top-level files there only for an instant or a run
 * are left out too, as restic fails on a file named to it that is gone when it reads it, and a held lock restored would
 * still be held: the module manager's lock (MANAGER_LOCK_FILE) and an atomic writer's temporary (ATOMIC_TEMPORARY). And
 * the export browser's folder (exportBrowser/browser.ts): a Chrome profile holding live sign-ins,
 * and downloads part done, which a running browser changes while restic reads them; a profile lost is signed in again.
 * It is here, not in what the module declares, so it is left out on a night the module does not load too.
 * archiveExcludes adds what the modules keep elsewhere.
 */
export const ARCHIVE_EXCLUDES = ["archive.sqlite*", `${CALENDAR_FILE}*`, `${CORE_FILE}*`, `${MODULES_FOLDER}/*/*.sqlite*`, "backups", "archive/.spool", BROWSER_FOLDER, MANAGER_LOCK_FILE, ATOMIC_TEMPORARY];

/**
 * What a snapshot leaves out of the archive's folder, relative to it: the core's own (ARCHIVE_EXCLUDES), then each
 * folder the installed modules keep elsewhere (sdk/server.ts's `backup.keptElsewhere`, read from the settings `from`,
 * this process's unless given: the owner's photos of a hive, say, which live in a cloud drive) and each folder they
 * stage files in on their way in (`backup.staged`: friend map's rolling copies of the Mac's calls, Messages and Contacts), with the
 * lock beside each (stagedLock), and each file there only for a moment (`backup.passing`: the Mac's job's lock and its
 * copies' hidden names), in the modules' order. The exports' snapshot (nasExports.ts) leaves out each lock, and
 * takes each staged folder under platform-exports/ while it holds its lock (nasBackup.ts). The modules are those of `source`, every one switched on or off, as modulesKept
 * takes them: a module switched off still keeps its folder elsewhere, read from its own section of `from` all the
 * same. A folder of a module that did not load is taken, as nothing tells what it keeps (modulesKept says what the run
 * does about it). A folder declared outside the archive's folder, or in modules/, which a module's own
 * `backup.exclude` leaves out, stops it.
 */
/**
 * The lock a staged folder's module holds while it clears files from it, and the backup while its exports' snapshot
 * reads them (server/jobs.ts's takeLock, in a folder beside it): so no file there goes while restic reads it.
 */
export const stagedLock = (folder: string): string => `${folder}.lock`;

export async function archiveExcludes(from: Settings = settings(), source?: ModulesSource): Promise<string[]> {
  const modules = await everyModule(source);
  const elsewhere = modules.on.flatMap((module) => {
    const checked = (says: (folder: string) => string) => (folder: string) => {
      const path = normalize(folder);
      if (isAbsolute(folder) || path === ".." || path.startsWith("../") || path === "." || path === MODULES_FOLDER || path.startsWith(`${MODULES_FOLDER}/`)) {
        throw new Error(`the ${module.id} module ${says(folder)}, which is not a folder of the archive's folder outside ${MODULES_FOLDER}/`);
      }
      return folder;
    };
    return [
      ...(module.definition.backup?.keptElsewhere?.(from) ?? []).map(checked((folder) => `keeps ${folder} elsewhere`)),
      ...(module.definition.backup?.staged ?? []).map(checked((folder) => `stages files in ${folder}`)).flatMap((folder) => [folder, stagedLock(folder)]),
      ...(module.definition.backup?.passing ?? []).map(checked((file) => `writes ${file} for a moment`)),
    ];
  });
  return [...ARCHIVE_EXCLUDES, ...elsewhere];
}

/** Where the installed modules are read from: a checkout's root (this one's when left out), loaded now, or every one as a run loaded it. */
export type ModulesSource = string | Modules;

/** Every installed module of `source`, switched off or not. */
export const everyModule = async (source?: ModulesSource): Promise<Modules> =>
  typeof source === "object" ? source : loadModules({ root: source, all: true });

/** A database sent as its checked copy: the live file, and the name of the copy, in the staging folder and at the snapshot's top. */
export interface DatabaseCopy {
  file: string;
  name: string;
}

/** An installed module that did not load, as the NAS backup takes it (the top of this file). */
export interface UnloadableModule {
  readonly id: string;
  /** Why, as the loader says it. */
  readonly problem: string;
  /** Whether the archive's folder has its folder, modules/<id>/, which is then taken whole. */
  readonly there: boolean;
  /** The databases the core opens for it in that folder (modules/<id>/<name>.sqlite), by their paths from the archive's folder: sent as checked copies, as every module's are. */
  readonly databases: readonly string[];
  /**
   * What of its folder the core's own patterns for modules/ (ARCHIVE_EXCLUDES: modules/*\/*.sqlite*) would leave out
   * and is none of those databases' live files (a seeds.sqlite3, a notes.sqlite.bak), by its path from the archive's
   * folder: put into the mirror all the same, so that nothing of the folder is left out.
   */
  readonly strays: readonly string[];
}

/** The live files of a database sent as its checked copy, which the snapshot leaves out: the file, and its journals. */
export const LIVE_FILES = ["", "-wal", "-shm", "-journal"] as const;

/** What the installed modules keep in the archive's folder, as far as the backup can tell. */
export interface ModulesKept {
  /** The databases they keep themselves (sdk/server.ts's `backup.databases`) that are there, as checked copies at their own paths in the mirror. */
  readonly databases: DatabaseCopy[];
  /** What the mirror of modules/ leaves out of their folders, as absolute patterns: each such database's live file and journal (there or not), and the folders each says to leave out. */
  readonly excludes: string[];
  /** The folders kept for ever, by their paths from the archive's folder, whether there or not; and the whole folder of each module that did not load, when it is there (foreverFolders). */
  readonly forever: string[];
  /** The modules that did not load, in the order they are installed. */
  readonly unloadable: UnloadableModule[];
}

/**
 * What the installed modules (those of `source`, switched off or not) keep in the archive's
 * folder `dataDir`, as sdk/server.ts's `backup` declares it (rituals' store, modules/rituals/data/ritual.sqlite3, and its
 * own backups left out): each database there sent as a checked copy by its path in the mirror, its live file and
 * journal left out; the folders each says to leave out; and the folders kept for ever, as foreverFolders says. A
 * database a module keeps itself is left out and copied only by that declaration, as ARCHIVE_EXCLUDES' modules/<id>/*.sqlite*
 * leaves out only the databases the core opens: so for a module that did not load, its folder is taken whole instead
 * (the top of this file).
 */
export async function modulesKept(dataDir: string, source?: ModulesSource): Promise<ModulesKept> {
  const modules = await everyModule(source);
  const databases: DatabaseCopy[] = [];
  const excludes: string[] = [];
  const forever = new Set<string>();
  const outside = (path: string) => isAbsolute(path) || path === ".." || path.startsWith("../");
  for (const module of moduleBackups(modules)) {
    const own = join(dataDir, MODULES_FOLDER, module.id);
    for (const database of module.databases) {
      const file = join(own, database);
      if (existsSync(file)) databases.push({ file, name: `${MODULES_FOLDER}/${module.id}/${database}` });
      excludes.push(`${file}*`);
    }
    for (const exclude of module.exclude) excludes.push(join(own, exclude));
    for (const folder of module.forever) {
      const path = join(own, folder);
      if (isAbsolute(folder) || outside(relative(own, path))) throw new Error(`the ${module.id} module keeps ${folder} for ever, which is not in its folder (${MODULES_FOLDER}/${module.id}/)`);
      forever.add(relative(dataDir, path));
    }
  }
  const opened = modules.broken.length > 0 ? await moduleDatabases(dataDir) : [];
  const unloadable: UnloadableModule[] = [];
  for (const { id, problem } of modules.broken) {
    const own = join(dataDir, MODULES_FOLDER, id);
    const live = opened.filter((d) => dirname(d.file) === own).map((d) => d.file);
    const liveFiles = new Set(live.flatMap((file) => LIVE_FILES.map((suffix) => `${file}${suffix}`)));
    const coreLeavesOut = (path: string) => ARCHIVE_EXCLUDES.some((pattern) => pattern.startsWith(`${MODULES_FOLDER}/`) && matchesGlob(path, join(dataDir, pattern)));
    const strays = (await readdir(own).catch(() => [] as string[])).map((name) => join(own, name)).filter((path) => coreLeavesOut(path) && !liveFiles.has(path));
    const there = existsSync(own);
    unloadable.push({ id, problem, there, databases: live.map((file) => relative(dataDir, file)), strays: strays.sort().map((path) => relative(dataDir, path)) });
    if (there) forever.add(`${MODULES_FOLDER}/${id}`);
  }
  return { databases, excludes, forever: [...forever], unloadable };
}

/** Each module's database in the archive's folder `dataDir` (modules/<id>/<name>.sqlite), by module, named by its file. */
export async function moduleDatabases(dataDir: string): Promise<Array<{ file: string; name: string }>> {
  const modules = await readdir(join(dataDir, MODULES_FOLDER), { withFileTypes: true }).catch(() => []);
  const found: Array<{ file: string; name: string }> = [];
  for (const module of modules.filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const files = await readdir(join(dataDir, MODULES_FOLDER, module.name)).catch(() => [] as string[]);
    for (const name of files.filter((f) => f.endsWith(".sqlite")).sort()) found.push({ file: join(dataDir, MODULES_FOLDER, module.name, name), name });
  }
  return found;
}

/**
 * The databases in modules/<id>/ (moduleDatabases) that a backup copies, the night's and the Mac's own (backups.ts): all
 * but those their module says to leave out (`backup.exclude`: one made again at will, as the AI usage module's word index
 * is). `kept` is modulesKept's answer for the same `dataDir`; a module that did not load says nothing to leave out, so
 * all of its are copied.
 */
export async function wantedDatabases(dataDir: string, kept: ModulesKept): Promise<Array<{ file: string; name: string }>> {
  const own = new Set(kept.databases.map(({ file }) => file));
  return (await moduleDatabases(dataDir)).filter(({ file }) => own.has(file) || !kept.excludes.some((pattern) => matchesGlob(file, pattern)));
}

/**
 * The modules' databases the night takes as checked copies: those in modules/<id>/ a backup copies (wantedDatabases),
 * and each a module keeps itself. One it both keeps itself and stands beside the core's is there once, as its second
 * copy would find the first there and fail the run. `kept` is modulesKept's answer for the same `dataDir`.
 */
export async function takenDatabases(dataDir: string, kept: ModulesKept): Promise<DatabaseCopy[]> {
  const beside = await wantedDatabases(dataDir, kept);
  const found = new Set(beside.map(({ file }) => file));
  return [...beside.map(({ file }) => ({ file, name: relative(dataDir, file) })), ...kept.databases.filter(({ file }) => !found.has(file))];
}

/**
 * The folders the never-forgotten snapshot takes, by their paths from the archive's folder `dataDir`, whether there or
 * not: each installed module's own (sdk/server.ts's `backup.forever`, in the modules' order) at
 * modules/<id>/<folder>; then the whole folder, modules/<id>, of each
 * module that did not load and has one, since which of its folders it keeps for ever cannot be told. One outside the
 * module's folder is refused.
 */
export async function foreverFolders(dataDir: string, source?: ModulesSource): Promise<string[]> {
  return (await modulesKept(dataDir, source)).forever;
}

/** Names in a sentence: "a", "a and b", "a, b and c". */
export function sayAll(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** How a run says it took a module that did not load, as it starts on the snapshot (or, in a dry run, would). */
export function unloadableLine(module: UnloadableModule, dryRun: boolean): string {
  const taking = module.there
    ? `${dryRun ? "would take" : "taking"} ${MODULES_FOLDER}/${module.id}/ whole as plain files, in the night's snapshot and the never-forgotten one`
    : `the archive's folder has no ${MODULES_FOLDER}/${module.id}/, so nothing of it is taken`;
  return `could not load the module ${module.id} (${module.problem}): ${taking}; the run ${dryRun ? "would fail" : "fails"} at its end`;
}

/**
 * Why a run that took modules that did not load (`unloadable`, at least one) fails at its end, in words a person reads
 * in the log, the notification and the status file: which, why, what was taken as plain files and what could not be
 * known, and what to run. `snapshot` is the night's, by short id; none in a dry run, which says what it would do.
 */
export function unloadableFailure(unloadable: readonly UnloadableModule[], { dryRun, snapshot }: { dryRun: boolean; snapshot?: string }): string {
  const one = unloadable.length === 1;
  const ids = unloadable.map((module) => module.id);
  const v = dryRun
    ? { was: "would be", were: "would be", went: "would go", is: "would be", holds: "would hold" }
    : { was: "was", were: "were", went: "went", is: "is", holds: "holds" };
  const where = snapshot ? `snapshot ${snapshot}` : "tonight's snapshot";
  const lead = `could not load ${one ? "the module" : "the modules"} ${sayAll(ids)}, so ${where} ${v.holds} ${one ? "it" : "them"} only as plain files, not as a verified backup; everything else in it ${v.is} backed up as every night.`;
  const each = unloadable.map((module) => {
    const folder = `${MODULES_FOLDER}/${module.id}/`;
    if (!module.there) return `${module.id}: ${module.problem}. The archive's folder has no ${folder}, so nothing of it ${v.was} taken.`;
    const opened = module.databases.length > 0
      ? ` ${sayAll(module.databases)}, which the core opens for every module, ${v.went} in as ${module.databases.length === 1 ? "a checked copy" : "checked copies"}; nothing else in it is one.`
      : " Nothing in it is a checked copy.";
    return `${module.id}: ${module.problem}. Its folder, ${folder}, ${v.was} taken whole as plain files, with nothing in it left out.${opened} A SQLite database in it that was being written as it was copied may not open.`;
  });
  const their = one ? "its" : "their";
  const unknown = `Not known without ${their} code: which of ${their} files are databases, what of ${their} ${one ? "folder" : "folders"} ${one ? "it" : "they"} would leave out, any folder ${one ? "it keeps" : "they keep"} elsewhere in the archive's folder (taken with the rest, never left out), and which folders ${one ? "it keeps" : "they keep"} for ever (${one ? "its" : "each"} whole folder ${v.went} into the never-forgotten snapshot in their place). No snapshot ${v.was} forgotten tonight.`;
  return [lead, ...each, unknown, `To see what is wrong: npm run modules -- check ${ids.join(" ")}`].join(" ");
}
