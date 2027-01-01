// What the archive's scheduled jobs share (friend map's, modules/friend-map/jobs/, and the journal's,
// modules/journal/jobs/, through the SDK; a module's jobs live in its jobs/<job>/, docs/modules.md says): the archive's
// own commands as a service and its live Layer, the launchd agent each runs as and the launcher named after it that the
// agent starts (launcher.c), the lock that keeps a job to one run at a time, and the log's times. How a job tells someone is the notifier's
// (notifier/notifier.ts).

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { chmod, mkdir, mkdtemp, open, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { Context, Effect, Layer } from "effect";
import { isAlive } from "./alive.ts";
import { logFolder } from "./machine.ts";
import { run, type RunFailed } from "./childProcess.ts";
import { ARCHIVE_COMMAND, CHECK_DATA_COMMAND } from "./commandFiles.ts";
import { archiveFolder, ArchiveNameRetired, ArchiveNotNamed, archiveVolume, jobNode, onVolume, REPO } from "./dataHome.ts";
import { SettingsProblem } from "./settings.ts";
import { notify } from "./notifier/notifier.ts";

/**
 * The launchd agents that are the life archive's own: its server's (SETUP.md's "Keep it running"), the NAS backup's
 * (archive/nasBackup.ts's LAUNCHD_LABEL), the iPhone's cable trigger's (iphone/onCable.ts), the one that starts it
 * when the phone is plugged in (iphone/plugged.ts), the night's publish (tools/night/night.ts) and the one that keeps a
 * serving checkout on main (tools/followMain/cli.ts). No module may declare
 * one as a thing it installed (sdk/server.ts's `outside`), since removing that module would then unload and remove it
 * (server/modules/loader.ts refuses it).
 */
export const CORE_LAUNCHD_LABELS: readonly string[] = ["local.life-archive", "local.life-archive-nas-backup", "local.life-archive-iphone", "local.life-archive-iphone-plugged", "local.life-archive-night", "local.life-archive-follow-main"];

/** The agent that keeps a serving checkout on main while its changes merge on another computer (tools/followMain/cli.ts). */
export const FOLLOW_MAIN_LAUNCHD_LABEL = CORE_LAUNCHD_LABELS[5]!;

/** The nightly NAS backup's agent (archive/nasBackup.ts). */
export const NAS_BACKUP_LAUNCHD_LABEL = CORE_LAUNCHD_LABELS[1]!;

/** The server's own launchd agent (`npm run keep-running -- install`, server/keep-running.ts; SETUP.md's "Keep it running"). */
export const SERVER_LAUNCHD_LABEL = CORE_LAUNCHD_LABELS[0]!;

/** The archive's own commands, run as the runbook runs them. */
export class ArchiveCommands extends Context.Service<ArchiveCommands, {
  /** How far each connector's imports reach, from import-status. */
  readonly coversTo: Effect.Effect<Record<string, number | null>, RunFailed>;
  /** `npm run archive -- <args>`: what it printed. */
  readonly archive: (args: string[]) => Effect.Effect<string, RunFailed>;
  /** `npm run check-data`: whether it found nothing wrong, and how many problems it named. */
  readonly checkData: Effect.Effect<{ ok: boolean; problems: number }, RunFailed>;
}>()("life-archive/ArchiveCommands") {}

/**
 * The archive's commands on `dataDir`, run with this Node as `npm run archive` and `npm run check-data` run them. An
 * import runs in the foreground whatever its job is: it takes the write lock the server's live connectors wait 10 s at
 * most for, and at a Background job's priority on a busy Mac it held that lock for minutes.
 */
export const archiveCommandsLayer = (dataDir: string) => {
  const archive = (args: string[]) =>
    run(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, ...args, "--data", dataDir], { foreground: args[0] === "import" }).pipe(Effect.map(({ stdout }) => stdout));
  return Layer.succeed(ArchiveCommands, {
    archive,
    coversTo: archive(["import-status", "--json"]).pipe(
      Effect.map((text) => {
        const report = JSON.parse(text) as { used: Array<{ connector: string; coversTo: number | null }>; unused: Array<{ connector: string; coversTo: number | null }> };
        return Object.fromEntries([...report.used, ...report.unused].map((row) => [row.connector, row.coversTo]));
      }),
    ),
    checkData: run(process.execPath, ["--no-warnings", CHECK_DATA_COMMAND, dataDir]).pipe(
      Effect.as({ ok: true, problems: 0 }),
      // 1 is "something to fix"; anything else is check-data failing.
      Effect.catchIf((failed) => failed.code === 1, (failed) => Effect.succeed({ ok: false, problems: Number(failed.message.match(/(\d+) to fix/)?.[1] ?? 1) })),
    ),
  });
};

/**
 * Stops a job's install off macOS: its launchd agent is macOS's. Each job is also a command of its own (its `run`), which
 * cron or a systemd timer can run instead (SETUP.md's "Scheduled jobs").
 */
export function requireLaunchd(label: string): void {
  if (process.platform === "darwin") return;
  throw new Error(`${label} is a launchd agent, which only macOS has: here, run the job's own command from cron or a systemd timer instead (SETUP.md's "Scheduled jobs")`);
}

/** An instant as this Mac's local time with its offset, e.g. 2026-10-16T03:00:04+11:00. */
export function localTime(at: Date): string {
  const offset = -at.getTimezoneOffset();
  const pad = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, "0");
  const wall = new Date(at.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${wall}${offset >= 0 ? "+" : "-"}${pad(offset / 60)}:${pad(offset % 60)}`;
}

/**
 * Where the jobs log, each to a file of its own: ~/Library/Logs/LifeArchive on macOS, the XDG state folder's elsewhere
 * (machine.ts); with the archive on a locked volume, that volume's logs folder, as a log can quote what a job read.
 */
export const LOG_FOLDER = onVolume()?.logs ?? logFolder();

/** What runArchiveFolder needs of its job, and what a test stands in for. */
export interface ScheduledRun {
  /** The job's name, its log's (nas-backup): the mark that it said so today is `<job>.refused` in `marks`. */
  readonly job: string;
  /** The title of its failure notice, as its other failures raise it. */
  readonly title: string;
  readonly log: (line: string) => void;
  readonly marks?: string;
  readonly now?: Date;
  readonly folder?: () => string;
  readonly notify?: (title: string, message: string) => void;
  readonly exit?: (code: number) => never;
}

/**
 * What stops a run before it starts, as the installation has it: no archive's folder named (ArchiveNotNamed), its old
 * name set (ArchiveNameRetired), or a settings file it cannot use (SettingsProblem, a key it no longer takes among them).
 */
const isRefusal = (error: unknown): error is Error => error instanceof ArchiveNotNamed || error instanceof ArchiveNameRetired || error instanceof SettingsProblem;

/**
 * A job's failure notice (this Mac's notification, titled `title`) raised once a day: a job launchd starts often (every
 * 15 minutes, or whenever a folder it watches changes) says a lasting fault once, not at every run, and leaves the rest
 * to its log and its notes. The day's mark is the file `mark` in `marks` (the jobs' log folder): whether it raised.
 */
export function noticeOnceADay(
  { mark, title, message, marks = LOG_FOLDER, now = new Date(), notify: raise = notify }:
    { mark: string; title: string; message: string; marks?: string; now?: Date; notify?: (title: string, message: string) => void },
): boolean {
  const file = join(marks, mark);
  const today = localTime(now).slice(0, 10);
  let said: string | null = null;
  try {
    said = readFileSync(file, "utf8").trim();
  } catch {
    // No mark yet: not said today.
  }
  if (said === today) return false;
  raise(title, message);
  try {
    mkdirSync(marks, { recursive: true });
    writeFileSync(file, `${today}\n`);
  } catch {
    // A mark that cannot be kept says it again at the next run, rather than not at all.
  }
  return true;
}

/**
 * A scheduled run refused (isRefusal) said as its failures are: its ERROR line logged, its notice raised (this Mac's
 * notification, titled as its other failures' are) once a day (noticeOnceADay, its mark `<job>.refused`), and the one
 * sentence said as it exits 2.
 */
function refuseRun({ job, title, log, marks, now, notify: raise, exit = process.exit }: ScheduledRun, message: string): never {
  log(`ERROR ${message}`);
  noticeOnceADay({ mark: `${job}.refused`, title, message, marks, now, notify: raise });
  writeSync(2, `${message}\n`);
  return exit(2);
}

/**
 * The archive's folder for a scheduled job's run (launchd's, which no one watches). A refusal (isRefusal) is the run's
 * failure as its others are (refuseRun); every other failure is left to its caller.
 */
export function runArchiveFolder({ job, title, log, marks, now, folder = archiveFolder, notify: raise, exit }: ScheduledRun): string {
  try {
    return folder();
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return refuseRun({ job, title, log, marks, now, notify: raise, exit }, error.message);
  }
}

/**
 * The one rule for the archive's launchd agents' labels: `local.`, then words of letters, digits, hyphens and
 * underscores joined by dots (local.life-archive-nas-backup). CORE_LAUNCHD_LABELS keep it, and so must every job a
 * module installs: the loader refuses a module that declares any other (server/modules/loader.ts's outsideProblem), so
 * refuseAtLoad knows every job of the archive's by it. launchd names the agent it started in XPC_SERVICE_NAME, which
 * everything that agent starts inherits; any other agent's or daemon's label (an app's `application.…`, Homebrew's
 * `homebrew.mxcl.…`, another tool's) is none of the archive's.
 */
export const ARCHIVE_LAUNCHD_LABEL = /^local\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;

/**
 * A refusal met as the process loads (onSettings.ts), before any job's run can ask for its folder: in a run launchd
 * started of one of the archive's agents (`env`'s XPC_SERVICE_NAME), said as runArchiveFolder says it, the agent's label
 * its job's name; elsewhere it returns, and the refusal is said as any command says it.
 */
export function refuseAtLoad(error: unknown, { env = process.env, ...run }: Partial<Omit<ScheduledRun, "job" | "title" | "folder">> & { env?: NodeJS.ProcessEnv } = {}): void {
  const label = env.XPC_SERVICE_NAME;
  if (!isRefusal(error) || label === undefined || !ARCHIVE_LAUNCHD_LABEL.test(label)) return;
  refuseRun({ job: label, title: `The life archive's ${label} could not start`, log: (line) => console.log(`${localTime(new Date())} ${line}`), ...run }, error.message);
}

/**
 * When launchd runs a job: every so many seconds (from when it is loaded), at a time each day, or each week on a day
 * (`weekday`, Sunday 0), at several times each day (`times`), or always (started again when it stops). A calendar time
 * missed while the Mac slept runs on wake; one that passes while the job is running is dropped.
 */
export type JobSchedule =
  | { everySeconds: number }
  | { weekday?: number; hour: number; minute: number }
  | { times: ReadonlyArray<{ hour: number; minute: number }> }
  | { keepAlive: true };

export interface LaunchAgent {
  label: string;
  /** The plist's comment: what it is, and where it is written from. */
  comment: string;
  /** The job's command, its program by its full path first: what its launcher runs. */
  program: string[];
  repo: string;
  path: string;
  schedule: JobSchedule;
  logFile: string;
  /** Paths whose change also starts it, besides its schedule: at most once a minute. */
  watchPaths?: string[];
  /**
   * How macOS treats it: `Background` (the default), held back to spare the Mac's work; `Standard`, launchd's own
   * default (priority 20), for a job that must finish in its time (the NAS backup's, the voice journals'); or `Interactive`, never throttled,
   * as apps are (priority 31), for one a person waits on (the server's, so builds and agents at 20 do not outrank it
   * when the processors run short).
   */
  processType?: "Background" | "Standard" | "Interactive";
  /** Set on the server's alone: on a locked volume it serves the page that unlocks it, as every other agent waits. */
  whileLocked?: "serve the page";
}

/** The variable a job's launcher (launcher.c) sets to its own path: the program a grant the job needs is given to. */
export const LAUNCHER_ENV = "LIFE_ARCHIVE_LAUNCHER";

/**
 * The launcher of the job `label`, named after it: the label without its `local.` (local.life-archive-mac-exports'
 * is life-archive-mac-exports), which is what macOS shows for the job (launcher.c). It is in the home folder `home`'s
 * Library/Application Support/LifeArchive/: outside any checkout, so a new worktree or a pull leaves it, and its
 * grants, alone.
 */
export function launcherPath(label: string, home = homedir()): string {
  return join(home, "Library", "Application Support", "LifeArchive", label.replace(/^local\./, ""));
}

/** Where the launcher at `launcher` has its record (BuildRecord): beside it, since a change to the program itself would be a new one to macOS. */
export const launcherRecord = (launcher: string): string => `${launcher}.built-from.json`;

/** The `<dict>` of StartCalendarInterval that names one time. */
const calendarTime = ({ weekday, hour, minute }: { weekday?: number; hour: number; minute: number }): string =>
  `<dict>${weekday === undefined ? "" : `<key>Weekday</key><integer>${weekday}</integer>`}<key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`;

/** The plist's keys that say when launchd runs a job on `schedule`. */
function scheduleKeys(schedule: JobSchedule): string {
  if ("keepAlive" in schedule) return `<key>KeepAlive</key><true/>\n<key>RunAtLoad</key><true/>`;
  if ("everySeconds" in schedule) return `<key>StartInterval</key><integer>${schedule.everySeconds}</integer>\n<key>RunAtLoad</key><true/>`;
  const times = "times" in schedule ? schedule.times : [schedule];
  const when = times.map(calendarTime).join("");
  return `${times.length === 0 ? "" : `<key>StartCalendarInterval</key>${times.length === 1 ? when : `<array>${when}</array>`}\n`}<key>RunAtLoad</key><false/>`;
}

/** The program that waits for the archive's volume and then becomes the job (volume/when-open.ts). */
const WHEN_OPEN = join(REPO, "server", "volume", "when-open.ts");

/** The file launchd itself writes the output of an agent logging to `logFile` to: it opens it before it starts the agent, so for an archive on a locked volume it is off the volume, in the machine's log folder. */
const launchdLog = (logFile: string): string => (archiveVolume() === null ? logFile : join(logFolder(), basename(logFile)));

/**
 * The agent as an installation on a locked volume runs it: its command started by when-open.ts, which waits for the
 * volume and sends the job's log to its file there; launchd's own file of it then has the waiting's lines alone.
 */
function onLockedVolume(agent: LaunchAgent): LaunchAgent {
  if (archiveVolume() === null) return agent;
  const page = agent.whileLocked === "serve the page" ? ["--page", "--backup", NAS_BACKUP_LAUNCHD_LABEL] : [];
  return { ...agent, program: [jobNode(), "--no-warnings", WHEN_OPEN, "--log", agent.logFile, ...page, "--", ...agent.program] };
}

/** A launchd agent's plist: its program is its launcher (launcherPath), which runs the agent's command. */
export function launchdPlist(asked: LaunchAgent): string {
  const agent = onLockedVolume(asked);
  const watched = agent.watchPaths?.length ? `\n<key>WatchPaths</key><array>${strings(agent.watchPaths)}</array><key>ThrottleInterval</key><integer>60</integer>` : "";
  return agentPlist(agent, `${scheduleKeys(agent.schedule)}${watched}`);
}

/** A USB device by its vendor and product ids, as IOKit holds them. */
export interface UsbDevice {
  vendor: number;
  product: number;
}

/**
 * The plist of a launchd agent started when a USB device like `device` appears (plugged in, or there already when the
 * agent is loaded), and at no other time. Its program, at launcherPath, must take launchd's event itself (iphone/plugged.c
 * does, and says why), so it is never the jobs' launcher: it is installed by installEventAgent, and `program` is its
 * arguments. The core's own, not the SDK's: an agent of it whose program leaves the event starts again every ten seconds.
 */
export function usbEventPlist(agent: Omit<LaunchAgent, "schedule" | "watchPaths">, device: UsbDevice): string {
  return agentPlist(agent, "<key>LaunchEvents</key><dict><key>com.apple.iokit.matching</key><dict><key>device</key><dict>" +
    `<key>IOProviderClass</key><string>IOUSBHostDevice</string><key>idVendor</key><integer>${device.vendor}</integer><key>idProduct</key><integer>${device.product}</integer>` +
    "<key>IOMatchLaunchStream</key><true/></dict></dict></dict>");
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const strings = (items: string[]) => items.map((item) => `<string>${escape(item)}</string>`).join("");

/** A launchd agent's plist, `when` its keys that say when it runs. */
const agentPlist = (agent: Omit<LaunchAgent, "schedule" | "watchPaths">, when: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- ${escape(agent.comment)} Run now: launchctl kickstart gui/$(id -u)/${agent.label} -->
<plist version="1.0"><dict>
<key>Label</key><string>${agent.label}</string>
<key>ProgramArguments</key><array>${strings([launcherPath(agent.label), ...agent.program])}</array>
<key>WorkingDirectory</key><string>${escape(agent.repo)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escape(agent.path)}</string></dict>
${when}
<key>ProcessType</key><string>${agent.processType ?? "Background"}</string>
<key>Umask</key><integer>63</integer>
<key>StandardOutPath</key><string>${escape(launchdLog(agent.logFile))}</string><key>StandardErrorPath</key><string>${escape(launchdLog(agent.logFile))}</string>
</dict></plist>
`;

/** The jobs' launcher's source, beside this file (from this file's own path, as commandFiles.ts says why). */
const LAUNCHER_SOURCE = join(dirname(fileURLToPath(import.meta.url)), "launcher.c");

/**
 * Builds the launcher of the job `label` (launcher.c) at launcherPath, signed ad hoc with the label as its identifier:
 * "built" when there was none, which macOS takes for a new program, "unchanged" when the one there is kept, with its
 * grants. One there is never replaced: where its source has changed it stops and says so (compile).
 * Off macOS it refuses first, as installLaunchAgent does (requireLaunchd), before a compiler is asked or a folder made:
 * the launcher is for launchd alone.
 */
export async function buildJobLauncher(label: string, { out = launcherPath(label) }: { out?: string } = {}): Promise<"built" | "unchanged"> {
  requireLaunchd(label);
  return compile(LAUNCHER_SOURCE, out, label);
}

/**
 * Writes a launchd agent's plist (launchdPlist's) into ~/Library/LaunchAgents/ and loads it, in place of any it had,
 * once its launcher is there (buildJobLauncher), so an install stopped over the launcher leaves the agent as it was: the
 * plist's path.
 */
export const installLaunchAgent = (label: string, text: string): Promise<string> => installAgent(label, text, LAUNCHER_SOURCE);

/** As installLaunchAgent, for an agent whose program is its own (`source`, a C file) rather than the jobs' launcher: one started by an event it must take (usbEventPlist). */
export const installEventAgent = (label: string, text: string, source: string): Promise<string> => installAgent(label, text, source);

/** Writes and loads an agent whose program, at launcherPath, is built from `source`. */
async function installAgent(label: string, text: string, source: string): Promise<string> {
  requireLaunchd(label);
  const file = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);
  await compile(source, launcherPath(label), label);
  // A new account has none until something puts an agent there.
  await mkdir(dirname(file), { recursive: true });
  // launchd opens its own log there before the job starts, and starts nothing when it cannot. A locked volume's log
  // folder is not made here: it is not there to make, or, before its first passphrase, would be on an open disk.
  await mkdir(logFolder(), { recursive: true });
  await writeFile(file, text);
  const domain = `gui/${process.getuid?.()}`;
  // Unloaded first, so a second install takes the new plist; not loaded is fine.
  await bootout(domain, label);
  await promisify(execFile)("/bin/launchctl", ["bootstrap", domain, file]);
  return file;
}

/** How long a job launchd is stopping may take to go: its ExitTimeOut (20 s unless the plist says), and then some. */
const UNLOAD_WAIT_MS = 30_000;

/**
 * Unloads the agent `label` from `domain` (one not loaded is fine) and waits until it is gone: launchctl bootout can
 * return while a running job is still stopping, and a bootstrap before it has gone fails ("Bootstrap failed: 5").
 */
async function bootout(domain: string, label: string): Promise<void> {
  const launchctl = (...args: string[]) => promisify(execFile)("/bin/launchctl", args).then(() => true, () => false);
  await launchctl("bootout", `${domain}/${label}`);
  for (const until = Date.now() + UNLOAD_WAIT_MS; await launchctl("print", `${domain}/${label}`);) {
    if (Date.now() > until) throw new Error(`${label} is still loaded ${UNLOAD_WAIT_MS / 1000} s after launchctl bootout: unload it by hand (launchctl bootout ${domain}/${label}) and install again`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Removes a launchd agent: unloaded (not loaded is fine), its plist, its launcher and its launcher's record deleted. Whether there was a
 * plist. A grant given to the launcher is the person's to remove (System Settings).
 */
export async function removeLaunchAgent(label: string): Promise<boolean> {
  requireLaunchd(label);
  const file = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);
  await bootout(`gui/${process.getuid?.()}`, label);
  const had = existsSync(file);
  await rm(file, { force: true });
  await rm(launcherPath(label), { force: true });
  await rm(launcherRecord(launcherPath(label)), { force: true });
  return had;
}

/** What a launcher was built from, kept beside it (launcherRecord): a hash of its source and how it is compiled, and of the launcher's own bytes. */
interface BuildRecord {
  readonly source: string;
  readonly launcher: string;
}

/** A clang to build with: the program, and the developer folder it takes its toolchain from (the Mac's selected one unless named). */
export interface Compiler {
  readonly clang: string;
  readonly developerDir?: string;
}

/**
 * This Mac's compilers, the selected one first. Xcode and the Command Line Tools are updated apart, and a launcher's
 * bytes are its compiler's: one built by either before the other was updated is known again only by building with both.
 */
const macCompilers = (): Compiler[] => [
  { clang: "/usr/bin/clang" },
  ...["/Library/Developer/CommandLineTools", "/Applications/Xcode.app/Contents/Developer"].filter((folder) => existsSync(folder)).map((developerDir) => ({ clang: "/usr/bin/clang", developerDir })),
];

const CLANG_OPTIONS = ["-O2", "-Wall"];
const sha256 = (...parts: ReadonlyArray<string | Buffer>): string => parts.reduce((hash, part) => hash.update(part), createHash("sha256")).digest("hex");

/** The record of the launcher at `launcher`, or null with none it can read: the launcher is then known by building it again. */
async function readRecord(launcher: string): Promise<Partial<BuildRecord> | null> {
  try {
    return JSON.parse(await readFile(launcherRecord(launcher), "utf8")) as Partial<BuildRecord> | null;
  } catch {
    return null;
  }
}

/**
 * Compiles `source`, a C file (the jobs' launcher, or an event's own program), into `out`, signed ad hoc as
 * `identifier`: "built" when there was nothing at `out`, "unchanged" when what is there was built from this source.
 *
 * macOS ties a grant (Full Disk Access, say) to the program's exact bytes, and an updated compiler makes other bytes of
 * the same source, so what is there is judged by its record, not by building it again. With no record that holds for it,
 * it is this source's when any compiler here makes the same bytes, and is recorded then. Otherwise it stops with
 * everything as it was: a program replaced without a word leaves its job hanging on a grant it no longer has.
 */
export async function compile(source: string, out: string, identifier: string, compilers: readonly Compiler[] = macCompilers()): Promise<"built" | "unchanged"> {
  const from = sha256(`${CLANG_OPTIONS.join(" ")}\n${identifier}\n`, await readFile(source));
  const there = existsSync(out) ? await readFile(out) : null;
  const record = there && await readRecord(out);
  const recorded = there !== null && record?.launcher === sha256(there);
  if (recorded && record.source === from) return "unchanged";
  await mkdir(dirname(out), { recursive: true });
  const work = await mkdtemp(join(dirname(out), ".building-"));
  try {
    // Built under the name it will have: the same source, name and compiler then make the same bytes.
    const built = join(work, basename(out));
    const run = promisify(execFile);
    const build = async ({ clang, developerDir }: Compiler): Promise<Buffer> => {
      await run(clang, [...CLANG_OPTIONS, "-o", built, source], developerDir === undefined ? {} : { env: { ...process.env, DEVELOPER_DIR: developerDir } });
      await run("/usr/bin/codesign", ["--sign", "-", "--force", "--identifier", identifier, built]);
      return readFile(built);
    };
    const keepRecord = (launcher: Buffer) => writeFile(launcherRecord(out), `${JSON.stringify({ source: from, launcher: sha256(launcher) } satisfies BuildRecord)}\n`);
    if (there === null) {
      const program = await build(compilers[0]!);
      await chmod(built, 0o755);
      await rename(built, out);
      await keepRecord(program);
      return "built";
    }
    const failures: unknown[] = [];
    for (const compiler of compilers) {
      const program = await build(compiler).catch((error: unknown) => void failures.push(error));
      if (!program?.equals(there)) continue;
      await keepRecord(there);
      return "unchanged";
    }
    // No compiler worked at all (the Command Line Tools are missing, say): that is what to put right, not the launcher.
    if (failures.length === compilers.length) throw failures[0];
    throw new Error(
      `${identifier} was not installed, and nothing was changed: ${recorded ? `${basename(source)} has changed since ${out} was built` : `${out} is not the program any compiler here builds from ${basename(source)}, and no record says what it was built from`}. ` +
        "macOS takes a replaced launcher for a new program, so any permission it was given (Full Disk Access, say) must be given again, and until then the job can hang. " +
        `To replace it, be at the Mac to give them: delete ${out}, install again, then give the new one each permission in System Settings > Privacy & Security`,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * One run of a job at a time: `<folder>/lock`, a file holding the run's pid, held for the scope and taken again when
 * that process is gone. Null when another run holds it.
 */
export const takeLock = (folder: string) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      await mkdir(folder, { recursive: true });
      const file = join(folder, "lock");
      for (let tries = 0; tries < 2; tries++) {
        try {
          const handle = await open(file, "wx");
          await handle.writeFile(String(process.pid));
          await handle.close();
          return file;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          const pid = Number((await readFile(file, "utf8").catch(() => "")).trim());
          if (pid > 0 && pid !== process.pid && isAlive(pid)) return null;
          await rm(file, { force: true });
        }
      }
      return null;
    }),
    (file) => (file ? Effect.promise(() => unlink(file).catch(() => {})) : Effect.void),
  );
