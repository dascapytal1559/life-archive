// The voice journals' command (the journal module's cli.ts hands it every `npm run module -- journal`; README.md;
// docs/features.md, "Voice journals, transcribed overnight"): the voice journals Voice Memos syncs, transcribed as each
// arrives at night, and the day's recordings at bedtime, with the journal, else at 06:00.
//
//   npm run module -- journal              a pass: each recording that has arrived since the ledger began is copied into
//                                          the journal's assets, transcribed (OpenSuperWhisper, then Nemotron when it is
//                                          here), written to the vault's Journals/raw/<date>/, and firstmate told
//   npm run module -- journal --dry-run    says what a pass would do, and does nothing
//   npm run module -- journal status       the ledger: what is done, waiting and failed
//   npm run module -- journal bedtime      asks the agent for the bedtime pass (bedtime.ts): its next pass, which
//                                          `launchctl kickstart` starts, takes every recording still waiting, the
//                                          day's among them; the captain's bedtime routine runs both
//   npm run module -- journal retry <file>
//                                          forgets a failed recording, so the next pass tries it again
//   npm run module -- journal kinds [<file>...]
//                                          read-only: what kind each recording would be taken for, a conversation or a
//                                          monologue, with its score and signals, one JSON line each (kinds.ts;
//                                          --since <time> for those begun since)
//   npm run module -- journal ignore <file>... --reason "<why>"
//                                          leaves these recordings out for good, whatever their date: no pass transcribes,
//                                          files or lists them, nor does `kinds` (ignore.ts, modules/journal/ignore.json);
//                                          Voice Memos' files are never touched
//   npm run module -- journal ignore --list
//                                          the recordings left out, with why and when
//   npm run module -- journal install      writes the launchd agent (each day at 06:00, and whenever Voice Memos' folder
//                                          changes) and loads it, with its launcher, the program Full Disk Access is
//                                          given to, and says what to grant; --dry-run prints it
//   npm run module -- journal uninstall    unloads and deletes the agent and its launcher; the ledger and the journal stay
//
// A pass's folders may be named, to try it on scratch ones: --recordings <folder> (Voice Memos'), --journals <folder>
// (the vault's Journals), --state <folder> (the module's folder in the archive's folder, modules/journal/, where the
// ledger and lock are kept), --nemotron-model <file> and --nemo-speech <folder or program>, and --since <time> for the
// ledger a first pass makes (now, else). With no --state, a pass first takes the ledger over from where it was before
// the journal was a module, once (ledger.ts). A pass the agent starts (its launcher named in LIFE_ARCHIVE_LAUNCHER) takes
// a recording as it arrives only at night, from settings.json's `journal.transcribeOnArrivalFrom` (18:00 unless said)
// until 06:00, and only that night's: those made since the last 06:00 and before the night wait for the bedtime pass
// (the pass that finds a bedtime request) or the next 06:00 pass (arrival.ts); a pass by hand takes all. Either tells
// firstmate a night recording's closing words as soon as OpenSuperWhisper has them, when it runs in that same night (round.ts's arrivedNote).
// Each line is logged with its time; a pass that fails (Full Disk Access not given, say) logs an ERROR line, raises a
// macOS notification (once a day, as the watch may start a pass every minute) and exits 1. The archive's folder is found as every entry point finds it (the core's dataHome.ts,
// through the SDK); nothing here opens archive.sqlite. cli.ts imports sdk/command.ts first (the pinned Node, the
// settings), and this file imports the SDK for the rest.

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  archiveFolder, CORE_FILE, Effect, isoAt, notifierLayer, installLaunchAgent, jobNode, LAUNCHER_ENV, Layer, liveVoiceTools, localTime, LOG_FOLDER, noticeOnceADay, removeLaunchAgent, REPO, runArchiveFolder, runMain,
} from "life-archive/sdk/server.ts";
import { ignoredNames, ignoreFile, ignoreRecordings, readIgnoreList } from "./ignore.ts";
import { arrivalFrom, journalSettings, vaultFolder } from "../../settings.ts";
import { askBedtime, readBedtime } from "./bedtime.ts";
import { kindSettings } from "./kind.ts";
import { recordingKinds } from "./kinds.ts";
import { LEDGER_FILE, ledgerFile, readLedger, saveLedger, STATE_FOLDER } from "./ledger.ts";
import { buildLauncher, LAUNCHER, plist } from "./live.ts";
import { voiceMemosFolder } from "./recordings.ts";
import { grantSteps, LAUNCHD_LABEL, voiceJournalRun } from "./round.ts";

const LOG_FILE = join(LOG_FOLDER, "voice-journal.log");
const TITLE = "Life archive: voice journals";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...DATA_OPTION,
    "dry-run": { type: "boolean" },
    recordings: { type: "string" },
    journals: { type: "string" },
    state: { type: "string" },
    "nemotron-model": { type: "string" },
    "nemo-speech": { type: "string" },
    since: { type: "string" },
    reason: { type: "string" },
    list: { type: "boolean" },
  },
});
const command = positionals[0] ?? "run";
const dryRun = values["dry-run"] ?? false;
onlyFor(["run", "install"], "--dry-run", values["dry-run"], command);

function log(line: string): void {
  console.log(`${localTime(new Date())} ${line}`);
}

function folders() {
  const dataDir = archiveFolder();
  return {
    recordings: values.recordings ?? voiceMemosFolder(homedir()),
    journals: values.journals ?? join(dataDir, vaultFolder(), "Journals"),
    state: values.state ?? join(dataDir, STATE_FOLDER),
  };
}

/** How a recording is told to be a conversation or a monologue: settings.json's `journal.recordingKinds` over the defaults. */
const kinds = () => kindSettings(journalSettings().recordingKinds);

const tools = () =>
  liveVoiceTools({
    // Nemotron's wait for its turn among the big local models, in the job's log.
    say: log,
    ...(values["nemotron-model"] ? { nemotronModel: values["nemotron-model"] } : {}),
    ...(values["nemo-speech"] ? { nemoSpeech: values["nemo-speech"] } : {}),
  });

/** --since as a time, undefined when not given. */
const sinceOption = Effect.suspend(() => {
  const since = values.since ? Date.parse(values.since) : undefined;
  return since !== undefined && Number.isNaN(since) ? Effect.fail(new Error(`--since ${values.since} is not a time`)) : Effect.succeed(since);
});

const showKinds = Effect.gen(function* () {
  const since = yield* sinceOption;
  yield* recordingKinds({
    recordings: folders().recordings,
    kinds: kinds(),
    names: positionals.slice(1),
    ignored: yield* ignoredNames(folders().state),
    ...(since !== undefined ? { since } : {}),
    print: (line) => console.log(JSON.stringify(line)),
  }).pipe(Effect.provide(tools()));
});

const runOnce = Effect.gen(function* () {
  const launcher = process.env[LAUNCHER_ENV];
  const since = yield* sinceOption;
  const where = folders();
  const ignoreFolder = where.state;
  // The agent's passes keep to what arrival.ts gives each (the bedtime pass, everything); one by hand takes every recording.
  // Both tell firstmate a night recording's closing words first, in that same night (round.ts's arrivedNote).
  const who = launcher ? { launcher } : { byHand: true };
  const result = yield* voiceJournalRun({ ...where, ignoreFolder, dryRun, log, kinds: kinds(), arrivalFrom: arrivalFrom(), ...who, ...(since !== undefined ? { since } : {}) }).pipe(
    Effect.provide(Layer.mergeAll(tools(), notifierLayer(log, TITLE))),
  );
  if (result.noAccess) {
    return yield* Effect.fail(new Error(`no Full Disk Access to list Voice Memos' recordings${launcher ? `: grant it to ${launcher}` : ""}`));
  }
  if (result.indexUnreadable) return yield* Effect.fail(new Error(`Voice Memos' index could not be read, so ${result.done.length === 0 ? "nothing was taken" : `nothing more was taken after ${result.done.join(", ")}`} (the log says why)`));
  if (result.ignoreUnreadable) return yield* Effect.fail(new Error(`the ignore list (${ignoreFile(ignoreFolder)}) could not be read, so ${result.done.length === 0 ? "nothing was taken" : `nothing more was taken after ${result.done.join(", ")}`} (the log says why)`));
  if (result.failed.length > 0) return yield* Effect.fail(new Error(`${result.failed.join(", ")} could not be transcribed (the log says why)`));
});

async function status(): Promise<void> {
  const { state } = folders();
  const ledger = await readLedger(state);
  const request = await readBedtime(state, Date.now());
  if (request) console.log(request.asked ? `The bedtime pass is asked for (at ${request.at}): the agent's next pass takes every recording still waiting.` : `A bedtime request is left that no pass will answer: ${request.why}.`);
  if (!ledger) {
    console.log(`No ledger in ${state} yet: the first pass makes one, and transcribes what is recorded from then on.`);
    return;
  }
  console.log(`Ledger ${ledgerFile(state)}, transcribing recordings made from ${ledger.since} on:`);
  for (const [name, entry] of Object.entries(ledger.recordings)) {
    const what = entry.state === "done" ? `done${entry.kind ? ` (a ${entry.kind})` : ""}, raw/${entry.journalDate}/ (${entry.files.join(", ")})${entry.noted ? "" : ", firstmate not yet told"}`
      : entry.state === "in-journal" ? `in the journal already (raw/${entry.journalDate}/), by hand`
      : entry.state === "failed" ? `${entry.attempts === 0 ? "not tried yet" : `failed ${entry.attempts}x`}${entry.lasting ? " (until fixed)" : ""}: ${entry.error}`
      : `waiting since ${entry.since}: ${entry.why}`;
    console.log(`  ${name}: ${what}`);
  }
}

/** The bedtime routine's ask: the request the agent's next pass finds (bedtime.ts). Starting that pass is launchd's, at the routine's word. */
async function bedtime(): Promise<void> {
  const file = await askBedtime(folders().state, Date.now());
  console.log(`Asked (${file}): the agent's next pass takes every recording still waiting, the day's among them (launchctl kickstart gui/$(id -u)/${LAUNCHD_LABEL} starts it now).`);
}

async function retry(name: string | undefined): Promise<void> {
  if (!name) throw new Error("retry needs the recording's file name, as status shows it");
  const { state } = folders();
  const ledger = await readLedger(state);
  const entry = ledger?.recordings[name];
  if (!ledger || !entry) throw new Error(`the ledger has no ${name}`);
  if (entry.state !== "failed") throw new Error(`${name} has not failed (it is ${entry.state})`);
  delete ledger.recordings[name];
  await saveLedger(state, ledger);
  console.log(`${name} is forgotten: the next pass tries it again (launchctl kickstart gui/$(id -u)/${LAUNCHD_LABEL} runs one now).`);
}

async function ignore(names: string[]): Promise<void> {
  const { state } = folders();
  if (values.list) {
    const entries = Object.entries((await readIgnoreList(state)).recordings);
    console.log(entries.length === 0 ? `No recording is ignored (${ignoreFile(state)}).` : `Ignored recordings (${ignoreFile(state)}):`);
    for (const [name, { reason, at }] of entries) console.log(`  ${name}: ${reason} (${at})`);
    return;
  }
  if (names.length === 0) throw new Error("ignore needs the recordings' file names and --reason \"...\" (or --list), as `kinds` shows the names");
  const { added, already } = await ignoreRecordings(state, names, values.reason ?? "", isoAt(Date.now()));
  const ledger = await readLedger(state);
  for (const name of added) console.log(`${name}: ignored; no pass transcribes, files or lists it. The recording itself is untouched.`);
  for (const name of already) console.log(`${name}: was ignored already (its first reason stays).`);
  for (const name of [...added, ...already]) {
    const entry = ledger?.recordings[name];
    if (entry?.state === "done" || entry?.state === "in-journal") console.log(`  note: ${name} is in the journal already (raw/${entry.journalDate}/); ignoring it leaves those files where they are.`);
  }
}

async function install(): Promise<void> {
  // The launcher runs this checkout on its archive: a checkout with none (a worktree, say) would keep its ledger nowhere.
  const dataDir = archiveFolder();
  if (!existsSync(join(dataDir, CORE_FILE))) throw new Error(`there is no ${CORE_FILE} in ${dataDir}: install from the checkout whose archive keeps the journals`);
  const node = jobNode();
  const repo = REPO.replace(/\/$/, "");
  const text = plist({ node, repo, logFile: LOG_FILE, recordings: voiceMemosFolder(homedir()) });
  if (dryRun) {
    console.log(`Would build ${LAUNCHER} and write ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist:\n${text}`);
    return;
  }
  const built = await buildLauncher();
  const file = await installLaunchAgent(LAUNCHD_LABEL, text);
  console.log(`Wrote ${file} and loaded it: each recording Voice Memos syncs to ${voiceMemosFolder(homedir())}, and not deleted, is transcribed into ${join(dataDir, vaultFolder(), "Journals")}, ` +
    `as it arrives from ${arrivalFrom()} until 06:00, and the day's at the bedtime pass (npm run module -- journal bedtime, then launchctl kickstart gui/$(id -u)/${LAUNCHD_LABEL}), else at 06:00, logging to ${LOG_FILE}.`);
  console.log(built === "built"
    ? `Built ${LAUNCHER}. It is a new program to macOS, so it needs Full Disk Access given (again, if it had it):\n  ${grantSteps(LAUNCHER)}`
    : `${LAUNCHER} is unchanged, so it keeps the Full Disk Access it was given; if it has none yet:\n  ${grantSteps(LAUNCHER)}`);
  console.log("The first time it writes into the vault, macOS may ask whether it may \"access files managed by iCloud Drive\": Allow.");
}

async function uninstall(): Promise<void> {
  const had = await removeLaunchAgent(LAUNCHD_LABEL);
  console.log(`${had ? "Unloaded and deleted" : "There was no"} ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist; deleted ${LAUNCHER}. ` +
    `The ledger (${join(archiveFolder(), STATE_FOLDER, LEDGER_FILE)}) and the journal's files stay. Its Full Disk Access entry is the captain's to remove ` +
    "(System Settings > Privacy & Security > Full Disk Access: select life-archive-voice-journal, click -).");
}

const program = Effect.gen(function* () {
  const plain = (work: () => Promise<void>) => Effect.tryPromise({ try: work, catch: (error) => error as Error });
  if (command === "run") {
    // With no archive's folder named, launchd's run says so as its failures do (raised once a day), then exits 2.
    if (!dryRun) runArchiveFolder({ job: "voice-journal", title: TITLE, log });
    yield* runOnce;
  } else if (command === "status") yield* plain(status);
  else if (command === "bedtime") yield* plain(bedtime);
  else if (command === "retry") yield* plain(() => retry(positionals[1]));
  else if (command === "ignore") yield* plain(() => ignore(positionals.slice(1)));
  else if (command === "install") yield* plain(install);
  else if (command === "uninstall") yield* plain(uninstall);
  else if (command === "kinds") yield* showKinds;
  else return yield* Effect.fail(new Error(`unknown command ${command}: run, status, bedtime, retry, kinds, ignore, install or uninstall`));
}).pipe(
  Effect.catch((error: { message: string }) =>
    Effect.sync(() => {
      log(`ERROR ${error.message}`);
      // Started whenever Voice Memos' folder changes: a fault that lasts is shown once a day, and firstmate's notes say the rest.
      if (command === "run" && !dryRun) noticeOnceADay({ mark: "voice-journal.alerted", title: TITLE, message: error.message });
      process.exitCode = 1;
    }),
  ),
);

// A signal (launchd stopping it, say) stops the pass; a recording cut short is done again at the next.
await runMain(program);
