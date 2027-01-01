// The archive's nightly encrypted backup on the NAS (server/archive/nasBackup.ts; docs/data.md's "The NAS copy"):
//
//   npm run nas-backup                  the nightly work (archive/nasNight.ts): each module's on (sdk/server.ts's
//                                       `nightly`: the AI usage module's transcripts, LLM warehouse and T3's filing
//                                       among them); then one snapshot of the archive's folder and friend-map's, one of
//                                       the modules' folders kept for ever alone and one of platform-exports/ (neither
//                                       ever forgotten), then the retention (of the archive's folder's only)
//   npm run nas-backup -- --dry-run     says what it would take, back up and forget, writing nothing
//   npm run nas-backup -- init          puts a new password with the sign-ins (unless one is there) and makes the repository
//   npm run nas-backup -- verify        restic check, reading back a sample, the newest snapshot's databases restored and checked,
//                                       and the newest of the never-forgotten snapshots looked for
//   npm run nas-backup -- status        the last run, from data/backups/nas-backup.json
//   npm run nas-backup -- install       writes the launchd agent (06:00 daily) and loads it; --dry-run prints it
//
// --host <ssh host> uses that host alone; otherwise the settings' nasBackup.hosts, in turn. Each line is logged with its time; a
// failed run logs an ERROR line, raises a macOS notification, is kept in the status file and exits 1 (one with no
// archive's folder named logs and raises it too, then exits 2: jobs.ts's runArchiveFolder). A module's
// nightly work that fails is an ERROR line and makes the run exit 1, the snapshot still made, its line saying whose
// work failed (archive/nasNight.ts).

import "./onPinnedNode.ts";
import "./onSettings.ts";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { archiveFolder, jobNode, REPO } from "./dataHome.ts";
import {
  archiveUnready, findRestic, initRepository, LAUNCHD_LABEL, NAS_HOSTS, OTHER_FOLDERS, plist, reachNas, readNasStatus, recordNasFailure, Restic,
  verifiedWhole, verifyNasBackup,
} from "./archive/nasBackup.ts";
import { runNight } from "./archive/nasNight.ts";
import { passwordStore } from "./archive/nasPassword.ts";
import { runMain } from "./effectRuntime.ts";
import { installLaunchAgent, localTime, LOG_FOLDER, requireLaunchd, runArchiveFolder } from "./jobs.ts";
import { nightlyModules } from "./modules/loader.ts";
import { notify } from "./notifier/notifier.ts";
import { settings } from "./settings.ts";
import { onlyFor, refuseKeptByNpm } from "./trialFlags.ts";

refuseKeptByNpm("nas-backup");

const LOG_FILE = join(LOG_FOLDER, "nas-backup.log");

const { values, positionals } = parseArgs({ allowPositionals: true, options: { "dry-run": { type: "boolean" }, host: { type: "string" } } });
const command = positionals[0] ?? "run";
const dryRun = values["dry-run"] ?? false;
onlyFor(["run", "install"], "--dry-run", values["dry-run"], command);
// launchd's nightly run with no archive's folder named says so as its failures do, not in launchd's log alone.
const dataDir = command === "run" && !dryRun ? runArchiveFolder({ job: "nas-backup", title: "The life archive's NAS backup failed", log }) : archiveFolder();

function log(line: string): void {
  console.log(`${localTime(new Date())} ${line}`);
}

/** restic on the NAS, with the password this archive keeps for it (archive/nasPassword.ts). */
const nasRestic = Effect.gen(function* () {
  const bin = yield* Effect.try({ try: () => findRestic(), catch: (error) => error as Error });
  return new Restic(bin, yield* reachNas(values.host ? [values.host] : NAS_HOSTS), passwordStore());
});

/** Plain work (a file read, the install) in the program, its failure the error itself. */
const plain = <A>(work: () => Promise<A>) => Effect.tryPromise({ try: work, catch: (error) => error as Error });

const program = Effect.gen(function* () {
  if (command === "run") {
    // The modules the settings leave on, as the server loads them, for their nightly work before the snapshot, and every one installed for the snapshot.
    const modules = plain(() => nightlyModules({ switches: settings().modules, pages: settings().pages }));
    const night = yield* runNight({ dataDir, log, dryRun, otherFolders: OTHER_FOLDERS, restic: nasRestic, modules });
    if (night.failed) process.exitCode = 1;
  } else if (command === "init") {
    yield* initRepository({ restic: yield* nasRestic, log });
  } else if (command === "verify") {
    const result = yield* verifyNasBackup({ dataDir, restic: yield* nasRestic, otherFolders: OTHER_FOLDERS, log });
    if (!verifiedWhole(result)) {
      const what = !result.snapshot
        ? "there is no snapshot of the archive's folder on the NAS"
        : result.transcripts.wanted && !result.transcripts.snapshot
          ? "there is no snapshot of the folders kept for ever on the NAS"
          : result.unloadable?.length
            ? "a module could not be loaded, so its folder in the snapshot is not verified: see the lines above"
            : "the newest snapshots are not whole: see the lines above";
      return yield* Effect.fail(new Error(what));
    }
  } else if (command === "status") {
    const status = yield* plain(() => readNasStatus(dataDir));
    console.log(status ? JSON.stringify(status, null, 2) : "No NAS backup has run on this archive yet.");
  } else if (command === "install") {
    yield* plain(install);
  } else {
    return yield* Effect.fail(new Error(`unknown command ${command}: run, init, verify, status or install`));
  }
}).pipe(
  Effect.catch((error: Error) =>
    Effect.promise(async () => {
      log(`ERROR ${error.message}`);
      if (command === "run" && !dryRun) {
        await recordNasFailure(dataDir, error).catch(() => {});
        notify("The life archive's NAS backup failed", error.message);
      }
      process.exitCode = 1;
    }),
  ),
);

// A signal (launchd stopping it, say) stops the restic it waits on, deletes the database copy and lets the lock go.
await runMain(program);

async function install(): Promise<void> {
  // The agent runs this checkout on its archive: a checkout with none (a worktree, say) would back up nothing.
  const unready = archiveUnready(dataDir);
  if (unready) throw new Error(`${unready}: install from the checkout whose archive this backs up, once it has moved`);
  requireLaunchd(LAUNCHD_LABEL);
  findRestic();
  const text = plist({ node: jobNode(), repo: REPO.replace(/\/$/, ""), logFile: LOG_FILE });
  const file = join(homedir(), "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`);
  if (dryRun) {
    console.log(`Would write ${file}:\n${text}`);
    return;
  }
  await installLaunchAgent(LAUNCHD_LABEL, text);
  console.log(`Wrote ${file} and loaded it: ${REPO} backs up to the NAS at 06:00 each day, logging to ${LOG_FILE}.`);
  console.log(`Run it now with: launchctl kickstart gui/${process.getuid?.()}/${LAUNCHD_LABEL}`);
}
