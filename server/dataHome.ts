// Where the archive's folder is (its databases, its backups, the platforms' exports and media, the connectors' settings
// and the imports waiting to be moved), and the life archive's other settings.
//
// LIFE_ARCHIVE_DATA names the archive's folder, and nothing else finds it: there is no default. It is read from the
// environment, then from .env.local in this repository (gitignored, KEY=value lines; a relative path is from the
// repository, and ~/ is the home folder), so the installation's every entry point (the server, npm run archive,
// check-data, the connectors' scripts, its jobs) finds it from the one line its .env.local holds, without anything
// exported. The environment naming one decides: LIFE_ARCHIVE_DATA=/tmp/testing runs on that folder alone, whatever
// .env.local names.
//
// The folder may be on a locked volume (LIFE_ARCHIVE_VOLUME, docs/locked-volume.md): while that is not open, archiveFolder
// refuses as it does with none named, saying where to unlock it.
//
// FRIEND_MAP_DATA, the name friend-map gave the folder while the archive was friend-map's, is refused wherever it is
// set (ArchiveNameRetired), never passed over: a habit like FRIEND_MAP_DATA=/tmp/testing in the environment would
// otherwise run on the real archive .env.local names.
//
// With none named, what needs the archive refuses in one sentence and exits 2 (ArchiveNotNamed, said by the listener
// at the foot of this file, as ArchiveNameRetired is), and what needs only the settings runs on the defaults
// (settings.ts). The folder was once
// ~/life-archive-data when nothing named it, but in two checkouts: one that still held a real data/ folder (so the code
// could land before the folder moved out of the checkouts) and a linked git worktree (its own empty data/, so an agent's
// unlanded code never migrated the real archive). That default was taken by any copy of the code whose .git is a folder
// (a git archive, a second clone, an unpacked tarball), which reached the real archive the moment one variable was
// forgotten. Nothing sound tells an installation from a copy of it but what a person wrote down, and .env.local is where
// this machine's paths are kept. A copy made with cp -R takes its .env.local along, and reaches the archive still: that
// is left to the rules (docs/data.md).

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { listedAddresses, phoneOrigin } from "./hostNames.ts";
import { ArchiveLocked, type ArchiveVolume, isOpen, refuseOutside, VolumeMisset, volumeFolders, volumeOn } from "./volume/volume.ts";

// From this file's own path, not `new URL("..", import.meta.url)`: a component's test (jsdom) has that URL rewritten
// to one no file is at. With the folder's closing slash, as a URL of a folder has it.
export const REPO = join(dirname(dirname(fileURLToPath(import.meta.url))), "/");

/** Where the modules keep their files in the archive's folder: modules/<id>/. Not where their code is (modules/installed.ts's MODULES_DIR), though the word is the same. */
export const MODULES_FOLDER = "modules";

/** The archive folder's old name, from when the archive was friend-map's: refused wherever it is set (ArchiveNameRetired). */
const RETIRED_NAME = "FRIEND_MAP_DATA";

/**
 * The folder the environment or .env.local names for the checkout at `root` (see the top of this file); null when
 * neither names one; ArchiveNameRetired when either sets FRIEND_MAP_DATA.
 */
export function namedArchiveFolder({ root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): string | null {
  const envLocal = join(root, ".env.local");
  const sources = [[env, process.cwd(), "the environment"], [envFile(envLocal), root, envLocal]] as const;
  for (const [values, , where] of sources) if (values[RETIRED_NAME]) throw new ArchiveNameRetired(where);
  for (const [values, base] of sources) if (values.LIFE_ARCHIVE_DATA) return resolve(base, expandTilde(values.LIFE_ARCHIVE_DATA));
  return null;
}

/** FRIEND_MAP_DATA is set (in the environment or in .env.local, `where`): the message is the one sentence it says. */
export class ArchiveNameRetired extends Error {
  constructor(where: string) {
    super(`${RETIRED_NAME} is set in ${where}, and is no name of the archive's folder any more: name it LIFE_ARCHIVE_DATA instead, and unset ${RETIRED_NAME}.`);
    this.name = "ArchiveNameRetired";
  }
}

/** Nothing names the archive's folder for a checkout, which then refuses what needs it: the message is the one sentence it says. */
export class ArchiveNotNamed extends Error {
  constructor(root: string) {
    const checkout = root.replace(/(?<=.)\/+$/, "");
    super(
      `No archive's folder is named for the checkout at ${checkout}: if it is the checkout that serves your archive, write LIFE_ARCHIVE_DATA=<the archive's folder> into ${join(checkout, ".env.local")}; otherwise run it with LIFE_ARCHIVE_DATA set to a testing folder (npm run testing-data -- <folder> makes one).`,
    );
    this.name = "ArchiveNotNamed";
  }
}

/**
 * The archive's folder (see the top of this file): the one named, else ArchiveNotNamed. On a locked volume
 * (LIFE_ARCHIVE_VOLUME) it throws ArchiveLocked while the volume is not open, so nothing opens an empty archive in its place.
 */
export function archiveFolder({ root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): string {
  const named = namedArchiveFolder({ root, env });
  if (named === null) throw new ArchiveNotNamed(root);
  refuseLocked({ root, env });
  return named;
}

/** The locked volume this process's archive is on; null with none, the default, and for a process on another archive's folder than .env.local's. */
export function archiveVolume({ root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): ArchiveVolume | null {
  const uuid = ownArchiveSetting("LIFE_ARCHIVE_VOLUME", { root, env });
  if (!uuid) return null;
  const folder = namedArchiveFolder({ root, env });
  if (folder === null) throw new ArchiveNotNamed(root);
  return volumeOn(uuid, folder);
}

/** ArchiveLocked while the archive is on a volume that is not open, and VolumeMisset when its folder leads off the open one. */
export function refuseLocked(options: { root?: string; env?: NodeJS.ProcessEnv } = {}): void {
  const volume = archiveVolume(options);
  if (!volume) return;
  if (!isOpen(volume)) throw new ArchiveLocked(archivePage(options));
  refuseOutside(volume, namedArchiveFolder(options)!);
}

/** The archive's origin as another device reaches it, at the tailnet name LIFE_ARCHIVE_ALLOWED_HOSTS lists; null when it lists none. */
export const tailnetOrigin = (options: { root?: string; env?: NodeJS.ProcessEnv } = {}): string | null =>
  phoneOrigin(listedAddresses(envSetting("LIFE_ARCHIVE_ALLOWED_HOSTS", options)));

/** The archive's page as its owner opens it: at the tailnet name, else on this machine. */
export const archivePage = (options: { root?: string; env?: NodeJS.ProcessEnv } = {}): string =>
  `${tailnetOrigin(options) ?? archiveUrl(options).replace(/\/+$/, "")}/life-archive/`;

/** What the archive keeps on its volume beside its folder (temporary files, Codex's home, logs, sign-ins); null with no volume. */
export function onVolume(options: { root?: string; env?: NodeJS.ProcessEnv } = {}): ReturnType<typeof volumeFolders> | null {
  const volume = archiveVolume(options);
  return volume && volumeFolders(volume);
}

/**
 * The archive folders that may be on this machine for the checkout at `root`: the one it names, the one its .env.local
 * names when the environment names another, and in a linked worktree also the one the checkout it was made from names
 * in its .env.local, which a worktree never opens but whose names a build here (the demo's) must still be checked
 * against and refuse. The environment naming a testing folder never hides them. Only folders named: none when nothing
 * names one.
 */
export function archivesOf({ root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): string[] {
  const named = [namedArchiveFolder({ root, env }), ...checkoutsOf(root).map((checkout) => namedArchiveFolder({ root: checkout, env: {} }))];
  return [...new Set(named.filter((folder) => folder !== null))];
}

/** The checkout at `root`, and in a linked worktree the checkout it was made from too. */
export function checkoutsOf(root = REPO): string[] {
  if (lstatSync(join(root, ".git"), { throwIfNoEntry: false })?.isFile()) {
    try {
      const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
      return [root, dirname(common)];
    } catch {
      // Not a worktree git knows: its own alone.
    }
  }
  return [root];
}

/**
 * The file `npm run testing-data` writes first into the folder it makes (server/fixtures/testing-data.ts): the mark that
 * everything in it is made up, the names its modules give the privacy checks among them. The privacy checks
 * read such a folder's names as the repository's own made-up ones (server/privacyScan/names.ts's privacyOfArchives),
 * which its tests and fixtures write everywhere, so a rehearsal on it can pass and says it checked no real names. A
 * real archive never holds it: testing-data makes only a folder that is new or empty.
 */
export const TESTING_MARK = "testing-data.json";

/** Whether the folder `folder` is one `npm run testing-data` made (its TESTING_MARK is there). */
export const isTestingFolder = (folder: string): boolean => lstatSync(join(folder, TESTING_MARK), { throwIfNoEntry: false })?.isFile() === true;

/**
 * Why an import may not write into the archive's folder `folder`, or null: a testing folder (TESTING_MARK) holds made-up
 * data alone, and the demo's check does not look for its names, so a real export imported there could
 * reach a published demo unchecked. Every history import is refused there, as nothing tells a real export from a made-up
 * one; its made-up data is written by `npm run testing-data` itself, never by an import, and a dry run writes nothing.
 */
export function importRefused(folder: string): string | null {
  if (!isTestingFolder(folder)) return null;
  return `${folder} is a testing folder (it holds ${TESTING_MARK}, so its names are taken as made up and never looked for by the demo's check or the night's), and no import writes into one. Import into the archive's own folder; to try a connector, add --dry-run, which writes nothing`;
}

/** A setting from the environment, else from .env.local in the repository at `root`; undefined when neither names it. */
export function envSetting(key: string, { root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): string | undefined {
  return env[key] || envFile(join(root, ".env.local"))[key] || undefined;
}

/**
 * A setting that belongs to this installation's own archive, so it holds only for a process on that archive: from the
 * environment when it is set there, empty among them; else from the .env.local of the checkout at `root`, unless the
 * environment names another archive's folder than .env.local does. A run on testing data, or a test's, must not take up
 * what the real archive's installation keeps.
 */
export function ownArchiveSetting(key: string, { root = REPO, env = process.env }: { root?: string; env?: NodeJS.ProcessEnv } = {}): string | undefined {
  if (env[key] !== undefined) return env[key];
  const here = env.LIFE_ARCHIVE_DATA ? namedArchiveFolder({ root, env }) : null;
  const own = namedArchiveFolder({ root, env: {} });
  return here === null || (own !== null && sameFolder(here, own)) ? envFile(join(root, ".env.local"))[key] : undefined;
}

/** A path setting: envSetting's, its ~/ read as the home folder. */
export function pathSetting(key: string, options: { root?: string; env?: NodeJS.ProcessEnv } = {}): string | undefined {
  const named = envSetting(key, options);
  return named === undefined ? undefined : expandTilde(named);
}

/** The Node a job's launchd agent runs, as its install writes it: LIFE_ARCHIVE_NODE, else the Node running this. */
export function jobNode(options: { root?: string; env?: NodeJS.ProcessEnv } = {}): string {
  return pathSetting("LIFE_ARCHIVE_NODE", options) ?? process.execPath;
}

/** launchd's PATH for an agent running `node`: that Node's folder, then `first`, then where tools are on a Mac. */
export function jobPath(node: string, ...first: string[]): string {
  return [dirname(node), ...first, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
}

/** Where the archive's server answers (server/main.ts), as friend-map reaches it: LIFE_ARCHIVE_URL, from the environment or .env.local, else port 4650 on this Mac. */
export function archiveUrl(options: { root?: string; env?: NodeJS.ProcessEnv } = {}): string {
  return envSetting("LIFE_ARCHIVE_URL", options) ?? "http://127.0.0.1:4650";
}

/**
 * The header the media module's command (modules/media/cli.ts) sends the archive's server with the archive's folder it
 * was given (encodeURIComponent'd): the media module's write routes (modules/media/server/writeRoutes.ts) answer 503
 * when the server keeps another, so the command on a testing folder never writes to the real archive, whatever server
 * LIFE_ARCHIVE_URL names. No other route checks it.
 */
export const ARCHIVE_FOLDER_HEADER = "x-archive-folder";

/** Whether two paths are one folder, through any symbolic link; a path that does not exist is compared as written. */
export function sameFolder(a: string, b: string): boolean {
  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  return real(a) === real(b);
}

/** `path` with a ~/ start read as the home folder. */
export function expandTilde(path: string): string {
  return path.replace(/^~(?=$|\/)/, homedir());
}

/**
 * Set to 1, .env.local is not read at all: the static demo's build runs the server over the made-up data so (tools/
 * demo/record.ts), so nothing of this machine's own (a key, a host) reaches an answer the demo keeps.
 */
export const NO_ENV_FILE = "LIFE_ARCHIVE_NO_ENV_FILE";

function envFile(path: string): Record<string, string> {
  if (process.env[NO_ENV_FILE] === "1") return {};
  try {
    return parseEnv(readFileSync(path, "utf8")) as Record<string, string>;
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return {};
    throw error;
  }
}

/**
 * What an entry point refuses in one sentence, exiting 2: no archive's folder named, its old name set, or its volume
 * locked or misnamed.
 */
export const isFolderRefusal = (error: unknown): error is ArchiveNotNamed | ArchiveNameRetired | ArchiveLocked | VolumeMisset =>
  error instanceof ArchiveNotNamed || error instanceof ArchiveNameRetired || error instanceof ArchiveLocked || error instanceof VolumeMisset;

// Every entry point (the root's scripts, each module's command and jobs, the connectors' scripts) that meets
// one of those refusals where nothing catches it, or in a promise nobody awaits, says its one sentence alone and exits 2, so
// the refusal is said once, here where it is made. A monitor, not a handler: every other error is left to Node, or to
// the process's own handler, exactly as before. Written straight to standard error, as an exit does not wait for a pipe.
// Not in vitest's workers, which report what a test throws themselves, nor in a page of the static demo, which bundles
// this file for what it exports and has no process (docs/demo.md's "How the pages run with no server").
if (typeof process === "object" && !process.env.VITEST) {
  process.on("uncaughtExceptionMonitor", (error) => {
    if (!isFolderRefusal(error)) return;
    writeSync(2, `${error.message}\n`);
    process.exit(2);
  });
}
