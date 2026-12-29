// Workout categories, titles and times. `type` is the category (indexed with date); `title` is a short, glanceable
// label; `started_at` and `ended_at` are when it was done, as far as he said, with how that is known (`basis`).
import { Result } from "effect";
import { reject, type RequiresReview } from "./errors.ts";
import { BASIS_IN, checkSource, TIME_SOURCE_COLUMN } from "./recordedTime.ts";
import { CLOCK_SKEW, checkInstant, microsOf, namesReceipt, NOT_THE_RECEIPT } from "./habitEvents.ts";
import { MICROS_PER_SECOND, type Micros, weekStart } from "./instants.ts";

export const WORKOUT_TITLE_SQL = "ALTER TABLE workouts ADD COLUMN title TEXT;";

/**
 * Version 13: a workout's time in its own fields. Both instants are nullable; `basis` says how they are known as a
 * habit event's does, and is null only on a workout logged before version 13 that no correction has timed yet.
 */
export const WORKOUT_TIME_SQL = `ALTER TABLE workouts ADD COLUMN started_at TEXT;
ALTER TABLE workouts ADD COLUMN ended_at TEXT;
ALTER TABLE workouts ADD COLUMN basis TEXT CHECK(${BASIS_IN});
ALTER TABLE workouts ADD COLUMN ${TIME_SOURCE_COLUMN};`;

/** The fields of a workout that say when it was done. */
export const WORKOUT_TIME_FIELDS = ["started_at", "ended_at", "basis", "time_source"] as const;

/** The refusal for a workout logged without a word on its time: how to give it. */
export const WORKOUT_NEEDS_TIME =
  'Logging a workout needs its time: add "started_at" (and "ended_at" when he gave it) as offset-bearing instants with "basis":"user_stated" for a time he stated or clearly implied ("just finished": the instant source_text gives as "Received at …" as "ended_at"); with none stated, "ended_at" that message\'s receipt with "basis":"message_received"; "basis":"data_recorded" with "time_source" naming the data and record only when he asks for the time to be read from his own recorded data (his location history, say); or "started_at":null,"ended_at":null,"basis":"unknown" only when his words put it earlier than his message without saying when (\"this morning\") or no receipt is known';

const DAY_MICROS = 24 * 3600 * MICROS_PER_SECOND;

/**
 * The time rules of a workout whose instants are already normalised: unknown exactly when neither is given, a stated
 * start (or, with none, a stated end) inside its logical date and passed, an end after its start, within a day of it
 * and passed, and a receipt-time basis naming one of them as source_text's "Received at" (he says "just finished": the
 * end), and a time read from his recorded data naming where (checkSource). A workout from before version 13 keeps a
 * null basis and no times until a correction gives them.
 */
export const checkWorkoutTime = (
  row: { date: string; started_at?: unknown; ended_at?: unknown; basis?: unknown; time_source?: unknown },
  sourceText: string,
  now: Micros,
): Result.Result<void, RequiresReview> =>
  Result.gen(function* () {
    const started = (row.started_at ?? null) as string | null;
    const ended = (row.ended_at ?? null) as string | null;
    const basis = row.basis ?? null;
    const timed = started !== null || ended !== null;
    if (basis === null) {
      if (timed) return yield* Result.fail(reject("A workout's time needs its basis, user_stated, message_received or data_recorded"));
      return yield* checkSource(row);
    }
    if (timed !== (basis !== "unknown"))
      return yield* Result.fail(reject("A workout's basis is unknown exactly when neither started_at nor ended_at is given"));
    yield* checkSource(row);
    if (!timed) return;
    const start = started === null ? null : yield* checkInstant(row.date, started, now, "started_at");
    const end =
      ended === null ? null : start === null ? yield* checkInstant(row.date, ended, now, "ended_at") : yield* microsOf(ended);
    if (start !== null && end !== null) {
      if (end <= start || end - start > DAY_MICROS)
        return yield* Result.fail(reject("ended_at must be after started_at, and within a day of it"));
      if (end > now + CLOCK_SKEW)
        return yield* Result.fail(reject("ended_at is in the future; record only a time that has passed"));
    }
    if (basis === "message_received" && ![start, end].some((at) => at !== null && namesReceipt(sourceText, at)))
      return yield* Result.fail(reject(`${NOT_THE_RECEIPT} (as started_at or ended_at)`));
  });

/** Workouts counted by period: a Monday's week or a month, each with its workouts, active days and count by type. */
export const groupWorkouts = (
  records: ReadonlyArray<Record<string, unknown>>,
  grouping: "week" | "month",
): Array<{ period: string; workouts: number; active_days: number; by_type: Record<string, number> }> => {
  const groups = new Map<string, { workouts: number; days: Set<string>; by_type: Record<string, number> }>();
  for (const r of records) {
    const day = r.date as string;
    const period = grouping === "month" ? day.slice(0, 7) : weekStart(day);
    const entry = groups.get(period) ?? { workouts: 0, days: new Set<string>(), by_type: {} };
    entry.workouts += 1;
    entry.days.add(day);
    entry.by_type[r.type as string] = (entry.by_type[r.type as string] ?? 0) + 1;
    groups.set(period, entry);
  }
  return [...groups.entries()]
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([period, v]) => ({ period, workouts: v.workouts, active_days: v.days.size, by_type: v.by_type }));
};

const CATEGORY_ALIASES: Record<string, string> = {
  "bike ride": "bike",
  cycling: "bike",
  cycle: "bike",
  running: "run",
  jog: "run",
};

/** Lower-case, single-spaced category; a few well-known synonyms fold into one category. Everything else stays open text. */
export const normaliseCategory = (type: string): string => {
  const clean = type.trim().replace(/\s+/g, " ").toLowerCase();
  return CATEGORY_ALIASES[clean] ?? clean;
};

const trimNumber = (n: number): string => String(Number(n.toFixed(2)));

/** Total minutes only when the details state a duration unambiguously; otherwise null (never guessed). */
export const minutesOf = (details: string): number | null => {
  const found = [...details.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|min|m)\b/gi)];
  if (found.length !== 1) return null;
  const [, amount, unit] = found[0] as unknown as [string, string, string];
  return /^h/i.test(unit) ? Number(amount) * 60 : Number(amount);
};

/** Kilometres only when the details state one distance unambiguously; otherwise null. */
export const kilometresOf = (details: string): number | null => {
  const found = [...details.matchAll(/(\d+(?:\.\d+)?)\s*(kilometres?|kilometers?|kms?|k)\b/gi)];
  if (found.length !== 1) return null;
  return Number((found[0] as unknown as [string, string])[1]);
};

const capitalise = (words: string): string => words.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** "Gym Push" / "Bike 30 min" / "Run 8k"; null when the category or details do not settle one. */
export const deriveTitle = (category: string, details: string): string | null => {
  if (/^gym \S+$/.test(category)) return capitalise(category);
  if (category === "bike") {
    const minutes = minutesOf(details);
    return minutes === null ? null : `Bike ${trimNumber(minutes)} min`;
  }
  if (category === "run") {
    const km = kilometresOf(details);
    return km === null ? null : `Run ${trimNumber(km)}k`;
  }
  return null;
};
