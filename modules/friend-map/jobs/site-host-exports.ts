// The site host's exports, the Mac's side (docs/site-host.md's "Rounds"; jobs/siteHostExports/): the collector
// (cuaExports/round.ts) with the site host's side, its rounds run on the site host's signed-in set:
//
//   npm run module -- friend-map site-host-exports <word>, the friend map module's command (../cli.ts), where <word> is:
//
//   (none)                       a run: notes for firstmate, downloads brought home and imported (or, for a platform it
//                                shadows, kept beside the archive and a dry run of their import), the next plan, the
//                                day's round when it is due, and each shadow whose import succeeded 14 days ago or
//                                more removed (siteHostExports/shadows.ts)
//   --dry-run                    says what a run would do, and does nothing
//   status                       the schedule, the hosting, the latest rounds, the plan and events, the imports
//   setup [--at 06:00] [--model <model>] [--[no-]rehearse] [--[no-]enable]
//                                puts the playbook, the round's rules, its settings and the public half of this
//                                machine's export key in the host's round folder, and keeps the daily round's schedule
//                                (off until --enable); run again, it changes only what changed or its flags name
//   nudge                        starts a round now (after the captain cleared a stop, say)
//   prune-shadows [--dry-run]    removes each shadow export whose import succeeded 14 days ago or more, saying each
//                                and why every other stays; with --dry-run, says what would go and removes nothing
//   install                      writes the launchd agent (a run every 15 minutes) and loads it; --dry-run prints it
//
// Which platforms the site host makes, and which it shadows, is the friend map's setting (cuaExports/hosting.ts): with
// none, it makes nothing, its plan is empty and no round is started. The host is the core's siteHost.signedIn. Each line is logged with its
// time; a run that fails logs an ERROR line and exits 1, and the captain hears once when the runs start failing and
// once when they work again (cuaExports/outage.ts).

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Effect, Layer } from "effect";
import {
  archiveCommandsLayer, archiveFolder, envSetting, installLaunchAgent, jobNode, jobPath, launchdPlist, localTime, LOG_FOLDER, notifierLayer, notify, REPO, RunFailed, runArchiveFolder, runMain, settings,
} from "life-archive/sdk/server.ts";
import { archivePath } from "../server/storage.ts";
import { hosting } from "./cuaExports/hosting.ts";
import { sendUnsent } from "./cuaExports/notes.ts";
import { recordOutcome } from "./cuaExports/outage.ts";
import { EXPORT_PLATFORMS, parseEvents, platform, VAULT_STOPS } from "./cuaExports/plan.ts";
import { exportRound, type ExportSide, nudgeRound, readState, RoundHost, SHARED, writeState } from "./cuaExports/round.ts";
import { ROUND_RULES, roundJson } from "./cuaExports/roundRules.ts";
import { macEvents } from "./macExports/host.ts";
import { lockKeys, SITE_HOST_LABEL, SITE_HOST_STATE, siteHostLayer, takeFills } from "./siteHostExports/host.ts";
import { pruneShadows } from "./siteHostExports/shadows.ts";

const LOG_FILE = join(LOG_FOLDER, "site-host-exports.log");
const STATE_FILE = SITE_HOST_STATE;
const AGENT_FILES = fileURLToPath(new URL("./siteHostExports/agent/", import.meta.url));
const LAUNCHD_LABEL = SITE_HOST_LABEL;
const EVERY_SECONDS = 15 * 60;
const NOTES_TITLE = "Life archive exports";
const STATUS = "npm run module -- friend-map site-host-exports status";
const NUDGE = "npm run module -- friend-map site-host-exports nudge";
/** The model a round runs with unless setup is given one. */
const DEFAULT_MODEL = envSetting("LIFE_ARCHIVE_MODEL");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  allowNegative: true,
  options: { ...DATA_OPTION, "dry-run": { type: "boolean" }, at: { type: "string" }, model: { type: "string" }, rehearse: { type: "boolean" }, enable: { type: "boolean" } },
});
const command = positionals[0] ?? "run";
const dryRun = values["dry-run"] ?? false;
onlyFor(["run", "setup", "prune-shadows", "install"], "--dry-run", values["dry-run"], command);
onlyFor(["setup"], "--rehearse", values.rehearse, command);

function log(line: string): void {
  console.log(`${localTime(new Date())} ${line}`);
}

const plain = <A>(work: () => Promise<A>) => Effect.tryPromise({ try: work, catch: (error) => error as Error });

/** The signed-in key's alias, from the core's settings. */
const theHost = Effect.suspend(() => {
  const host = settings().siteHost.signedIn;
  return host ? Effect.succeed(host) : Effect.fail(new Error("no site host is set: name its signed-in alias in settings.json's siteHost.signedIn (docs/site-host.md)"));
});

/**
 * The site host's side: its own state file, the settings' hosting, and, for what it shadows, the owning host's events:
 * this Mac's, from its round folder (none when the Mac's exports are not set up).
 */
const side = (dataDir: string, signedIn: string): ExportSide => ({
  host: "site-host",
  stateFile: STATE_FILE,
  hosting: hosting(),
  place: { name: "the site host", screen: `in the signed-in browser's view (\`ssh ${signedIn} view on\`, then the link it prints; \`view off\` after)`, status: STATUS, nudge: NUDGE, silent: "their Codex may be signed out (npm run site-host -- round-login signs it in again), or the host is down" },
  ownerEvents: Effect.tryPromise({ try: () => macEvents(dataDir), catch: (error) => new RunFailed({ message: `this Mac's round events could not be read: ${(error as Error).message}` }) }),
});

const theSetup = Effect.gen(function* () {
  const state = yield* plain(() => readState(archiveFolder(), STATE_FILE));
  if (!state.schedule) return yield* Effect.fail(new Error(`the site host's exports are not set up: run npm run module -- friend-map site-host-exports setup`));
  return { schedule: state.schedule, host: yield* theHost };
});

const setup = Effect.gen(function* () {
  const dataDir = archiveFolder();
  const host = yield* theHost;
  const state = yield* plain(() => readState(dataDir, STATE_FILE));
  const at = values.at ?? state.schedule?.at ?? "06:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return yield* Effect.fail(new Error("--at is a time, HH:MM"));
  const model = values.model ?? state.schedule?.model ?? DEFAULT_MODEL;
  if (!model) return yield* Effect.fail(new Error("name the model: --model, or LIFE_ARCHIVE_MODEL in .env.local"));
  const schedule = { at, enabled: values.enable ?? state.schedule?.enabled ?? false, model };
  const keys = yield* plain(() => (dryRun ? Promise.resolve({ publicKey: "", made: false }) : lockKeys(dataDir)));
  if (keys.made) log("made this machine's export key (its private half stays here, in the friend map's folder)");
  yield* Effect.gen(function* () {
    const shared = yield* RoundHost;
    const before = yield* shared.read(SHARED.settings);
    const rehearse = values.rehearse ?? (before ? (JSON.parse(before) as { rehearse?: boolean }).rehearse : undefined) ?? false;
    const files: Array<[string, string]> = [
      [SHARED.playbook, yield* plain(() => readFile(join(AGENT_FILES, SHARED.playbook), "utf8"))],
      [SHARED.settings, `${JSON.stringify({ rehearse }, null, 2)}\n`],
      ["round.json", `${JSON.stringify(roundJson(), null, 2)}\n`],
      ...(keys.publicKey ? [["receiver.pem", keys.publicKey] as [string, string]] : []),
    ];
    for (const [name, text] of files) {
      if ((yield* shared.read(name)) === text) continue;
      if (!dryRun) yield* shared.write(name, text);
      log(`${dryRun ? "would write" : "wrote"} the round folder's ${name}`);
    }
  }).pipe(Effect.provide(siteHostLayer(host, model, dataDir)));
  if (JSON.stringify(state.schedule) !== JSON.stringify(schedule)) {
    if (!dryRun) yield* plain(() => writeState(dataDir, { ...state, schedule }, STATE_FILE));
    log(`${dryRun ? "would keep" : "kept"} the schedule: ${schedule.enabled ? `daily at ${schedule.at}` : "not daily (--enable)"}, Codex with ${schedule.model}`);
  }
});

const status = Effect.gen(function* () {
  const dataDir = archiveFolder();
  const state = yield* plain(() => readState(dataDir, STATE_FILE));
  if (!state.schedule) return console.log("Not set up: npm run module -- friend-map site-host-exports setup.");
  const host = yield* theHost;
  const h = hosting();
  console.log(`Rounds on the site host (${host}), ${state.schedule.enabled ? `daily at ${state.schedule.at}` : "not daily (setup --enable)"}, Codex with ${state.schedule.model}.`);
  console.log(`Hosting: ${EXPORT_PLATFORMS.map((p) => `${p.id} ${h.hosts[p.id]}${h.shadow.includes(p.id) ? " (shadowed here)" : ""}`).join(", ")}.`);
  if (state.outage) console.log(`DOWN since ${localTime(new Date(state.outage.since))} (${state.outage.count} failed runs): ${state.outage.message}`);
  for (const { id, since } of state.unsent ?? []) console.log(`Not taken yet, sent again each run: the note ${id}, since ${localTime(new Date(since))}.`);
  yield* Effect.gen(function* () {
    const shared = yield* RoundHost;
    const runs = yield* shared.runs;
    console.log(`Latest rounds (${state.rounds.length} in all):`);
    for (const round of state.rounds.slice(-5)) {
      const run = runs.find((r) => r.id === round.run);
      console.log(`  ${localTime(new Date(round.at))}  ${round.why}, ${round.run}: ${run ? (run.alive ? "running" : run.failed ? "failed" : "ended") : "no longer kept on the host"}`);
    }
    console.log(`Settings: ${(yield* shared.read(SHARED.settings))?.trim() ?? "none (setup has not written them)"}`);
    console.log(`Plan:\n${((yield* shared.read(SHARED.plan)) ?? "none yet").trimEnd().split("\n").map((line) => `  ${line}`).join("\n")}`);
    const { events, refused } = parseEvents((yield* shared.read(SHARED.events)) ?? "");
    console.log(`Latest events (${events.length} in all${refused.length ? `, ${refused.length} lines refused` : ""}):`);
    for (const e of events.slice(-15)) {
      const what = [e.from && `from ${e.from}`, e.to && `to ${e.to}`, e.until && `until ${e.until}`, e.stop && `stop: ${e.stop}`, e.files && `${e.files.length} file(s)`].filter(Boolean).join(", ");
      console.log(`  ${localTime(new Date(e.at))}  ${e.kind}${e.platform ? ` ${platform(e.platform).label}` : ""}${what ? ` (${what})` : ""}${e.detail ? `: the round said "${e.detail}"` : ""}`);
    }
  }).pipe(Effect.provide(siteHostLayer(host, state.schedule.model, dataDir)));
  console.log(`Imports and shadows (${state.imports.length}):`);
  for (const i of state.imports.slice(-10)) console.log(`  ${localTime(new Date(i.at))}  ${i.platform} ${i.ok ? "taken" : "FAILED"} into ${i.folder}: ${i.detail}`);
});

/** The shadows' prune (siteHostExports/shadows.ts) on this side's records; `sayAll` says why each that stays stays, as the command does. */
const pruneTheShadows = (dataDir: string, sayAll: boolean) =>
  Effect.gen(function* () {
    const state = yield* plain(() => readState(dataDir, STATE_FILE));
    const { verdicts, removed } = yield* plain(() => pruneShadows(dataDir, state.imports, { now: Date.now(), apply: !dryRun, log }));
    if (sayAll) for (const { folder, stays } of verdicts) if (stays !== null) log(`${folder}: stays, as ${stays}`);
    const going = verdicts.filter((v) => v.stays === null).length;
    if (sayAll || going > 0) log(`shadows: ${verdicts.length} kept beside the archive, ${dryRun ? `${going} would go` : `${removed.length} removed`}`);
  });

const runOnce = (dataDir: string) =>
  Effect.gen(function* () {
    const { schedule, host } = yield* theSetup;
    const layer = Layer.mergeAll(siteHostLayer(host, schedule.model, dataDir, ROUND_RULES.logins), archiveCommandsLayer(dataDir), notifierLayer(log, NOTES_TITLE));
    const result = yield* exportRound({ dataDir, now: Date.now(), dryRun, log, side: side(dataDir, host) }).pipe(Effect.provide(layer));
    // The bridge's fills of the vault's logins in the rounds, into the vault's trail, each once.
    if (!dryRun) {
      const state = yield* plain(() => readState(dataDir, STATE_FILE));
      const seen = yield* takeFills(host, dataDir, state.seen);
      if (seen.length > state.seen.length) {
        log(`${seen.length - state.seen.length} fill${seen.length - state.seen.length === 1 ? "" : "s"} of the vault's logins into its trail`);
        yield* plain(() => writeState(dataDir, { ...state, seen }, STATE_FILE));
      }
    }
    yield* pruneTheShadows(dataDir, false);
    for (const e of result.handled.filter((e) => e.kind === "needs-user" && !VAULT_STOPS.includes(e.stop!) && !dryRun)) {
      notify(`${platform(e.platform!).label} export: the site host needs you`, `${e.stop}: in the signed-in browser's view (ssh ${host} view on); the round waits 45 minutes`);
    }
    log(`${dryRun ? "dry run: " : ""}${result.handled.length} new event${result.handled.length === 1 ? "" : "s"}, ${result.imported.length} taken; ` +
      `plan: ${result.plan.tasks.map((t) => `${t.do} ${t.platform}`).join(", ") || "nothing today"}${result.started ? `; started the round ${result.started.run}` : ""}`);
  });

function plist(node: string, repo: string): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `The Mac's side of the site host's exports (${repo}, npm run module -- friend-map site-host-exports; docs/site-host.md's "Rounds"), every ${EVERY_SECONDS / 60} minutes. Written by npm run module -- friend-map site-host-exports install.`,
    program: [node, "--no-warnings", relative(REPO, fileURLToPath(import.meta.url)), "run"],
    repo,
    path: jobPath(node, join(homedir(), ".local", "bin")),
    schedule: { everySeconds: EVERY_SECONDS },
    logFile: LOG_FILE,
  });
}

async function install(): Promise<void> {
  const dataDir = archiveFolder();
  if (!existsSync(archivePath(dataDir))) throw new Error(`there is no friend map archive at ${archivePath(dataDir)}: install from the checkout whose archive takes the exports`);
  const text = plist(jobNode(), REPO.replace(/\/$/, ""));
  if (dryRun) return console.log(`Would write ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist:\n${text}`);
  console.log(`Wrote ${await installLaunchAgent(LAUNCHD_LABEL, text)} and loaded it: the site host's exports every ${EVERY_SECONDS / 60} minutes, logging to ${LOG_FILE}.`);
}

const program = Effect.gen(function* () {
  if (command === "run") {
    const dataDir = dryRun ? archiveFolder() : runArchiveFolder({ job: "site-host-exports", title: NOTES_TITLE, log });
    yield* sendUnsent({ dataDir, stateFile: STATE_FILE, now: Date.now(), dryRun, log }).pipe(Effect.provide(notifierLayer(log, NOTES_TITLE)));
    const ran = yield* Effect.result(runOnce(dataDir));
    const failure = ran._tag === "Success" ? null : { message: ran.failure.message };
    if (failure) log(`ERROR ${failure.message}`);
    yield* recordOutcome(failure, { dataDir, now: Date.now(), dryRun, log, desktop: notify, job: { stateFile: STATE_FILE, name: "the site host's exports", status: STATUS, id: "site-host-exports" } }).pipe(
      Effect.provide(notifierLayer(log, NOTES_TITLE)),
    );
    if (failure) process.exitCode = 1;
  } else if (command === "status") yield* status;
  else if (command === "setup") yield* setup;
  else if (command === "nudge") {
    const { schedule, host } = yield* theSetup;
    const dataDir = archiveFolder();
    const started = yield* nudgeRound({ dataDir, now: Date.now(), log, side: side(dataDir, host) }).pipe(Effect.provide(Layer.mergeAll(siteHostLayer(host, schedule.model, dataDir, ROUND_RULES.logins), notifierLayer(log, NOTES_TITLE))));
    log(`started a round: ${started.run} (${started.round}; ${STATUS} follows it)`);
  } else if (command === "install") yield* plain(install);
  else if (command === "prune-shadows") yield* pruneTheShadows(archiveFolder(), true);
  else return yield* Effect.fail(new Error(`unknown command ${command}: run, status, setup, nudge, prune-shadows or install`));
}).pipe(
  Effect.catch((error: Error) =>
    Effect.sync(() => {
      log(`ERROR ${error.message}`);
      process.exitCode = 1;
    }),
  ),
);

await runMain(program);
