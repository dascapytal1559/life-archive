// One run of the collector, the Mac's side of a host's export rounds (docs/data.md's "Exports on this Mac"; the site
// host's, docs/site-host.md's "Rounds"), every 15 minutes by that host's launchd agent (`npm run module -- friend-map
// mac-exports`, `site-host-exports`):
//
// 1. Reads the events the host's rounds wrote (plan.ts) and sends firstmate a note for each new one it should hear of;
//    stops first, touching nothing, when the round folder has lost the files earlier runs left there (folderLost).
// 2. Takes each export a round downloaded, straight into platform-exports/<platform>/<day>/ in the archive's folder,
//    checks each file's SHA-256 against the round's, and removes the host's copy. Then imports it the runbook's way:
//    exports unpack, a backup, the import, check-data; and tells firstmate.
// 3. Writes the next round's plan, from the events and how far the archive's imports reach.
// 4. Starts the day's round once its time has come (the schedule, kept here) and its plan has something to do, its id
//    put into the plan first, which each event the round writes carries. Tells firstmate once when a round's run failed
//    or ended without its own round event (roundFinished), and when the rounds have not reported for two days while the
//    schedule is on.
//
// A run that fails is outage.ts's; a note not taken, which fails no run, is notes.ts's. What a side has done is kept in
// its own state file in the archive's folder (ExportSide's stateFile), so an event is noted once and an export is taken
// once. Nothing a round wrote is acted on before plan.ts has checked it.

import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Context, Data, Effect } from "effect";
import { ArchiveCommands, atomicWrite, dayKey, type RunFailed, takeLock, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import { runNotes, type UnsentNote } from "./notes.ts";
import type { Outage } from "./outage.ts";
import { type ExportEvent, type ExportHost, type ExportPlan, type Hosting, hostPlan, megabytes, NOTE_HEAD, noteFor, type NotePlace, parseEvents, platform, shadows, signalReminder } from "./plan.ts";

/** The round's files in the host's round folder. */
export const SHARED = { events: "events.jsonl", plan: "plan.json", playbook: "PLAYBOOK.md", settings: "settings.json" } as const;
/** How long the rounds may stay silent before firstmate is told. */
export const SILENT_DAYS = 2;

/** The host the rounds run on (the Mac's macExports/host.ts, the site host's siteHostExports/host.ts), as the collector sees it. */
export class RoundHost extends Context.Service<RoundHost, {
  /** The round folder, as what is said of it names it. */
  readonly folder: string;
  /** A file of the round folder, or null when there is none. */
  readonly read: (name: string) => Effect.Effect<string | null, RunFailed>;
  readonly write: (name: string, text: string) => Effect.Effect<void, RunFailed>;
  /** Copies a download of the host's to `to` on this Mac. */
  readonly copyOut: (download: string, to: string) => Effect.Effect<void, RunFailed>;
  /** Removes the host's copy of a download. */
  readonly removeDownload: (download: string) => Effect.Effect<void, RunFailed>;
  /** The rounds' runs on the host. */
  readonly runs: Effect.Effect<AgentRun[], RunFailed>;
  /** Starts a round, its model told to follow the playbook. Its run id. */
  readonly startRound: Effect.Effect<string, RunFailed>;
}>()("life-archive/RoundHost") {}

/** A round's run on the host. */
export interface AgentRun {
  id: string;
  /** Still working (or waiting at a stop). */
  alive: boolean;
  /** The host says it failed: its model did not start, say. */
  failed: boolean;
}

/** What a side has done, and its schedule, kept between runs. */
export interface CollectorState {
  /** When the daily round starts; none until setup has run. */
  schedule?: Schedule;
  /** The events already handled, by id: noted, and for a download, taken. */
  seen: string[];
  /** Each export taken from the host, and how its import went. */
  imports: ImportRecord[];
  /** Each round started, newest last. */
  rounds: RoundStart[];
  /** How the email of a requested export stands (macExports/emailedPackage.ts); none before one was looked for. */
  emailed?: EmailedState;
  /** The runs failing now, since the first (outage.ts); none while they work. */
  outage?: Outage;
  /** The notes not taken yet, oldest first (notes.ts); none once each was. */
  unsent?: UnsentNote[];
}

/** What was made of the emails answering one request, so each is judged and told of once. */
export interface EmailedState {
  /** The request's event. */
  request: string;
  /** The messages refused, by their numbers in the mail service. */
  refused: number[];
  /** Why the request's own email gave no package: it is not looked for again, and the round's check still takes one opened by hand. */
  gaveUp?: string;
  /** When asking the mail or the download began to fail, while it still does; and whether that was told. */
  failingSince?: string;
  failureTold?: boolean;
}

export interface Schedule {
  /** The daily round's time, HH:MM on this Mac (local). */
  at: string;
  /** Whether the daily round starts by itself (setup --enable); a nudge starts one either way. */
  enabled: boolean;
  /** The model the rounds run with. */
  model: string;
}

export interface RoundStart {
  run: string;
  /** When it was started, as an ISO instant. */
  at: string;
  why: "daily" | "nudge";
  /** Its id in the plan, which each event the round writes carries (none for rounds started before rounds had ids). */
  round?: string;
}

export interface ImportRecord {
  event: string;
  platform: string;
  /** Its folder, from the archive's folder. */
  folder: string;
  at: string;
  ok: boolean;
  /** The import's message counts, or why it failed. */
  detail: string;
}

export interface RoundOptions {
  dataDir: string;
  now: number;
  /** Say what it would do, and do nothing. */
  dryRun?: boolean;
  log?: (line: string) => void;
  /** The host this run collects for. */
  side: ExportSide;
}

/**
 * The host a run collects for: which it is, the file its state is kept in, which platforms it makes (the friend map's
 * settings, hosting.ts), the owning hosts' events for the platforms it shadows (a run that cannot read them plans no
 * shadow, and its own platforms as ever), and how its notes name it.
 */
export interface ExportSide {
  readonly host: ExportHost;
  readonly stateFile: string;
  readonly hosting: Hosting;
  readonly ownerEvents: Effect.Effect<ExportEvent[], RunFailed>;
  /** Its words in the notes. */
  readonly place: NotePlace;
}

/** Where a shadow's export is kept, beside the archive's exports and never imported: platform-exports/.shadow/<host>/. */
export const SHADOW_FOLDER = join("platform-exports", ".shadow");

export interface RoundResult {
  plan: ExportPlan;
  /** The events handled this run. */
  handled: ExportEvent[];
  refused: Array<{ line: number; why: string }>;
  imported: ImportRecord[];
  /** The round this run started, if it started one. */
  started: RoundStart | null;
}

/** How many of the latest rounds are looked at for a run that failed or ended unfinished. */
const ROUNDS_WATCHED = 5;

/**
 * Whether a round reported its end: by a round event of its own id. A round or an event from before rounds had ids has
 * only the old rule, any round event at or after its start, which a later round's end also meets.
 */
export function roundFinished(round: RoundStart, events: ExportEvent[]): boolean {
  return events.some((e) => e.kind === "round" && (round.round && e.round ? e.round === round.round : e.at >= round.at));
}

/** A new round's id, for its plan and its events. */
export const newRoundId = () => `round-${randomBytes(6).toString("hex")}`;

/** Whether the day's round is due: the schedule on, its time come, and no daily round started yet that day. */
export function roundDue(schedule: Schedule | undefined, rounds: RoundStart[], now: number): boolean {
  if (!schedule?.enabled) return false;
  const today = dayKey(now);
  return now >= wallClock(today, schedule.at) && !rounds.some((r) => r.why === "daily" && dayKey(Date.parse(r.at)) === today);
}

export const exportRound = Effect.fn("exportRound")(function* (options: RoundOptions) {
  const host = yield* RoundHost;
  const archive = yield* ArchiveCommands;
  const log = options.log ?? (() => {});
  const side = options.side;
  const notes = yield* runNotes({ dataDir: options.dataDir, stateFile: side.stateFile, now: options.now, log });
  const ids = `${side.host}-exports`;
  const today = dayKey(options.now);
  const state = yield* Effect.promise(() => readState(options.dataDir, side.stateFile));
  const eventsText = yield* host.read(SHARED.events);
  const lost = folderLost(host.folder, state, {
    playbook: (yield* host.read(SHARED.playbook)) !== null,
    settings: (yield* host.read(SHARED.settings)) !== null,
    events: eventsText !== null,
  });
  if (lost) return yield* new FolderLost({ message: lost });
  const { events, refused } = parseEvents(eventsText ?? "");
  for (const { line, why } of refused) log(`events.jsonl line ${line} refused: ${why}`);

  const handled: ExportEvent[] = [];
  const imported: ImportRecord[] = [];
  for (const event of events.filter((e) => !state.seen.includes(e.id))) {
    let taken: ImportRecord | null = null;
    if (event.kind === "downloaded") {
      const record = yield* collect(event, options).pipe(
        // Another collector (the other host's) is taking an export in: this one is taken next run, with nothing said.
        Effect.catchTag("CollectBusy", () => Effect.sync(() => (log(`${event.platform}: another collector is taking an export in; the next run takes this one`), null))),
        Effect.catchTag("CollectFailed", (failed) =>
          Effect.gen(function* () {
            // Nothing was taken from the host: tried again next run, and firstmate told once.
            log(`${event.platform}: ${failed.message}`);
            if (!options.dryRun) yield* notes.note(`${ids}-${event.id}-not-taken`, `${NOTE_HEAD} ${platform(event.platform!).label}: the export ${side.place.name} downloaded could not be taken into the archive's folder (\`${side.place.status}\` says why); the next run tries again.`);
            return null;
          })),
      );
      if (record === null) continue;
      imported.push((taken = record));
      if (!options.dryRun) yield* notes.note(`${ids}-${event.id}`, importNote(event, record, side));
    } else {
      const note = noteFor(event, side.place);
      log(`${event.platform ?? "round"}: ${event.kind}${note ? "" : " (no note)"}`);
      if (note && !options.dryRun) yield* notes.note(`${ids}-${event.id}`, note);
    }
    handled.push(event);
    if (!options.dryRun) {
      yield* Effect.promise(() => updateState(options.dataDir, (newest) => {
        if (taken) newest.imports.push(taken);
        newest.seen.push(event.id);
      }, side.stateFile));
    }
  }

  const lastHeard = events.map((e) => Date.parse(e.at)).sort((a, b) => a - b).at(-1);
  // A host starts no round on a day its plan has nothing to do, so it is waited on only for the rounds it was given.
  const awaitedSince = state.rounds.map((r) => Date.parse(r.at)).find((at) => lastHeard === undefined || at > lastHeard);
  if (state.schedule?.enabled && awaitedSince !== undefined && options.now - awaitedSince > SILENT_DAYS * 86_400_000) {
    const since = lastHeard === undefined ? "ever" : `since ${dayKey(lastHeard)}`;
    log(`the rounds have not reported a round ${since}`);
    if (!options.dryRun) {
      yield* notes.note(`${ids}-silent-${today}`, `${NOTE_HEAD} the export rounds on ${side.place.name} have not reported a round ${since}: ${side.place.silent}. \`${side.place.status}\` in the life archive tells which.`);
    }
  }

  // A round due now gets its id before the plan is written, so the plan the round reads names it; until then the plan
  // keeps the round the plan there names, the latest started (by a nudge since this run began, say).
  const runs = yield* host.runs;
  const due = roundDue(state.schedule, state.rounds, options.now);
  const busy = runs.some((r) => r.alive);
  const coversTo = yield* archive.coversTo;
  const ownerEvents = side.hosting.shadow.length > 0
    ? yield* side.ownerEvents.pipe(Effect.catch((failed) => Effect.sync(() => {
      log(`no shadow this run: the owning hosts' events could not be read: ${failed.message}`);
      return [];
    })))
    : [];
  const planned = hostPlan(side.host, side.hosting, events, ownerEvents, coversTo, today);
  const idle = planned.tasks.length === 0;
  const round = due && !busy && !idle && !options.dryRun ? newRoundId() : undefined;
  const plan = yield* writePlan({ ...planned, ...(round ? { round } : {}) }, options);

  // Signal is the captain's to export by hand; the schedule reminds him when it is due, from one side's runs alone: the
  // Mac's once any platform is made there, else the site host's.
  const reminder = side.host === (Object.values(side.hosting.hosts).includes("mac") ? "mac" : "site-host") ? signalReminder(coversTo, today) : null;
  if (reminder) {
    log("Signal's export is due (on the captain's Mac)");
    if (!options.dryRun) yield* notes.note(reminder.id, reminder.text);
  }

  // The rounds: one whose run failed or ended without reporting its end is told once, by the host's word, never the round's.
  for (const earlier of state.rounds.slice(-ROUNDS_WATCHED)) {
    const run = runs.find((r) => r.id === earlier.run);
    if (!run || run.alive) continue;
    if (!run.failed && roundFinished(earlier, events)) continue;
    log(`the round started ${earlier.at} (${earlier.run}) ${run.failed ? "failed" : "ended without finishing"}`);
    if (!options.dryRun) {
      const when = `${dayKey(Date.parse(earlier.at))} ${timeOfDay(Date.parse(earlier.at))}`;
      yield* notes.note(`${ids}-${earlier.run}-ended`,
        `${NOTE_HEAD} the export round on ${side.place.name} started ${when} ${run.failed ? "failed before it finished (its run failed: its model may not have started)" : "ended without reporting its end"}; ` +
          `\`${side.place.status}\` in the life archive shows why, and \`${side.place.nudge}\` starts another.`);
    }
  }
  let started: RoundStart | null = null;
  if (due) {
    if (busy) log("the day's round is due, but a round is still running");
    else if (idle) log("the day's round is due, but its plan has nothing to do: no round today");
    else if (options.dryRun) log("would start the day's round");
    else {
      started = yield* beginRound(round!, "daily", { ...options, side });
      log(`started the day's round: ${started.run} (${started.round})`);
    }
  }
  return { plan, handled, refused, imported, started } satisfies RoundResult;
});

/**
 * Writes the plan into the round folder, only when it changed. A plan naming no round keeps the round the plan there
 * names. The plan as written.
 */
const writePlan = Effect.fn("writePlan")(function* (next: ExportPlan, options: Pick<RoundOptions, "dryRun" | "log">) {
  const host = yield* RoundHost;
  const current = yield* host.read(SHARED.plan);
  const round = next.round ?? planRound(current);
  const plan: ExportPlan = { ...next, ...(round ? { round } : {}) };
  const text = `${JSON.stringify(plan, null, 2)}\n`;
  if (current === text) return plan;
  options.log?.(`plan for ${plan.today}: ${plan.tasks.map((t) => `${t.do} ${t.platform}`).join(", ") || "nothing"}`);
  if (!options.dryRun) yield* host.write(SHARED.plan, text);
  return plan;
});

/** The round a plan's text names, if it names one. */
function planRound(text: string | null): string | undefined {
  try {
    const round = text === null ? undefined : (JSON.parse(text) as Partial<ExportPlan>).round;
    return typeof round === "string" ? round : undefined;
  } catch {
    return undefined;
  }
}

/** Starts a round whose id the plan names already, and keeps it in the state, newest last. */
const beginRound = Effect.fn("beginRound")(function* (round: string, why: RoundStart["why"], options: Pick<RoundOptions, "dataDir" | "now" | "side">) {
  const run = yield* (yield* RoundHost).startRound;
  const started: RoundStart = { run, at: new Date(options.now).toISOString(), why, round };
  yield* Effect.promise(() => updateState(options.dataDir, (newest) => void newest.rounds.push(started), options.side.stateFile));
  return started;
});

/** Why a nudge started no round: one is still running, or there is no plan yet. */
export class NudgeRefused extends Data.TaggedError("NudgeRefused")<{ readonly message: string }> {}

/**
 * A round now (a host's `nudge`: `npm run module -- friend-map mac-exports nudge`), unless one is still running: the plan
 * the last run wrote, with the new round's id put in, then the round.
 */
export const nudgeRound = Effect.fn("nudgeRound")(function* (options: Pick<RoundOptions, "dataDir" | "now" | "log" | "side">) {
  const host = yield* RoundHost;
  const running = (yield* host.runs).filter((r) => r.alive);
  if (running.length > 0) return yield* new NudgeRefused({ message: `a round is still running (${running.map((r) => r.id).join(", ")}): it goes on by itself once a stop is cleared` });
  const text = yield* host.read(SHARED.plan);
  if (text === null) return yield* new NudgeRefused({ message: "there is no plan yet: the next run writes one, then nudge" });
  const round = newRoundId();
  yield* writePlan({ ...(JSON.parse(text) as ExportPlan), round }, options);
  return yield* beginRound(round, "nudge", options);
});


/** The round folder is not the one setup and the rounds wrote to: nothing was read from it or written to it. */
export class FolderLost extends Data.TaggedError("FolderLost")<{ readonly message: string }> {}

/**
 * Why the round folder is not the one the rounds have used, or null when it looks as they left it: setup's playbook or
 * settings gone once setup has run, or the events gone once some were handled. Taken for a new folder, it would make
 * every past round one that never reported its end, and plan the next from nothing.
 */
export function folderLost(folder: string, state: CollectorState, has: { playbook: boolean; settings: boolean; events: boolean }): string | null {
  const gone: string[] = [];
  if (state.schedule && !has.playbook) gone.push(SHARED.playbook);
  if (state.schedule && !has.settings) gone.push(SHARED.settings);
  if (state.seen.length > 0 && !has.events) gone.push(SHARED.events);
  if (gone.length === 0) return null;
  const before = [state.schedule && "setup put its files there", state.seen.length > 0 && `${state.seen.length} of the rounds' events were handled from it`].filter(Boolean).join(" and ");
  return `the round folder, ${folder}/, has no ${gone.join(", ")}, though ${before}: it is not the folder the rounds have used, ` +
    "so nothing was read from it or written to it.";
}

/** The export could not be taken from the host, which keeps it. */
export class CollectFailed extends Data.TaggedError("CollectFailed")<{ readonly message: string }> {}

/** Another collector holds the exports' lock (COLLECT_LOCK): nothing was taken, and the next run tries again. */
export class CollectBusy extends Data.TaggedError("CollectBusy")<{}> {}

/**
 * The folder whose lock one collector at a time holds while it picks an export's folder, takes its files in and
 * imports it: the Mac's and the site host's collectors run apart, and two exports of one platform's folder (Meta's
 * Facebook and Messenger both go to messenger/) must never pick the same day's folder at once.
 */
export const COLLECT_LOCK = join("platform-exports", ".collecting");

/**
 * Takes a downloaded export into platform-exports/<folder>/<day>/, checked, removes the host's copies, and imports it:
 * how the import went. Fails with CollectFailed while nothing has moved; once the files are in the archive's folder an
 * import that fails is a record of the failure, for the captain to run again by hand.
 */
const collect = (event: ExportEvent, options: RoundOptions) =>
  Effect.scoped(Effect.gen(function* () {
    if (options.dryRun) return yield* collectHeld(event, options);
    const held = yield* takeLock(join(options.dataDir, COLLECT_LOCK));
    if (!held) return yield* new CollectBusy();
    return yield* collectHeld(event, options);
  }));

/** collect, with the exports' lock held (or for a dry run, which takes nothing in). */
const collectHeld = Effect.fn("collect")(function* (event: ExportEvent, options: RoundOptions) {
  const host = yield* RoundHost;
  const archive = yield* ArchiveCommands;
  const log = options.log ?? (() => {});
  const side = options.side;
  const p = platform(event.platform!);
  const files = event.files!;
  const day = event.day ?? dayKey(Date.parse(event.at));
  // A shadow's export is kept beside the archive's, never imported: a dry run of its import says what it holds.
  const shadow = shadows(side.host, side.hosting, p.id);
  /** Where the copies came from, as the log and failures say it. */
  const from = side.place.name;
  const root = shadow ? join(SHADOW_FOLDER, side.host) : "platform-exports";
  const folder = yield* Effect.promise(() => exportFolder(options.dataDir, p.folder, day, files, root));
  const relative = folder.slice(options.dataDir.length + 1);
  log(`${p.id}: ${files.length} file${files.length === 1 ? "" : "s"} (${megabytes(files.reduce((sum, f) => sum + f.bytes, 0))}) into ${relative}`);
  if (options.dryRun) return { event: event.id, platform: p.id, folder: relative, at: new Date(options.now).toISOString(), ok: true, detail: "dry run: nothing taken" };

  yield* Effect.promise(() => mkdir(folder, { recursive: true }));
  for (const file of files) {
    const to = join(folder, file.name);
    if (existsSync(to) && (yield* Effect.promise(() => sha256(to))) === file.sha256) continue;
    const partial = `${to}.part`;
    yield* host.copyOut(file.name, partial).pipe(Effect.mapError((failed) => new CollectFailed({ message: `could not copy ${file.name} out of ${from}: ${failed.message}` })));
    const got = yield* Effect.promise(() => sha256(partial));
    if (got !== file.sha256) {
      yield* Effect.promise(() => rm(partial, { force: true }));
      return yield* new CollectFailed({ message: `${file.name} copied out of ${from} is not the file the round downloaded (its SHA-256 differs)` });
    }
    yield* Effect.promise(() => rename(partial, to));
  }
  // Every file is in the archive's folder and checked: the host's copies go, and the export is the archive's now.
  for (const file of files) {
    yield* host.removeDownload(file.name).pipe(Effect.catch((failed) => Effect.sync(() => log(`${file.name} stays in ${from}'s downloads: ${failed.message}`))));
  }

  const record = (ok: boolean, detail: string): ImportRecord => ({ event: event.id, platform: p.id, folder: relative, at: new Date(options.now).toISOString(), ok, detail });
  const result = yield* Effect.gen(function* () {
    // Meta's zips hold media, which the import reads only unpacked; Discord's package is read as it is.
    if (p.unpack) yield* archive.archive(["exports", "unpack", folder]);
    if (shadow) {
      const printed = yield* archive.archive(["import", p.connector, folder, "--dry-run"]);
      return record(true, `shadow, not imported; a dry run of its import: ${printed.split("\n").find((line) => line.startsWith("Messages:")) ?? printed.trim().split("\n").at(-1) ?? ""}`);
    }
    yield* archive.archive(["backup", `before-import-${p.connector}`]);
    const printed = yield* archive.archive(["import", p.connector, folder]);
    const counts = printed.split("\n").find((line) => line.startsWith("Messages:")) ?? "imported";
    const check = yield* archive.checkData;
    return record(true, `${counts}${check.ok ? " check-data: fine." : ` check-data: ${check.problems} problem${check.problems === 1 ? "" : "s"}.`}`);
  }).pipe(Effect.catch((failed) => Effect.succeed(record(false, `${shadow ? "shadow: " : ""}${failed.message.slice(-300)}`))));
  log(`${p.id}: ${shadow ? (result.ok ? "kept as a shadow" : "its shadow's dry run failed") : result.ok ? "imported" : "import failed"}: ${result.detail}`);
  return result;
});

function importNote(event: ExportEvent, record: ImportRecord, side: ExportSide): string {
  const p = platform(event.platform!);
  const head = `${NOTE_HEAD} ${p.label}:`;
  const status = side.place.status;
  if (record.detail.startsWith("shadow")) {
    return `${head} the shadow export ${side.place.name} downloaded is in ${record.folder} in the archive's folder, not imported: ${record.ok ? record.detail.replace(/^shadow, not imported; /, "") : `its dry run failed (\`${status}\` has the error)`}. ` +
      "Compare it with its owner's export of the same range before the platform moves.";
  }
  if (!record.ok) {
    return `${head} the export ${side.place.name} downloaded is in ${record.folder} in the archive's folder, but its import failed; ` +
      `run it by hand as modules/friend-map/docs/import-runbook.md says (\`${status}\` has the error).`;
  }
  const check = record.detail.match(/check-data: (\d+) problems?\./);
  return `${head} the export ${side.place.name} downloaded is imported, from ${record.folder} (a backup was taken first). ` +
    `${record.detail.match(/^Messages: \d+ new/)?.[0] ?? "Imported"}.` +
    (check ? ` check-data names ${check[1]} problem${check[1] === "1" ? "" : "s"}: run \`npm run check-data\` and fix each.` : " check-data found nothing wrong.");
}

/**
 * The export's folder: platform-exports/<folder>/<day>/, or <day>-2 and on when that is taken by another export. A
 * folder holding only this export's files, each whole one the very file (its SHA-256), is this export's (a run cut
 * short); one holding a file of the same name with other bytes (Discord's package.zip, always so named) is another's,
 * never written over.
 */
export async function exportFolder(dataDir: string, folder: string, day: string, files: ReadonlyArray<{ name: string; sha256: string }>, root = "platform-exports"): Promise<string> {
  const wanted = new Map(files.map((f) => [f.name, f.sha256]));
  for (let n = 1; ; n++) {
    const candidate = join(dataDir, root, folder, n === 1 ? day : `${day}-${n}`);
    if (!existsSync(candidate)) return candidate;
    const there = (await readdir(candidate)).filter((name) => !name.startsWith("."));
    let ours = true;
    for (const name of there) {
      if (wanted.has(name)) ours = (await sha256(join(candidate, name))) === wanted.get(name);
      else ours = files.some((own) => name === `${own.name}.part`);
      if (!ours) break;
    }
    if (ours) return candidate;
  }
}

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file).on("data", (chunk) => hash.update(chunk)).on("error", reject).on("end", () => resolve(hash.digest("hex")));
  });
}

export async function readState(dataDir: string, file: string): Promise<CollectorState> {
  try {
    const state = JSON.parse(await readFile(join(dataDir, file), "utf8")) as Partial<CollectorState>;
    return { ...state, seen: state.seen ?? [], imports: state.imports ?? [], rounds: state.rounds ?? [] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { seen: [], imports: [], rounds: [] };
    throw error;
  }
}

/**
 * Changes the state as it is on disk now, not as a run read it at its start: a nudge may have kept a round since, and
 * `change` adds to what it finds.
 */
export async function updateState(dataDir: string, change: (state: CollectorState) => void, file: string): Promise<void> {
  const state = await readState(dataDir, file);
  change(state);
  await writeState(dataDir, state, file);
}

export async function writeState(dataDir: string, state: CollectorState, stateFile: string): Promise<void> {
  const file = join(dataDir, stateFile);
  await mkdir(join(dataDir, "platform-exports"), { recursive: true });
  await atomicWrite(file, `${JSON.stringify(state, null, 2)}\n`);
}
