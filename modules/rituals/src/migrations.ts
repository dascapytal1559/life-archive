// The reviewed migration: what moves a store from schema version 13, where each habit was a column of `rituals`, to
// version 14, where the habits are a list in the store (habits.ts), and back. store.ts's `migrate` runs it in one
// transaction after its own backup, and only when asked (HANDOFF.md's "Schema migrations"). It writes no audit row, so
// every revision and request hash stays. Older versions are not moved here: a store before 13 is migrated to 13 by the
// release before this one first.
//
// The step knows no habit: the habits of a version 13 store are its columns of `rituals` other than date, checkins and
// notes, and the owner's definitions file (`bin/ritualctl --migrate --habits FILE`, kept with their store, never in
// the code) gives each column its id, name, word for a doing, measure, first day asked, due-by time and whether it is
// the journal habit, in the order they are shown.
import { Effect, Result } from "effect";
import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type { SqlError } from "effect/sql/SqlError";
import { HABIT_REF_SQL } from "./applicability.ts";
import { reject, type RequiresReview } from "./errors.ts";
import { BASIS_IN, TIME_SOURCE_COLUMN } from "./recordedTime.ts";
import {
  DAY_FIELDS, HABIT_NAME_RULE, HABITS_SQL, type Habit, isCalendarDate, isClock, isHabitName, isKeptHabitName, isMeasure, KEPT_HABIT_NAME_RULE, NAME_PATTERN,
} from "./habits.ts";
import { nowMicros, stampZ } from "./instants.ts";

/** The version every store is moved to, and the one it moves from. */
export const SCHEMA_VERSION = 14;
export const FROM_VERSION = 13;

/** A script's statements, one by one (none of the store's own scripts has a semicolon inside a statement). */
export const statements = (script: string): Array<string> =>
  script
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

export const runScript = (sql: SqliteClient.SqliteClient, script: string): Effect.Effect<void, SqlError> =>
  Effect.forEach(statements(script), (statement) => sql.unsafe(statement), { discard: true });

/** One column of a version 13 store's `rituals`, as the definitions file names it. */
export interface ColumnHabit extends Omit<Habit, "field" | "until" | "position"> {
  readonly column: string;
}

const COLUMN_KEYS = ["column", "id", "name", "doing", "measure", "since", "due_by", "journal"];

/** The definitions file's habits, each checked; refused with what is wrong. */
export const parseDefinitions = (value: unknown): Result.Result<Array<ColumnHabit>, RequiresReview> => {
  const list = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { habits?: unknown }).habits : undefined;
  if (!Array.isArray(list)) return Result.fail(reject('The definitions file is {"habits":[{"column","id","name","doing","measure","since","due_by","journal"}, ...]}, in the order they are shown'));
  const out: Array<ColumnHabit> = [];
  for (const [index, raw] of list.entries()) {
    const where = `habits[${index}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return Result.fail(reject(`${where} is not an object`));
    const row = raw as Record<string, unknown>;
    const unknown = Object.keys(row).filter((key) => !COLUMN_KEYS.includes(key));
    if (unknown.length > 0) return Result.fail(reject(`${where} has unknown keys: ${unknown.join(", ")}`));
    for (const key of ["column", "id"] as const)
      if (!isKeptHabitName(row[key])) return Result.fail(reject(`${where}.${key} must be ${KEPT_HABIT_NAME_RULE}`));
    if (typeof row.name !== "string" || row.name.trim() === "") return Result.fail(reject(`${where}.name must be a name`));
    if (row.doing !== undefined && row.doing !== null && (typeof row.doing !== "string" || row.doing.trim() === ""))
      return Result.fail(reject(`${where}.doing must be words or null`));
    if (!isMeasure(row.measure)) return Result.fail(reject(`${where}.measure must be tick or seconds`));
    if (row.since !== undefined && row.since !== null && !isCalendarDate(row.since))
      return Result.fail(reject(`${where}.since must be a date YYYY-MM-DD or null`));
    if (row.due_by !== undefined && row.due_by !== null && !isClock(row.due_by))
      return Result.fail(reject(`${where}.due_by must be HH:MM or null`));
    if (row.journal !== undefined && typeof row.journal !== "boolean") return Result.fail(reject(`${where}.journal must be true or false`));
    out.push({
      column: row.column as string,
      id: row.id as string,
      name: (row.name as string).trim(),
      doing: typeof row.doing === "string" ? row.doing.trim() : null,
      measure: row.measure,
      since: (row.since as string | null | undefined) ?? null,
      due_by: (row.due_by as string | null | undefined) ?? null,
      journal: row.journal === true,
    });
  }
  for (const key of ["column", "id"] as const) {
    const seen = out.map((habit) => habit[key]);
    const twice = seen.find((name, i) => seen.indexOf(name) !== i);
    if (twice !== undefined) return Result.fail(reject(`${key} ${twice} is named twice`));
  }
  if (out.filter((habit) => habit.journal).length > 1) return Result.fail(reject("At most one habit is the journal habit"));
  return Result.succeed(out);
};

/** A version 13 store's habit columns: `rituals`' columns but date, checkins and notes. */
export const habitColumns = (sql: SqliteClient.SqliteClient) =>
  Effect.map(sql<{ name: string }>`PRAGMA table_info(rituals)`, (rows) =>
    rows.map((row) => row.name).filter((name) => !DAY_FIELDS.has(name)),
  );

/**
 * Whether the definitions fit this store: one for every habit column and none more, every habit an event or exception
 * names defined, a new id (neither its column's name nor one an event or exception names) none of RESERVED_NAMES, each
 * column's values of its measure, and no answer or event before a habit's since.
 */
export const checkDefinitions = (sql: SqliteClient.SqliteClient, habits: ReadonlyArray<ColumnHabit>) =>
  Effect.gen(function* () {
    const columns = yield* habitColumns(sql);
    const named = habits.map((habit) => habit.column);
    const missing = columns.filter((column) => !named.includes(column));
    const extra = named.filter((column) => !columns.includes(column));
    if (missing.length > 0 || extra.length > 0)
      return yield* Effect.fail(reject(`The definitions must name every habit column of this store and no other${missing.length ? `; not named: ${missing.join(", ")}` : ""}${extra.length ? `; no such column: ${extra.join(", ")}` : ""}`));
    const ids = habits.map((habit) => habit.id);
    const kept: Array<string> = [];
    for (const table of ["habit_events", "applicability_exceptions"]) {
      const used = (yield* sql.unsafe<{ habit: string }>(`SELECT DISTINCT habit FROM ${table} ORDER BY habit`)).map((row) => row.habit);
      const undefinedIds = used.filter((habit) => !ids.includes(habit));
      if (undefinedIds.length > 0) return yield* Effect.fail(reject(`${table} names habits the definitions do not: ${undefinedIds.join(", ")}`));
      kept.push(...used);
    }
    const made = habits.find((habit) => habit.id !== habit.column && !kept.includes(habit.id) && !isHabitName(habit.id));
    if (made) return yield* Effect.fail(reject(`${made.column}'s new id must be ${HABIT_NAME_RULE}`));
    for (const habit of habits) {
      const valid = habit.measure === "tick" ? `${habit.column} IN (0,1)` : `${habit.column} BETWEEN 0 AND 86400`;
      const wrong = yield* sql.unsafe<{ date: string }>(`SELECT date FROM rituals WHERE ${habit.column} IS NOT NULL AND NOT (${valid}) LIMIT 1`);
      if (wrong.length > 0) return yield* Effect.fail(reject(`${habit.column} on ${wrong[0]!.date} is not a ${habit.measure} value`));
      if (habit.since === null) continue;
      const early = yield* sql.unsafe<{ date: string }>(`SELECT date FROM rituals WHERE ${habit.column} IS NOT NULL AND date<? LIMIT 1`, [habit.since]);
      const earlyEvent = yield* sql<{ date: string }>`SELECT date FROM habit_events WHERE habit=${habit.id} AND date<${habit.since} LIMIT 1`;
      const first = early[0]?.date ?? earlyEvent[0]?.date;
      if (first !== undefined) return yield* Effect.fail(reject(`${habit.id} has an answer on ${first}, before its since ${habit.since}`));
    }
  });

/**
 * habit_events and applicability_exceptions, rebuilt with `check` on their habit column: same columns, same rows (an
 * event's received_at and time_source among them, which the store adds as it opens: told.ts, recordedTime.ts).
 */
const rebuildHabitTables = (sql: SqliteClient.SqliteClient, check: string) =>
  runScript(
    sql,
    `ALTER TABLE applicability_exceptions RENAME TO applicability_exceptions_old;
CREATE TABLE applicability_exceptions(
 id TEXT PRIMARY KEY,
 habit TEXT NOT NULL ${check},
 start_date TEXT,
 end_date TEXT NOT NULL,
 reason TEXT NOT NULL,
 CHECK(start_date IS NULL OR start_date <= end_date)
);
INSERT INTO applicability_exceptions SELECT id,habit,start_date,end_date,reason FROM applicability_exceptions_old;
DROP TABLE applicability_exceptions_old;
DROP INDEX IF EXISTS idx_habit_events_date;
DROP INDEX IF EXISTS idx_habit_events_habit_done_at;
ALTER TABLE habit_events RENAME TO habit_events_old;
CREATE TABLE habit_events(
 id TEXT PRIMARY KEY,
 date TEXT NOT NULL REFERENCES rituals(date),
 habit TEXT NOT NULL ${check},
 done_at TEXT,
 basis TEXT NOT NULL CHECK(${BASIS_IN}),
 ${TIME_SOURCE_COLUMN},
 received_at TEXT,
 CHECK((done_at IS NULL) = (basis = 'unknown'))
);
CREATE INDEX idx_habit_events_date ON habit_events(date);
CREATE INDEX idx_habit_events_habit_done_at ON habit_events(habit,done_at);
INSERT INTO habit_events SELECT id,date,habit,done_at,basis,time_source,received_at FROM habit_events_old;
DROP TABLE habit_events_old`,
  );

/**
 * Version 13 to 14, inside the caller's transaction: the list from the definitions (in their order), every answer
 * from its column (a null stays no row), the columns dropped, and the two habit tables checked against the list.
 */
export const migrateTo14 = (sql: SqliteClient.SqliteClient, habits: ReadonlyArray<ColumnHabit>) =>
  Effect.gen(function* () {
    yield* checkDefinitions(sql, habits);
    yield* runScript(sql, HABITS_SQL);
    for (const [position, habit] of habits.entries()) {
      yield* sql`INSERT INTO habits(id,field,name,doing,measure,since,until,due_by,journal,position)
        VALUES(${habit.id},${habit.column},${habit.name},${habit.doing},${habit.measure},${habit.since},${null},${habit.due_by},${habit.journal ? 1 : 0},${position})`;
      yield* sql.unsafe(`INSERT INTO habit_answers(date,habit,value) SELECT date,?,${habit.column} FROM rituals WHERE ${habit.column} IS NOT NULL`, [habit.id]);
    }
    for (const habit of habits) yield* sql.unsafe(`ALTER TABLE rituals DROP COLUMN ${habit.column}`);
    yield* rebuildHabitTables(sql, HABIT_REF_SQL);
    yield* sql`INSERT INTO schema_migrations VALUES(${SCHEMA_VERSION},${stampZ(yield* nowMicros)})`;
  });

/** Why a version 14 store cannot go back to 13, or null when it can: its list changed since it moved (any change to it is audited). */
export const downBlocked = (sql: SqliteClient.SqliteClient) =>
  Effect.gen(function* () {
    const edits = yield* sql<{ n: number }>`SELECT COUNT(*) AS n FROM changes WHERE entity='habits'`;
    if ((edits[0] as { n: number }).n > 0)
      return "The habit list has changed since the migration (its audit has habit changes): its habits no longer fit the old columns";
    const stopped = yield* sql<{ id: string }>`SELECT id FROM habits WHERE until IS NOT NULL LIMIT 1`;
    if (stopped.length > 0) return `${stopped[0]!.id} has been stopped, which the old columns cannot say`;
    return null;
  });

/**
 * Version 14 back to 13, inside the caller's transaction: each habit's column back (by its field, checked as its
 * measure), filled from its answers, the answers and the list dropped, the habit tables checked against the old ids,
 * and version 14 forgotten. Only for a list unchanged since the migration (downBlocked).
 */
export const migrateTo13 = (sql: SqliteClient.SqliteClient) =>
  Effect.gen(function* () {
    const blocked = yield* downBlocked(sql);
    if (blocked !== null) return yield* Effect.fail(reject(blocked));
    const habits = yield* sql<{ id: string; field: string; measure: string }>`SELECT id,field,measure FROM habits ORDER BY position,id`;
    for (const habit of habits) {
      if (!NAME_PATTERN.test(habit.field) || !NAME_PATTERN.test(habit.id)) return yield* Effect.fail(reject(`Habit ${habit.id} cannot be a column`));
      const check = habit.measure === "tick" ? `${habit.field} IN (0,1)` : `${habit.field} >= 0`;
      yield* sql.unsafe(`ALTER TABLE rituals ADD COLUMN ${habit.field} INTEGER CHECK(${check})`);
      yield* sql.unsafe(`UPDATE rituals SET ${habit.field}=(SELECT value FROM habit_answers a WHERE a.date=rituals.date AND a.habit=?)`, [habit.id]);
    }
    // The habit tables lose their reference to the list before it goes, so dropping it removes no row.
    const ids = habits.map((habit) => `'${habit.id}'`).join(",");
    yield* rebuildHabitTables(sql, `CHECK(habit IN (${ids}))`);
    yield* runScript(sql, "DROP TABLE habit_answers;DROP INDEX IF EXISTS idx_habits_journal;DROP TABLE habits");
    // A store made at 14 has no record of 13: it gets one, so it reads as a version 13 store (one moved keeps its own).
    yield* sql`INSERT OR IGNORE INTO schema_migrations VALUES(${FROM_VERSION},${stampZ(yield* nowMicros)})`;
    yield* sql`DELETE FROM schema_migrations WHERE version=${SCHEMA_VERSION}`;
  });
