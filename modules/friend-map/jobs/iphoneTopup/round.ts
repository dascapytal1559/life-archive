// One top-up of the iPhone's backup over the cable, then the imports that read it (`npm run module -- friend-map
// iphone-topup`, ../iphone-topup.ts; the import runbook's "From an iPhone backup"), run by the iPhone's cable trigger
// (the core's `npm run iphone -- on-cable`, settings.json's iphone.onCable) when the phone is plugged into this Mac, just
// past midnight when it is still on the cable (LOOK), and when a locked phone is unlocked, so its first run each day
// that finds the phone there and unlocked backs it up:
//
// 0. One run at a time (the lock in the archive's folder's iphone-topup/): a run that finds another going leaves it.
// 1. Unlocks the encrypted volume the folder of backups is on when macOS left it locked (volume.ts: after a restart, or
//    its disk plugged in again), with its password from the Keychain; one it cannot unlock fails the run, and no backup
//    is started. Quietly does nothing when the folder of backups is missing (the disk it is on is not connected), or when none of
//    the phones with a backup there is on the cable within the wait (`idevice_id -l`); and, the phone found, when the
//    phone itself counted a backup today (its LastiTunesBackupDate, after this Mac's midnight) and the folder's
//    Status.plist finished then too. Freshness is judged from the backup and the phone, never from this job's own last
//    run (a backup taken by hand, or one dropped after the job's, is what they say), and never from Status.plist alone:
//    the phone's backup writes it "finished" before its last check, so a run that dies after it leaves a Status.plist
//    that looks fresh. A phone with no backup in the folder is never backed up here: its first, the whole phone, is
//    taken in Finder. And when a run of today's already got as far as the passcode, or past it, and the backup is
//    still not today's: the next day's first run is its next try (ASKED_FILE), as the cable trigger runs this at
//    every plug-in and unlock, and each would ask for the passcode again; but a try that failed with the phone off the
//    cable gives the day's try back, so plugging it in again tries again. And while the phone is locked: no try is
//    started, so none is counted, and the run ends `locked`, for the trigger to run it again once the phone is unlocked
//    in the captain's hands (left on the cable overnight, its first try is made when they pick it up, not at midnight).
// 2. Runs one backup of that phone over the cable (phone.ts: only what changed since its last, or the whole phone when
//    its last did not finish, which takes hours), telling firstmate the moment the phone asks for its passcode, so the
//    captain can type it. It is the one starter of the phone's backups, and only the phone's verdict, or the phone
//    leaving the cable, ends one: no clock does. While it runs, iphone-topup/running.json says how it is going (live.ts).
//    A try that could not reach the phone, before
//    anything was asked of it, is tried again while the phone is on the cable within the wait; one that got further
//    never is, since it would ask for the passcode again. While it runs, a watch on the link ends it when the phone
//    has come off the cable (`linkWatch`): idevicebackup2 1.4.0 waits forever when the link dies between two files.
// 3. When the backup finished (idevicebackup2 said so, its Status.plist says finished, and the phone's own date of its
//    last backup moved to this run, which the phone must be asked to say), runs the imports that read it as the
//    runbook runs them: the backup opened once (an encrypted one with its password, from the Keychain, else typed at
//    the terminal: connectors/backupPassword.ts), WeChat's files copied out of it (extract-wechat) and, from
//    an encrypted one, the phone's call history (extract-calls), a backup of the archive, the wechat-ios import, the
//    call history's imports (call-history, and each app's that is switched on: call-history-discord and the rest),
//    then check-data. When it did not, imports nothing.
// 4. Says one line of what came of it (finished or failed, what the backup brought and its size, how long it took,
//    what was imported, by counts), tells firstmate it (a failure the first time that day it fails at its stage; a note that could not be sent is
//    told again by the next run that fails there), and keeps it in iphone-topup/last.json (`status`).
//
// It prints counts only, never a file's name or a message.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Data, Effect } from "effect";
import { ArchiveCommands, dayKey, durationText, EXPORTS_FOLDER, signInsPlace, takeLock } from "life-archive/sdk/server.ts";
import { APP_CALLS_IDS } from "../../connectors/call-history/apps.ts";
import { copyCalls, type ExtractedCalls } from "../../connectors/call-history/extract.ts";
import { readStatus, withBackup } from "../../connectors/iphoneBackup.ts";
import { copyWeChat } from "../../connectors/wechat-ios/extract.ts";
import { type LiveKeeper, liveKeeper } from "./live.ts";
import { isProgress, outcome, PASSCODE_PROMPT, Phone } from "./phone.ts";
import { VOLUME_SAVE_COMMAND, volumeOf, Volumes } from "./volume.ts";

/** The run's lock and its last result, in the archive's folder. */
export const STATE_FOLDER = "iphone-topup";
export const LAST_FILE = "last.json";
/** When each phone's backup last got as far as its passcode, by the phone's device id, in the same folder. */
export const ASKED_FILE = "asked.json";
/** The day firstmate was last told of a failure at each stage, in the same folder. */
export const TOLD_FILE = "told.json";
/** When the cable trigger looks at a phone left on the cable: just past midnight, when a new day's backup is due. */
export const LOOK = "00:05";
/** This Mac's midnight that began the day of `ms`: a backup the phone counted after it is today's, and left alone. */
export const dayStartOf = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);
/** The archive's backup taken before the imports, as the runbook names it. */
export const BACKUP_LABEL = "before-import-iphone";
const MOST_TRIES = 5;
/** How many of idevicebackup2's last lines are kept to read how it ended. */
const KEPT_LINES = 200;
/** How often the progress bar goes to the log. */
const PROGRESS_EVERY_MS = 60_000;
/** Status.plist's date and the phone's may be the phone's clock, and its start: this much before the try began still counts as this backup's. */
const CLOCK_SLACK_MS = 10 * 60_000;
/** How often the link is looked at while a backup runs. */
export const LINK_POLL_MS = 10_000;
/** How long the link is judged over. In a live backup the phone stays listed at every look (usbmuxd holds it attached the whole run). */
export const LINK_LOST_MS = 3 * 60_000;
/** The share of the looks over LINK_LOST_MS the phone may be missing from before the link counts as lost. */
const LINK_MISSING_SHARE = 1 / 3;
/** How many times LINK_LOST_MS nothing may come in once the phone has dropped off the cable and come back: longer than it ever prepares. */
const DROPPED_QUIET_WINDOWS = 10;

/** The beginning of each line firstmate reads. */
export const HEAD = "iphone-topup";
export const PASSCODE_LINE = `${HEAD} passcode: the iPhone asks for its passcode: type it on the phone, then leave it on the cable until this says finished, 15 to 25 minutes`;
/** The passcode's line when the backup is the whole phone (the import runbook says how long one took). */
export const WHOLE_PASSCODE_LINE = `${HEAD} passcode: the iPhone asks for its passcode: type it on the phone, then leave it on the cable until this says finished: this backup is the whole phone, and takes hours`;

export interface TopupOptions {
  dataDir: string;
  /** The folder holding each phone's backup in a folder named by its device id: Finder's (iphoneBackup.ts's finderBackups). */
  backups: string;
  /** How long to look for the phone on the cable, and to keep trying to reach it; 0 looks once. */
  waitMs: number;
  /** How often to look while waiting. */
  pollMs?: number;
  /** How often to look at the link while a backup runs, and how long it is judged over (LINK_POLL_MS, LINK_LOST_MS). */
  linkPollMs?: number;
  linkLostMs?: number;
  dryRun?: boolean;
  /** The backup's password, asked for only when it is encrypted (connectors/backupPassword.ts). */
  password?: () => Promise<string>;
  /** The password of the encrypted volume the folder of backups is on, asked for only when it is locked; null when none is saved (volume.ts). */
  volumePassword?: () => Promise<string | null>;
  now?: () => number;
  /** A line for firstmate (standard output). */
  say: (line: string) => void;
  /** A note for firstmate, now, by an id it keeps once (the notifier's): the passcode asked for, and how the run ended. */
  tell?: (id: string, text: string) => Effect.Effect<void, { readonly message: string }>;
  /** A line for the log. */
  log: (line: string) => void;
}

export type TopupResult =
  /** Nothing to do, and nothing said: why, for the log. */
  | { kind: "quiet"; why: string }
  /** A backup is due and the phone is locked: nothing done, and nothing said, until it is unlocked. */
  | { kind: "locked"; why: string }
  | { kind: "dry-run"; line: string }
  | { kind: "finished"; line: string }
  /** At which stage it failed, for its note's id. */
  | { kind: "failed"; stage: string; line: string };

/** A phone's backup in the folder. */
export interface Backup {
  device: string;
  folder: string;
}

/** The last run's result, as iphone-topup/last.json keeps it for firstmate's report: when, how it ended, its line. */
export interface LastResult {
  at: string;
  kind: "finished" | "failed";
  line: string;
}

/** What one try of a step got wrong: which step, and why. */
class StepFailed extends Data.TaggedError("StepFailed")<{ readonly step: string; readonly message: string }> {}

/**
 * The phones' backups in `backups`, each a folder named by a device id holding a Status.plist and a Manifest.db, those
 * whose Status.plist did not finish first, then the oldest; null when there is no such folder (its disk not connected).
 */
export async function backupsIn(backups: string): Promise<Backup[] | null> {
  const names = await readdir(backups).catch((error: NodeJS.ErrnoException) => (error.code === "ENOENT" || error.code === "ENOTDIR" ? null : Promise.reject(error)));
  if (names === null) return null;
  const found: Array<Backup & { finishedAt: number | null }> = [];
  for (const device of names.filter((name) => !name.startsWith("."))) {
    const folder = join(backups, device);
    if (!existsSync(join(folder, "Status.plist")) || !existsSync(join(folder, "Manifest.db"))) continue;
    const { takenAt, state } = await readStatus(join(folder, "Status.plist"));
    found.push({ device, folder, finishedAt: state === "finished" ? takenAt : null });
  }
  return found
    .sort((a, b) => (a.finishedAt ?? -Infinity) - (b.finishedAt ?? -Infinity) || a.device.localeCompare(b.device))
    .map(({ device, folder }) => ({ device, folder }));
}

/** The last run's result; null when none has run (or its file cannot be read). */
export async function lastResult(dataDir: string): Promise<LastResult | null> {
  return readFile(join(dataDir, STATE_FOLDER, LAST_FILE), "utf8").then((text) => JSON.parse(text) as LastResult).catch(() => null);
}

/** How long ago, as people say it: "20 hours", "3 days". */
export function ageText(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  return hours < 48 ? `${hours} hour${hours === 1 ? "" : "s"}` : `${Math.floor(hours / 24)} days`;
}

/** Bytes as people say them: "6.7 GB", "412 MB". */
export function sizeText(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

const count = (n: number) => n.toLocaleString("en-US");

/** The bytes a backup holds in all, and of the files written since `since` (what this backup brought). */
export async function backupSize(folder: string, since: number): Promise<{ total: number; fresh: number }> {
  const files = (await readdir(folder, { withFileTypes: true, recursive: true })).filter((entry) => entry.isFile());
  let total = 0;
  let fresh = 0;
  // A backup is a few hundred thousand files: looked at a few dozen at a time.
  for (let i = 0; i < files.length; i += 64) {
    for (const info of await Promise.all(files.slice(i, i + 64).map((entry) => stat(join(entry.parentPath, entry.name))))) {
      total += info.size;
      if (info.mtimeMs >= since) fresh += info.size;
    }
  }
  return { total, fresh };
}

/** What became of the call history's copy out of the backup: its own, so one that failed keeps WeChat's import going. */
export type CallsCopy = ExtractedCalls | { kind: "failed"; why: string };

/** What the call history's imports brought, by counts: "call history: 4 phone calls new, Discord 2 new". */
export function callsText(calls: CallsCopy, imported: ReadonlyArray<{ connector: string; printed: string }>): string {
  if (calls.kind === "unencrypted") return "call history: not in an unencrypted backup";
  if (calls.kind === "none") return "call history: none in the backup";
  if (calls.kind === "there") return "call history: that day's copy was there already, so not copied or imported again";
  if (calls.kind === "failed") return `call history: not copied (${calls.why})`;
  if (imported.length === 0) return "call history: copied, not imported, as no call import is switched on (npm run archive -- enable call-history)";
  const n = (printed: string) => Number(printed.match(/^Calls: (\d+) new/m)?.[1] ?? 0);
  const said = imported.map(({ connector, printed }) => {
    const calls = n(printed);
    return `${connector === "call-history" ? "phone and FaceTime" : connector.slice("call-history-".length)} ${count(calls)} new`;
  });
  return `call history imported: ${said.join(", ")}`;
}

/** What the import printed, by counts: "812 messages, 3 calls and 140 attachments new". */
export function importedText(printed: string): string {
  const n = (pattern: RegExp) => Number(printed.match(pattern)?.[1] ?? 0);
  const parts = [[n(/^Messages: (\d+) new/m), "message"], [n(/^Calls: (\d+) new/m), "call"], [n(/Attachments: (\d+) new/m), "attachment"]] as const;
  const said = parts.map(([value, noun]) => `${count(value)} ${noun}${value === 1 ? "" : "s"}`);
  return `${said.slice(0, -1).join(", ")} and ${said.at(-1)} new`;
}

export const topupRun = Effect.fn("topupRun")(function* (options: TopupOptions) {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const lock = options.dryRun ? "dry run" : yield* takeLock(join(options.dataDir, STATE_FOLDER));
      if (!lock) return quiet(options, "a top-up is still going: leaving it to that one");
      const result = yield* topup(options);
      if (result.kind === "quiet" || result.kind === "locked") options.log(`nothing to do: ${result.why}`);
      else {
        options.say(result.line);
        options.log(result.line);
        if (!options.dryRun && result.kind !== "dry-run") {
          yield* tellResult(options, result);
          yield* Effect.promise(() => keepResult(options, result));
        }
      }
      return result;
    }),
  );
});

const quiet = (options: TopupOptions, why: string): TopupResult => (options.dryRun ? { kind: "dry-run", line: `${HEAD} dry run: would do nothing: ${why}` } : { kind: "quiet", why });

const topup = Effect.fn("topup")(function* (options: TopupOptions) {
  const now = options.now ?? Date.now;
  const readBackups = Effect.result(Effect.tryPromise(() => backupsIn(options.backups)));
  let read = yield* readBackups;
  if (read._tag === "Success" && read.success === null) {
    const volume = yield* openVolume(options);
    if (volume.kind === "failed") return failed("volume", `${volume.why}; no backup started`);
    if (volume.kind === "dry-run") return { kind: "dry-run", line: `${HEAD} dry run: would unlock the ${volume.name} volume, then back up the iPhone when it is on the cable` } satisfies TopupResult;
    if (volume.kind === "unlocked") {
      read = yield* readBackups;
      if (read._tag === "Success" && read.success === null) return failed("volume", `unlocked the ${volume.name} volume, but there is no ${options.backups} on it; no backup started`);
    }
  }
  if (read._tag === "Failure") return failed("folder", `could not read ${options.backups} (${errorText(read.failure)}): when macOS refuses it, what runs this needs Full Disk Access`);
  const backups = read.success;
  if (backups === null) return quiet(options, `there is no ${options.backups} (is the disk it is on connected?)`);
  if (backups.length === 0) return failed("folder", `there is no phone's backup in ${options.backups} to top up: the first is taken by cable (the import runbook's "Taking the backup")`);

  const deadline = now() + options.waitMs;
  const listed = yield* Effect.result(listedWithin(backups, deadline, options));
  if (listed._tag === "Failure") return failed("cable", `could not ask which phones are on the cable (${listed.failure.message}); nothing backed up or imported`);
  const found = listed.success;
  if (!found) return quiet(options, `the iPhone was not on the cable ${options.waitMs === 0 ? "when looked for" : `within ${durationText(Math.round(options.waitMs / 1000))}`}`);
  // Fresh by the phone's own word: it counted a backup today, and the folder's Status.plist finished then too (not
  // after: a run that died after writing it), so the backup it counted is this folder's.
  const phone = yield* Phone;
  const phoneSaid = yield* Effect.result(phone.lastBackup(found.device));
  if (phoneSaid._tag === "Failure") options.log(`could not ask the iPhone when it was last backed up (${phoneSaid.failure.message}): taking it as due`);
  const phoneDate = phoneSaid._tag === "Success" ? phoneSaid.success : undefined;
  if (phoneDate != null && phoneDate >= dayStartOf(now())) {
    const status = yield* Effect.promise(() => readStatus(join(found.folder, "Status.plist")));
    if (status.state === "finished" && status.takenAt !== null && Math.abs(status.takenAt - phoneDate) <= CLOCK_SLACK_MS) {
      return quiet(options, `the iPhone's own last backup is today's (${ageText(now() - phoneDate)} old)`);
    }
    options.log(`the iPhone counted a backup ${ageText(now() - phoneDate)} ago, but this folder's Status.plist does not match it: taking it as due`);
  }
  const askedAt = keptJson(options.dataDir, ASKED_FILE)[found.device];
  if (askedAt !== undefined && Date.parse(askedAt) >= dayStartOf(now())) {
    return quiet(options, `today's try of the backup (${askedAt}) got as far as the iPhone's passcode and did not finish: the next is tomorrow's first`);
  }
  const unlocked = yield* Effect.result(phone.unlocked(found.device));
  if (unlocked._tag === "Failure") return failed("lock", `could not ask whether the iPhone is unlocked (${unlocked.failure.message}); nothing backed up or imported`);
  if (!unlocked.success) {
    const why = "the iPhone is locked: the backup starts once it is unlocked";
    return options.dryRun ? quiet(options, why) : { kind: "locked", why } satisfies TopupResult;
  }
  const last = phoneDate === undefined ? "its last backup's date unknown" : phoneDate === null ? "the iPhone counts no backup yet" : `its last backup ${ageText(now() - phoneDate)} ago`;
  if (options.dryRun) return { kind: "dry-run", line: `${HEAD} dry run: would back up the iPhone over the cable (${last}), then copy WeChat and the call history out of it and import them` } satisfies TopupResult;

  // 2. The backup. The phone sends the whole of itself when the folder's last backup did not finish, or it counts none.
  const unfinished = (yield* Effect.promise(() => readStatus(join(found.folder, "Status.plist")))).state !== "finished";
  const whole = unfinished || phoneDate === null;
  options.say(
    whole
      ? `${HEAD} started: backing up the whole iPhone over the cable (${last}${unfinished ? ", and the backup here did not finish" : ""}), which takes hours; it asks for its passcode within a few minutes`
      : `${HEAD} started: backing up the iPhone over the cable (${last}); it asks for its passcode within a few minutes`,
  );
  const startedAt = now();
  const live = liveKeeper(join(options.dataDir, STATE_FOLDER), whole, now);
  yield* Effect.addFinalizer(() => Effect.sync(() => live.remove()));
  yield* Effect.forkScoped(watchFolder(found, live, options));
  const backedUp = yield* backUp(found, deadline, live, whole, options);
  const took = durationText(Math.round((now() - startedAt) / 1000));
  if (backedUp.kind === "unreached") return failed("reach", `the backup could not reach the iPhone after ${took} (${backedUp.why}); nothing imported`);
  if (backedUp.kind === "failed") {
    // Off the cable, the day's try is given back: the captain plugging it in again is asking for the backup.
    const listed = yield* phone.listed.pipe(Effect.map((devices) => devices.includes(found.device)), Effect.orElseSucceed(() => null));
    if (listed === false) forgetAsked(options, found.device);
    return failed("backup", `the backup stopped after ${took} (${backedUp.why}); nothing imported${listed === false ? "; the iPhone is off the cable, so plugging it in again tries again" : ""}`);
  }
  keepAsked(options, found.device);
  live.stage("finishing");
  const status = yield* Effect.promise(() => readStatus(join(found.folder, "Status.plist")));
  if (status.state !== "finished" || status.takenAt === null || status.takenAt < startedAt - CLOCK_SLACK_MS) {
    const taken = status.takenAt === null ? "with no date" : `taken ${new Date(status.takenAt).toISOString()}${status.takenAt < startedAt - CLOCK_SLACK_MS ? ", before this backup began" : ""}`;
    return failed("backup", `idevicebackup2 said the backup succeeded after ${took}, but its Status.plist says ${status.state ?? "no state"}, ${taken}; nothing imported`);
  }
  // The phone's own date is the word that decides: it moves only once the phone has checked the backup and counted it,
  // after Status.plist says finished. A run the phone cannot confirm did not finish.
  const counted = yield* Effect.result(phone.lastBackup(found.device));
  if (counted._tag === "Failure") {
    return failed("counted", `idevicebackup2 said the backup succeeded after ${took}, but the iPhone could not be asked whether it counted it (${counted.failure.message}); nothing imported`);
  }
  if (counted.success === null || counted.success < startedAt - CLOCK_SLACK_MS) {
    const date = counted.success === null ? "no backup at all" : `its last on ${new Date(counted.success).toISOString()}`;
    return failed("counted", `idevicebackup2 said the backup succeeded after ${took}, but the iPhone did not count it (it counts ${date}); nothing imported`);
  }
  // Its size is told, not needed: a backup it cannot measure still imports.
  const size = yield* Effect.tryPromise(() => backupSize(found.folder, startedAt)).pipe(Effect.orElseSucceed(() => null));
  const files = backedUp.files === null ? [] : [`${count(backedUp.files)} files`];
  const sized = size === null ? ["its size unknown"] : [`${sizeText(size.fresh)} new (${sizeText(size.total)} in all)`];
  const brought = `backed up the iPhone over the cable in ${took}: ${[...files, ...sized].join(", ")}`;

  // 3. The imports.
  live.stage("importing");
  const imported = yield* Effect.result(importBackup(found.folder, options));
  if (imported._tag === "Failure") return failed("import", `${brought}; but the imports failed at ${imported.failure.step} (${imported.failure.message})`);
  const { wechat, calls, check } = imported.success;
  const checked = check.ok ? "check-data found nothing wrong" : `check-data names ${check.problems} problem${check.problems === 1 ? "" : "s"}: run npm run check-data and fix each`;
  if ("why" in wechat) return failed("import", `${brought}; but WeChat was not copied out of the backup (${wechat.why}); ${calls}; ${checked}`);
  options.log(`WeChat: imported ${wechat.folder}`);
  return { kind: "finished", line: `${HEAD} finished: ${brought}; WeChat imported: ${importedText(wechat.printed)}; ${calls}; ${checked}` } satisfies TopupResult;
});

/** What a failure says: its own cause's words when it wraps one (as tryPromise's does). */
const errorText = (error: { message: string; cause?: unknown }): string => (error.cause instanceof Error ? error.cause.message : error.message);

const failed = (stage: string, why: string): TopupResult => ({ kind: "failed", stage, line: `${HEAD} failed: ${why}` });

/** The first of `due` (in its order) on the cable before `deadline`, looking every pollMs; null when none was. */
const listedWithin = Effect.fn("listedWithin")(function* (due: readonly Backup[], deadline: number, options: TopupOptions) {
  const now = options.now ?? Date.now;
  for (;;) {
    const listed = yield* (yield* Phone).listed;
    const found = due.find((backup) => listed.includes(backup.device));
    if (found) return found;
    if (now() >= deadline) return null;
    yield* Effect.sleep(Math.min(options.pollMs ?? 2000, Math.max(0, deadline - now())));
  }
});

/** The backup's tries: again only while the phone could not be reached, and it is listed again before `deadline`, unlocked. */
const backUp = Effect.fn("backUp")(function* (backup: Backup, deadline: number, live: LiveKeeper, whole: boolean, options: TopupOptions) {
  const phone = yield* Phone;
  let passcodeSaid = false;
  for (let tries = 1; ; tries++) {
    const lines: string[] = [];
    let progressLogged = 0;
    // Lines that differ from the one before: idevicebackup2 still at work (a redrawn bar that moved, a new step).
    let fresh = 0;
    const onLine = (line: string) => {
      if (line !== lines.at(-1)) fresh++;
      live.line(line);
      lines.push(line);
      if (lines.length > KEPT_LINES) lines.shift();
      if (isProgress(line)) {
        if (Date.now() - progressLogged < PROGRESS_EVERY_MS) return;
        progressLogged = Date.now();
      }
      options.log(`idevicebackup2: ${line}`);
      if (line.includes(PASSCODE_PROMPT) && !passcodeSaid) {
        passcodeSaid = true;
        keepAsked(options, backup.device);
        const said = whole ? WHOLE_PASSCODE_LINE : PASSCODE_LINE;
        options.say(said);
        Effect.runFork(tell(options, `${HEAD}-passcode-${dayKey((options.now ?? Date.now)())}`, said));
      }
    };
    options.log(`try ${tries}: idevicebackup2 -u ${backup.device} backup`);
    const ended = yield* phone.backup(backup.device, options.backups, onLine).pipe(
      Effect.map((end) => outcome(lines, end)),
      // The watch ends the run (stopping idevicebackup2) when the link is lost; it never ends on its own otherwise. No
      // clock ends it: a whole-phone backup takes hours (the import runbook's "How long"), and the phone's verdict is the one end.
      Effect.raceFirst(linkWatch(backup, () => fresh, options)),
      Effect.catch((error: { message: string }) => Effect.succeed({ kind: "failed", why: error.message } as const)),
    );
    if (ended.kind !== "unreached" || tries >= MOST_TRIES) return ended;
    options.log(`try ${tries} could not reach the iPhone (${ended.why}): looking for it again`);
    const again = yield* listedWithin([backup], deadline, options).pipe(Effect.orElseSucceed(() => null));
    if (!again || !(yield* phone.unlocked(backup.device).pipe(Effect.orElseSucceed(() => false)))) return ended;
  }
});

/**
 * Watches the link while a backup of `backup` runs, and ends, saying why, only once it is lost: over the last
 * linkLostMs the phone was missing from `idevice_id -l` at a third of the looks or more, while idevicebackup2 wrote no
 * new line and nothing in the backup's folder changed. Not "no output for a while": the phone prepares for up to ten
 * minutes before it sends a file, and says nothing meanwhile. A look that cannot ask counts neither way.
 *
 * A drop too short for that also ends it once nothing has come in for DROPPED_QUIET_WINDOWS times as long: the phone
 * is back, but idevicebackup2's connection died with the drop and it would wait forever.
 */
const linkWatch = Effect.fn("linkWatch")(function* (backup: Backup, lineCount: () => number, options: TopupOptions) {
  const phone = yield* Phone;
  const every = options.linkPollMs ?? LINK_POLL_MS;
  const judged = options.linkLostMs ?? LINK_LOST_MS;
  const window = Math.max(1, Math.round(judged / every));
  const markOf = Effect.promise(() => folderMark(backup.folder).catch(() => null));
  const looks: Array<{ missing: boolean; busy: boolean }> = [];
  let mark = yield* markOf;
  let lines = lineCount();
  let dropped = false;
  let quiet = 0;
  for (;;) {
    yield* Effect.sleep(every);
    const listed = yield* phone.listed.pipe(Effect.map((devices) => devices.includes(backup.device)), Effect.orElseSucceed(() => null));
    const nowMark = yield* markOf;
    const busy = lineCount() !== lines || (nowMark !== null && nowMark !== mark);
    lines = lineCount();
    if (nowMark !== null) mark = nowMark;
    // Something coming in with the phone listed shows the connection outlived the drop.
    if (listed === false) dropped = true;
    else if (busy) dropped = false;
    quiet = busy ? 0 : quiet + 1;
    if (dropped && quiet >= window * DROPPED_QUIET_WINDOWS) {
      return { kind: "failed", why: `the iPhone dropped off the cable, and nothing came in for ${durationText(Math.round((quiet * every) / 1000))} after` } as const;
    }
    looks.push({ missing: listed === false, busy });
    if (looks.length > window) looks.shift();
    const missing = looks.filter((look) => look.missing).length;
    if (looks.length === window && !looks.some((look) => look.busy) && missing >= Math.ceil(window * LINK_MISSING_SHARE)) {
      const over = durationText(Math.round(judged / 1000));
      return {
        kind: "failed",
        why: `the iPhone came off the cable: missing at ${missing} of ${window} looks over the last ${over}, and nothing came in that time`,
      } as const;
    }
  }
});

/**
 * A mark of what is being written into a backup's folder, cheap enough to take every few seconds of a backup of a few
 * hundred thousand files: the newest change among the folder, its subfolders and its Snapshot's (a file added to one
 * changes it), and the size and time of the files at its top (Manifest.db, Status.plist and the like).
 */
export async function folderMark(folder: string): Promise<string> {
  let newest = 0;
  let sizes = 0;
  for (const dir of [folder, join(folder, "Snapshot")]) {
    const entries = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => (error.code === "ENOENT" && dir !== folder ? [] : Promise.reject(error)));
    newest = Math.max(newest, (await stat(dir).catch(() => ({ mtimeMs: 0 }))).mtimeMs);
    for (let i = 0; i < entries.length; i += 64) {
      for (const [entry, info] of await Promise.all(entries.slice(i, i + 64).map(async (entry) => [entry, await stat(join(dir, entry.name)).catch(() => null)] as const))) {
        if (!info) continue;
        newest = Math.max(newest, info.mtimeMs);
        if (entry.isFile()) sizes += info.size;
      }
    }
  }
  return `${newest}:${sizes}`;
}

/** Notes in `live` each change of the backup's folder while the run goes, looking as often as the link watch does. */
const watchFolder = Effect.fn("watchFolder")(function* (backup: Backup, live: LiveKeeper, options: TopupOptions) {
  const markOf = Effect.promise(() => folderMark(backup.folder).catch(() => null));
  let mark = yield* markOf;
  for (;;) {
    yield* Effect.sleep(options.linkPollMs ?? LINK_POLL_MS);
    const now = yield* markOf;
    if (now !== null && now !== mark) live.folderChanged();
    if (now !== null) mark = now;
    live.flush();
  }
});

/** What became of the volume the folder of backups is on, when that folder was missing. */
type VolumeOpened = { kind: "none" } | { kind: "unlocked"; name: string } | { kind: "dry-run"; name: string } | { kind: "failed"; why: string };

/** Unlocks the volume the folder of backups is on when it is there and locked; nothing when it is not there (its disk not connected). */
const openVolume = Effect.fn("openVolume")(function* (options: TopupOptions) {
  const name = yield* Effect.promise(() => volumeOf(options.backups).catch(() => null));
  if (name === null) return { kind: "none" } satisfies VolumeOpened;
  const volumes = yield* Volumes;
  const state = yield* Effect.result(volumes.state(name));
  if (state._tag === "Failure") return { kind: "failed", why: `could not ask diskutil about the ${name} volume (${state.failure.message})` } satisfies VolumeOpened;
  if (state.success === null || !state.success.locked) return { kind: "none" } satisfies VolumeOpened;
  if (options.dryRun) return { kind: "dry-run", name } satisfies VolumeOpened;
  const password = yield* Effect.result(Effect.tryPromise(() => options.volumePassword?.() ?? Promise.resolve(null)));
  if (password._tag === "Failure") return { kind: "failed", why: `the ${name} volume is locked, and its password could not be read from ${signInsPlace()} (${errorText(password.failure)})` } satisfies VolumeOpened;
  if (password.success === null) return { kind: "failed", why: `the ${name} volume is locked, and no password for it is saved (${VOLUME_SAVE_COMMAND})` } satisfies VolumeOpened;
  const unlocked = yield* Effect.result(volumes.unlock(state.success.uuid, password.success));
  if (unlocked._tag === "Failure") return { kind: "failed", why: `the ${name} volume is locked, and unlocking it failed (${unlocked.failure.message})` } satisfies VolumeOpened;
  options.log(`unlocked the ${name} volume`);
  return { kind: "unlocked", name } satisfies VolumeOpened;
});

/**
 * The runbook's imports from the backup: WeChat's files and the call history out of it (one opening of it; either copy
 * failing never stops the other's), a backup of the archive, the wechat-ios import, the call history's (call-history,
 * then each app's that is switched on), check-data. WeChat's copy that failed is said by why.
 */
const importBackup = Effect.fn("importBackup")(function* (backup: string, options: TopupOptions) {
  const archive = yield* ArchiveCommands;
  const step = (name: string) => (error: { message: string }) => new StepFailed({ step: name, message: error.message });
  const exportsDir = join(options.dataDir, EXPORTS_FOLDER);
  const { wechat, calls } = yield* Effect.tryPromise({
    try: () =>
      withBackup(backup, options.dataDir, { password: options.password }, async (opened) => ({
        wechat: await copyWeChat(opened, exportsDir).catch((error: Error) => ({ why: error.message })),
        calls: await copyCalls(opened, exportsDir).catch((error: Error): CallsCopy => ({ kind: "failed", why: error.message })),
      })),
    catch: (error) => step("the copy out of the backup")(error as Error),
  });
  if ("why" in wechat) options.log(`WeChat: not copied (${wechat.why})`);
  else options.log(`WeChat: ${wechat.accounts.length} account(s), ${sizeText(wechat.bytes)} copied into ${wechat.folder.slice(options.dataDir.length + 1)}`);
  if (calls.kind === "copied") options.log(`call history: ${calls.profile.calls} calls copied into ${calls.folder.slice(options.dataDir.length + 1)}`);
  else if (calls.kind === "there" || calls.kind === "failed") options.log(callsText(calls, []));
  yield* archive.archive(["backup", BACKUP_LABEL]).pipe(Effect.mapError(step("the archive's backup")));
  let weChat: { folder: string; printed: string } | { why: string };
  if ("why" in wechat) weChat = wechat;
  else {
    const folder = wechat.folder.slice(options.dataDir.length + 1);
    weChat = { folder, printed: yield* archive.archive(["import", "wechat-ios", wechat.folder]).pipe(Effect.mapError(step(`the import of ${folder}`))) };
  }
  const callImports: Array<{ connector: string; printed: string }> = [];
  if (calls.kind === "copied") {
    const status = yield* archive.archive(["import-status", "--json"]).pipe(Effect.mapError(step("import-status")));
    const report = JSON.parse(status) as Record<"used" | "unused", Array<{ connector: string; enabled: boolean }>>;
    const on = new Set([...report.used, ...report.unused].filter((row) => row.enabled).map((row) => row.connector));
    for (const connector of ["call-history", ...APP_CALLS_IDS].filter((id) => on.has(id))) {
      const said = yield* archive.archive(["import", connector, calls.folder]).pipe(Effect.mapError(step(`the ${connector} import`)));
      callImports.push({ connector, printed: said });
    }
  }
  const check = yield* archive.checkData.pipe(Effect.mapError(step("check-data")));
  return { wechat: weChat, calls: callsText(calls, callImports), check };
});

/** Keeps that `device`'s backup got as far as its passcode now: at once, so a run stopped the moment after is counted too. */
const keepAsked = (options: TopupOptions, device: string): void =>
  keepJson(options.dataDir, ASKED_FILE, { ...keptJson(options.dataDir, ASKED_FILE), [device]: new Date((options.now ?? Date.now)()).toISOString() });

/** Gives `device`'s day's try back: the next run tries at once. */
function forgetAsked(options: TopupOptions, device: string): void {
  const { [device]: given, ...kept } = keptJson(options.dataDir, ASKED_FILE);
  if (given === undefined) return;
  keepJson(options.dataDir, ASKED_FILE, kept);
  options.log("the iPhone is off the cable: today's try is given back, so the next plug-in tries again");
}

/** Sends firstmate a note: whether it went; one that did not is in the log. */
const tell = (options: TopupOptions, id: string, text: string): Effect.Effect<boolean> =>
  (options.tell?.(id, text) ?? Effect.void).pipe(
    Effect.as(true),
    Effect.catch((error) => Effect.sync(() => (options.log(`could not tell firstmate (${id}): ${error.message}`), false))),
  );

/** Tells firstmate how the run ended: a finish, or a failure the first time that day it failed at that stage and the note went. */
const tellResult = Effect.fn("tellResult")(function* (options: TopupOptions, result: { kind: "finished" | "failed"; stage?: string; line: string }) {
  const day = dayKey((options.now ?? Date.now)());
  if (result.kind === "finished") return void (yield* tell(options, `${HEAD}-finished-${day}`, result.line));
  const stage = result.stage!;
  const told = keptJson(options.dataDir, TOLD_FILE);
  if (told[stage] === day) return;
  if (yield* tell(options, `${HEAD}-failed-${stage}-${day}`, result.line)) keepJson(options.dataDir, TOLD_FILE, { ...told, [stage]: day });
});

/** A file of the state folder's, of strings by name; none when it has not been kept. */
function keptJson(dataDir: string, name: string): Record<string, string> {
  const file = join(dataDir, STATE_FOLDER, name);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
}

function keepJson(dataDir: string, name: string, kept: Record<string, string>): void {
  const file = join(dataDir, STATE_FOLDER, name);
  mkdirSync(join(dataDir, STATE_FOLDER), { recursive: true });
  writeFileSync(`${file}.new`, `${JSON.stringify(kept, null, 2)}\n`);
  renameSync(`${file}.new`, file);
}

/** The run's line, kept for firstmate's next report. */
async function keepResult(options: TopupOptions, result: { kind: "finished" | "failed"; line: string }): Promise<void> {
  const file = join(options.dataDir, STATE_FOLDER, LAST_FILE);
  await mkdir(join(options.dataDir, STATE_FOLDER), { recursive: true });
  const kept: LastResult = { at: new Date((options.now ?? Date.now)()).toISOString(), kind: result.kind, line: result.line };
  await writeFile(`${file}.new`, `${JSON.stringify(kept, null, 2)}\n`);
  await rename(`${file}.new`, file);
}
