// A time read from his own recorded data: a doing, a workout, a check or an entry whose time was not said and not
// when he told it, but read from a record he keeps (his location history, a device's log), when he asks for it so (the
// captain, 3 December 2026, a ride logged from his location pins). Its basis is `data_recorded`, the archive's one name
// for it (the SDK's TIME_BASES), and `time_source` says where it was read (which data, which record, by the id its tool
// gives it: "location history: recorder trip trip-from-<visit id>, 07:42 to 08:15"), so whoever shows the time can say
// where it came from and find the record again. A record has a
// source exactly when its basis is data_recorded.
//
// The basis's CHECK knows data_recorded and the column is there as the store opens (addRecordedTime), on the four
// tables that keep a time, as received_at is added (told.ts): every row keeps its time and basis as they were, so it
// needs no hand step and no version, and a store without it (a frozen copy, read-only) reads as having none. SQLite
// changes no CHECK in place: a basis column moves to one whose CHECK knows it, and habit_events, whose table CHECK
// reads its basis, is built again from its own definition with the basis widened.
import { Effect, Result } from "effect";
import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type { SqlError } from "effect/sql/SqlError";
import { reject, type RequiresReview } from "./errors.ts";

/** Each basis a timed record may have, as its CHECK says it. */
export const BASIS_IN = "basis IN ('user_stated','message_received','data_recorded','unknown')";

/** The basis CHECK as stores before data_recorded have it. */
const NARROW_BASIS_IN = "basis IN ('user_stated','message_received','unknown')";

/** Where a data_recorded time was read; only such a time has it. */
export const TIME_SOURCE_COLUMN =
  "time_source TEXT CHECK(CASE WHEN basis IS 'data_recorded' THEN length(trim(coalesce(time_source,''))) > 0 ELSE time_source IS NULL END)";

/** The longest source kept: a record's name, not its content. */
export const TIME_SOURCE_LIMIT = 500;

/** The refusal for a data_recorded time with no source, or a source on any other. */
export const SOURCE_RULE =
  "time_source names where a data_recorded time was read (which data and which record, by its id, such as \"location history: recorder trip trip-from-<visit id>, 07:42 to 08:15\"), and only a data_recorded time has one";

/** The source rule for one record: a source exactly when its basis is data_recorded. */
export const checkSource = (row: { readonly basis?: unknown; readonly time_source?: unknown }): Result.Result<void, RequiresReview> => {
  const source = row.time_source ?? null;
  const sourced = typeof source === "string" && source.trim() !== "";
  return sourced === (row.basis === "data_recorded") && (source === null || sourced) ? Result.void : Result.fail(reject(SOURCE_RULE));
};

/** The tables that keep a time with a basis. */
const TIMED = ["habit_events", "workouts", "ritual_attachment_checks", "weekly_target_entries"] as const;

const columnsOf = (sql: SqliteClient.SqliteClient, table: string) =>
  Effect.map(sql.unsafe<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`), (rows) => rows.map((row) => row.name));

/** Widens a table whose basis column carries its own CHECK: the basis moves to a column whose CHECK knows data_recorded. */
const widenColumn = (sql: SqliteClient.SqliteClient, table: string): Effect.Effect<void, SqlError> =>
  Effect.forEach(
    [
      `ALTER TABLE ${table} ADD COLUMN basis_next TEXT CHECK(${BASIS_IN.replace("basis", "basis_next")})`,
      `UPDATE ${table} SET basis_next=basis`,
      `ALTER TABLE ${table} DROP COLUMN basis`,
      `ALTER TABLE ${table} RENAME COLUMN basis_next TO basis`,
    ],
    (statement) => sql.unsafe(statement),
    { discard: true },
  );

/**
 * Widens habit_events, whose table CHECK reads its basis: built again from its own definition (whichever habit check
 * it has, a version 13 store's or a version 14 store's) with the basis widened and time_source beside it, every row and
 * both indexes kept.
 */
const rebuildEvents = (sql: SqliteClient.SqliteClient, columns: ReadonlyArray<string>): Effect.Effect<void, SqlError | RequiresReview> =>
  Effect.gen(function* () {
    const found = yield* sql<{ sql: string }>`SELECT sql FROM sqlite_schema WHERE type='table' AND name='habit_events'`;
    const definition = found[0]?.sql ?? "";
    const narrow = `CHECK(${NARROW_BASIS_IN})`;
    if (definition.split(narrow).length !== 2)
      return yield* Effect.fail(reject("habit_events' definition is not one this release knows: its basis CHECK cannot be widened"));
    const wide = definition.replace(narrow, `CHECK(${BASIS_IN}),\n ${TIME_SOURCE_COLUMN}`);
    const kept = columns.join(",");
    yield* Effect.forEach(
      [
        "DROP INDEX IF EXISTS idx_habit_events_date",
        "DROP INDEX IF EXISTS idx_habit_events_habit_done_at",
        "ALTER TABLE habit_events RENAME TO habit_events_old",
        wide,
        "CREATE INDEX idx_habit_events_date ON habit_events(date)",
        "CREATE INDEX idx_habit_events_habit_done_at ON habit_events(habit,done_at)",
        `INSERT INTO habit_events(${kept}) SELECT ${kept} FROM habit_events_old`,
        "DROP TABLE habit_events_old",
      ],
      (statement) => sql.unsafe(statement),
      { discard: true },
    );
  });

/**
 * Lets each table that keeps a time keep a data_recorded one, with its time_source, in one transaction; a table that has
 * time_source already (a store made by this release, or widened before) is left as it is.
 */
export const addRecordedTime = (sql: SqliteClient.SqliteClient): Effect.Effect<void, SqlError | RequiresReview> =>
  Effect.gen(function* () {
    const todo: Array<{ table: string; columns: ReadonlyArray<string> }> = [];
    for (const table of TIMED) {
      const columns = yield* columnsOf(sql, table);
      if (columns.length > 0 && columns.includes("basis") && !columns.includes("time_source")) todo.push({ table, columns });
    }
    if (todo.length === 0) return;
    yield* sql.withTransaction(
      Effect.forEach(
        todo,
        ({ table, columns }) =>
          table === "habit_events"
            ? rebuildEvents(sql, columns)
            : Effect.andThen(widenColumn(sql, table), sql.unsafe(`ALTER TABLE ${table} ADD COLUMN ${TIME_SOURCE_COLUMN}`)),
        { discard: true },
      ),
    );
  });

/** `,time_source` for a SELECT of `table` when it has the column, else nothing: a store this release has not opened for writing lacks it. */
export const timeSourceOf = (sql: SqliteClient.SqliteClient, table: string): Effect.Effect<string, SqlError> =>
  Effect.map(columnsOf(sql, table), (columns) => (columns.includes("time_source") ? ",time_source" : ""));
