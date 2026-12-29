// The journal habit ticked by the journal itself (module.ts's `work`, beside watch.ts): the habit the list marks
// `journal` (HANDOFF.md's "Journal timestamp as a default check-in") is done on a ritual day once that day's journal is
// filed with an evening entry in it, at that entry's start, so no agent has to remember to tick it after each filing.
//
// What counts (eveningEntry): the earliest source of the day's raw folder, as the journal module's JournalDays gives
// their facts, that is a `journal-source-v1` record of the day (its logical_ritual_date), an entry of his own (a voice
// memo, a call, a typed, dictated or pasted entry: never an import, an attachment or a recording taken for a
// conversation), not a continuation of an earlier one, and begun (sent_at) in the day's evening, EVENING_FROM_HOUR to the
// day's close (06:00 the next morning, or where that morning's sleep closed it: src/instants.ts's ritualDayStart), in
// the store's zone. A daytime note never ticks it.
//
// The write (tickRequest) is rituals' one write path, a ritual_put through ritualctl (agents.ts): the habit ticked, the
// day's default check-in at the entry's start (journal_entry_at, which the store applies only while the day has none),
// and the habit's event at that start, `data_recorded`, its time_source naming the source and its start. Its request id
// is made from the source's id (requestIds.ts), so a retry replays; its source_text ends "Received at" the instant the
// archive saw the journal filed. A day whose habit is already reported (done, or not done) or already holds an event of
// it is left alone, so a later entry, a continuation, an edit of the journal or the habit ticked by hand earlier never
// moves it. A source ticks its day again only where a re-file took its tick back (refile.ts) and a later close has it
// that evening's again, under the next id made from it; a tick taken off by hand stays off.
//
// The trigger is the journal module's watch on Journals/<day>.md (JournalDays' changes, the one the day reconcile's
// schedule starts on, which also tells the days a re-file of a moved close moved a source into or out of), the
// re-file itself (refile.ts), and, as the server starts, each of the last CATCH_UP_DAYS ritual days, for a journal filed while
// it was down. One day at a time. Each tick, and each that failed, is said in the server's log.

import { existsSync } from "node:fs";
import { Effect, Option, Result, Semaphore, Stream } from "effect";
import { eventIdOf, microsOf } from "../src/habitEvents.ts";
import { addDays, DAY_START_CLOCK, fromLocal, isoformatLocal, MICROS_PER_SECOND, nowMicros, ritualDate, ritualDayStart, type Micros } from "../src/instants.ts";
import { JournalDays, type JournalSourceFacts } from "../services.ts";
import { ritualctl } from "./agents.ts";
import { refileRequestId, tickRequestId } from "./requestIds.ts";
import { storeFile } from "./view.ts";

/** The hour a ritual day's evening begins, in the store's zone: an entry begun from then until the 06:00 close counts. */
export const EVENING_FROM_HOUR = 18;

/** How many ritual days, today's among them, are looked at as the server starts. */
export const CATCH_UP_DAYS = 7;

/** The schema of a source record the rule reads (rituals' journal contract, HANDOFF.md's "Journal contract"). */
const SOURCE_SCHEMA = "journal-source-v1";

/** The channels of an entry of his own: a voice memo, a call, and what he typed, dictated or pasted (never an import or an attachment). */
const ENTRY_CHANNELS: ReadonlySet<string> = new Set(["voice-memo", "voice-call", "text", "dictation", "paste"]);

/** A source's start (sent_at) as an instant, or null when it has none or it carries no offset. */
const startOf = (source: JournalSourceFacts): Micros | null => {
  if (source.sentAt === null) return null;
  const at = microsOf(source.sentAt);
  return Result.isSuccess(at) ? at.success : null;
};

/** The first evening entry of ritual day `day` among its sources (the rule above), or null when it has none. */
export function eveningEntry(sources: readonly JournalSourceFacts[], day: string): JournalSourceFacts | null {
  const from = fromLocal(day, EVENING_FROM_HOUR).micros;
  const to = ritualDayStart(addDays(day, 1)).micros;
  let first: { source: JournalSourceFacts; at: Micros } | null = null;
  for (const source of sources) {
    if (source.schema !== SOURCE_SCHEMA || source.logicalRitualDate !== day || source.continuationOf !== null) continue;
    if (source.channel === null || !ENTRY_CHANNELS.has(source.channel) || source.recordingKind === "conversation") continue;
    const at = startOf(source);
    if (at === null || at < from || at >= to) continue;
    if (first === null || at < first.at) first = { source, at };
  }
  return first?.source ?? null;
}

/** The habit a journal entry is a doing of, as ritualctl's `habits` gives it. */
interface JournalHabit {
  readonly id: string;
  readonly field: string;
}

/** Where the tick's time was read: the source by its id, and its start. */
const timeSourceOf = (source: JournalSourceFacts): string =>
  source.channel === "voice-memo"
    ? `Voice Memos recording ${source.id}, start ${source.sentAt} (its ${SOURCE_SCHEMA} record sent_at)`
    : `journal source ${source.id} (${[source.channel, source.provider].filter(Boolean).join(", ")}), start ${source.sentAt} (its ${SOURCE_SCHEMA} record sent_at)`;

/** The ritual_put that ticks `habit` on `day` from its first evening entry `source`, the journal seen filed at `seen`, under the request id `requestId` (tickRequestId's). */
export function tickRequest(habit: JournalHabit, day: string, source: JournalSourceFacts, seen: Micros, requestId: string): Record<string, unknown> {
  const timeSource = timeSourceOf(source);
  const stamp = isoformatLocal(Math.floor(seen / MICROS_PER_SECOND) * MICROS_PER_SECOND);
  return {
    op: "ritual_put",
    date: day,
    patch: { [habit.field]: true },
    journal_entry_at: source.sentAt,
    events: [{ habit: habit.id, done_at: source.sentAt, basis: "data_recorded", time_source: timeSource }],
    request_id: requestId,
    source_text:
      `The life archive ticks ${habit.id} for ritual date ${day} as its journal is filed, by the rule that the first evening entry ` +
      `of a ritual date (${String(EVENING_FROM_HOUR).padStart(2, "0")}:00 to its close, ${DAY_START_CLOCK} the next morning or where that morning's sleep closed it) is its doing and its default check-in. ` +
      `That entry is source ${source.id}: ${timeSource}; its time is read from that record, no words of his. ` +
      `Ritual date ${day} as the record gives it (its logical_ritual_date). Received at ${stamp}`,
  };
}

/** What a look at a day did, or would do on a dry run. */
export type TickOutcome =
  | { readonly day: string; readonly state: "ticked" | "would tick"; readonly source: string; readonly at: string }
  | { readonly day: string; readonly state: "no journal habit" | "already ticked" | "recorded not done" | "already timed" | "no evening entry" | "taken off by hand" };

const recordsOf = (answer: unknown): Array<Record<string, unknown>> => ((answer as { records?: unknown })?.records as Array<Record<string, unknown>> | undefined) ?? [];

/**
 * The tick of ritual day `day` from the sources `sources` gives, the journal seen filed at `seen`: written when `apply`,
 * else only said. Reads the store first, so a day already reported reads nothing of the journal.
 */
export const tickDay = (
  folder: string,
  sources: JournalDays["Service"]["sources"],
  day: string,
  seen: Micros,
  apply: boolean,
): Effect.Effect<TickOutcome, Error> =>
  Effect.gen(function* () {
    const habit = recordsOf(yield* ritualctl(folder, { op: "habits" })).find((one) => one.journal === true && one.measure === "tick");
    if (habit === undefined) return { day, state: "no journal habit" } as const;
    const journal: JournalHabit = { id: String(habit.id), field: String(habit.field) };
    const value = recordsOf(yield* ritualctl(folder, { op: "rituals", from: day, to: day }))[0]?.[journal.field];
    if (value === true) return { day, state: "already ticked" } as const;
    if (value === false) return { day, state: "recorded not done" } as const;
    if (recordsOf(yield* ritualctl(folder, { op: "habit_events", from: day, to: day, habit: journal.id })).length > 0) return { day, state: "already timed" } as const;
    const entry = eveningEntry(yield* sources(day), day);
    if (entry === null) return { day, state: "no evening entry" } as const;
    // The entry's earlier ticks, all in the day's audit: one the re-file took back, while a close of the day left the
    // entry out, is made again now that a later close holds it; one taken off by hand is not.
    const audit = (yield* ritualctl(folder, { op: "history", entity: "rituals", id: day })) as ReadonlyArray<Record<string, unknown>>;
    const requests = new Set(audit.map((change) => String(change.request_id)));
    let nth = 1;
    while (requests.has(refileRequestId(eventIdOf(tickRequestId(entry, nth), 0), "untick"))) nth++;
    const requestId = tickRequestId(entry, nth);
    if (requests.has(requestId)) return { day, state: "taken off by hand" } as const;
    if (apply) yield* ritualctl(folder, tickRequest(journal, day, entry, seen, requestId));
    return { day, state: apply ? "ticked" : "would tick", source: entry.id, at: entry.sentAt! } as const;
  });

/**
 * The work over the archive kept at `folder`, with the journal module on: each day whose journal is filed, and the last
 * `catchUp` days (CATCH_UP_DAYS unless a test's) as it starts, ticked as tickDay says, one at a time. Never fails: a tick
 * that breaks is said, and the next goes on. Nothing while the archive has no rituals store.
 */
export const journalTicks = (folder: string, journal: JournalDays["Service"], log: (line: string) => void, catchUp = CATCH_UP_DAYS): Effect.Effect<void> =>
  Effect.gen(function* () {
    const one = yield* Semaphore.make(1);
    const tick = (day: string, why: string) =>
      one.withPermits(1)(
        Effect.gen(function* () {
          if (!existsSync(storeFile(folder))) return;
          const outcome = yield* tickDay(folder, journal.sources, day, yield* nowMicros, true);
          if (outcome.state === "ticked") log(`the journal habit of ${day} ticked from ${outcome.source}, at its start ${outcome.at} (${why})`);
        }).pipe(
          Effect.catch((error: Error) => Effect.sync(() => log(`the journal habit of ${day} could not be ticked (${why}): ${error.message}`))),
          Effect.catchDefect((defect) => Effect.sync(() => log(`the journal tick of ${day} broke: ${defect instanceof Error ? defect.message : String(defect)}`))),
        ),
      );
    const startUp = Effect.gen(function* () {
      const today = ritualDate(yield* nowMicros);
      for (let back = catchUp - 1; back >= 0; back--) yield* tick(addDays(today, -back), "caught up as the server started");
    });
    const filed = journal.changes.pipe(Stream.runForEach((day) => tick(day, "its journal was filed")));
    yield* Effect.all([filed, startUp], { concurrency: "unbounded", discard: true });
  });

/** The work as the module runs it: over the journal module's days when it is on, else nothing. */
export const journalTickWork = (folder: string, log: (line: string) => void = (line) => console.log(`[rituals] ${line}`)): Effect.Effect<void> =>
  Effect.gen(function* () {
    const journal = yield* Effect.serviceOption(JournalDays);
    if (Option.isSome(journal)) yield* journalTicks(folder, journal.value, log);
  });
