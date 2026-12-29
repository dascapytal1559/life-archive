// The daily ritual's habits: a list each person sets, kept as data in their own store (schema version 14), never in
// code. A habit has an id (fixed once made), the field a day's record and a request's patch use for it (its id, unless
// the store was moved from columns that named it otherwise), a name for its row and a word for one doing of it, how it
// is measured (a tick, or seconds held), the first day it is asked (null: from the start) and the last (null: still
// asked), a clock time it is due by within its day, whether a journal entry is a doing of it, and its place on the page.
//
// A day is still one record to every request and audit row, `{date, checkins, notes, <field>: value | null, ...}`, as
// it was when each habit was a column: the store composes it from `rituals` (its check-ins and notes) and
// `habit_answers` (one row per day and habit answered), and writes it back the same way. No answer stays no answer: a
// missing row, never a false.
import { Effect, Result } from "effect";
import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type { SqlError } from "effect/sql/SqlError";
import { reject, type RequiresReview } from "./errors.ts";
import { DAY_START_HOUR, earliestStop, parseDate } from "./instants.ts";

export const MEASURES = ["tick", "seconds"] as const;
export type Measure = (typeof MEASURES)[number];
export const isMeasure = (value: unknown): value is Measure => MEASURES.includes(value as Measure);

export interface Habit {
  readonly id: string;
  /** The key a day's record and a request's patch use for it: its id, unless moved from a column named otherwise. */
  readonly field: string;
  /** Its row's name ("Water"). */
  readonly name: string;
  /** One doing of it, as the calendar says it ("Glass of water"); its name when null. */
  readonly doing: string | null;
  readonly measure: Measure;
  /** The first logical date it is asked; null for from the start. A day before it takes no answer. */
  readonly since: string | null;
  /** The last logical date it is asked, once stopped; null while it is asked. A day after it takes no answer. */
  readonly until: string | null;
  /** "HH:MM": done at or after this clock time within its day (06:00 to 06:00) is late; null for no deadline. */
  readonly due_by: string | null;
  /** A journal entry is a doing of it (the journal check-in option): at most one habit. */
  readonly journal: boolean;
  readonly position: number;
}

/** The store's habits, by id (code-point order: the order every derived answer lists them in). */
export type Habits = ReadonlyArray<Habit>;

/** A habit's id or field: lower-case letters, digits and underscores, starting with a letter. Safe in SQL identifiers. */
export const NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** A day's own fields, which no habit's field may take. */
export const DAY_FIELDS: ReadonlySet<string> = new Set(["date", "checkins", "notes", "revision"]);

/**
 * The names no new habit's id or field may take: a day's own fields, and the words the dashboard uses for what it adds
 * beside the habits (activities, workout_count, has_ritual, and the workout days' rate, workout), so a new habit is
 * never named like them. A habit that already has one of the last four (added before they were reserved) keeps it: it
 * stays a habit's name (isKeptHabitName), so it can still be changed, stopped and migrated, and is shown as its own,
 * since the dashboard keeps what it adds apart (dashboard.ts's MatrixRow `_day`, dashboardWeb.ts's `workout_rate`).
 */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([...DAY_FIELDS, "activities", "workout_count", "has_ritual", "workout"]);

/** Whether `value` can be a new habit's id or field: NAME_PATTERN's, and none of RESERVED_NAMES. */
export const isHabitName = (value: unknown): value is string =>
  typeof value === "string" && NAME_PATTERN.test(value) && !RESERVED_NAMES.has(value);

/** Why a new habit's id or field cannot be `value`. */
export const HABIT_NAME_RULE = `lower-case letters, digits and _, starting with a letter (at most 40), and none of ${[...RESERVED_NAMES].join(", ")}`;

/** Whether `value` can be a habit's id or field that is kept: NAME_PATTERN's, and none of a day's own fields. */
export const isKeptHabitName = (value: unknown): value is string =>
  typeof value === "string" && NAME_PATTERN.test(value) && !DAY_FIELDS.has(value);

/** Why a kept habit's id or field cannot be `value`. */
export const KEPT_HABIT_NAME_RULE = `lower-case letters, digits and _, starting with a letter (at most 40), and none of ${[...DAY_FIELDS].join(", ")}`;

/** The longest a seconds habit may be held in a day. */
export const MAX_SECONDS = 86400;

export const HABITS_SQL = `CREATE TABLE habits(
 id TEXT PRIMARY KEY,
 field TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL,
 doing TEXT,
 measure TEXT NOT NULL CHECK(measure IN ('tick','seconds')),
 since TEXT,
 until TEXT,
 due_by TEXT,
 journal INTEGER NOT NULL DEFAULT 0 CHECK(journal IN (0,1)),
 position INTEGER NOT NULL,
 CHECK(since IS NULL OR until IS NULL OR since<=until)
);
CREATE UNIQUE INDEX idx_habits_journal ON habits(journal) WHERE journal=1;
CREATE TABLE habit_answers(
 date TEXT NOT NULL REFERENCES rituals(date),
 habit TEXT NOT NULL REFERENCES habits(id),
 value INTEGER NOT NULL CHECK(value BETWEEN 0 AND ${MAX_SECONDS}),
 PRIMARY KEY(date,habit)
) WITHOUT ROWID;`;

/** Code-point order, as Python's sorted() and the store's derived answers have it. */
const codePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The habits in their order on the page: by position, then id. */
export const byPosition = (habits: Habits): Array<Habit> =>
  habits.toSorted((a, b) => a.position - b.position || codePoint(a.id, b.id));

export const habitById = (habits: Habits, id: unknown): Habit | undefined => habits.find((habit) => habit.id === id);
export const habitByField = (habits: Habits, field: string): Habit | undefined =>
  habits.find((habit) => habit.field === field);

/** The habit a journal entry is a doing of, if any. */
export const journalHabit = (habits: Habits): Habit | undefined => habits.find((habit) => habit.journal);

/** Whether `habit` had been asked by logical date `day` (its since). */
export const habitStarted = (habit: Habit, day: string): boolean => (habit.since ?? "") <= day;
/** Whether `habit` was stopped before logical date `day` (its until). */
export const habitEnded = (habit: Habit, day: string): boolean => habit.until !== null && day > habit.until;
/** Whether `habit` was part of the ritual on logical date `day`. */
export const habitAsked = (habit: Habit, day: string): boolean => habitStarted(habit, day) && !habitEnded(habit, day);

/** Whether a day's value says the habit was done: true, or a positive time held. */
export const doneValue = (habit: Habit, value: unknown): boolean =>
  habit.measure === "seconds" ? typeof value === "number" && value > 0 : value === true;

/** Whether a day's record says the habit was done. */
export const ticked = (day: Record<string, unknown> | null | undefined, habit: Habit): boolean =>
  doneValue(habit, day?.[habit.field]);

/** A value a request gives a habit's field: true, false or null for a tick; whole seconds or null for a time held. */
export const checkValue = (habit: Habit, value: unknown): Result.Result<boolean | number | null, RequiresReview> => {
  if (value === null) return Result.succeed(null);
  if (habit.measure === "tick")
    return typeof value === "boolean" ? Result.succeed(value) : Result.fail(reject(`${habit.field} must be true, false, or null`));
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_SECONDS
    ? Result.succeed(value as number)
    : Result.fail(reject(`${habit.field} must be a nonnegative whole number of seconds (at most ${MAX_SECONDS}) or null`));
};

/** A due-by clock time, "HH:MM". */
export const isClock = (value: unknown): value is string =>
  typeof value === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);

/**
 * The calendar date and wall clock a due-by time falls on within logical date `day`: before 06:00 is the next morning's,
 * and 06:00 itself the day's close (the next morning's 06:00), never its opening moment.
 */
export const dueOn = (clock: string, day: string): { readonly date: string; readonly hour: number; readonly minute: number } => {
  const [hour, minute] = clock.split(":").map(Number) as [number, number];
  return { date: hour < DAY_START_HOUR || (hour === DAY_START_HOUR && minute === 0) ? nextDay(day) : day, hour, minute };
};

const nextDay = (day: string): string => {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + 1);
  return at.toISOString().slice(0, 10);
};

/** "Cold shower" from "cold_shower": a habit's id in words, for one with no name of its own. */
export const idInWords = (id: string): string => {
  const words = id.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** An id made from a habit's name ("Cold shower" is cold_shower; "Workout", a reserved name, h_workout), or null when none can be. */
export const idFromName = (name: string): string | null => {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
    .replace(/_+$/g, "");
  const id = isHabitName(slug) ? slug : slug ? `h_${slug}`.slice(0, 40).replace(/_+$/g, "") : "";
  return isHabitName(id) ? id : null;
};

export const isCalendarDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Result.isSuccess(parseDate(value));

interface HabitRow {
  readonly id: string;
  readonly field: string;
  readonly name: string;
  readonly doing: string | null;
  readonly measure: Measure;
  readonly since: string | null;
  readonly until: string | null;
  readonly due_by: string | null;
  readonly journal: number | boolean;
  readonly position: number;
}

export const decodeHabit = (row: HabitRow): Habit => ({ ...row, journal: Boolean(row.journal) });

/** The store's habits, by id. A store with no habits table (before version 14) has none. */
export const readHabits = (sql: SqliteClient.SqliteClient): Effect.Effect<Array<Habit>, SqlError> =>
  sql<HabitRow>`SELECT id,field,name,doing,measure,since,until,due_by,journal,position FROM habits ORDER BY id`.pipe(
    Effect.map((rows) => rows.map((row) => decodeHabit({ ...row }))),
  );

export type DayRecord = Record<string, unknown> & { readonly date: string };

/** A day's record from its row of `rituals` and its answers: every habit's field, null where it has no answer. */
export const composeDay = (
  habits: Habits,
  row: { readonly date: string; readonly checkins: string; readonly notes: string | null },
  answers: ReadonlyArray<{ readonly habit: string; readonly value: number }>,
): DayRecord => {
  const record: Record<string, unknown> = { date: row.date, checkins: JSON.parse(row.checkins) as unknown, notes: row.notes };
  for (const habit of habits) record[habit.field] = null;
  for (const answer of answers) {
    const habit = habitById(habits, answer.habit);
    if (habit) record[habit.field] = habit.measure === "tick" ? answer.value === 1 : answer.value;
  }
  return record as DayRecord;
};

/**
 * The day records from `from` to `to` (every day without bounds), oldest first, as composeDay builds them. `sql` may be
 * the store's client or a read-only one.
 */
export const readDays = (
  sql: SqliteClient.SqliteClient,
  habits: Habits,
  from: string | null = null,
  to: string | null = null,
): Effect.Effect<Array<DayRecord>, SqlError> =>
  Effect.gen(function* () {
    const low = from ?? "0000-01-01";
    const high = to ?? "9999-12-31";
    const rows = yield* sql<{ date: string; checkins: string; notes: string | null }>`
      SELECT date,checkins,notes FROM rituals WHERE date BETWEEN ${low} AND ${high} ORDER BY date`;
    const answers = yield* sql<{ date: string; habit: string; value: number }>`
      SELECT date,habit,value FROM habit_answers WHERE date BETWEEN ${low} AND ${high} ORDER BY date,habit`;
    const byDay = new Map<string, Array<{ habit: string; value: number }>>();
    for (const answer of answers) byDay.set(answer.date, [...(byDay.get(answer.date) ?? []), { habit: answer.habit, value: answer.value }]);
    return rows.map((row) => composeDay(habits, { ...row }, byDay.get(row.date) ?? []));
  });

/** One day's record, or null when the day has none. */
export const readDay = (sql: SqliteClient.SqliteClient, habits: Habits, date: string) =>
  Effect.map(readDays(sql, habits, date, date), (days) => days[0] ?? null);

/** Write a day's record back: its check-ins and notes to `rituals`, its answers to `habit_answers` (null: no row). */
export const writeDay = (sql: SqliteClient.SqliteClient, habits: Habits, record: Record<string, unknown>) =>
  Effect.gen(function* () {
    const date = record.date as string;
    const checkins = JSON.stringify(record.checkins ?? []);
    const notes = (record.notes ?? null) as string | null;
    yield* sql`INSERT INTO rituals(date,checkins,notes) VALUES(${date},${checkins},${notes})
      ON CONFLICT(date) DO UPDATE SET checkins=excluded.checkins,notes=excluded.notes`;
    yield* sql`DELETE FROM habit_answers WHERE date=${date}`;
    for (const habit of habits) {
      const value = record[habit.field];
      if (value === null || value === undefined) continue;
      const stored = habit.measure === "tick" ? (value ? 1 : 0) : (value as number);
      yield* sql`INSERT INTO habit_answers(date,habit,value) VALUES(${date},${habit.id},${stored})`;
    }
  });

/** A habit as other local programs read it (bin/ritual-view's `habits`). */
export type HabitView = Habit;

/**
 * The refusals a change to the habit list meets, given what is recorded: a stopped habit keeps the days it was asked,
 * a later start cannot exclude a recorded answer, and only a habit with nothing recorded can be removed.
 */
export const habitRecorded = (sql: SqliteClient.SqliteClient, id: string) =>
  Effect.gen(function* () {
    const first = (table: string, order: string) =>
      sql.unsafe<{ date: string | null }>(`SELECT ${order}(date) AS date FROM ${table} WHERE habit=?`, [id]).pipe(
        Effect.map((rows) => rows[0]?.date ?? null),
      );
    const exceptions = yield* sql<{ n: number }>`SELECT COUNT(*) AS n FROM applicability_exceptions WHERE habit=${id}`;
    return {
      firstAnswer: yield* first("habit_answers", "MIN"),
      lastAnswer: yield* first("habit_answers", "MAX"),
      firstEvent: yield* first("habit_events", "MIN"),
      lastEvent: yield* first("habit_events", "MAX"),
      exceptions: (exceptions[0] as { n: number }).n,
    };
  });

/** Refuse removing a habit with anything recorded of it: only one added by mistake goes. */
export const checkHabitRemove = (sql: SqliteClient.SqliteClient, id: string) =>
  Effect.gen(function* () {
    const recorded = yield* habitRecorded(sql, id);
    if (recorded.firstAnswer !== null || recorded.firstEvent !== null || recorded.exceptions > 0)
      return yield* Effect.fail(reject(`${id} has answers, times or exceptions recorded; stop asking it with correct (until) instead`));
  });

const earliest = (...days: ReadonlyArray<string | null>): string | null =>
  days.filter((day): day is string => day !== null).toSorted()[0] ?? null;
const latest = (...days: ReadonlyArray<string | null>): string | null =>
  days.filter((day): day is string => day !== null).toSorted().at(-1) ?? null;

/** Refuse a habit's new since or until that would leave a recorded answer or time outside the days it is asked. */
export const checkHabitSpan = (
  after: Habit,
  recorded: { readonly firstAnswer: string | null; readonly lastAnswer: string | null; readonly firstEvent: string | null; readonly lastEvent: string | null },
): Result.Result<void, RequiresReview> => {
  const first = earliest(recorded.firstAnswer, recorded.firstEvent);
  const last = latest(recorded.lastAnswer, recorded.lastEvent);
  if (after.since !== null && first !== null && first < after.since)
    return Result.fail(reject(`${after.id} has an answer on ${first}, before ${after.since}; a habit's start cannot exclude a recorded answer`));
  if (after.until !== null && last !== null && last > after.until)
    return Result.fail(reject(`${after.id} has an answer on ${last}, after ${after.until}; stop it from a later day`));
  return Result.void;
};

/** A new habit's defaults: its id from its name, its field its id, asked from `today`, last on the page. */
export const newHabitDefaults = (sql: SqliteClient.SqliteClient, values: Record<string, unknown>, today: string) =>
  Effect.gen(function* () {
    const id = "id" in values ? values.id : typeof values.name === "string" ? idFromName(values.name) : null;
    if (id === null) return yield* Effect.fail(reject("Give the habit an id: lower-case letters, digits and _"));
    if ("field" in values && values.field !== id)
      return yield* Effect.fail(reject(`A new habit's field is its id (${String(id)}); only a habit moved from a column has another, so leave field out`));
    const last = yield* sql<{ p: number | null }>`SELECT MAX(position) AS p FROM habits`;
    return {
      id,
      field: id,
      doing: values.doing ?? null,
      since: "since" in values ? values.since : today,
      until: values.until ?? null,
      due_by: values.due_by ?? null,
      journal: values.journal ?? false,
      position: "position" in values ? values.position : ((last[0] as { p: number | null }).p ?? -1) + 1,
    };
  });

/**
 * A habit added or changed: a new one's id and field none of RESERVED_NAMES, its field free, at most one journal habit,
 * and its span keeping what is recorded. A change (`change`: the habit before it and today's logical date) stops it from
 * today on at the earliest, so its days so far stay.
 */
export const checkHabitChange = (
  sql: SqliteClient.SqliteClient,
  list: Habits,
  after: Record<string, unknown>,
  change?: { readonly before: Record<string, unknown>; readonly today: string },
) =>
  Effect.gen(function* () {
    const habit = after as unknown as Habit;
    if (!change)
      for (const key of ["id", "field"] as const)
        if (!isHabitName(habit[key])) return yield* Effect.fail(reject(`A new habit's ${key} is ${HABIT_NAME_RULE}`));
    if (change && habit.until !== change.before.until && habit.until !== null && habit.until < earliestStop(change.today))
      return yield* Effect.fail(reject(`${habit.id} can be stopped from today on (until ${earliestStop(change.today)}, while today has no answer, or later), never before: its days so far stay`));
    const others = list.filter((other) => other.id !== habit.id);
    if (others.some((other) => other.field === habit.field || other.id === habit.field))
      return yield* Effect.fail(reject(`${habit.field} is already another habit's`));
    if (habit.journal && others.some((other) => other.journal))
      return yield* Effect.fail(reject(`${others.find((other) => other.journal)!.id} is already the journal habit; correct it to journal:false first`));
    yield* Effect.fromResult(checkHabitSpan(habit, yield* habitRecorded(sql, habit.id)));
  });
