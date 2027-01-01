// The Eight Sleep routine's command (the sleep module's cli.ts hands it `npm run module -- sleep eight-sleep ...`;
// docs/eight-sleep-routine.md):
//
//   run [--dry-run]       the routine's own run, as launchd's every 15 minutes (round.ts): the mail searched for a new
//                         export, filed when one has come; --dry-run says what it would do
//   status                the state: a filing under way, a stop, what was filed
//   resume                clears a stop, once someone has looked at why
//   install [--dry-run]   writes the launchd agent (local.life-archive-eight-sleep, every 15 minutes) with its launcher
//   uninstall             unloads and deletes them; the state and the exports stay
//
// Each line is logged with its time; a run that stops logs an ERROR line, raises a macOS notification and tells
// firstmate which step (the notifier, through the SDK). A run that crashes tells firstmate too, once a day.

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Cause } from "effect";
import {
  archiveCommandsLayer, archiveFolder, CORE_FILE, Effect, installLaunchAgent, jobNode, Layer, localTime, LOG_FOLDER, mailAxi, notifierLayer, notify, pathSetting, removeLaunchAgent, REPO, runArchiveFolder, runMain,
} from "life-archive/sdk/server.ts";
import { buildLauncher, LAUNCHER, plist } from "./live.ts";
import { MAIL_KEY_SETTING } from "./mail.ts";
import { crashed, type RoundOptions, watchRound } from "./round.ts";
import { LAUNCHD_LABEL, readState, stateFile, writeState } from "./state.ts";

const LOG_FILE = join(LOG_FOLDER, "eight-sleep.log");
const TITLE = "Life archive: Eight Sleep's export";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION, "dry-run": { type: "boolean" } } });
const command = positionals[1] ?? "run";
const dryRun = values["dry-run"] ?? false;
onlyFor(["run", "install"], "--dry-run", values["dry-run"], command);

function log(line: string): void {
  console.log(`${localTime(new Date())} ${line}`);
}

/** A run's options, on the archive's folder (said as launchd's failures are, when none is named). */
const optionsFor = (): RoundOptions => {
  const dataDir = dryRun ? archiveFolder() : runArchiveFolder({ job: "eight-sleep", title: TITLE, log });
  return { dataDir, now: Date.now(), dryRun, log, mail: mailAxi(MAIL_KEY_SETTING) };
};

const watch = Effect.suspend(() => {
  const options = optionsFor();
  return watchRound(options).pipe(
    Effect.provide(Layer.mergeAll(archiveCommandsLayer(options.dataDir), notifierLayer(log, TITLE))),
    Effect.flatMap(({ did, quiet }) =>
      Effect.sync(() => {
        // A run that finds nothing to do says so only when asked to look (a dry run), not every 15 minutes.
        if (!quiet || dryRun) log(`${dryRun ? "dry run: " : ""}${did}`);
        if (did.startsWith("stopped at") && !dryRun) notify(TITLE, did);
      }),
    ),
  );
});

async function status(): Promise<void> {
  const dataDir = archiveFolder();
  const state = await readState(dataDir);
  console.log(`State ${stateFile(dataDir)}; every run searches the mail for an export newer than the last.`);
  console.log(state.halt ? `STOPPED at "${state.halt.step}" on ${state.halt.at}: ${state.halt.why}` : "Not stopped.");
  if (state.filing) console.log(`Filing the export of ${state.filing.arrivedAt} (message #${state.filing.mail}) in ${state.filing.folder}.`);
  if (state.searchFailing) console.log(`The mail could not be read since ${state.searchFailing.since}.`);
  for (const filed of state.filed.slice(-5)) console.log(`Filed: ${filed.folder} (message #${filed.mail} of ${filed.arrivedAt}), imported ${filed.importedAt}.`);
}

async function resume(): Promise<void> {
  const dataDir = archiveFolder();
  const state = await readState(dataDir);
  console.log(state.halt ? `Cleared the stop at "${state.halt.step}" (${state.halt.at}): the next run goes on.` : "It was not stopped.");
  await writeState(dataDir, { ...state, halt: null });
}

async function install(): Promise<void> {
  // The launcher runs this checkout on its archive: a checkout with none (a worktree, say) would watch no mail.
  const dataDir = archiveFolder();
  if (!existsSync(join(dataDir, CORE_FILE))) throw new Error(`there is no ${CORE_FILE} in ${dataDir}: install from the checkout whose archive keeps the nights`);
  if (!pathSetting(MAIL_KEY_SETTING)) throw new Error(`the routine has no key to the mail: write ${MAIL_KEY_SETTING}=<the file it is in> into .env.local first (modules/sleep/docs/eight-sleep-routine.md's "Installing it")`);
  const text = plist({ node: jobNode(), repo: REPO.replace(/\/$/, ""), logFile: LOG_FILE });
  if (dryRun) return console.log(`Would build ${LAUNCHER} and write ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist:\n${text}`);
  await buildLauncher();
  const file = await installLaunchAgent(LAUNCHD_LABEL, text);
  console.log(`Wrote ${file} and loaded it: every 15 minutes it watches the mail for an export, logging to ${LOG_FILE}. It needs no permission of its own.`);
}

async function uninstall(): Promise<void> {
  const had = await removeLaunchAgent(LAUNCHD_LABEL);
  console.log(`${had ? "Unloaded and deleted" : "There was no"} ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist; deleted ${LAUNCHER}. Its state (${stateFile(archiveFolder())}) and the exports stay.`);
}

const COMMANDS: Record<string, () => Promise<void>> = { status, resume, install, uninstall };

const program = Effect.gen(function* () {
  if (command === "run") return yield* watch;
  const work = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (!work) return yield* Effect.fail(new Error(`unknown command ${command}: run, ${Object.keys(COMMANDS).join(", ")}`));
  yield* Effect.tryPromise({ try: work, catch: (error) => error as Error });
}).pipe(
  // Every cause but a signal's interrupt: a thrown bug is a crash too.
  Effect.catchCause((cause) => {
    if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
    const why = (Cause.squash(cause) as Error).message;
    log(`ERROR ${why}`);
    process.exitCode = 1;
    return command === "run" && !dryRun ? crashed({ now: Date.now(), log }, why).pipe(Effect.provide(notifierLayer(log, TITLE))) : Effect.void;
  }),
);

await runMain(program);
