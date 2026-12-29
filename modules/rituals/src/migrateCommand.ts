// bin/ritualctl's migration commands (HANDOFF.md's "Schema migrations"), around the store's own moves (store.ts,
// migrations.ts):
//
//   --migrate --habits FILE           version 13 to 14 on the store, after its backup, with FILE's definitions of the
//                                     store's habit columns
//   --migrate --check --habits FILE   the same on a copy in a temporary folder, never the store: every day's record and
//                                     every other table compared before and after, then the copy moved back to 13 and
//                                     compared with the store; counts, dates and table names only, never a word
//   --migrate-down                    version 14 back to 13 on the store, after its backup, while its habit list is as
//                                     the migration left it
import { Effect, FileSystem, Result } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { readOnlyClient } from "./dashboard.ts";
import { isRecord, pack } from "./encoding.ts";
import { reject } from "./errors.ts";
import { composeDay, readDays, readHabits } from "./habits.ts";
import { type ColumnHabit, parseDefinitions } from "./migrations.ts";
import { openStore } from "./store.ts";
import { TABLES_BY_VERSION } from "./schema.ts";
import { FROM_VERSION } from "./migrations.ts";

/** The definitions file, parsed and checked. */
export const readDefinitions = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* fs.readFileString(file).pipe(Effect.mapError(() => reject(`Cannot read the definitions file ${file}`)));
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return yield* Effect.fail(reject(`The definitions file ${file} is not JSON`));
    }
    return yield* Effect.fromResult(parseDefinitions(parsed));
  });

export const migrate = (root: string, file: string) =>
  Effect.gen(function* () {
    const definitions = yield* readDefinitions(file);
    return yield* Effect.scoped(Effect.flatMap(openStore(join(root, "data")), (store) => store.migrate({ habits: definitions })));
  });

export const migrateDown = (root: string) =>
  Effect.scoped(Effect.flatMap(openStore(join(root, "data")), (store) => store.migrateDown));

type Rows = ReadonlyArray<Record<string, unknown>>;

/**
 * A table's rows, each whole, but a received_at or a time_source that is null left out: a store opened for writing has
 * the columns (told.ts and recordedTime.ts add them as it opens) and one read only may not, and a record told before
 * it was kept, or with no time read from his recorded data, says the same either way.
 */
const allRows = (sql: SqliteClient.SqliteClient, table: string) =>
  Effect.map(sql.unsafe<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY 1`), (rows) =>
    rows.map(({ received_at, time_source, ...row }): Record<string, unknown> => ({
      ...row,
      ...(received_at === null || received_at === undefined ? {} : { received_at }),
      ...(time_source === null || time_source === undefined ? {} : { time_source }),
    })),
  );

/** A version 13 day row as the version 14 record its definitions make it: each column under its own name. */
const asRecord = (definitions: ReadonlyArray<ColumnHabit>, row: Record<string, unknown>) =>
  composeDay(
    definitions.map((habit, position) => ({ ...habit, field: habit.column, until: null, position })),
    { date: row.date as string, checkins: row.checkins as string, notes: (row.notes ?? null) as string | null },
    definitions.flatMap((habit) => (row[habit.column] === null ? [] : [{ habit: habit.id, value: row[habit.column] as number }])),
  );

/** The tables two stores disagree on (each compared whole, row by row), by name. */
const differingTables = (a: SqliteClient.SqliteClient, b: SqliteClient.SqliteClient, tables: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const out: Array<string> = [];
    for (const table of tables) if (pack(yield* allRows(a, table)) !== pack(yield* allRows(b, table))) out.push(table);
    return out;
  });

const byDate = (rows: Rows) => new Map(rows.map((row) => [row.date as string, pack(row)] as const));

/** The dates whose records differ between `a` and `b`, or that one has and the other not. */
const differingDays = (a: Rows, b: Rows) => {
  const left = byDate(a);
  const right = byDate(b);
  return [...new Set([...left.keys(), ...right.keys()])].toSorted().filter((date) => left.get(date) !== right.get(date));
};

export const migrateCheck = (root: string, file: string) =>
  Effect.gen(function* () {
    const definitions = yield* readDefinitions(file);
    const folder = mkdtempSync(join(tmpdir(), "ritual-migrate-check-"));
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const original = yield* readOnlyClient(root);
        const version = (yield* original<{ v: number }>`SELECT MAX(version) AS v FROM schema_migrations`)[0]?.v;
        if (version !== FROM_VERSION) return yield* Effect.fail(reject(`This store is at version ${version}; the check moves a version ${FROM_VERSION} store`));
        const moved = join(folder, "moved", "data");
        const back = join(folder, "back", "data");
        const fs = yield* FileSystem.FileSystem;
        for (const dir of [moved, back]) yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 });
        yield* original.backup(join(moved, "ritual.sqlite3"));
        const store = yield* openStore(moved);
        yield* store.migrate({ habits: definitions });
        yield* store.sql.backup(join(back, "ritual.sqlite3"));
        const reversed = yield* openStore(back);
        yield* reversed.migrateDown;

        const others = (TABLES_BY_VERSION[FROM_VERSION] as ReadonlyArray<string>).filter((table) => table !== "rituals");
        const habits = yield* readHabits(store.sql);
        const before = (yield* allRows(original, "rituals")).map((row) => asRecord(definitions, row));
        const after = yield* readDays(store.sql, habits);
        const versions = (sql: SqliteClient.SqliteClient) => Effect.map(allRows(sql, "schema_migrations"), (rows) => rows.map((row) => row.version));
        const differences = {
          days: differingDays(before, after),
          tables: yield* differingTables(original, store.sql, others),
          reversed_days: differingDays(yield* allRows(original, "rituals"), yield* allRows(reversed.sql, "rituals")),
          reversed_tables: [
            ...(yield* differingTables(original, reversed.sql, others)),
            ...(pack(yield* versions(original)) === pack(yield* versions(reversed.sql)) ? [] : ["schema_migrations"]),
          ],
        };
        const counts = yield* store.counts;
        const result = {
          checked: true,
          copy_only: true,
          habits: habits.length,
          days: before.length,
          answers: counts.habit_answers,
          events: counts.habit_events,
          exceptions: counts.applicability_exceptions,
          changes: counts.changes,
          differences,
        };
        const passed = Object.values(differences).every((list) => list.length === 0);
        if (!passed) return yield* Effect.fail(reject(`The migration check found differences: ${pack(differences)}`));
        return { ...result, passed };
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => rmSync(folder, { recursive: true, force: true }))));
  });

/** The migration flags of bin/ritualctl's arguments, or null when they are not a migration command. */
export const migrationArgs = (args: ReadonlyArray<string>): { readonly check: boolean; readonly file: string } | null | "usage" => {
  if (args[0] !== "--migrate") return null;
  const rest = args.slice(1);
  const check = rest[0] === "--check";
  const flags = check ? rest.slice(1) : rest;
  if (flags.length !== 2 || flags[0] !== "--habits" || !flags[1]) return "usage";
  return { check, file: flags[1] };
};

export const isDefinitions = (value: unknown): boolean => isRecord(value) && Result.isSuccess(parseDefinitions(value));
