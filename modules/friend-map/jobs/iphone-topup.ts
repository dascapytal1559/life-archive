// A top-up of the iPhone's backup over the cable, then the imports that read it (iphoneTopup/round.ts says each step; the
// import runbook's "From an iPhone backup"), run by the iPhone's cable trigger when the phone is plugged in, and
// again at its looks and once a locked phone is unlocked (the core's `npm run iphone -- on-cable`, with ["friend-map", "iphone-topup"] in settings.json's iphone.onCable):
//
//   npm run module -- friend-map iphone-topup <word>, the friend map module's command (../cli.ts), where <word> is:
//
//   (none)                a run: nothing at all printed, exit 0, when there is nothing to do (the disk is not connected,
//                         the iPhone is not on the cable within the wait, or its own last backup, matching the
//                         folder's, is today's); nothing printed either, exit 75 (PHONE_LOCKED_EXIT), when a backup is
//                         due and the iPhone is locked, so the trigger runs it again at the unlock; else its lines, each beginning "iphone-topup": "started", "passcode"
//                         (the moment the phone asks for it: type it), then one "finished" (exit 0) or "failed" (exit 1,
//                         among them a phone taken off the cable mid-run, and a locked volume of backups it could not
//                         unlock) line, kept for `status`; the passcode's and the last line go to firstmate too (the
//                         notifier), a crash's "failed" line among them
//     --wait <seconds>    how long to look for the iPhone on the cable (default 10; 0 looks once)
//     --dry-run           says what a run would do, and backs up and imports nothing
//     --backups <folder>  the folder holding each phone's backup (default Finder's, ~/Library/Application Support/MobileSync/Backup)
//     --looks             the time of day the trigger is to look at a phone left on the cable: just past midnight
//   status                how the backup going now is (its stage, overall percent and last movement: iphoneTopup/live.ts),
//                         then the last run's line, with when it ran
//     --json              the same as JSON: { "running": <running.json, or null>, "alive": <whether its run is going>, "last": <last.json, or null> }
//
// Each run logs to ~/Library/Logs/LifeArchive/iphone-topup.log, with idevicebackup2's own lines.

import { DATA_OPTION } from "life-archive/sdk/command.ts";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Cause, Effect, Layer } from "effect";
import { archiveCommandsLayer, archiveFolder, dayKey, expandHome, isAlive, localTime, LOG_FOLDER, Notifier, notifierLayer, PHONE_LOCKED_EXIT, runMain } from "life-archive/sdk/server.ts";
import { backupPassword } from "../connectors/backupPassword.ts";
import { finderBackups } from "../connectors/iphoneBackup.ts";
import { running, runningText } from "./iphoneTopup/live.ts";
import { livePhone } from "./iphoneTopup/phone.ts";
import { HEAD, lastResult, LOOK, STATE_FOLDER, topupRun } from "./iphoneTopup/round.ts";
import { liveVolumes, savedVolumePassword } from "./iphoneTopup/volume.ts";

const LOG_FILE = join(LOG_FOLDER, "iphone-topup.log");
const TITLE = "Life archive: the iPhone's backup";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { ...DATA_OPTION, "dry-run": { type: "boolean" }, wait: { type: "string" }, looks: { type: "boolean" }, backups: { type: "string" }, json: { type: "boolean" } },
});
const command = positionals[0] ?? "run";
const notes = notifierLayer(log, TITLE);
const tell = (id: string, text: string) => Effect.flatMap(Notifier, (notifier) => notifier.note(id, text)).pipe(Effect.provide(notes));

function log(line: string): void {
  try {
    mkdirSync(LOG_FOLDER, { recursive: true });
    appendFileSync(LOG_FILE, `${localTime(new Date())} ${line}\n`);
  } catch {
    // The log is a help, not the result: a run goes on without it.
  }
}

const program = Effect.gen(function* () {
  if (positionals.length > 1 || (command !== "run" && command !== "status")) return yield* Effect.fail(new Error(`unknown command ${positionals.join(" ")}: status, or none for a run`));
  if (values.looks) return console.log(LOOK);
  const dataDir = yield* Effect.try({ try: archiveFolder, catch: (error) => error as Error });
  if (command === "status") {
    const last = yield* Effect.promise(() => lastResult(dataDir));
    const now = yield* Effect.promise(() => running(join(dataDir, STATE_FOLDER)));
    if (values.json) return console.log(JSON.stringify({ running: now, alive: now !== null && isAlive(now.pid), last }, null, 2));
    if (now) console.log(runningText(now, Date.now()));
    console.log(last ? `${last.at} ${last.line}` : `${HEAD}: no top-up has run yet`);
    return;
  }
  const wait = Number(values.wait ?? 10);
  if (!Number.isFinite(wait) || wait < 0) return yield* Effect.fail(new Error(`--wait takes seconds, not ${values.wait}`));
  const result = yield* topupRun({
    dataDir,
    backups: values.backups ? expandHome(values.backups) : finderBackups(homedir()),
    waitMs: wait * 1000,
    dryRun: values["dry-run"] ?? false,
    password: backupPassword(),
    volumePassword: savedVolumePassword(),
    say: (line) => console.log(line),
    tell,
    log,
  }).pipe(Effect.provide(Layer.mergeAll(livePhone, liveVolumes, archiveCommandsLayer(dataDir))));
  if (result.kind === "failed") process.exitCode = 1;
  if (result.kind === "locked") process.exitCode = PHONE_LOCKED_EXIT;
}).pipe(
  // Every cause but a signal's interrupt: a thrown bug is a crash too.
  Effect.catchCause((cause) => {
    if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
    const line = `${HEAD} failed: ${(Cause.squash(cause) as Error).message}`;
    console.log(line);
    log(line);
    process.exitCode = 1;
    if (command !== "run" || values["dry-run"]) return Effect.void;
    // One a day, by its id: the trigger may run this several times a day, and a crash may well last.
    return tell(`${HEAD}-failed-crash-${dayKey(Date.now())}`, line).pipe(Effect.catch((error) => Effect.sync(() => log(`could not tell firstmate: ${error.message}`))));
  }),
);

// A signal (firstmate stopping it, say) stops the backup or the import it waits on.
await runMain(program);
