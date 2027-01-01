// The exports made on this Mac (docs/data.md's "Exports on this Mac"; jobs/macExports/): the collector
// (cuaExports/round.ts) with this Mac's side, its rounds run here, in the export browser (the SDK's exportBrowser, each
// round taking it with its hold):
//
//   npm run module -- friend-map mac-exports <word>, the friend map module's command (../cli.ts), where <word> is:
//
//   (none)              a run: Discord's emailed package fetched (macExports/emailedPackage.ts), notes for firstmate,
//                       downloads taken into the archive and imported, the next plan, and the day's round when it is
//                       due and its plan has something to do
//   --dry-run           says what a run would do, and does nothing
//   status              the schedule, the hosting, the latest rounds, the plan and events, the imports
//   setup [--at 06:00] [--model <model>] [--[no-]rehearse] [--[no-]enable]
//                       puts the playbook and the round's settings in the round's folder, and keeps the daily round's
//                       schedule (off until --enable); run again, it changes only what changed or its flags name
//   nudge               starts a round now (after the captain cleared a stop, say)
//   browser             opens the export browser for the captain, without its DevTools: to sign in to a site, or
//                       clear what a round stopped at; he quits it after, and the next round opens it its own way
//   install             writes the launchd agent (a run every 15 minutes) and loads it; --dry-run prints it
//   round <id>          one round, from the browser's start to its quit (macExports/runner.ts): started by a run or a
//                       nudge, apart from it, never by hand
//   bridge <folder>     the round's bridge (macExports/bridge.ts), an MCP server on its input and output: started by
//                       the round's model, never by hand
//
// Which platforms are made here is the friend map's setting (cuaExports/hosting.ts): a platform whose host is "mac".
// Each line is logged with its time; a run that fails logs an ERROR line and exits 1, and the captain hears once when
// the runs start failing and once when they work again (cuaExports/outage.ts).

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { existsSync, readFileSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Effect, FiberSet, Layer } from "effect";
import {
  archiveCommandsLayer, archiveFolder, exportBrowser, exportBrowserEndpoint, handedLogins, installLaunchAgent, jobNode, jobPath, launchdPlist, localBridgeKeyFile, localTime, LOG_FOLDER, MAIL_KEY, mailAxi, type Notifier, notifierLayer, notify, openExportBrowserByHand, pathSetting, REPO, type RoundBridge, runArchiveFolder, runMain, whileArchiveOpen, BrowserTab,
} from "life-archive/sdk/server.ts";
import { archivePath } from "../server/storage.ts";
import { hosting } from "./cuaExports/hosting.ts";
import { sendUnsent } from "./cuaExports/notes.ts";
import { recordOutcome } from "./cuaExports/outage.ts";
import { EXPORT_PLATFORMS, parseEvents, platform, VAULT_STOPS } from "./cuaExports/plan.ts";
import { exportRound, type ExportSide, nudgeRound, readState, RoundHost, SHARED, writeState } from "./cuaExports/round.ts";
import { askOwner, HANDED, macBridge, serveStdio } from "./macExports/bridge.ts";
import { downloadPlaces } from "./macExports/downloads.ts";
import { fetchEmailedPackage } from "./macExports/emailedPackage.ts";
import { MAC_LABEL, MAC_STATE, macLayer, pruneRuns, readRuns, roundFolder } from "./macExports/host.ts";
import { runRound } from "./macExports/runner.ts";

const LOG_FILE = join(LOG_FOLDER, "mac-exports.log");
const AGENT_FILES = fileURLToPath(new URL("./macExports/agent/", import.meta.url));
const EVERY_SECONDS = 15 * 60;
const NOTES_TITLE = "Life archive exports";
const STATUS = "npm run module -- friend-map mac-exports status";
const NUDGE = "npm run module -- friend-map mac-exports nudge";
/** The model a round runs with unless setup is given one: Claude Code's alias for its latest Sonnet. */
const DEFAULT_MODEL = "sonnet";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  allowNegative: true,
  options: { ...DATA_OPTION, "dry-run": { type: "boolean" }, at: { type: "string" }, model: { type: "string" }, rehearse: { type: "boolean" }, enable: { type: "boolean" } },
});
const command = positionals[0] ?? "run";
const dryRun = values["dry-run"] ?? false;
onlyFor(["run", "setup", "install"], "--dry-run", values["dry-run"], command);
onlyFor(["setup"], "--rehearse", values.rehearse, command);

function log(line: string): void {
  console.log(`${localTime(new Date())} ${line}`);
}

const plain = <A>(work: () => Promise<A>) => Effect.tryPromise({ try: work, catch: (error) => error as Error });

/** Whether a key to the owner's mail is named here: without one, Discord's emailed link is his to open. */
const readsMail = (): boolean => pathSetting(MAIL_KEY) !== undefined;

/** The Mac's side: its own state file, the settings' hosting, no shadow, and how its notes name it. */
const side = (): ExportSide => ({
  host: "mac",
  stateFile: MAC_STATE,
  hosting: hosting(),
  place: {
    name: "this Mac's export browser",
    screen: "in the export browser on his Mac (`npm run module -- friend-map mac-exports browser` in the life archive opens it; quit it after)",
    status: STATUS,
    nudge: NUDGE,
    silent: "Claude Code may be signed out on this Mac (`claude` in a terminal signs it in again), or the export browser could not start",
    fetchesEmailed: readsMail(),
  },
  ownerEvents: Effect.succeed([]),
});

/** The export browser as the settings give it, or why they cannot. */
const theBrowser = (dataDir: string) => Effect.try({ try: () => exportBrowser(dataDir), catch: (error) => error as Error });

const theSetup = Effect.gen(function* () {
  const state = yield* plain(() => readState(archiveFolder(), MAC_STATE));
  if (!state.schedule) return yield* Effect.fail(new Error("the Mac's exports are not set up: run npm run module -- friend-map mac-exports setup"));
  return { schedule: state.schedule };
});

const setup = Effect.gen(function* () {
  const dataDir = archiveFolder();
  const state = yield* plain(() => readState(dataDir, MAC_STATE));
  const at = values.at ?? state.schedule?.at ?? "06:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return yield* Effect.fail(new Error("--at is a time, HH:MM"));
  const schedule = { at, enabled: values.enable ?? state.schedule?.enabled ?? false, model: values.model ?? state.schedule?.model ?? DEFAULT_MODEL };
  yield* Effect.gen(function* () {
    const shared = yield* RoundHost;
    const before = yield* shared.read(SHARED.settings);
    const rehearse = values.rehearse ?? (before ? (JSON.parse(before) as { rehearse?: boolean }).rehearse : undefined) ?? false;
    const files: Array<[string, string]> = [
      [SHARED.playbook, yield* plain(() => readFile(join(AGENT_FILES, SHARED.playbook), "utf8"))],
      [SHARED.settings, `${JSON.stringify({ rehearse }, null, 2)}\n`],
    ];
    for (const [name, text] of files) {
      if ((yield* shared.read(name)) === text) continue;
      if (!dryRun) yield* shared.write(name, text);
      log(`${dryRun ? "would write" : "wrote"} the round folder's ${name}`);
    }
  }).pipe(Effect.provide(macLayer(dataDir, yield* theBrowser(dataDir))));
  if (JSON.stringify(state.schedule) !== JSON.stringify(schedule)) {
    if (!dryRun) yield* plain(() => writeState(dataDir, { ...state, schedule }, MAC_STATE));
    log(`${dryRun ? "would keep" : "kept"} the schedule: ${schedule.enabled ? `daily at ${schedule.at}` : "not daily (--enable)"}, Claude with ${schedule.model}`);
  }
});

const status = Effect.gen(function* () {
  const dataDir = archiveFolder();
  const state = yield* plain(() => readState(dataDir, MAC_STATE));
  if (!state.schedule) return console.log("Not set up: npm run module -- friend-map mac-exports setup.");
  const h = hosting();
  const browser = yield* theBrowser(dataDir);
  console.log(`Rounds on this Mac, ${state.schedule.enabled ? `daily at ${state.schedule.at}` : "not daily (setup --enable)"}, Claude with ${state.schedule.model}; the export browser ${browser.app}, its profile ${browser.profile}.`);
  console.log(`Hosting: ${EXPORT_PLATFORMS.map((p) => `${p.id} ${h.hosts[p.id]}`).join(", ")}.`);
  if (state.outage) console.log(`DOWN since ${localTime(new Date(state.outage.since))} (${state.outage.count} failed runs): ${state.outage.message}`);
  for (const { id, since } of state.unsent ?? []) console.log(`Not taken yet, sent again each run: the note ${id}, since ${localTime(new Date(since))}.`);
  if (state.emailed?.gaveUp) console.log(`Discord's email gave no package: ${state.emailed.gaveUp}.`);
  if (state.emailed?.failingSince) console.log(`Discord's package could not be looked for in the mail, or downloaded, since ${localTime(new Date(state.emailed.failingSince))}.`);
  const records = yield* plain(() => readRuns(roundFolder(dataDir)));
  yield* Effect.gen(function* () {
    const shared = yield* RoundHost;
    const runs = yield* shared.runs;
    console.log(`Latest rounds (${state.rounds.length} in all):`);
    for (const round of state.rounds.slice(-5)) {
      const run = runs.find((r) => r.id === round.run);
      const record = records.find((r) => r.id === round.run);
      console.log(`  ${localTime(new Date(round.at))}  ${round.why}, ${round.run}: ${run ? (run.alive ? "running" : run.failed ? `failed${record?.why ? `: ${record.why}` : ""}` : "ended") : "no record kept"} (its log: ${relative(dataDir, join(roundFolder(dataDir), "runs", `${round.run}.log`))})`);
    }
    console.log(`Settings: ${(yield* shared.read(SHARED.settings))?.trim() ?? "none (setup has not written them)"}`);
    console.log(`Plan:\n${((yield* shared.read(SHARED.plan)) ?? "none yet").trimEnd().split("\n").map((line) => `  ${line}`).join("\n")}`);
    const { events, refused } = parseEvents((yield* shared.read(SHARED.events)) ?? "");
    console.log(`Latest events (${events.length} in all${refused.length ? `, ${refused.length} lines refused` : ""}):`);
    for (const e of events.slice(-15)) {
      const what = [e.from && `from ${e.from}`, e.to && `to ${e.to}`, e.until && `until ${e.until}`, e.stop && `stop: ${e.stop}`, e.files && `${e.files.length} file(s)`].filter(Boolean).join(", ");
      console.log(`  ${localTime(new Date(e.at))}  ${e.kind}${e.platform ? ` ${platform(e.platform).label}` : ""}${what ? ` (${what})` : ""}${e.detail ? `: the round said "${e.detail}"` : ""}`);
    }
  }).pipe(Effect.provide(macLayer(dataDir, browser)));
  console.log(`Imports (${state.imports.length}):`);
  for (const i of state.imports.slice(-10)) console.log(`  ${localTime(new Date(i.at))}  ${i.platform} ${i.ok ? "imported" : "FAILED"} from ${i.folder}: ${i.detail}`);
});

const runOnce = (dataDir: string) =>
  Effect.gen(function* () {
    const { schedule } = yield* theSetup;
    const browser = yield* theBrowser(dataDir);
    const layer = Layer.mergeAll(macLayer(dataDir, browser), archiveCommandsLayer(dataDir), notifierLayer(log, NOTES_TITLE));
    if (!schedule.enabled) log("the daily round is off (setup --enable): only a nudge starts one");
    const mac = side();
    if (readsMail() && mac.hosting.hosts.discord === "mac") {
      yield* fetchEmailedPackage({ dataDir, now: Date.now(), dryRun, log, mail: mailAxi(), downloads: browser.downloads, place: mac.place }).pipe(Effect.provide(layer));
    }
    const result = yield* exportRound({ dataDir, now: Date.now(), dryRun, log, side: mac }).pipe(Effect.provide(layer));
    if (!dryRun) yield* plain(() => pruneRuns(roundFolder(dataDir), Date.now()));
    // A stop at a box the vault answers is firstmate's to mend (its note says so), and one the round asked the captain
    // for itself may be over: neither is a notification for the captain.
    for (const e of result.handled.filter((e) => e.kind === "needs-user" && !VAULT_STOPS.includes(e.stop!) && !e.asked && !dryRun)) {
      notify(`${platform(e.platform!).label} export: the export browser needs you`, `${e.stop}: npm run module -- friend-map mac-exports browser opens it; then ${NUDGE}`);
    }
    log(`${dryRun ? "dry run: " : ""}${result.handled.length} new event${result.handled.length === 1 ? "" : "s"}, ${result.imported.length} import${result.imported.length === 1 ? "" : "s"}; ` +
      `plan: ${result.plan.tasks.map((t) => `${t.do} ${t.platform}`).join(", ") || "nothing today"}${result.started ? `; started the round ${result.started.run}` : ""}`);
  });

function plist(node: string, repo: string): string {
  return launchdPlist({
    label: MAC_LABEL,
    comment: `The exports made on this Mac (${repo}, npm run module -- friend-map mac-exports; docs/data.md's "Exports on this Mac"), every ${EVERY_SECONDS / 60} minutes. Written by npm run module -- friend-map mac-exports install.`,
    program: [node, "--no-warnings", relative(REPO, fileURLToPath(import.meta.url)), "run"],
    repo,
    path: jobPath(node, join(homedir(), ".local", "bin")),
    schedule: { everySeconds: EVERY_SECONDS },
    logFile: LOG_FILE,
  });
}

async function install(): Promise<void> {
  // The agent runs this checkout on its archive: a checkout with none (a worktree, say) would import into nothing.
  const dataDir = archiveFolder();
  if (!existsSync(archivePath(dataDir))) throw new Error(`there is no friend map archive at ${archivePath(dataDir)}: install from the checkout whose archive takes the exports`);
  const text = plist(jobNode(), REPO.replace(/\/$/, ""));
  if (dryRun) return console.log(`Would write ~/Library/LaunchAgents/${MAC_LABEL}.plist:\n${text}`);
  console.log(`Wrote ${await installLaunchAgent(MAC_LABEL, text)} and loaded it: this Mac's exports every ${EVERY_SECONDS / 60} minutes, logging to ${LOG_FILE}.`);
}

/** The export browser opened for the captain, without its DevTools, unless it runs already. */
async function openForHim(): Promise<void> {
  if ((await openExportBrowserByHand(exportBrowser(archiveFolder()))) === "running") {
    return console.log("The export browser is open already (a round or another job may be running: its window is minimized in the Dock).");
  }
  console.log("Opened the export browser. Sign in or clear what the round stopped at, then quit it (Chrome Beta > Quit): no job can use it while it is open by hand.");
}

/** The round's bridge on this process's input and output, until the round's model closes them; a stop its captain is still finishing is then let go. */
const bridge = (folder: string) => Effect.scoped(Effect.gen(function* () {
  const dataDir = archiveFolder();
  const browser = exportBrowser(dataDir);
  const say = (line: string) => void appendFile(join(folder, "bridge.log"), `${localTime(new Date())} ${line}\n`).catch(() => {});
  let handed: Record<string, string> = {};
  try {
    handed = JSON.parse(readFileSync(join(folder, HANDED), "utf8")) as Record<string, string>;
  } catch {
    // none handed: every fill is refused
  }
  const logins = handedLogins(new Map(Object.entries(handed).map(([site, sealed]) => [site, Buffer.from(sealed, "base64")])), localBridgeKeyFile(), "round");
  let round: RoundBridge | null = null;
  // Made before the stops' fibers, so it runs after them: a stop still waited for has the tab.
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    round?.tabTaken()?.detach();
    say("ended");
  }));
  const run = yield* FiberSet.makeRuntimePromise<Notifier>();
  const served = (round = macBridge({ folder, downloads: downloadPlaces(browser.downloads), since: Date.now(), logins, tab: () => BrowserTab.local(exportBrowserEndpoint(browser), browser.downloads), say,
    ownerStop: (stop) => {
      const asked = askOwner(browser, folder, stop, say);
      return asked && (() => run(asked));
    },
  }));
  say("started");
  yield* plain(() => serveStdio(served, process.stdin, process.stdout));
}).pipe(Effect.provide(notifierLayer(() => {}, NOTES_TITLE))));

const program = Effect.gen(function* () {
  if (command === "run") {
    const dataDir = dryRun ? archiveFolder() : runArchiveFolder({ job: "mac-exports", title: NOTES_TITLE, log });
    yield* sendUnsent({ dataDir, stateFile: MAC_STATE, now: Date.now(), dryRun, log }).pipe(Effect.provide(notifierLayer(log, NOTES_TITLE)));
    const ran = yield* Effect.result(runOnce(dataDir));
    const failure = ran._tag === "Success" ? null : { message: ran.failure.message };
    if (failure) log(`ERROR ${failure.message}`);
    yield* recordOutcome(failure, { dataDir, now: Date.now(), dryRun, log, desktop: notify, job: { stateFile: MAC_STATE, name: "this Mac's exports", status: STATUS, id: "mac-exports" } }).pipe(
      Effect.provide(notifierLayer(log, NOTES_TITLE)),
    );
    if (failure) process.exitCode = 1;
  } else if (command === "status") yield* status;
  else if (command === "setup") yield* setup;
  else if (command === "nudge") {
    const dataDir = archiveFolder();
    yield* theSetup;
    const started = yield* nudgeRound({ dataDir, now: Date.now(), log, side: side() }).pipe(Effect.provide(Layer.mergeAll(macLayer(dataDir, yield* theBrowser(dataDir)), notifierLayer(log, NOTES_TITLE))));
    log(`started a round: ${started.run} (${started.round}; ${STATUS} follows it)`);
  } else if (command === "browser") yield* plain(openForHim);
  else if (command === "install") yield* plain(install);
  else if (command === "round") {
    const id = positionals[1];
    if (!id || !/^run-[0-9a-f]{8}$/.test(id)) return yield* Effect.fail(new Error("round takes the round's id: it is started by a run or a nudge, never by hand"));
    const dataDir = archiveFolder();
    const { schedule } = yield* theSetup;
    process.exitCode = yield* runRound({ id, dataDir, folder: roundFolder(dataDir), browser: yield* theBrowser(dataDir), model: schedule.model, log });
  } else if (command === "bridge") {
    const folder = positionals[1];
    if (!folder || folder !== roundFolder(archiveFolder())) return yield* Effect.fail(new Error("bridge takes the round's folder: it is started by the round's model, never by hand"));
    yield* bridge(folder);
  } else return yield* Effect.fail(new Error(`unknown command ${command}: run, status, setup, nudge, browser, install, round or bridge`));
}).pipe(
  Effect.catch((error: Error) =>
    Effect.sync(() => {
      // The bridge's output is the round's protocol: its errors go to its error stream alone.
      (command === "bridge" ? console.error : log)(`ERROR ${error.message}`);
      process.exitCode = 1;
    }),
  ),
);

await runMain(whileArchiveOpen(program));
