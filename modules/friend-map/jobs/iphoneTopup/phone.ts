// The phone's side of the top-up (round.ts), through libimobiledevice over the cable: which phones are on the cable now
// (`idevice_id -l`), when the phone itself last counted a backup as done (`ideviceinfo -u <device> -q
// com.apple.mobile.backup -k LastiTunesBackupDate`, the date it moves only once a backup ended in success), whether it
// is unlocked (by the core), and one backup of one into the folder of backups (`idevicebackup2 -u
// <device> backup <folder>`), each line it writes handed on as it comes. Never `--full`: with the phone's backup already in the folder,
// idevicebackup2 sends only what changed. And what its lines say of how it ended (`outcome`), the one place its words
// are read.

import { spawn } from "node:child_process";
import { Context, Effect, Layer } from "effect";
import { jobPath, phoneUnlocked, run, RunFailed, spawnScoped } from "life-archive/sdk/server.ts";

/** What idevicebackup2 prints the moment the phone asks for its passcode (libimobiledevice 1.3 and 1.4). */
export const PASSCODE_PROMPT = "Waiting for passcode to be entered on the device";
const SUCCESS = /^Backup Successful\.$/m;
const RECEIVED = /^Received (\d+) files from device\.$/m;
/** The phone could not be reached: said before anything is asked of it, so a try that ends so took nothing and asked for no passcode. */
const UNREACHED = /No device found|Could not connect to lockdownd|ERROR: Could not start service/;
/** Signs a backup is under way: the passcode asked for, files coming (its progress bar), or a count of them. */
const UNDER_WAY = new RegExp(`${PASSCODE_PROMPT}|Receiving files|Sending files|^\\[[= >]*\\] +\\d+%|${RECEIVED.source}`, "m");
/** The line that says why a backup failed, newest first: its error code, or the error the device or the link gave. */
const FAILURE = /Backup Failed \(Error Code -?\d+\)|ERROR:.*|Could not receive from mobilebackup2.*|Received an error message from device:.*/;

export interface BackupEnd {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export class Phone extends Context.Service<Phone, {
  /** The phones on the cable this moment, by their device ids. */
  readonly listed: Effect.Effect<readonly string[], RunFailed>;
  /** When `device` last counted a backup of itself as done (its LastiTunesBackupDate), in ms; null when it says none. */
  readonly lastBackup: (device: string) => Effect.Effect<number | null, RunFailed>;
  /** Whether `device` is unlocked this moment. */
  readonly unlocked: (device: string) => Effect.Effect<boolean, RunFailed>;
  /** One backup of `device` into `folder` (the folder holding each phone's backup), `onLine` given each line as it comes. */
  readonly backup: (device: string, folder: string, onLine: (line: string) => void) => Effect.Effect<BackupEnd, RunFailed>;
}>()("friend-map/Phone") {}

/** How one try ended. */
export type Outcome =
  | { kind: "done"; files: number | null }
  /** The phone could not be reached, before anything was asked of it: a try again asks for no second passcode. */
  | { kind: "unreached"; why: string }
  | { kind: "failed"; why: string };

/** How a try of idevicebackup2 ended, from its lines and its exit. */
export function outcome(lines: readonly string[], end: BackupEnd): Outcome {
  const text = lines.join("\n");
  if (end.code === 0 && SUCCESS.test(text)) return { kind: "done", files: Number(text.match(RECEIVED)?.[1] ?? NaN) || null };
  const said = lines.toReversed().map((line) => line.match(FAILURE)?.[0]).find(Boolean);
  const last = lines.findLast((line) => !isProgress(line))?.trim();
  const exit = end.signal ? `idevicebackup2 was stopped by ${end.signal}` : end.code === 0 ? "idevicebackup2 never said the backup succeeded" : `idevicebackup2 exited ${end.code}`;
  const why = said ?? (last ? `${exit} (${last})` : exit);
  if (!UNDER_WAY.test(text) && UNREACHED.test(text)) return { kind: "unreached", why: lines.find((line) => UNREACHED.test(line))!.trim() };
  return { kind: "failed", why };
}

/** Seconds from 1970 to 2001, the epoch a plist's numbers for dates count from. */
const APPLE_EPOCH_S = 978_307_200;

/**
 * The date in ideviceinfo's XML answer for one key (`-x -k LastiTunesBackupDate`), in ms: a plist date, or a number of
 * seconds since 2001 as some versions keep it; null when the answer holds no value (the phone was never backed up).
 */
export function backupDateFrom(xml: string): number | null {
  const date = xml.match(/<date>([^<]+)<\/date>/)?.[1];
  if (date) return Number.isNaN(Date.parse(date)) ? null : Date.parse(date);
  const seconds = xml.match(/<(?:integer|real)>([^<]+)<\/(?:integer|real)>/)?.[1];
  return seconds !== undefined && Number.isFinite(Number(seconds)) ? Math.round((Number(seconds) + APPLE_EPOCH_S) * 1000) : null;
}

/** Whether a line is the progress bar idevicebackup2 redraws as files come: many a minute, so the log keeps few. */
export const isProgress = (line: string): boolean => /^\[[= >]*\] +\d+%/.test(line);

/** Where the programs are looked for: this process's PATH, then the places a job's PATH has (Homebrew's among them). */
const programPath = () => [process.env.PATH, jobPath(process.execPath)].filter(Boolean).join(":");

/** libimobiledevice's, run on this machine. */
export const livePhone = Layer.succeed(Phone, {
  listed: run("idevice_id", ["-l"], { env: { ...process.env, PATH: programPath() } }).pipe(
    Effect.map(({ stdout }) => stdout.split("\n").map((line) => line.trim()).filter(Boolean)),
  ),
  lastBackup: (device) =>
    run("ideviceinfo", ["-u", device, "-q", "com.apple.mobile.backup", "-k", "LastiTunesBackupDate", "-x"], { env: { ...process.env, PATH: programPath() } }).pipe(
      Effect.map(({ stdout }) => backupDateFrom(stdout)),
    ),
  unlocked: (device) => phoneUnlocked(device).pipe(Effect.mapError(({ message }) => new RunFailed({ message }))),
  backup: (device, folder, onLine) =>
    Effect.scoped(
      Effect.gen(function* () {
        const env = { ...process.env, PATH: programPath() };
        // Line-buffered (stdbuf), so the passcode's line comes the moment it is written rather than when a buffer fills.
        const { child, exited } = yield* spawnScoped(() =>
          spawn("stdbuf", ["-oL", "-eL", "idevicebackup2", "-u", device, "backup", folder], { env, stdio: ["ignore", "pipe", "pipe"] }),
        );
        // macOS stays awake while it runs (caffeinate ends with it); elsewhere the machine's own settings decide.
        if (process.platform === "darwin" && child.pid) yield* spawnScoped(() => spawn("caffeinate", ["-i", "-w", String(child.pid)], { stdio: "ignore" }));
        let failedToStart: Error | null = null;
        child.on("error", (error) => (failedToStart ??= error));
        for (const stream of [child.stdout!, child.stderr!]) {
          let rest = "";
          stream.setEncoding("utf8").on("data", (chunk: string) => {
            // The progress bar is redrawn after a carriage return: each drawing is a line here.
            const parts = (rest + chunk).split(/\r\n|\r|\n/);
            rest = parts.pop()!;
            for (const part of parts) if (part.trim()) onLine(part.trimEnd());
          });
          stream.on("end", () => rest.trim() && onLine(rest.trimEnd()));
        }
        const end = yield* exited;
        if (failedToStart) return yield* new RunFailed({ message: `could not start idevicebackup2 (through stdbuf): ${(failedToStart as Error).message}` });
        return end;
      }),
    ),
});
