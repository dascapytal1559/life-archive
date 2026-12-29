// The Eight Sleep routine's run (docs/eight-sleep-routine.md), by its own launchd agent every 15 minutes: the owner's
// mail searched for an export newer than any it has (mail.ts), whoever asked for it and whenever; one that has come is
// saved, imported and check-data run, and firstmate told. Nothing is asked of Eight Sleep or of the phone: the owner
// taps Download data in the app when he wants an export.
//
// A filing that fails (the export not saved, the backup, the import) stops the routine where it is, and firstmate is
// told which step; it is never tried again in a loop. Once resumed, it goes on from the email it was of (state.ts's
// `filing`), each step done again. A search that fails, or a mail service that does not answer when the export is asked
// for, has changed nothing, so the next run asks again, and firstmate is told once when it has failed for
// MAIL_FAILING_HOURS.
//
// It also says, once, when the connector (../../connectors/eight-sleep) has read nothing for STALE_DAYS, stopped or not:
// its nights would else stop coming with no word. The run's lock (the SDK's takeLock) keeps it to one at a time.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { addDays, ArchiveCommands, dayKey, dayStart, Effect, isoAt, type Mail, moduleDatabaseFile, Notifier, readOnlyAddress, takeLock } from "life-archive/sdk/server.ts";
import { manifest as connector } from "../../connectors/eight-sleep/manifest.ts";
import { SLEEP_DATABASE } from "../../server/db.ts";
import { exportDay } from "../../server/nights.ts";
import { SLEEP } from "../../wire.ts";
import { CONNECTOR, exportFolder, fileExport, findExport, SAVE_STEP } from "./mail.ts";
import { readState, type RoutineState, STATE_FOLDER, writeState } from "./state.ts";

/** How the routine's notes to firstmate begin. */
export const NOTE_HEAD = "Life archive, the Eight Sleep routine:";
/** How far back the mail is searched by a routine that has no export yet. */
export const FIRST_DAYS = 30;
/** How long the mail may fail before firstmate is told. */
export const MAIL_FAILING_HOURS = 6;
/** How long the connector may go without a good read before firstmate is told: past a weekend away from the Mac. */
export const STALE_DAYS = 3;

const DAY_MS = 86_400_000;

export interface RoundOptions {
  dataDir: string;
  now: number;
  dryRun: boolean;
  log: (line: string) => void;
  /** The owner's mail, asked with the routine's own key. */
  mail: Mail;
}

/** What a run did, for its log line; `quiet` when it found nothing to do. */
export interface RoundResult {
  did: string;
  quiet?: boolean;
}

/** What the module's database says: the days of the exports imported, and when the connector last read well (null for a connector never on). */
interface Known {
  exportDays: string[];
  connectorReadAt: number | null;
}

function known(dataDir: string): Known {
  const file = moduleDatabaseFile(dataDir, SLEEP, SLEEP_DATABASE);
  if (!existsSync(file)) return { exportDays: [], connectorReadAt: null };
  const db = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  try {
    const labels = db.prepare("SELECT label FROM source WHERE connector = ? AND status = 'ok'").all(CONNECTOR) as Array<{ label: string }>;
    const read = db.prepare("SELECT last_ok_at AS at FROM connector_state WHERE connector = ?").get(connector.id) as { at: number | null } | undefined;
    return { exportDays: labels.flatMap(({ label }) => exportDay(label) ?? []), connectorReadAt: read?.at ?? null };
  } finally {
    db.close();
  }
}

/**
 * The instant an export's email must be later than to be new: the latest the routine filed, and the end of the latest
 * day of one imported by hand, whose email it never saw; else FIRST_DAYS ago. A day it filed an export of is no
 * reason to pass over a second that comes the same day.
 */
export function newerThan(state: RoutineState, exportDays: readonly string[], now: number): number {
  const filedDays = new Set(state.filed.map(({ folder }) => exportDay(folder)));
  const byHand = exportDays.filter((day) => !filedDays.has(day)).map((day) => dayStart(addDays(day, 1)));
  return Math.max(now - FIRST_DAYS * DAY_MS, ...state.filed.map(({ arrivedAt }) => Date.parse(arrivedAt)), ...byHand);
}

/**
 * What the import's output says it did, its lines of counts in one (the nights new, changed and had; those held back as
 * still being recorded when the export was built; those that took the connector's place; its tallies), without its heading.
 */
export const countsOf = (imported: string): string =>
  imported
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("Imported ") && !line.startsWith("(The same file"))
    .join(" ");

/** One run under the routine's lock, on its state: nothing when another run holds it. */
export const watchRound = (options: RoundOptions): Effect.Effect<RoundResult, never, ArchiveCommands | Notifier> =>
  Effect.scoped(
    Effect.gen(function* () {
      const lock = yield* takeLock(join(options.dataDir, STATE_FOLDER));
      if (!lock) return { did: "nothing: another run is under way", quiet: true };
      const state = yield* Effect.promise(() => readState(options.dataDir));
      const { exportDays, connectorReadAt } = yield* Effect.sync(() => known(options.dataDir));
      if (!options.dryRun) yield* saidStale(options, state, connectorReadAt);
      if (state.halt) return { did: `nothing: stopped at "${state.halt.step}" on ${state.halt.at} until resumed`, quiet: true };
      return yield* watchMail(options, state, newerThan(state, exportDays, options.now));
    }),
  );

const save = (dataDir: string, state: RoutineState) => Effect.promise(() => writeState(dataDir, state));

/** Tells firstmate, and whether the note went: one that did not is logged with its words. */
const note = (options: Pick<RoundOptions, "log">, id: string, text: string): Effect.Effect<boolean, never, Notifier> =>
  Effect.flatMap(Notifier, (notifier) => notifier.note(id, text)).pipe(
    Effect.as(true),
    Effect.catch((error) => Effect.sync(() => (options.log(`ERROR could not tell firstmate (${id}): ${error.message}. The note: ${text}`), false))),
  );

/** Tells firstmate that a run crashed, once a day: an error no step of the routine expected stops no routine and would else be said to the log alone. */
export const crashed = (options: Pick<RoundOptions, "now" | "log">, why: string): Effect.Effect<boolean, never, Notifier> =>
  note(options, `eight-sleep-crashed-${dayKey(options.now)}`, `${NOTE_HEAD} failed: a run crashed: ${why}`);

/** The connector on, and no good read of it for STALE_DAYS: firstmate told, once until it reads again. */
const saidStale = (options: RoundOptions, state: RoutineState, readAt: number | null) =>
  Effect.gen(function* () {
    if (readAt === null || options.now - readAt < STALE_DAYS * DAY_MS || state.staleNoted === readAt) return;
    const told = yield* note(options, `eight-sleep-stale-${readAt}`, `${NOTE_HEAD} Eight Sleep's connector has read no nights since ${isoAt(readAt)}. \`npm run archive -- connectors\` says why; ` +
      `when it says reconnect, the owner connects Eight Sleep again in ChatGPT. Meanwhile an export he taps in the Eight Sleep app brings the nights (modules/sleep/docs/eight-sleep-routine.md).`);
    if (!told) return;
    state.staleNoted = readAt;
    yield* save(options.dataDir, state);
  });

/** Stops the routine at `step`, and tells firstmate which and why. */
const halted = (options: RoundOptions, state: RoutineState, step: string, why: string) =>
  Effect.gen(function* () {
    const at = isoAt(options.now);
    state.halt = { at, step, why };
    yield* save(options.dataDir, state);
    yield* note(options, `eight-sleep-halt-${at}`, `${NOTE_HEAD} failed: stopped at "${step}": ${why}. Nothing more is tried until someone looks and runs \`npm run module -- sleep eight-sleep resume\` (modules/sleep/docs/eight-sleep-routine.md's "When it stops").`);
    options.log(`ERROR stopped at "${step}": ${why}`);
    return { did: `stopped at "${step}"` };
  });

/** The mail not read, a search that failed or an export it did not answer for: asked again by the next run, and firstmate told once it has failed long enough. */
const mailFailed = (options: RoundOptions, state: RoutineState, why: string) =>
  Effect.gen(function* () {
    const failing = (state.searchFailing ??= { since: isoAt(options.now), noted: false });
    if (!failing.noted && options.now - Date.parse(failing.since) >= MAIL_FAILING_HOURS * 3_600_000) {
      failing.noted = yield* note(options, `eight-sleep-search-${failing.since}`, `${NOTE_HEAD} has not been able to read the mail for an export since ${failing.since}: ${why}. Every run tries again.`);
    }
    yield* save(options.dataDir, state);
    return { did: `could not read the mail: ${why}` };
  });

const watchMail = (options: RoundOptions, state: RoutineState, since: number): Effect.Effect<RoundResult, never, ArchiveCommands | Notifier> =>
  Effect.gen(function* () {
    if (!state.filing) {
      const found = yield* Effect.result(findExport(options.mail, since, state.filed.map(({ mail }) => mail)));
      if (found._tag === "Failure") return options.dryRun ? { did: `could not read the mail: ${found.failure.message}` } : yield* mailFailed(options, state, found.failure.message);
      const came = found.success;
      if (options.dryRun) return { did: came ? `would file the export of ${came.at} (message #${came.id})` : `nothing: no export has come since ${isoAt(since)}` };
      if (state.searchFailing) {
        state.searchFailing = null;
        yield* save(options.dataDir, state);
      }
      if (!came) return { did: `nothing: no export has come since ${isoAt(since)}`, quiet: true };
      options.log(`the export came: message #${came.id} of ${came.at}`);
      state.filing = { mail: came.id, arrivedAt: came.at, folder: exportFolder(options.dataDir, came) };
      yield* save(options.dataDir, state);
    } else if (options.dryRun) return { did: `would go on filing the export of ${state.filing.arrivedAt}` };
    const { mail, arrivedAt, folder } = state.filing;
    const filed = yield* Effect.result(fileExport(options.mail, folder, mail));
    if (filed._tag === "Failure") {
      const { failure } = filed;
      if (failure._tag === "FilingFailed") return yield* halted(options, state, failure.step, failure.message);
      return yield* failure.unanswered ? mailFailed(options, state, failure.message) : halted(options, state, SAVE_STEP, failure.message);
    }
    const { imported, checkData } = filed.success;
    state.filed.push({ mail, arrivedAt, folder, importedAt: isoAt(options.now) });
    state.filing = null;
    state.searchFailing = null;
    yield* save(options.dataDir, state);
    yield* note(options, `eight-sleep-filed-${mail}`, `${NOTE_HEAD} Eight Sleep's export of ${arrivedAt} is filed in ${folder} and imported (${countsOf(imported)}); ` +
      `check-data ${checkData.ok ? "found nothing wrong" : `names ${checkData.problems} problem(s) to fix`}. ` +
      `Its email (message #${mail}) is to be archived if it is still in the inbox (the mail is only read from here).`);
    return { did: `filed and imported the export of ${arrivedAt} into ${folder}` };
  });
