// Habit events: when each habit was done, under the daily tick the dashboard shows.
//
// A ritual day keeps one answer per habit on the owner's list (habits.ts); an event records one doing of a habit on that
// logical date (two pieces of fruit are two events) and when it happened, if that is known. An event always has a done tick above it: recording
// one sets the tick, and a tick cannot be taken back while events remain. Unknown time stays unknown (null), never
// invented: the time comes from the user's words, or, when he states none, from his message's receipt (when he told it,
// which is also kept beside it as received_at: told.ts), or, when he asks for it so, from his own recorded data (with
// where it was read: recordedTime.ts).
import { Result } from "effect";
import { HABIT_REF_SQL } from "./applicability.ts";
import { habitById, type Habit, type Habits, ticked } from "./habits.ts";
import { sha } from "./encoding.ts";
import { reject, type RequiresReview } from "./errors.ts";
import { BASIS_IN, checkSource, TIME_SOURCE_COLUMN, TIME_SOURCE_LIMIT } from "./recordedTime.ts";
import {
  addDays,
  DAY_START_CLOCK,
  fromLocal,
  hhmm,
  isoformatLocal,
  localParts,
  type Micros,
  MICROS_PER_SECOND,
  MORNING_ENDS_HOUR,
  parseDateTime,
  RECEIPT_STAMP,
  ritualDayStart,
  settledClose,
  ZONE_PLACE,
} from "./instants.ts";

export const HABIT_EVENT_SQL = `CREATE TABLE habit_events(
 id TEXT PRIMARY KEY,
 date TEXT NOT NULL REFERENCES rituals(date),
 habit TEXT NOT NULL ${HABIT_REF_SQL},
 done_at TEXT,
 basis TEXT NOT NULL CHECK(${BASIS_IN}),
 ${TIME_SOURCE_COLUMN},
 CHECK((done_at IS NULL) = (basis = 'unknown'))
);
CREATE INDEX idx_habit_events_date ON habit_events(date);
CREATE INDEX idx_habit_events_habit_done_at ON habit_events(habit,done_at);`;

/**
 * How an event's time is known: the user said or clearly implied it (`user_stated`; "just now" is the receipt of his
 * message, labelled "Received at …" in source_text); his words state none, so it is that message's receipt
 * (`message_received`, the same "Received at …" instant, as for check-ins); read from his own recorded data when he asks
 * for it so (`data_recorded`, with where it was read as time_source: recordedTime.ts); or it is not known (`unknown`, done_at
 * null): his words put it earlier than his message without saying when ("this morning", "yesterday"), or no receipt at all. The store also keeps when each was
 * told (received_at: told.ts).
 */
export const BASES = ["user_stated", "message_received", "data_recorded", "unknown"] as const;
export type EventBasis = (typeof BASES)[number];
export const isBasis = (value: unknown): value is EventBasis => BASES.includes(value as EventBasis);

export interface HabitEvent {
  readonly id: string;
  readonly date: string;
  readonly habit: string;
  readonly done_at: string | null;
  readonly basis: EventBasis;
  /** Where a data_recorded time was read (recordedTime.ts); null, or absent on a store not yet opened for writing, for any other. */
  readonly time_source?: string | null;
  /** When it was told (told.ts): null for an event from before the store kept it. */
  readonly received_at?: string | null;
}

/** The id of the event at `index` of the request `requestId`'s: made from the request, so a retry names the same events, and one removed since is still found in the audit by the request that recorded it. */
export const eventIdOf = (requestId: string, index: number): string => "he_" + sha(`${requestId}:event:${index}`).slice(0, 24);

export { ticked };

/**
 * The habits a ritual_put's patch newly ticks done: each needs its event (a time, or an explicit `unknown`) in the same
 * request, so a time is never left out by accident. Every habit, a seconds habit too (its seconds say how long, not when);
 * a habit the day already has ticked is a restatement.
 */
export const newlyTicked = (habits: Habits, patch: Record<string, unknown>, before: Record<string, unknown> | null): Array<Habit> =>
  habits.filter((habit) => habit.field in patch && ticked(patch, habit) && !ticked(before, habit));

/** The refusal for a habit newly ticked without its event: how to give the time. */
export const needsTime = (habit: Habit): string =>
  `Ticking ${habit.field === habit.id ? habit.id : `${habit.id} (${habit.field})`} needs its time: add events [{"habit":"${habit.id}","done_at":"<offset-bearing instant>","basis":"user_stated"|"message_received"}] (user_stated for a time he stated or clearly implied, "just now" being the instant source_text gives as "Received at …"; with none stated, message_received at that message's receipt, the same "Received at …" instant; data_recorded, with "time_source" naming the data and record, only when he asks for the time to be read from his own recorded data), or {"habit":"${habit.id}","done_at":null,"basis":"unknown"} only when his words put it earlier than his message without saying when (\"this morning\") or no receipt is known`;

/** Leeway for a stated time a little ahead of this machine's clock (a phone's receipt stamp, say). */
export const CLOCK_SKEW = 5 * 60 * MICROS_PER_SECOND;

/** The instant of an offset-bearing timestamp, such as a stored done_at. */
export const microsOf = (stamp: string): Result.Result<Micros, RequiresReview> => {
  const parsed = parseDateTime(stamp.replace("Z", "+00:00"));
  if (Result.isFailure(parsed)) return Result.fail(reject(parsed.failure));
  if (parsed.success.offsetSeconds === null) return Result.fail(reject("Timestamp must include UTC offset"));
  return Result.succeed(parsed.success.micros);
};

/** Whole seconds, the precision a stored instant keeps. */
const second = (micros: Micros): number => Math.floor(micros / MICROS_PER_SECOND);

/**
 * The time rules for an event whose done_at is already a normalised instant (or null): basis agrees with done_at,
 * the instant lies inside its logical date (from its open, DAY_START_CLOCK that day unless the night before moved it,
 * to its close: where that morning's sleep settled it, else up to MORNING_ENDS_HOUR the next, local time), is not
 * in the future, a receipt-time basis names a "Received at" instant in the request's source_text, and a time read
 * from his recorded data names where (checkSource). A ritual item's check (attachments.ts) and a weekly target's entry
 * keep their time by these same rules.
 */
export const checkTime = (
  event: Pick<HabitEvent, "date" | "done_at" | "basis" | "time_source">,
  sourceText: string,
  now: Micros,
): Result.Result<void, RequiresReview> =>
  Result.gen(function* () {
    if ((event.done_at === null) !== (event.basis === "unknown"))
      return yield* Result.fail(reject("An event's done_at is null exactly when its basis is unknown"));
    yield* checkSource(event);
    if (event.done_at === null) return;
    const at = yield* checkInstant(event.date, event.done_at, now);
    if (event.basis === "message_received" && !namesReceipt(sourceText, at))
      return yield* Result.fail(reject(NOT_THE_RECEIPT));
  });

/** `stamp`'s instant when it lies inside ritual date `date` and has passed (as checkTime asks of a done_at, named `name`). */
export const checkInstant = (
  date: string,
  stamp: string,
  now: Micros,
  name = "done_at",
): Result.Result<Micros, RequiresReview> =>
  Result.gen(function* () {
    const at = yield* microsOf(stamp);
    const opens = ritualDayStart(date).micros;
    // While the next morning's sleep is not in, the day may still be his evening past 06:00 (up late), so its close is
    // not known yet: a time to noon is taken, and keeps the date it was given if the sleep then closes that date
    // before it (server/refile.ts moves only what lay between two closes).
    const settled = settledClose(date);
    const closes = settled ?? fromLocal(addDays(date, 1), MORNING_ENDS_HOUR).micros;
    if (at < opens || at >= closes)
      return yield* Result.fail(
        reject(
          `${name} ${stamp} is outside ritual date ${date} (${hhmm(localParts(opens))} that day to ${
            settled === null
              ? `${DAY_START_CLOCK} the next, or up to ${String(MORNING_ENDS_HOUR)}:00 while that morning's sleep is not in`
              : `${hhmm(localParts(settled))} the next, when that morning's sleep closed it`
          }, ${ZONE_PLACE} time)`,
        ),
      );
    if (at > now + CLOCK_SKEW)
      return yield* Result.fail(reject(`${name} is in the future; record only a time that has passed`));
    return at;
  });

export const NOT_THE_RECEIPT =
  "A message_received time must be the receipt instant stated as 'Received at …' in source_text";

/** Whether source_text states `at` as its message's receipt ("Received at …"), to the second. */
export const namesReceipt = (sourceText: string, at: Micros): boolean =>
  [...sourceText.matchAll(RECEIPT_STAMP)]
    .map((m) => microsOf(m[1] as string))
    .some((r) => Result.isSuccess(r) && second(r.success) === second(at));

const EVENT_KEYS = ["habit", "done_at", "basis", "time_source"];

/** The shape of one event in a ritual_put's `events`, before its instant is normalised. */
export const eventInput = (
  value: unknown,
  habits: Habits,
): Result.Result<{ habit: string; done_at: unknown; basis: EventBasis; time_source: string | null }, RequiresReview> => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return Result.fail(reject("Each event is an object with habit, done_at and basis (and time_source with a data_recorded time)"));
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some((k) => !EVENT_KEYS.includes(k)))
    return Result.fail(reject("An event has only habit, done_at, basis and time_source"));
  if (!habitById(habits, row.habit))
    return Result.fail(reject(`Unknown habit; use one of ${habits.map((habit) => habit.id).join(", ") || "the habits added with habit_add (none yet)"}`));
  if (!isBasis(row.basis)) return Result.fail(reject(`basis must be one of ${BASES.join(", ")}`));
  const source = row.time_source ?? null;
  if (source !== null && (typeof source !== "string" || source.trim() === "" || Array.from(source).length > TIME_SOURCE_LIMIT))
    return Result.fail(reject(`time_source must be words of at most ${TIME_SOURCE_LIMIT} characters`));
  return Result.succeed({
    habit: row.habit as string,
    done_at: "done_at" in row ? row.done_at : null,
    basis: row.basis,
    time_source: source === null ? null : (source as string).trim(),
  });
};

/** An event as other local programs read it (bin/ritual-view): done_at in local time with its offset. */
export interface EventView {
  readonly id: string;
  readonly date: string;
  readonly habit: string;
  readonly done_at: string | null;
  readonly basis: EventBasis;
  /** Where a data_recorded time was read; null for any other. */
  readonly time_source: string | null;
  /** When it was told, in local time with its offset; null for an event from before the store kept it. */
  readonly received_at: string | null;
}

export const eventView = (event: HabitEvent): Result.Result<EventView, RequiresReview> =>
  Result.gen(function* () {
    const local = (stamp: string | null | undefined) => (stamp == null ? Result.succeed(null) : Result.map(microsOf(stamp), isoformatLocal));
    return { id: event.id, date: event.date, habit: event.habit, done_at: yield* local(event.done_at), basis: event.basis, time_source: event.time_source ?? null, received_at: yield* local(event.received_at) };
  });
