// Runs a command once the archive's volume is open, in its own place (docs/locked-volume.md):
//
//   node server/volume/when-open.ts --log <file> [--page] [--backup <label>] -- <command> [arguments]
//
// Every launchd agent of an archive on a locked volume starts through it (jobs.ts's launchdPlist writes it so), and so
// can any other program that keeps its data there, as the chat bridges do. It waits, writing nothing but its own lines
// to launchd's log, which is off the volume; then this very process becomes the command (execve), so launchd, the
// job's launcher and the permissions macOS gave that launcher see one process from first to last. The command writes its
// log to <file>, on the volume.
//
// It waits for the archive's folder on the volume too, which is not there until the archive is moved in: that folder
// under its own name is what starts everything (docs/locked-volume.md's "Setting one up").
//
// --page is the server's: it serves the page that takes the passphrase meanwhile (lockPage.ts), sends the notice of a
// restart (notice.ts), and once open starts the NAS backup's agent <label> when its time passed while it was locked.

import "../onPinnedNode.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { Deferred, Effect } from "effect";
import { run } from "../childProcess.ts";
import { archivePage, archiveUrl, archiveVolume, isFolderRefusal, namedArchiveFolder, onVolume, refuseLocked } from "../dataHome.ts";
import { runMain } from "../effectRuntime.ts";
import { localTime } from "../jobs.ts";
import { logFolder } from "../machine.ts";
import { desktopNotes, phoneNotes } from "../notifier/notifier.ts";
import { liveWork, serveLockPage } from "./lockPage.ts";
import { openedSince, tellOnce } from "./notice.ts";
import { clearOldTemporary, workOnVolume } from "./onVolume.ts";
import { untilFolder, untilOpen } from "./untilOpen.ts";
import { type ArchiveVolume, isOpen } from "./volume.ts";

const { values, positionals: command } = parseArgs({
  allowPositionals: true,
  options: { log: { type: "string" }, page: { type: "boolean" }, backup: { type: "string" } },
});
if (process.platform !== "darwin") {
  console.error("when-open.ts waits for a macOS volume, and this is not a Mac: run the command itself");
  process.exit(2);
}
if (!values.log || command.length === 0) {
  console.error("say what to run: when-open.ts --log <file> [--page] [--backup <label>] -- <command> [arguments]");
  process.exit(2);
}

const log = (line: string): void => console.log(`${localTime(new Date())} ${line}`);
/** What this start of the Mac has been told, beside the waiting's own log. */
const TOLD = join(logFolder(), "locked-notice.json");
const thisStart = (): string => execFileSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8" }).trim();

/** Serves the page until the archive's folder is there on the open volume, and tells the owner's phone of one that was locked; whether the folder was there as the volume opened. */
const withPage = (volume: ArchiveVolume, folder: string): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const unlocked = yield* Deferred.make<void>();
    const work = liveWork(volume, folder);
    const { is } = yield* work.state;
    log(`the archive's volume is ${is}: the page at ${archivePage()} answers`);
    yield* serveLockPage({ port: Number(new URL(archiveUrl()).port || 80), work, log, opened: Effect.asVoid(Deferred.succeed(unlocked, undefined)) });
    const opened = Effect.race(untilOpen(volume), Deferred.await(unlocked));
    // One that waits for its first passphrase, or for its data, is its owner's own doing.
    if (is === "locked" || is === "unmounted") {
      yield* Effect.forkScoped(Effect.race(tellOnce({ file: TOLD, start: thisStart(), page: archivePage(), phone: phoneNotes(log), here: desktopNotes(log, "Life archive"), log }), opened));
    }
    yield* opened;
    openedSince(TOLD, thisStart());
    return yield* untilFolder(volume, folder, log);
  }).pipe(Effect.scoped);

/** Starts the NAS backup when its time passed while the archive was locked; launchd leaves one already running, or waiting as this did, as it is. */
const makeUpBackup = (label: string, folder: string): Effect.Effect<void> =>
  Effect.gen(function* () {
    // Loaded only now: they read the archive's settings, which are on the volume.
    const { backupMissed } = yield* Effect.promise(() => import("../archive/missedBackup.ts"));
    const { readNasStatus } = yield* Effect.promise(() => import("../archive/nasBackup.ts"));
    if (!backupMissed(yield* Effect.promise(() => readNasStatus(folder)), new Date())) return;
    yield* run("/bin/launchctl", ["kickstart", `gui/${process.getuid!()}/${label}`]).pipe(
      Effect.tap(() => Effect.sync(() => log("the NAS backup's time passed while the archive was locked: started it now"))),
      Effect.catch((failed) => Effect.sync(() => log(`the NAS backup missed while the archive was locked could not be started: ${failed.message}`))),
    );
  });

/** Waits until the archive may be used; whether it was locked until now, so that a backup may have been missed. */
const ready = (volume: ArchiveVolume, folder: string): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const wasOpen = isOpen(volume);
    if (values.page && wasOpen) openedSince(TOLD, thisStart());
    if (wasOpen && existsSync(folder)) return false;
    let wasThere: boolean;
    if (values.page) wasThere = yield* withPage(volume, folder);
    else {
      if (!wasOpen) log("waiting: the archive is locked");
      yield* untilOpen(volume);
      wasThere = yield* untilFolder(volume, folder, log);
    }
    log(`the archive is open: its log goes on in ${values.log}`);
    return !wasOpen && wasThere;
  });

try {
  const volume = archiveVolume();
  if (volume) {
    const folder = namedArchiveFolder()!;
    const wasLocked = await runMain(ready(volume, folder));
    refuseLocked();
    if (wasLocked && values.backup) await runMain(makeUpBackup(values.backup, folder).pipe(Effect.catchCause((cause) => Effect.sync(() => log(`could not tell whether a NAS backup was missed: ${cause}`)))));
  }
  workOnVolume();
  if (volume && values.page) clearOldTemporary(onVolume()!);
  mkdirSync(dirname(values.log), { recursive: true, mode: 0o700 });
} catch (error) {
  log(isFolderRefusal(error) ? error.message : (error as Error).stack ?? String(error));
  process.exit(1);
}
// The shell opens the log and is then replaced in turn: node cannot point its own output at a file.
process.execve!("/bin/sh", ["sh", "-c", 'exec "$@" >>"$0" 2>&1', values.log, ...command], process.env);
