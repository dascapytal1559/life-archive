// Whether anything could still write to the archive's folder while a piece of work that nothing may write beside runs
// on it: friend map's media move. Three looks, each said in a line, so a dry run gives
// the whole picture before anyone applies it:
//
// - The archive's server, by the record it keeps in this folder's own core.sqlite while it runs (meta's live_owner,
//   connectors/liveLock.ts: its process, and a heartbeat it renews every 20 seconds). Never by asking the address it
//   answers at: another archive's server could answer there (a test server, or the captain's while a check runs on
//   made-up data), and only this folder's own record says what runs on it. A record whose process has ended (a server
//   that did not stop cleanly) holds nothing, nor one whose heartbeat has stood still for LEFT_BEHIND_MS (that, and its
//   process number since given to another). After a sleep a running server's heartbeat may be that old for a few
//   seconds; the next look sees it all the same. A record naming the process looking is its own, and holds nothing
//   against it (the server's own start).
// - The archive's databases: core.sqlite, every other at the folder's top with its log (-wal) beside it, and each
//   given module's in its folder, opened here and closed again. SQLite removes a database's log as the last process
//   that has it open closes it, so a log still there after means another process has it open: the server (in the
//   seconds before it keeps the record above too), a command (npm run archive, npm run module, check-data) or the NAS run.
//   A log that a reader left behind (a read-only connection that closes last leaves it) goes with that close, and holds
//   nothing.
// - The locks a pass holds in the archive's folder while it works: a file naming its process, by the names the SDK's
//   two locks give it (holdLock's `.lock`, takeLock's `lock`) and the one a connector's pass keeps beside the copies it
//   writes (`.importing`), looked for in backups/, in each given module's folder and in each other place given,
//   LOCK_DEPTH folders down: the NAS run's backups/nas/.lock, a module's passes' in its staging/, an import's beside
//   its copies. A lock whose process has ended holds nothing (its own kind takes it over at its next run), nor one
//   that names no process.
//
// There is no way past a lock held by a living process but to let it finish or stop it. The one case where that is
// wrong is a process number given to another after its holder died; the line names the file and the process, so
// whoever runs it can see what that process is (ps -p) and delete the file by hand.

import { existsSync, readdirSync, readFileSync, type Dirent } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isAlive } from "../alive.ts";
import { CORE_FILE } from "../archive/coreDb.ts";
import { liveOwner, type LiveOwner } from "../connectors/liveLock.ts";
import { stopServerCommand } from "../machine.ts";

/** One look before the work: what it found, in a line, and whether that holds the work up. */
export interface QuietCheck {
  /** Something could write to the archive's folder while the work runs: the work is refused. */
  readonly held: boolean;
  readonly line: string;
}

/** A live_owner heartbeat this old is a record left behind: the server renews it every 20 seconds (connectors/host.ts). */
export const LEFT_BEHIND_MS = 10 * 60_000;
/** The names a lock is kept under: the SDK's holdLock's and takeLock's (server/archive/nasBackup.ts, server/jobs.ts), and a connector's pass's beside its copies. */
export const LOCK_NAMES: readonly string[] = [".lock", "lock", ".importing"];
/** How many folders down from each place a lock is looked for (modules/<id>/staging/<pass>/.lock is two). */
export const LOCK_DEPTH = 3;

/** How to stop the archive's server, as SETUP.md's "Keep it running" keeps it running: launchd's agent on macOS, the systemd user service elsewhere. */
const STOP_SERVER = stopServerCommand();

/**
 * The looks above for any work on the archive's folder `folder` that nothing may write beside: its server, its databases (those at its top, and those at the top of
 * each folder of `modules`, absolute), and the locks in backups/, in each of `modules` and in each of `places`.
 */
export function quietLooks(folder: string, { modules, places = [] }: { modules: readonly string[]; places?: readonly string[] }, now = Date.now()): QuietCheck[] {
  return [...serverAndDatabases(folder, modules, now), ...locks(folder, [join(folder, "backups"), ...modules, ...places])];
}

/** The server's record, and every database another process has open. */
function serverAndDatabases(folder: string, modules: readonly string[], now: number): QuietCheck[] {
  const core = join(folder, CORE_FILE);
  const name = (file: string) => relative(folder, file);
  const open: string[] = [];
  let server: QuietCheck = { held: false, line: `The archive's server: none has run on this folder (it has no ${CORE_FILE}).` };
  if (existsSync(core)) {
    const { problem, read } = probe(core, name(core), (db) => liveOwner(db));
    server = serverCheck(read, now);
    if (problem) open.push(problem);
  }
  for (const file of [folder, ...modules].flatMap(withLogs).filter((file) => file !== core)) {
    const { problem } = probe(file, name(file), () => null);
    if (problem) open.push(problem);
  }
  const databases = open.length === 0
    ? [{ held: false, line: "The archive's databases: no other process has one open." }]
    : open.map((problem) => ({ held: true, line: `The archive's databases: ${problem}` }));
  return [server, ...databases];
}

/** What the server's record says. */
function serverCheck(owner: LiveOwner | null | undefined, now: number): QuietCheck {
  if (!owner) return { held: false, line: `The archive's server: not running on this folder (${CORE_FILE} names no process running its live connectors).` };
  if (owner.pid === process.pid) return { held: false, line: `The archive's server: this process, as ${CORE_FILE} names it (process ${owner.pid}): it holds nothing against itself.` };
  const heard = `heard from ${ago(now - owner.beat)} ago`;
  if (!isAlive(owner.pid)) return { held: false, line: `The archive's server: not running on this folder (${CORE_FILE} names process ${owner.pid}, which has ended without letting it go: it holds nothing).` };
  if (now - owner.beat >= LEFT_BEHIND_MS) {
    return { held: false, line: `The archive's server: not running on this folder (${CORE_FILE} names process ${owner.pid}, ${heard}: a record left behind, which holds nothing).` };
  }
  return { held: true, line: `The archive's server: running on this folder, as process ${owner.pid} (${heard}), and its live connectors write here. Stop it first (as a service: ${STOP_SERVER}), then run this again.` };
}

/**
 * Opens the database at `file` (`name` in a line) for writing and closes it again, `read` reading from it meanwhile:
 * a problem when its log stayed after (another process has it open), or when it could not be opened. Opened read-only,
 * the close would leave a log of its own.
 */
function probe<T>(file: string, name: string, read: (db: DatabaseSync) => T): { problem: string | null; read: T | undefined } {
  let found: T | undefined;
  try {
    const db = new DatabaseSync(file, { timeout: 2_000 });
    try {
      // A connection that reads nothing never takes up the database, and its close would leave a log as it found it.
      db.prepare("PRAGMA schema_version").get();
      found = read(db);
    } catch {
      // No meta table (a database that is not the core's yet): nothing to read.
    } finally {
      db.close();
    }
  } catch (error) {
    return { problem: `${name} could not be opened here to tell whether another process has it open (${(error as Error).message}). Stop whatever has it, then run this again.`, read: found };
  }
  if (!existsSync(`${file}-wal`)) return { problem: null, read: found };
  return {
    problem: `another process has ${name} open (its log, ${name}-wal, stayed after this command opened and closed it): the server, a command (npm run archive, npm run module, check-data) or the NAS run. Stop it, then run this again.`,
    read: found,
  };
}

/** The databases at the top of `dir` with a log beside them. */
function withLogs(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => name.endsWith("-wal") && names.includes(name.slice(0, -"-wal".length))).map((name) => join(dir, name.slice(0, -"-wal".length))).sort();
}

/** Every lock in `places` (each LOCK_DEPTH folders down, links not followed), a line each, or one line saying none is held. */
function locks(folder: string, places: readonly string[]): QuietCheck[] {
  const files = [...new Set(places.flatMap((place) => lockFiles(place, LOCK_DEPTH)))].sort();
  const name = (path: string) => relative(folder, path);
  const checks = files.map((file): QuietCheck => {
    let text = "";
    try {
      text = readFileSync(file, "utf8").trim();
    } catch {
      // Let go between finding and reading it.
    }
    const pid = /^\d+$/.test(text) ? Number(text) : 0;
    if (pid <= 0) return { held: false, line: `Locks: ${name(file)} names no process: it holds nothing.` };
    if (!isAlive(pid)) return { held: false, line: `Locks: ${name(file)} names process ${pid}, which has ended: it holds nothing (the next run of its kind takes it over).` };
    return {
      held: true,
      line: `Locks: ${name(file)} is held by process ${pid}, which is running (a NAS run, a module's pass or an import holds its lock while it works). Let it finish or stop it, then run this again; should process ${pid} be something else (ps -p ${pid} says what it is), delete ${name(file)} and run this again.`,
    };
  });
  if (checks.some((check) => check.held)) return checks;
  const looked = [...new Set(places)].filter((place) => existsSync(place)).map((place) => `${name(place)}/`);
  return [...checks, { held: false, line: `Locks: none held (no file named ${listed(LOCK_NAMES, "or")} in ${looked.length > 0 ? listed(looked, "or") : "the archive's folder"} names a running process).` }];
}

/** The lock files in `dir`, and in its folders `depth` deep. */
function lockFiles(dir: string, depth: number): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isFile() && LOCK_NAMES.includes(entry.name)) return [path];
    return entry.isDirectory() && depth > 0 ? lockFiles(path, depth - 1) : [];
  });
}

/** A time span in a few words: "8 seconds", "12 minutes", "3 hours", "2 days". */
function ago(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const [count, unit] = seconds < 120 ? [seconds, "second"] : seconds < 7_200 ? [Math.round(seconds / 60), "minute"] : seconds < 172_800 ? [Math.round(seconds / 3_600), "hour"] : [Math.round(seconds / 86_400), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** Names in a sentence: "a", "a or b", "a, b or c" (with `word` "or"). */
function listed(names: readonly string[], word: string): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ${word} ${names.at(-1)}`;
}
