// The archive's nightly backup on the NAS (npm run nas-backup; docs/data.md's "The NAS copy"), made at 06:00 by the
// launchd agent local.life-archive-nas-backup. Files only: no message is read.
//
// It is a restic repository, encrypted on this Mac before anything leaves it: REPOSITORY_PATH in the NAS user's home,
// reached over sftp. Its password is in this Mac's login Keychain (KEYCHAIN_SERVICE) and nowhere else on it; restic
// reads it with RESTIC_PASSWORD_COMMAND, so it is never in a file, an argument or the log. Without it the backup can
// never be read.
//
// Each night is one snapshot whose root is the archive's folder as it was then: core.sqlite and calendar.sqlite
// (checked copies) at the top, platform-exports/ and the rest beside it, less archiveExcludes (the core's own, and the
// folders the installed modules keep elsewhere, on or off; nasKept.ts works out what each module keeps); what a link
// at the top points at (the journal's vault, in iCloud Drive: nasLinks.ts), beside its link, with the files the Mac has
// only in its cloud drive left out and counted (nasLinks.ts's ONLINE_ONLY); modules/ as a mirror
// (nasMirror.ts) holding each module's database (the one the core opens, friend map's archive among them, and the ones
// a module keeps itself, as rituals keeps its store: sdk/server.ts's `backup`) as a checked copy at its own path
// (/modules/friend-map/archive.sqlite), so a restore puts every file back where it lives; each folder in OTHER_FOLDERS
// (friend-map's) beside them, its database a checked copy at the top. One snapshot, one retention, for all of it. An
// archive's folder from before friend map was a module (archive.sqlite at its root) is refused until it has moved.
// restic stores each file's chunks once, so a night costs what changed. After each night `restic forget --prune`
// keeps the newest snapshot of each of the last KEEP_DAILY days. Older history is Time Machine's.
//
// An installed module that does not load stops nothing: everything else is backed up as every night, its folder is
// taken whole as plain files (and whole into the never-forgotten snapshot below), no snapshot is forgotten that night,
// and then the run fails, saying what was taken and what could not be known (nasKept.ts says why); verify says so too,
// goes on, and is not whole.
//
// restic reads a file again whose size, mtime, inode or ctime is not what the last snapshot had, and the mirror
// changes every file's ctime each night: making a hard link to a file, and taking it away, both set it. So both runs
// leave ctime out (UNCHANGED_BY), or every file of modules/ (the AI usage module's transcripts and copies, tens of
// gigabytes, among them) would be read whole again twice a night, for nothing new. What that gives up: a file whose
// bytes were changed in place with its size and mtime kept as they were (only a tool that sets mtime back does that)
// keeps last night's bytes in the snapshot until its size or mtime next moves. Nothing in the archive's folder is
// written that way: its files are added, appended to or written anew, each of which sets mtime. A file's mode and
// owner are still taken each night, as restic reads them afresh whether it reads the bytes or not.
//
// The same night makes a second snapshot, tagged TRANSCRIPTS_TAG, of the folders kept for ever alone (nasKept.ts's foreverFolders):
// the folders each installed module keeps for ever (sdk/server.ts's `backup.forever`: the AI usage module's LLM
// transcripts, taken just before by its nightly work, and its copies of the agents' conversations, and friend map's
// media warehouse), each at its path from the archive's folder. It is never forgotten: the forget
// above is restricted to SNAPSHOT_TAG, so every night's state of them stays on the NAS for good, whatever later happens
// to the Mac's copy. Its files are the archive snapshot's too (nothing leaves them out of it), so restic stores their
// chunks once, the second snapshot costs only its own small trees, and a restore of a night's snapshot is still the
// whole folder. A third snapshot, of platform-exports/ alone and never forgotten either, is nasExports.ts's.
//
// A database is never sent as the live file: checkedCopy (backups.ts) makes a consistent copy with VACUUM INTO in
// data/backups/nas/ and checks it, and restic runs from that folder with the archive's entries named relative to it
// (../../platform-exports), since restic drops a relative path's leading ../ and so puts each at the snapshot's root
// beside the copies; the copies are deleted after. Another folder's database copy cannot go inside that folder in the
// snapshot: restic renames a second target landing on a name already taken (/Projects-1/rituals/data/ritual.sqlite3), so it
// goes at the top under its own name. The outcome of each run is kept in data/backups/nas-backup.json, which
// `npm run archive -- storage` reads.
//
// Written in Effect (docs/effect.md): a run, its check and the repository's making are Effects, which nas-backup.ts
// runs. The staging folder's lock is held in the run's scope, each ssh, security and restic run is a child process
// held in a scope (../childProcess.ts), and the hosts are tried in turn, a failure caught to try the next.
// Interrupting a run (a signal to nas-backup.ts) stops the restic it waits on, deletes the database copy and lets the
// lock go.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, link, lstat, mkdir, open, readdir, readFile, readlink, realpath, rename, rm, statfs, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, matchesGlob, relative } from "node:path";
import { Data, Effect, type Scope } from "effect";
import { run, RunFailed } from "../childProcess.ts";
import { checkedCopy, integrityCheck, moduleDatabases } from "./backups.ts";
import { EXPORTS_FOLDER } from "./mediaPaths.ts";
import { EXPORTS_TAG, readLeftExports, snapshotExports } from "./nasExports.ts";
import { mirrorFolder } from "./nasMirror.ts";
import { archiveExcludes, type DatabaseCopy, LIVE_FILES, modulesKept, sayAll, stagedLock, unloadableFailure, unloadableLine, type UnloadableModule } from "./nasKept.ts";
import { followedLinks, leftOutFailure, notTaken, ONLINE_ONLY, onlineOnly, type PlacedLink, reachable } from "./nasLinks.ts";
import { launchdPlist, takeLock } from "../jobs.ts";
import { CALENDAR_FILE } from "../calendar/db.ts";
import { CORE_FILE, PRE_MODULE_MOVE } from "./coreDb.ts";
import { MODULES_FOLDER } from "../modules/store.ts";
import { jobPath } from "../dataHome.ts";
import { expandHome } from "../connectors/lines.ts";
import { settings } from "../settings.ts";
import { isAlive } from "../alive.ts";

/** The restic repository, in the NAS user's home: the settings' nasBackup.repository; none, there is no NAS backup. */
export const REPOSITORY_PATH = settings().nasBackup.repository;
/** The ssh hosts (~/.ssh/config) tried in order: the settings' nasBackup.hosts. */
export const NAS_HOSTS = settings().nasBackup.hosts;
export const KEEP_DAILY = 7;
/** How much of the repository's data `verify` reads back and decrypts (restic check --read-data-subset). */
export const CHECK_SUBSET = "5%";
/** The launchd agent that runs it each night (npm run nas-backup -- install). */
export const LAUNCHD_LABEL = "local.life-archive-nas-backup";
/** The restic it was written and tested with; each run logs the one it used. */
export const RESTIC_VERSION = "0.19.1";
/** How both runs tell a file unchanged since the last snapshot: by its size, mtime and inode, its ctime left out, which the mirror changes each night (the top of this file says why). */
export const UNCHANGED_BY = ["--ignore-ctime"];
/** The tag on every snapshot of the archive's folder: restic finds a night's parent and applies the retention within it. */
export const SNAPSHOT_TAG = "life-archive";
/**
 * The tag on every snapshot of the modules' folders kept for ever: never forgotten. Its name is from when those were
 * the LLM transcripts alone, the core's, and stays, as every such snapshot on the NAS carries it.
 */
export const TRANSCRIPTS_TAG = "llm-transcripts";

/** The repository's password in the login Keychain: a generic password, this service and account. */
export const KEYCHAIN_SERVICE = "life-archive-backup";
export const KEYCHAIN_ACCOUNT = "life-archive";

export interface Folder {
  folder: string;
  /** Left out, relative to the folder; restic's patterns (* and ** work). */
  exclude: string[];
  /**
   * A SQLite database in it, relative to it, sent as a checked copy at the snapshot's top under its own name (which
   * no other may take), never as the live file: the file and its -journal, -wal and -shm are left out of the folder.
   */
  database?: string;
}

/**
 * Folders backed up beside the archive's: the settings' nasBackup.folders, { "folder": "~/Notes", "exclude": [] }. Each
 * appears in a snapshot under its path from the folder it shares with the archive's (~/Notes as /Notes).
 */
export const OTHER_FOLDERS: Folder[] = settings().nasBackup.folders.map(({ folder, exclude, database }) => ({ folder: expandHome(folder), exclude: [...exclude], ...(database ? { database } : {}) }));

/** Where the database copy is made, and restic runs from: a folder the backups' prune never looks into, and the snapshot leaves out. */
export const STAGING = join("backups", "nas");
/** The outcome of the last runs, in the archive's folder. */
export const STATUS_FILE = join("backups", "nas-backup.json");

/** What stops a NAS backup, in plain words: no archive, no password, no repository, another run, too little room. */
export class NasBackupError extends Data.TaggedError("NasBackupError")<{ readonly message: string }> {}

/** Where the repository is, as restic is told it. */
export interface Repository {
  /** How the user is told where it went, e.g. "nas". */
  readonly name: string;
  /** restic's -r, e.g. sftp:nas:life-archive-backup/restic. */
  readonly url: string;
  /** restic's -o options. */
  readonly options: string[];
  /** Bytes free where it is. */
  freeBytes(): Effect.Effect<number, RunFailed | NasBackupError>;
}

const SSH_OPTIONS = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30"];

/** The repository on the NAS, over sftp as an ssh host of ~/.ssh/config. */
export class NasRepository implements Repository {
  readonly name: string;
  readonly url: string;
  readonly options: string[];
  constructor(host: string) {
    this.name = host;
    this.url = `sftp:${host}:${REPOSITORY_PATH}`;
    this.options = ["-o", `sftp.command=ssh ${SSH_OPTIONS.join(" ")} ${host} -s sftp`];
  }

  freeBytes(): Effect.Effect<number, RunFailed | NasBackupError> {
    return run("ssh", [...SSH_OPTIONS, this.name, "df -P -k ."]).pipe(
      Effect.flatMap(({ stdout }) => {
        // POSIX df: the fourth column of the last line is the 1024-byte blocks available.
        const blocks = Number(stdout.trim().split("\n").at(-1)?.split(/\s+/)[3]);
        return Number.isFinite(blocks) ? Effect.succeed(blocks * 1024) : Effect.fail(new NasBackupError({ message: `could not read the NAS's free space from df: ${stdout.trim()}` }));
      }),
    );
  }
}

/** A repository in a folder on this Mac (for the tests). */
export class FolderRepository implements Repository {
  readonly options: string[] = [];
  readonly name: string;
  readonly url: string;
  constructor(folder: string) {
    this.name = this.url = folder;
  }

  freeBytes(): Effect.Effect<number, NasBackupError> {
    return files(async () => {
      const stats = await statfs(dirname(this.url));
      return stats.bavail * stats.bsize;
    });
  }
}

/** The first of the hosts that answers over ssh, as the repository there: each tried in turn, the next only if it does not. */
export const reachNas = (hosts: readonly string[] = NAS_HOSTS): Effect.Effect<NasRepository, NasBackupError> =>
  Effect.suspend(() => {
    if (!REPOSITORY_PATH) return Effect.fail(new NasBackupError({ message: "there is no NAS backup: settings.json names no nasBackup.repository" }));
    const failures: string[] = [];
    const reach = (host: string) =>
      run("ssh", [...SSH_OPTIONS, "-o", "ConnectTimeout=10", host, "true"]).pipe(
        Effect.as(new NasRepository(host)),
        Effect.tapError((error) => Effect.sync(() => failures.push(`${host}: ${error.message}`))),
      );
    const none = Effect.suspend(() => Effect.fail(new NasBackupError({ message: `the NAS did not answer over ssh (${failures.join("; ")})` })));
    return hosts.reduceRight<Effect.Effect<NasRepository, NasBackupError>>((rest, host) => reach(host).pipe(Effect.catch(() => rest)), none);
  });

/** restic on the NAS, reached by the settings' hosts, the password from the login Keychain. */
export const openNasRestic: Effect.Effect<Restic, Error> = Effect.gen(function* () {
  const bin = yield* Effect.try({ try: () => findRestic(), catch: (error) => error as Error });
  return new Restic(bin, yield* reachNas(), new KeychainPasswordStore());
});

/** Where the repository's password is kept, and the command restic reads it with. */
export interface PasswordStore {
  /** RESTIC_PASSWORD_COMMAND: prints the password. */
  readonly command: string;
  has(): Effect.Effect<boolean, RunFailed>;
  store(password: string): Effect.Effect<void, RunFailed | NasBackupError>;
}

/** The password as a generic password in a keychain: the login keychain, or a keychain file (for the tests). */
export class KeychainPasswordStore implements PasswordStore {
  readonly command: string;
  private readonly keychain: string[];
  constructor(keychainFile?: string) {
    this.keychain = keychainFile ? [keychainFile] : [];
    this.command = ["/usr/bin/security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w", ...this.keychain].join(" ");
  }

  has(): Effect.Effect<boolean, RunFailed> {
    // Without -w it prints the item's attributes, never the password; 44 is security's "not found".
    return run("/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, ...this.keychain]).pipe(
      Effect.as(true),
      Effect.catchIf((error) => error.code === 44, () => Effect.succeed(false)),
    );
  }

  store(password: string): Effect.Effect<void, RunFailed | NasBackupError> {
    return Effect.gen({ self: this }, function* () {
      if (!/^[\w-]+$/.test(password)) return yield* new NasBackupError({ message: "the password must be letters, digits, _ and -" });
      // Given on security's standard input (its -i), so it is never a process's argument.
      yield* run("/usr/bin/security", ["-i"], { input: `add-generic-password -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w ${password} ${this.keychain.join(" ")}\n` });
      if (!(yield* this.has())) return yield* new NasBackupError({ message: "the Keychain did not keep the password" });
    });
  }
}

/** A new password: 32 random bytes, as 43 letters, digits, _ and -. */
export function newPassword(): string {
  return randomBytes(32).toString("base64url");
}

/** The restic program: on the PATH, else where Homebrew puts it. */
export function findRestic(path = process.env.PATH ?? ""): string {
  const dirs = [...path.split(":").filter(Boolean), "/opt/homebrew/bin", "/usr/local/bin"];
  const found = dirs.map((dir) => join(dir, "restic")).find((file) => existsSync(file));
  if (!found) throw new Error(`restic is not installed, and the NAS backup needs it: ${process.platform === "darwin" ? "brew install restic" : "install it with this system's package manager"}`);
  return found;
}

/** restic's commands that only read the repository. */
const READS = new Set(["cat", "check", "diff", "dump", "find", "list", "ls", "restore", "snapshots", "stats"]);

/** The arguments and environment of a restic run of `args` on `restic`'s repository: only it and its password, none named by the environment. */
export function resticInvocation(restic: Restic, args: string[]): { args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...process.env, RESTIC_PASSWORD_COMMAND: restic.passwords.command };
  for (const name of ["RESTIC_PASSWORD", "RESTIC_PASSWORD_FILE", "RESTIC_REPOSITORY", "RESTIC_REPOSITORY_FILE"]) delete env[name];
  // A test's --no-lock goes only to a command that only reads: restic refuses it for one that writes.
  const flags = READS.has(args[0] ?? "") ? restic.flags : restic.flags.filter((flag) => flag !== "--no-lock");
  return { args: ["-r", restic.repository.url, ...restic.repository.options, ...flags, ...args], env };
}

/** Runs restic on one repository, the password read by its command. */
export class Restic {
  readonly bin: string;
  readonly repository: Repository;
  readonly passwords: PasswordStore;
  /**
   * Global flags, the tests' alone: --no-cache, and --no-lock, which goes only to the commands that only read. The
   * archive's own takes restic's lock for every command, so no prune removes what a read reads; restic waits 200 ms
   * inside every lock it takes, which no test clock reaches, so a test's, on a repository of its own that no other run
   * touches, reads without one.
   */
  readonly flags: string[];
  constructor(bin: string, repository: Repository, passwords: PasswordStore, flags: string[] = []) {
    this.bin = bin;
    this.repository = repository;
    this.passwords = passwords;
    this.flags = flags;
  }

  /** restic's output; a run interrupted is stopped (SIGTERM, then SIGKILL after 5 s), as restic expects. */
  run(args: string[], options: { cwd?: string } = {}): Effect.Effect<string, RunFailed> {
    const invocation = resticInvocation(this, args);
    return run(this.bin, invocation.args, { cwd: options.cwd, env: invocation.env }).pipe(Effect.map(({ stdout }) => stdout));
  }

  version(): Effect.Effect<string, RunFailed> {
    return run(this.bin, ["version"]).pipe(Effect.map(({ stdout }) => stdout.trim().split(" ")[1] ?? "?"));
  }

  /** Whether the repository is there; it fails when it is but the password does not open it. */
  exists(): Effect.Effect<boolean, RunFailed> {
    return this.run(["cat", "config"]).pipe(
      Effect.as(true),
      // restic's "the repository does not exist".
      Effect.catchIf((error) => error.code === 10, () => Effect.succeed(false)),
    );
  }

  /** The snapshots with a tag (the archive's folder's unless named), oldest first. */
  snapshots(tag = SNAPSHOT_TAG): Effect.Effect<Snapshot[], RunFailed> {
    return this.run(["snapshots", "--json", "--tag", tag]).pipe(
      Effect.map((out) => ((JSON.parse(out) as Snapshot[] | null) ?? []).sort((a, b) => a.time.localeCompare(b.time))),
    );
  }

  /** Removes the locks of runs that are gone (restic's unlock leaves a live run's alone). */
  unlockStale(): Effect.Effect<void, RunFailed> {
    return Effect.asVoid(this.run(["unlock", "-q"]));
  }
}

export interface Snapshot {
  id: string;
  short_id: string;
  /** When it was made, with this Mac's offset. */
  time: string;
}

/**
 * Puts a new password in the store unless it holds one already, then makes the repository with it; a repository
 * already there is only opened, to show the password is its.
 */
export const initRepository = Effect.fnUntraced(function* ({ restic, log = () => {} }: { restic: Restic; log?: (line: string) => void }): Effect.fn.Return<
  { newPassword: boolean; created: boolean },
  RunFailed | NasBackupError
> {
  const fresh = !(yield* restic.passwords.has());
  if (fresh) {
    yield* restic.passwords.store(newPassword());
    log(`made a new password and put it in the Keychain (service ${KEYCHAIN_SERVICE}, account ${KEYCHAIN_ACCOUNT}); keep a copy of it in your password manager`);
  } else log(`the Keychain already holds the password (service ${KEYCHAIN_SERVICE}); using it`);
  if (yield* restic.exists()) {
    log(`${restic.repository.url} is already a repository, and the password opens it`);
    return { newPassword: fresh, created: false };
  }
  yield* restic.run(["init", "-q"]);
  log(`made the encrypted repository ${restic.repository.url}`);
  return { newPassword: fresh, created: true };
});

export interface NasStatus {
  /** The last run that finished, ISO time. */
  lastSuccessAt?: string;
  lastSuccessHost?: string;
  /** The snapshots there after it, as their times, oldest first. */
  snapshots?: string[];
  /** The snapshots of the folders kept for ever there after it, all ever made: how many, and the first's and the newest's times. */
  transcripts?: { count: number; first: string; last: string };
  /** The same of the snapshots of platform-exports/, kept for good. */
  exports?: { count: number; first: string; last: string };
  /** The NAS's free bytes, as the last run found them. */
  freeBytes?: number;
  /** The restic it used. */
  resticVersion?: string;
  /** The last run that failed, and why; cleared by the next that finishes. */
  lastFailureAt?: string;
  lastFailure?: string;
}

export async function readNasStatus(dataDir: string): Promise<NasStatus | null> {
  try {
    return JSON.parse(await readFile(join(dataDir, STATUS_FILE), "utf8")) as NasStatus;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeNasStatus(dataDir: string, status: NasStatus): Promise<void> {
  const file = join(dataDir, STATUS_FILE);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.partial`, `${JSON.stringify(status, null, 2)}\n`);
  await rename(`${file}.partial`, file);
}

/** Records a failed run in the status file, keeping the last success. */
export async function recordNasFailure(dataDir: string, error: Error, now = Date.now()): Promise<void> {
  const status = (await readNasStatus(dataDir).catch(() => null)) ?? {};
  await writeNasStatus(dataDir, { ...status, lastFailureAt: new Date(now).toISOString(), lastFailure: error.message });
}

/** The storage report's line on the NAS backup: when the last was made, and a failure since; two days without one is said. */
export function nasLine(status: NasStatus | null, now: number): string {
  if (!status?.lastSuccessAt) return `NAS backup: none made yet${status?.lastFailure ? `; the last try failed ${status.lastFailureAt}: ${status.lastFailure}` : ""} (npm run nas-backup)`;
  const at = Date.parse(status.lastSuccessAt);
  const hours = (now - at) / 3_600_000;
  const age = hours < 1 ? "under an hour ago" : hours < 48 ? `${Math.round(hours)} hours ago` : `${Math.round(hours / 24)} days ago, overdue`;
  const failed = status.lastFailureAt && Date.parse(status.lastFailureAt) > at ? `; failed since, ${status.lastFailureAt}: ${status.lastFailure}` : "";
  const count = status.snapshots?.length ?? 0;
  const day = (time?: string) => time?.slice(0, 10) ?? "?";
  const kept = status.transcripts;
  const transcripts = kept ? `${kept.count} of the folders kept for ever, never forgotten (${day(kept.first)} to ${day(kept.last)})` : "none yet of the folders kept for ever";
  return `NAS backup: last made ${status.lastSuccessAt} (${age}) on ${status.lastSuccessHost}, ${count} ${count === 1 ? "snapshot" : "snapshots"} there (${day(status.snapshots?.[0])} to ${day(status.snapshots?.at(-1))}) and ${transcripts}, ${status.freeBytes === undefined ? "?" : gigabytes(status.freeBytes)} free${failed}`;
}

/**
 * What restic is given, run from the staging folder: the archive's top-level entries, what each link among them points
 * at (`links`, nasLinks.ts's followedLinks: the journal's vault; `alone` when the link goes alone) and the other
 * folders, each relative to it, and the deeper exclusions as absolute patterns (restic matches a pattern starting with / against a
 * file's absolute path, but never leaves out a target it is given, so a top-level exclusion is applied here); the
 * archive's modules/ as the mirror (`modules`, nasMirror.ts) made from the live folder less `mirror.excludes`; and the
 * databases to send as checked copies: the core's first, then the calendar's, then each module's at its own path in
 * the mirror (modules/<id>/<name>.sqlite, and what a module keeps itself, nasKept.ts's modulesKept), then each other
 * folder's at the snapshot's root by its name; the caller makes the copies and names those outside the mirror as
 * targets. The modules are this checkout's, or those under `modulesRoot`; each that did not load is in `unloadable`, its
 * folder in the mirror whole (its `strays` for the caller to put in by hand, as the core's patterns leave them out).
 */
export async function backupTargets(
  archiveDir: string,
  folders: Folder[],
  modulesRoot?: string,
): Promise<{ targets: string[]; excludes: string[]; databases: DatabaseCopy[]; folders: { folder: string; path: string }[]; links: PlacedLink[]; mirror: { from: string; excludes: string[] } | null; unloadable: UnloadableModule[] }> {
  // restic makes a target absolute from the folder it runs in, symbolic links resolved (/var is /private/var), and
  // matches the exclusions against that: so every path here is resolved too, or an exclusion would leave out nothing.
  const dataDir = await realpath(archiveDir);
  const otherFolders = await Promise.all(
    folders.map(async (f) => ({ ...f, folder: await realpath(f.folder).catch(() => Promise.reject(new Error(`${f.folder}, which the NAS backup takes, is not there`))) })),
  );
  const staging = join(dataDir, STAGING);
  const excluded = await archiveExcludes(settings(), modulesRoot);
  const [topLevel, deeper] = [excluded.filter((p) => !p.includes("/")), excluded.filter((p) => p.includes("/"))];
  const inFolder = await readdir(dataDir);
  const entries = inFolder.filter((entry) => !topLevel.some((pattern) => matchesGlob(entry, pattern))).sort();
  const links = await followedLinks(dataDir, entries);
  // modules/ goes as the mirror in the staging folder, so its databases' copies land in it at their own paths.
  const ownTargets = entries.map((entry) => (entry === MODULES_FOLDER ? MODULES_FOLDER : relative(staging, join(dataDir, entry))));
  const otherTargets = otherFolders.map((f) => relative(staging, f.folder));
  const kept = await modulesKept(dataDir, modulesRoot);
  // A .sqlite a module declares beside the database the core opens (the AI usage module's calls.sqlite) is found by
  // moduleDatabases too, and its second copy would find the first there and fail the run.
  const beside = await moduleDatabases(dataDir);
  const databases = [
    ...(inFolder.includes(CORE_FILE) ? [{ file: join(dataDir, CORE_FILE), name: CORE_FILE }] : []),
    ...(inFolder.includes(CALENDAR_FILE) ? [{ file: join(dataDir, CALENDAR_FILE), name: CALENDAR_FILE }] : []),
    ...beside.map(({ file }) => ({ file, name: relative(dataDir, file) })),
    ...kept.databases.filter(({ file }) => !beside.some((found) => found.file === file)),
    ...otherFolders.flatMap((f) => (f.database ? [{ file: join(f.folder, f.database), name: basename(f.database) }] : [])),
  ];
  // restic puts a target at its relative path less the leading ../. Two that climb as far share what they land in (the
  // other folders' ../../../Projects/a and ../../../Projects/b, both in /Projects); one landing on a name that a target
  // of another climb took is renamed (archive.sqlite-1), which a restore would not put back: so that is refused, as is
  // one target twice; what a link points at is then not taken, the link alone (nasLinks.ts). A module's database lands inside the mirror, so only those outside it are targets of their own.
  const climbs = new Map<string, number>();
  const seen = new Set<string>();
  const lands = (target: string) => snapshotPath(target).split("/")[1];
  const placed = (target: string): boolean => {
    const name = lands(target);
    const climb = target.split("/").filter((part) => part === "..").length;
    if (seen.has(target) || (climbs.get(name) ?? climb) !== climb) return false;
    seen.add(target);
    climbs.set(name, climb);
    return true;
  };
  for (const target of [...databases.map((d) => d.name).filter((name) => !inMirror(name)), ...ownTargets, ...otherTargets]) {
    if (!placed(target)) throw new Error(`${target} would be /${lands(target)} in the snapshot, which something else already is`);
  }
  const followed = new Set<string>();
  const placedLinks = links.map((link): PlacedLink => {
    if (link.folder === null) return { ...link, target: null, path: null, alone: "inside" };
    const target = relative(staging, link.folder);
    const path = snapshotPath(target);
    if (otherTargets.includes(target)) return { ...link, target: null, path, alone: "taken" };
    if (!followed.has(target) && !placed(target)) return { ...link, target: null, path, alone: "clash" };
    followed.add(target);
    return { ...link, target, path, alone: null };
  });
  const targets = [...ownTargets, ...followed, ...otherTargets];
  const isModules = (pattern: string) => pattern.startsWith(`${MODULES_FOLDER}/`);
  const excludes = [
    ...deeper.filter((pattern) => !isModules(pattern)).map((pattern) => join(dataDir, pattern)),
    ...otherFolders.flatMap((f) => [...f.exclude, ...(f.database ? [`${f.database}*`] : [])].map((pattern) => join(f.folder, pattern))),
  ];
  const mirror = inFolder.includes(MODULES_FOLDER)
    ? { from: join(dataDir, MODULES_FOLDER), excludes: [...deeper.filter(isModules).map((pattern) => join(dataDir, pattern)), ...kept.excludes] }
    : null;
  return {
    targets,
    excludes,
    databases,
    folders: otherFolders.map((f) => ({ folder: f.folder, path: snapshotPath(relative(staging, f.folder)) })),
    links: placedLinks,
    mirror,
    unloadable: kept.unloadable,
  };
}

/** Whether a database's copy goes in the mirror of modules/ (by its name, its path in the snapshot). */
const inMirror = (name: string): boolean => name.startsWith(`${MODULES_FOLDER}/`);

/** Where restic puts a target named relative to the folder it runs in: at that path less its leading ../, from the snapshot's root. */
function snapshotPath(target: string): string {
  return `/${target.split("/").filter((part) => part !== "..").join("/")}`;
}

export interface NasBackupOptions {
  dataDir: string;
  restic: Restic;
  /** Says what it does, a line at a time. */
  log?: (line: string) => void;
  now?: number;
  /** Look only: what the snapshot would send and which snapshots would go. */
  dryRun?: boolean;
  /** Backed up beside the archive's folder: OTHER_FOLDERS, named by the caller so a test never takes the real ones. */
  otherFolders: Folder[];
  /** The checkout whose modules say what of their folders it takes (this one's unless given: a test's made-up modules). */
  modulesRoot?: string;
}

export interface NasBackupResult {
  freeBytes: number;
  /** The snapshot made; none in a dry run. */
  snapshot?: string;
  /** Its database copies' size, together; none in a dry run. */
  databaseBytes?: number;
  /** Files new or changed since the last snapshot (or, in a dry run, that would be). */
  changed: number;
  /** Bytes the snapshot added to the repository, after deduplication and compression (or would). */
  added: number;
  /** The snapshots forget removed (or would), by short id. */
  forgotten: string[];
  /** The snapshots there after it, as their times, oldest first. */
  snapshots: string[];
  /** The snapshot of the folders kept for ever; null when the archive's folder holds none of them (foreverFolders). */
  transcripts: TranscriptsSnapshot | null;
}

export interface TranscriptsSnapshot {
  /** The snapshot made; none in a dry run. */
  snapshot?: string;
  changed: number;
  added: number;
  /** The snapshots of the folders kept for ever there after it (or now, in a dry run), oldest first: every one ever made. */
  kept: Snapshot[];
}

/**
 * Why the archive's folder `dataDir` cannot be backed up as it is, or null: it has no core.sqlite (a checkout with no
 * archive), or its archive.sqlite is at its root, from before friend map was a module, which the snapshot's layout
 * would leave out (ARCHIVE_EXCLUDES) and this code does not move (coreDb.ts's PRE_MODULE_MOVE).
 */
export function archiveUnready(dataDir: string): string | null {
  if (existsSync(join(dataDir, "archive.sqlite"))) {
    return `the archive in ${dataDir} is from before friend map was a module (archive.sqlite at its root), and ${PRE_MODULE_MOVE}`;
  }
  return existsSync(join(dataDir, CORE_FILE)) ? null : `there is no ${CORE_FILE} in ${dataDir}`;
}

/** One night's snapshot, the snapshot of the folders kept for ever, then the retention (see the top of this file). */
export const runNasBackup = ({ dataDir, restic, log = () => {}, now = Date.now(), dryRun = false, otherFolders, modulesRoot }: NasBackupOptions): Effect.Effect<NasBackupResult, NasBackupError | RunFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const unready = archiveUnready(dataDir);
      if (unready) return yield* new NasBackupError({ message: unready });
      const staging = join(dataDir, STAGING);
      yield* holdLock(staging);
      const version = yield* restic.version();
      log(`restic ${version}`);
      const freeBytes = yield* restic.repository.freeBytes();
      log(`${restic.repository.name}: ${gigabytes(freeBytes)} free`);
      if (!(yield* restic.passwords.has())) return yield* new NasBackupError({ message: `the Keychain holds no password for the backup (service ${KEYCHAIN_SERVICE}): npm run nas-backup -- init` });
      // The first to open the repository, so the one that says there is none; a dry run only opens it.
      yield* (dryRun ? Effect.asVoid(restic.run(["cat", "config"])) : restic.unlockStale()).pipe(
        Effect.catchIf((error) => error.code === 10, () => Effect.fail(new NasBackupError({ message: `there is no repository at ${restic.repository.url}: npm run nas-backup -- init` }))),
      );

      const { targets, excludes, databases, folders, links, mirror, unloadable } = yield* files(() => backupTargets(dataDir, otherFolders, modulesRoot));
      const forever = yield* files(async () => (await modulesKept(dataDir, modulesRoot)).forever);
      for (const module of unloadable) log(unloadableLine(module, dryRun));
      const take = dryRun ? "would take" : "taking";
      // What a link points at that does not answer, or cannot be placed, is left out tonight, and fails the run at its end (nasLinks.ts).
      const leftOut: PlacedLink[] = [];
      const followed: string[] = [];
      for (const link of links) {
        const { entry, to, folder, path, alone } = link;
        if (alone === "inside" || folder === null) log(`${take} ${entry}, a link to ${to}, as the link alone (what it points at is in the archive's folder or holds it)`);
        else if (alone === "taken") log(`${take} ${entry}, a link to ${to}, as the link alone (what it points at is taken as ${path})`);
        else if (alone === "clash" || !(yield* reachable(folder))) {
          leftOut.push(link);
          log(`${notTaken(link)}: ${take} ${entry} as the link alone tonight; the run ${dryRun ? "would fail" : "fails"} at its end`);
        } else {
          followed.push(folder);
          log(`${take} ${entry}, a link, and what it points at, ${folder}, as ${path}`);
        }
      }
      const sent = targets.filter((target) => !leftOut.some((link) => link.target === target));
      for (const { folder, path } of folders) log(`${take} ${folder} as ${path}`);
      // The files the Mac has only in its cloud drive, which restic leaves out (ONLINE_ONLY), said for each folder taken from elsewhere.
      for (const folder of [...new Set(followed), ...folders.map((f) => f.folder)]) {
        const count = yield* onlineOnly(folder);
        if (count === null && ONLINE_ONLY.length > 0) log(`${folder}: could not count the files there that are only in the cloud drive, which the snapshot leaves out`);
        else if (count) log(`${folder}: ${dryRun ? "would leave" : "leaving"} out ${count} ${count === 1 ? "file or folder" : "files and folders"} the Mac has only in its cloud drive, not downloaded`);
      }
      const copies = databases.map((database) => join(staging, database.name));
      const mirrored = join(staging, MODULES_FOLDER);
      const removeCopies = () => Promise.all([...copies.map((copy) => rm(copy, { force: true })), rm(mirrored, { recursive: true, force: true })]);
      // Deleted however the run ends: sent, failed or stopped.
      yield* Effect.addFinalizer(() => Effect.promise(removeCopies));
      yield* files(removeCopies);
      if (mirror) {
        const linked = yield* files(() => mirrorFolder(mirror.from, mirrored, mirror.excludes));
        log(`mirrored ${mirror.from} as /${MODULES_FOLDER} (${linked} ${linked === 1 ? "file" : "files"} linked)`);
        // What of a folder taken whole the core's patterns left out of the mirror, put in by hand.
        for (const stray of unloadable.flatMap((module) => module.strays)) yield* files(() => linkInto(join(dataDir, stray), join(staging, stray)));
      }
      // The archive's by its name, another by its file and where its copy lands.
      const said = databases.map(({ file, name }, i) => (i === 0 ? name : `${file} as /${name}`));
      let databaseBytes: number | undefined;
      if (dryRun) for (const database of said) log(`would add a checked copy of ${database}`);
      else {
        databaseBytes = 0;
        for (const [i, { file }] of databases.entries()) {
          const bytes = yield* files(() => checkedCopy(file, copies[i]));
          databaseBytes += bytes;
          log(`made a checked copy of ${said[i]} (${gigabytes(bytes)}, integrity ok)`);
        }
        if (databaseBytes > freeBytes) return yield* new NasBackupError({ message: `the NAS has ${gigabytes(freeBytes)} free, too little for the databases (${gigabytes(databaseBytes)})` });
      }
      const args = ["backup", "--json", "-q", ...UNCHANGED_BY, ...ONLINE_ONLY, "--tag", SNAPSHOT_TAG, "--group-by", "tags", "--time", resticTime(now), ...(dryRun ? ["--dry-run"] : databases.map((d) => d.name).filter((name) => !inMirror(name)))];
      const summary = backupSummary(yield* restic.run([...args, ...excludes.flatMap((pattern) => ["--exclude", pattern]), "--", ...sent], { cwd: staging }));
      yield* files(removeCopies);
      const changed = summary.files_new + summary.files_changed;
      log(`${dryRun ? "would back up" : "backed up"} ${changed} new or changed ${changed === 1 ? "file" : "files"}, ${gigabytes(summary.data_added_packed ?? summary.data_added)} added${dryRun ? "" : `: snapshot ${summary.snapshot_id?.slice(0, 8)}`}`);
      // The databases the core opens for a module that did not load are in the night's snapshot as checked copies, so its
      // whole folder goes into the never-forgotten one less their live files, as the night's snapshot leaves them out.
      const real = yield* files(() => realpath(dataDir));
      const leaveOut = unloadable.flatMap((module) => module.databases.flatMap((database) => LIVE_FILES.map((suffix) => join(real, `${database}${suffix}`))));
      const transcripts = yield* snapshotTranscripts({ dataDir, restic, now, dryRun, log, folders: forever, exclude: [...leaveOut, ...(yield* files(async () => (await modulesKept(real, modulesRoot)).excludes))] });
      // The files staged under platform-exports/ on their way in are kept for good with the exports until their import
      // succeeds and their module clears them: taken while the backup holds each one's lock, which the module holds to
      // clear it (stagedLock), and left out, said, on a night it is held.
      const underExports = excludes.filter((pattern) => pattern.startsWith(`${join(real, EXPORTS_FOLDER)}/`));
      const staged = underExports.filter((pattern) => underExports.includes(stagedLock(pattern)));
      const exported = yield* Effect.scoped(Effect.gen(function* () {
        const busy: string[] = [];
        for (const folder of staged) {
          if (yield* takeLock(stagedLock(folder))) continue;
          busy.push(folder);
          log(`${relative(real, folder)}: its module is clearing it, so tonight's snapshot of the exports leaves it out`);
        }
        return yield* snapshotExports({ dataDir, restic, now, dryRun, log, time: resticTime, exclude: [...staged.map(stagedLock), ...busy] });
      }));

      // Only the archive's folder's snapshots: never one of the folders kept for ever. None at all on a night a module did
      // not load or a link's folder was not taken, as a run that fails forgets none: the last snapshot holding a verified
      // backup of it stays.
      let forgotten: string[] = [];
      let kept: Snapshot[];
      if (unloadable.length > 0 || leftOut.length > 0) {
        const why = [unloadable.length > 0 ? `${unloadable.length === 1 ? "a module" : "modules"} could not be loaded` : null, leftOut.length > 0 ? `what ${sayAll(leftOut.map((link) => link.entry))} ${leftOut.length === 1 ? "links" : "link"} to was not taken` : null];
        log(`${dryRun ? "would forget" : "forgot"} no snapshot, as ${why.filter(Boolean).join(" and ")}`);
        kept = yield* restic.snapshots();
      } else {
        const forget = ["forget", "--json", "--tag", SNAPSHOT_TAG, "--group-by", "tags", "--keep-daily", String(KEEP_DAILY)];
        ({ forgotten, kept } = forgetResult(yield* restic.run(dryRun ? [...forget, "--dry-run"] : forget)));
        if (forgotten.length > 0) log(`${dryRun ? "would forget" : "forgot"} the older ${forgotten.length === 1 ? "snapshot" : "snapshots"} ${forgotten.join(", ")}`);
        // forget --prune, as two steps so forget's --json is the whole of its output.
        if (!dryRun && forgotten.length > 0) {
          yield* restic.run(["prune", "-q"]);
          log("pruned the data only they held");
        }
      }
      const snapshots = kept.map((s) => s.time).sort();
      log(`${snapshots.length} ${snapshots.length === 1 ? "snapshot" : "snapshots"} on ${restic.repository.name}${snapshots.length > 0 ? `, ${snapshots[0].slice(0, 10)} to ${snapshots.at(-1)!.slice(0, 10)}` : ""}`);

      // Then the failure, which the caller records and says as any run's (nas-backup.ts): never a success.
      const night = { dryRun, snapshot: dryRun ? undefined : summary.snapshot_id?.slice(0, 8) };
      const failures = [...(unloadable.length > 0 ? [unloadableFailure(unloadable, night)] : []), ...(leftOut.length > 0 ? [leftOutFailure(leftOut, night)] : [])];
      if (failures.length > 0) return yield* new NasBackupError({ message: failures.join(" ") });
      if (!dryRun) {
        yield* files(async () => {
          const status = (await readNasStatus(dataDir).catch(() => null)) ?? {};
          delete status.lastFailureAt;
          delete status.lastFailure;
          const kept = transcripts?.kept ?? [];
          await writeNasStatus(dataDir, {
            ...status,
            lastSuccessAt: new Date(now).toISOString(),
            lastSuccessHost: restic.repository.name,
            snapshots,
            transcripts: kept.length > 0 ? { count: kept.length, first: kept[0].time, last: kept.at(-1)!.time } : undefined,
            exports: exported && exported.kept.length > 0 ? { count: exported.kept.length, first: exported.kept[0]!.time, last: exported.kept.at(-1)!.time } : undefined,
            freeBytes,
            resticVersion: version,
          });
        });
      }
      return { freeBytes, snapshot: dryRun ? undefined : summary.snapshot_id?.slice(0, 8), databaseBytes, changed, added: summary.data_added_packed ?? summary.data_added, forgotten, snapshots, transcripts };
    }),
  );

/**
 * The night's snapshot of the folders kept for ever (`folders`, foreverFolders' paths) that the archive's folder has,
 * tagged TRANSCRIPTS_TAG, which no forget names. restic runs from the archive's folder
 * with them named relative to it, so each is at its own path from the snapshot's root, as in the archive's. Stamped a
 * second before the archive's, so `latest` without a tag is still the archive's folder. `exclude`, absolute patterns
 * resolved as restic resolves its targets, is what of them it leaves out (the live databases of a module that did not
 * load, whose whole folder is among them); nothing unless given.
 */
export const snapshotTranscripts = ({ dataDir, restic, now, dryRun, log, folders: forever, exclude = [] }: { dataDir: string; restic: Restic; now: number; dryRun: boolean; log: (line: string) => void; folders: readonly string[]; exclude?: readonly string[] }): Effect.Effect<TranscriptsSnapshot | null, RunFailed> =>
  Effect.gen(function* () {
    // One inside another named too (a module's whole folder, and a folder in it) goes in with it, not as a target of its own.
    const there = forever.filter((folder) => existsSync(join(dataDir, folder)));
    const folders = there.filter((folder) => !there.some((outer) => folder.startsWith(`${outer}/`)));
    if (forever.length === 0) {
      log("no module keeps a folder for ever: no snapshot of them");
      return null;
    }
    if (folders.length === 0) {
      log(`the archive's folder has no ${sayAll(forever.map((folder) => `${folder}/`))}: no snapshot of the folders kept for ever`);
      return null;
    }
    const args = ["backup", "--json", "-q", ...UNCHANGED_BY, "--tag", TRANSCRIPTS_TAG, "--group-by", "tags", "--time", resticTime(now - 1000), ...(dryRun ? ["--dry-run"] : [])];
    const summary = backupSummary(yield* restic.run([...args, ...exclude.flatMap((pattern) => ["--exclude", pattern]), "--", ...folders], { cwd: dataDir }));
    const changed = summary.files_new + summary.files_changed;
    const added = summary.data_added_packed ?? summary.data_added;
    const snapshot = dryRun ? undefined : summary.snapshot_id?.slice(0, 8);
    log(`${dryRun ? "would back up" : "backed up"} ${changed} new or changed ${changed === 1 ? "file" : "files"} of the folders kept for ever (${folders.map((f) => `${f}/`).join(", ")}), ${gigabytes(added)} added${snapshot ? `: snapshot ${snapshot}, tagged ${TRANSCRIPTS_TAG}` : ""}`);
    const kept = yield* restic.snapshots(TRANSCRIPTS_TAG);
    log(`${kept.length} ${kept.length === 1 ? "snapshot" : "snapshots"} of the folders kept for ever on ${restic.repository.name}, never forgotten${kept.length > 0 ? `, ${kept[0].time.slice(0, 10)} to ${kept.at(-1)!.time.slice(0, 10)}` : ""}`);
    return { snapshot, changed, added, kept };
  });

/**
 * Puts `from` into the mirror at `to` as mirrorFolder would (nasMirror.ts): a folder as a mirror of its own, a link made
 * again, a file hard-linked (copied from another volume).
 */
async function linkInto(from: string, to: string): Promise<void> {
  const entry = await lstat(from);
  await mkdir(dirname(to), { recursive: true });
  if (entry.isDirectory()) await mirrorFolder(from, to, []);
  else if (entry.isSymbolicLink()) await symlink(await readlink(from), to);
  else if (entry.isFile()) {
    await link(from, to).catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== "EXDEV") throw error;
      await copyFile(from, to);
    });
  }
}

interface BackupSummary {
  files_new: number;
  files_changed: number;
  data_added: number;
  data_added_packed?: number;
  snapshot_id?: string;
}

/** The summary in restic backup's --json output: its last line of that type. */
export function backupSummary(output: string): BackupSummary {
  const line = output.split("\n").findLast((l) => l.includes('"message_type":"summary"'));
  if (!line) throw new Error(`restic backup gave no summary: ${output.slice(-500)}`);
  return JSON.parse(line) as BackupSummary;
}

/** What restic forget --json removed (or would), by short id, and kept. */
export function forgetResult(output: string): { forgotten: string[]; kept: Snapshot[] } {
  const groups = JSON.parse(output.trim() || "[]") as { keep?: Snapshot[] | null; remove?: Snapshot[] | null }[] | null;
  return {
    forgotten: (groups ?? []).flatMap((group) => (group.remove ?? []).map((s) => s.short_id)),
    kept: (groups ?? []).flatMap((group) => group.keep ?? []),
  };
}

/** An instant as restic's --time takes it: this Mac's local wall time, YYYY-MM-DD HH:MM:SS. */
function resticTime(at: number): string {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ");
}

export interface NasVerifyResult {
  /** The newest snapshot, by short id; none when there is none. */
  snapshot: string | null;
  /** Its databases (core.sqlite, calendar.sqlite, each module's by its path, then the other folders'), restored, by name: integrity_check's answer, or "missing". */
  integrity: Record<string, string>;
  /** The other folders it should hold and does not, by their path in it. */
  missing: string[];
  /**
   * The newest of the snapshots of the folders kept for ever, by short id (none when there is none), the folders kept
   * for ever (foreverFolders) the archive's folder has that it does not hold, by their paths in it, and whether one is
   * wanted at all: not when no installed module keeps a folder for ever.
   */
  transcripts: { snapshot: string | null; missing: string[]; wanted: boolean };
  /** The exports that left this Mac (nasExports.ts) whose kept snapshot no longer holds them, by folder: their only lasting copy is gone. */
  exportsLost?: string[];
  /**
   * The installed modules that did not load, when one did not: what of their folders to check cannot be told, so each
   * folder is in the snapshot as plain files at best (nasKept.ts), never verified, and the verify is not whole.
   */
  unloadable?: UnloadableModule[];
}

/**
 * Whether a verify found the newest snapshots whole: there is one of the archive's folder, each database is ok and no
 * folder is missing, and, when a module keeps folders for ever, there is one of them holding each; and every installed
 * module loaded, as a folder taken as plain files is never a verified backup.
 */
export function verifiedWhole(result: NasVerifyResult): boolean {
  return (
    result.snapshot !== null &&
    Object.values(result.integrity).every((answer) => answer === "ok") &&
    result.missing.length === 0 &&
    (!result.transcripts.wanted || result.transcripts.snapshot !== null) &&
    result.transcripts.missing.length === 0 &&
    (result.exportsLost ?? []).length === 0 &&
    (result.unloadable ?? []).length === 0
  );
}

/**
 * restic check, reading back and decrypting CHECK_SUBSET of the data (it fails on any error), then the newest
 * snapshot's databases (core.sqlite, calendar.sqlite, each module's at its path, the ones a module keeps itself, rituals' store, and each other folder's) restored into
 * data/backups/nas/verify/, checked with
 * integrity_check, and deleted, and each other folder looked for in it; then the newest of the never-forgotten
 * snapshots looked for, and each folder kept for ever (foreverFolders) that the archive's folder has looked for in it.
 * The modules are this checkout's, or those under `modulesRoot`. Each that did not load is said, and goes on: its folder
 * looked for in the snapshot (missing when it is not there) and the databases the core opens for it checked with the
 * rest, but nothing else of it, so the verify is not whole (verifiedWhole).
 */
export const verifyNasBackup = ({ dataDir, restic, otherFolders, log = () => {}, modulesRoot }: { dataDir: string; restic: Restic; otherFolders: Folder[]; log?: (line: string) => void; modulesRoot?: string }): Effect.Effect<NasVerifyResult, NasBackupError | RunFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const staging = join(dataDir, STAGING);
      yield* holdLock(staging);
      const target = join(staging, "verify");
      // Deleted however the check ends.
      yield* Effect.addFinalizer(() => Effect.promise(() => rm(target, { recursive: true, force: true })));
      yield* restic.unlockStale();
      yield* restic.run(["check", "-q", "--read-data-subset", CHECK_SUBSET]);
      log(`restic check: no errors, ${CHECK_SUBSET} of the data read back and decrypted`);
      const kept = yield* files(() => modulesKept(dataDir, modulesRoot));
      const unloadable = kept.unloadable.length > 0 ? { unloadable: kept.unloadable } : {};
      const transcripts = yield* verifyTranscripts({ dataDir, restic, log, folders: kept.forever });
      const exportsLost = yield* verifyLeftExports({ dataDir, restic, log });
      const newest = (yield* restic.snapshots()).at(-1);
      if (!newest) {
        log(`no snapshot of the archive's folder on ${restic.repository.name}`);
        for (const module of kept.unloadable) log(unverifiedLine(module, null));
        return { snapshot: null, integrity: {}, missing: [], transcripts, ...(exportsLost.length > 0 ? { exportsLost } : {}), ...unloadable };
      }
      const { databases, folders } = yield* files(() => backupTargets(dataDir, otherFolders, modulesRoot));
      yield* files(() => rm(target, { recursive: true, force: true }));
      yield* restic.run(["restore", "-q", newest.id, ...databases.flatMap((d) => ["--include", `/${d.name}`]), "--target", target]);
      const integrity: Record<string, string> = {};
      for (const { name } of databases) {
        const file = join(target, name);
        integrity[name] = existsSync(file) ? yield* files(async () => integrityCheck(file)) : "missing";
        log(`snapshot ${newest.short_id} of ${newest.time}: its ${name}, restored: ${integrity[name] === "missing" ? "NOT in it" : `integrity ${integrity[name] === "ok" ? "ok" : `NOT ok:\n${integrity[name]}`}`}`);
      }
      const missing: string[] = [];
      for (const { path } of folders) {
        const there = yield* holds(restic, newest, path);
        if (!there) missing.push(path);
        log(`snapshot ${newest.short_id}: ${path} ${there ? "is in it" : "is NOT in it"}`);
      }
      for (const module of kept.unloadable) {
        const path = `/${MODULES_FOLDER}/${module.id}`;
        const there = module.there ? yield* holds(restic, newest, path) : null;
        if (there === false) missing.push(path);
        log(unverifiedLine(module, { snapshot: newest.short_id, holds: there }));
      }
      return { snapshot: newest.short_id, integrity, missing, transcripts, ...(exportsLost.length > 0 ? { exportsLost } : {}), ...unloadable };
    }),
  );

/** Each export that left this Mac, looked for in the kept snapshot its list names: those no longer there, by folder. */
const verifyLeftExports = ({ dataDir, restic, log }: { dataDir: string; restic: Restic; log: (line: string) => void }): Effect.Effect<string[], NasBackupError | RunFailed> =>
  Effect.gen(function* () {
    const left = yield* files(() => readLeftExports(dataDir));
    if (left.length === 0) return [];
    const ids = new Set((yield* restic.snapshots(EXPORTS_TAG)).map((s) => s.id));
    const lost: string[] = [];
    for (const { folder, snapshot } of left) {
      if (!ids.has(snapshot) || !(yield* holds(restic, { id: snapshot }, `/${folder}`))) lost.push(folder);
    }
    log(lost.length === 0
      ? `the ${left.length} ${left.length === 1 ? "export" : "exports"} that left this Mac ${left.length === 1 ? "is" : "are"} each still in ${left.length === 1 ? "its" : "their"} kept snapshot`
      : `NOT in their kept snapshot any more, and left this Mac: ${lost.join(", ")}`);
    return lost;
  });

/** The newest of the never-forgotten snapshots, and which of the folders kept for ever (`folders`) the archive's folder has it lacks. */
const verifyTranscripts = ({ dataDir, restic, log, folders }: { dataDir: string; restic: Restic; log: (line: string) => void; folders: readonly string[] }): Effect.Effect<NasVerifyResult["transcripts"], RunFailed> =>
  Effect.gen(function* () {
    const wanted = folders.length > 0;
    const kept = yield* restic.snapshots(TRANSCRIPTS_TAG);
    const newest = kept.at(-1);
    if (!newest) {
      log(wanted ? `NO snapshot of the folders kept for ever (tagged ${TRANSCRIPTS_TAG}) on ${restic.repository.name}` : "no module keeps a folder for ever, and there is no snapshot of them");
      return { snapshot: null, missing: [], wanted };
    }
    log(`the folders kept for ever: ${kept.length} ${kept.length === 1 ? "snapshot" : "snapshots"}, never forgotten, the newest ${newest.short_id} of ${newest.time}`);
    const missing: string[] = [];
    for (const folder of folders.filter((f) => existsSync(join(dataDir, f)))) {
      const path = `/${folder}`;
      const there = yield* holds(restic, newest, path);
      if (!there) missing.push(path);
      log(`snapshot ${newest.short_id}: ${path} ${there ? "is in it" : "is NOT in it"}`);
    }
    return { snapshot: newest.short_id, missing, wanted };
  });

/**
 * How verify says a module that did not load: that its folder is not verified, whether the newest snapshot (`newest`,
 * none when there is none) holds it (`holds`, null when the archive's folder has none), and what to run.
 */
function unverifiedLine(module: UnloadableModule, newest: { snapshot: string; holds: boolean | null } | null): string {
  const folder = `${MODULES_FOLDER}/${module.id}/`;
  const held = !module.there
    ? `the archive's folder has no ${folder}`
    : newest
      ? `snapshot ${newest.snapshot} ${newest.holds ? "holds it as plain files" : "does NOT hold it"}`
      : "there is no snapshot to hold it";
  const opened = module.databases.length > 0 ? `; only ${sayAll(module.databases)}, which the core opens for every module, ${module.databases.length === 1 ? "is" : "are"} ${newest ? "checked, above" : "checked once there is one"}` : "";
  return `the module ${module.id} could not be loaded (${module.problem}), so what of ${folder} to check cannot be told, and it is NOT verified: ${held}${opened}. To see what is wrong: npm run modules -- check ${module.id}`;
}

/** Whether a snapshot holds a path, from its root. */
export const holds = (restic: Restic, snapshot: Pick<Snapshot, "id">, path: string): Effect.Effect<boolean, RunFailed> =>
  restic.run(["ls", "--json", snapshot.id, path]).pipe(
    Effect.map((listed) => listed.split("\n").some((line) => line.includes('"struct_type":"node"') && (JSON.parse(line) as { path?: string }).path === path)),
  );

/**
 * Holds `dir`/.lock for as long as the scope lasts (data/backups/nas/.lock while a run uses the staging folder, the
 * a module's own while its work holds a folder: the AI usage module's transcripts' pass); a lock left by a process
 * that is gone is taken over.
 */
export const holdLock = (dir: string, what = "NAS backup"): Effect.Effect<void, NasBackupError, Scope.Scope> =>
  Effect.acquireRelease(
    files(async () => {
      await mkdir(dir, { recursive: true });
      const file = join(dir, ".lock");
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const handle = await open(file, "wx");
          await handle.writeFile(String(process.pid));
          await handle.close();
          return file;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          const pid = Number(await readFile(file, "utf8").catch(() => ""));
          if (pid && isAlive(pid)) throw new Error(`another ${what} is running (process ${pid})`);
          await rm(file, { force: true });
        }
      }
      throw new Error(`could not take ${file}`);
    }),
    (file) => Effect.promise(() => rm(file, { force: true })),
  ).pipe(Effect.asVoid);


/** File work on this Mac, a failure a NasBackupError saying what went wrong. */
const files = <A>(work: () => Promise<A>): Effect.Effect<A, NasBackupError> =>
  Effect.tryPromise({ try: work, catch: (error) => new NasBackupError({ message: (error as Error).message }) });

/**
 * The launchd agent's plist: the repository's nas-backup at 06:00 each day (launchd runs a missed time on waking), kept
 * awake while it runs (caffeinate -i), through the job's own launcher (launcher.c, so macOS shows it as
 * life-archive-nas-backup), as an app's own process, so it finishes in its time.
 */
export function plist({ node, repo, logFile }: { node: string; repo: string; logFile: string }): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `The life archive's nightly encrypted backup on the NAS (${repo}, npm run nas-backup; docs/data.md's "The NAS copy"), at 06:00, or on waking when the Mac slept through it. Written by npm run nas-backup -- install.`,
    program: ["/usr/bin/caffeinate", "-i", node, "--no-warnings", "server/nas-backup.ts"],
    repo,
    path: jobPath(node),
    schedule: { hour: 6, minute: 0 },
    processType: "Standard",
    logFile,
  });
}

export function gigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
}
