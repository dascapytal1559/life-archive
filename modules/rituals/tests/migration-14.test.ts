// The reviewed migration from schema version 13 (each habit a column of rituals) to 14 (the habits a list in the
// store), on made-up habits only: a version 13 store is the frozen one in fixtures/version-13.sql, the schema rituals
// made at version 13 with made-up habit columns, one named otherwise than its habit (wall_sit_seconds for wall_sit), as
// a store moved from columns may have; it is read by nothing until it moves, moves only with definitions that name
// every column, and moves with every answer, time, exception and audit row kept; the check tries it on a copy and
// leaves the store as it was; and the reverse step goes back only while the list is as the move left it.
import { expect, layer } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Clock, Effect } from "effect";
import * as fs from "node:fs";
import * as path from "node:path";
import { migrate, migrateCheck } from "../src/migrateCommand.ts";
import { openStore } from "../src/store.ts";
import { readView } from "../src/view.ts";
import { stoppedAt } from "../fixtures/rituals.ts";
import { fileSha, inspect, messageOf, TEST_HABITS, tempDirectory, untimed, withDatabase } from "./helpers/fixtures.ts";

// 03:00 UTC is 14:00 in Melbourne (AEDT, +11): Saturday 14 November 2026 is the open day.
const NOW = Date.parse("2026-11-14T03:00:00Z");
const atNow = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.provideService(effect, Clock.Clock, stoppedAt(NOW));

let n = 0;
const said = () => ({ request_id: `migration-14-test:${++n}`, source_text: "Made-up migration test." });

/** The definitions file for the version 13 store below: each column of rituals' habits, in the page's order. */
const DEFINITIONS = {
  habits: TEST_HABITS.map((habit) => ({
    column: habit.id === "wall_sit" ? "wall_sit_seconds" : habit.id,
    id: habit.id,
    name: habit.name,
    doing: null,
    measure: habit.measure,
    since: habit.since ?? null,
    due_by: habit.due_by ?? null,
    journal: habit.journal === true,
  })),
};

/** The frozen version 13 store, in a root of its own, with the definitions file beside it. */
const version13 = Effect.gen(function* () {
  const root = yield* tempDirectory;
  const data = path.join(root, "data");
  const file = path.join(data, "ritual.sqlite3");
  fs.mkdirSync(data, { mode: 0o700 });
  withDatabase(file, (db) => db.exec(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "version-13.sql"), "utf8")));
  const definitions = path.join(root, "habits.json");
  fs.writeFileSync(definitions, JSON.stringify(DEFINITIONS));
  return { root, data, file, definitions };
});

/**
 * Every row of the tables the move leaves alone, as SQLite has them, but an empty received_at or time_source: the store
 * adds those columns as it opens (told.ts, recordedTime.ts), so the version 13 file has none, and a record told before
 * it was kept, or with no time read from his recorded data, says the same either way.
 */
const untouched = (file: string) =>
  inspect(file, (db) =>
    Object.fromEntries(
      ["habit_events", "applicability_exceptions", "workouts", "changes", "schema_migrations"].map((table) => [
        table,
        (db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all() as Array<Record<string, unknown>>).map(({ received_at, time_source, ...row }) => ({ ...row, ...(received_at == null ? {} : { received_at }), ...(time_source == null ? {} : { time_source }) })),
      ]),
    ),
  );

const failure = (effect: Effect.Effect<unknown, unknown>) => Effect.map(Effect.flip(effect), messageOf);

layer(NodeServices.layer, { excludeTestServices: true })("the migration to version 14", (it) => {
  it.effect("leaves a version 13 store read by nothing until it moves: status and export only", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, data } = yield* version13;
          expect(yield* failure(readView(root, NOW * 1000))).toMatch(/needs the reviewed migration to version 14/);
          const store = yield* openStore(data);
          expect(yield* store.request({ op: "status" })).toMatchObject({ schema_version: 13, migration_required: true });
          expect(yield* failure(store.request({ op: "ritual_put", date: "2026-11-14", patch: { water: true }, events: untimed("water"), ...said() }))).toMatch(
            /needs the reviewed migration: back up, then run bin\/ritualctl --migrate --habits FILE/,
          );
          expect(yield* failure(store.request({ op: "rituals", from: "2026-11-01", to: "2026-11-14" }))).toMatch(/needs the reviewed migration/);
        }),
      ),
    ),
  );

  it.effect("moves only with definitions naming every habit column of the store and no other", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { data } = yield* version13;
          const store = yield* openStore(data);
          const without = { habits: DEFINITIONS.habits.filter((habit) => habit.id !== "wall_sit") };
          expect(yield* failure(store.migrate(without))).toMatch(/not named: wall_sit_seconds/);
          const wrongColumn = { habits: DEFINITIONS.habits.map((habit) => (habit.id === "wall_sit" ? { ...habit, column: "wall_sit" } : habit)) };
          expect(yield* failure(store.migrate(wrongColumn))).toMatch(/not named: wall_sit_seconds; no such column: wall_sit/);
          const early = { habits: DEFINITIONS.habits.map((habit) => (habit.id === "lights_out" ? { ...habit, since: "2026-11-14" } : habit)) };
          expect(yield* failure(store.migrate(early))).toMatch(/lights_out has an answer on 2026-11-13, before its since 2026-11-14/);
          const twice = { habits: [...DEFINITIONS.habits, { ...DEFINITIONS.habits[0]!, column: "other" }] };
          expect(yield* failure(store.migrate(twice))).toMatch(/id water is named twice/);
          // Nothing moved: the store is still at 13.
          expect(yield* store.request({ op: "status" })).toMatchObject({ schema_version: 13 });
        }),
      ),
    ),
  );

  it.effect("moves a column named before its name was reserved, as its own id, but gives no column a reserved id of its own", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { data, file } = yield* version13;
          withDatabase(file, (db) => db.exec("ALTER TABLE rituals ADD COLUMN workout INTEGER"));
          const drill = { column: "workout", id: "workout", name: "Made-up drill", doing: null, measure: "tick", since: null, due_by: null, journal: false };
          const store = yield* openStore(data);
          expect(yield* failure(store.migrate({ habits: [...DEFINITIONS.habits, { ...drill, id: "has_ritual" }] }))).toMatch(/workout's new id must be .*none of .*has_ritual/);
          expect(yield* store.request({ op: "status" })).toMatchObject({ schema_version: 13 });
          yield* store.migrate({ habits: [...DEFINITIONS.habits, drill] });
          const listed = ((yield* store.request({ op: "habits" })) as any).records.find((habit: any) => habit.id === "workout");
          expect(listed).toMatchObject({ id: "workout", field: "workout", name: "Made-up drill" });
        }),
      ),
    ),
  );

  it.effect("checks the move on a copy, leaving the store as it was, and finds every day, table and the way back the same", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, file, definitions } = yield* version13;
          const before = fileSha(file);
          const checked = yield* migrateCheck(root, definitions);
          expect(checked).toMatchObject({ checked: true, copy_only: true, passed: true, habits: 6, differences: { days: [], tables: [], reversed_days: [], reversed_tables: [] } });
          expect(checked).toMatchObject({ days: 4, events: 3 });
          expect(fileSha(file)).toBe(before);
          // It took no backup of the store and wrote nothing beside it.
          expect(fs.readdirSync(path.dirname(file))).toEqual(["ritual.sqlite3"]);
        }),
      ),
    ),
  );

  it.effect("moves with every answer, time, exception and audit row kept, and old requests still work", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, data, file, definitions } = yield* version13;
          const kept = untouched(file);
          const moved = yield* migrate(root, definitions);
          expect(moved).toMatchObject({ migrated: true, from_version: 13, schema_version: 14 });
          expect(fs.existsSync(moved.backup as string)).toBe(true);
          const { schema_migrations: versions, ...rest } = untouched(file);
          const { schema_migrations: versionsBefore, ...restBefore } = kept;
          expect(rest).toEqual(restBefore);
          expect(versions.map((row: any) => row.version)).toEqual([...versionsBefore.map((row: any) => row.version), 14]);
          const store = yield* openStore(data);
          const days = ((yield* store.request({ op: "rituals", from: "2026-11-09", to: "2026-11-13" })) as any).records;
          const day = (date: string, checkins: string[], notes: string | null, answers: Record<string, unknown>) => ({
            date, checkins, notes, water: null, fruit: null, yoga: null, wall_sit_seconds: null, diary: null, lights_out: null, ...answers,
          });
          expect(days.map(({ revision: _revision, ...record }: any) => record)).toEqual([
            day("2026-11-09", ["2026-11-09T10:30:00Z"], null, { water: true, fruit: false, diary: true, wall_sit_seconds: 60 }),
            day("2026-11-10", [], "Made-up note.", { water: true, fruit: true, yoga: true, wall_sit_seconds: 0 }),
            day("2026-11-12", [], null, { water: false }),
            day("2026-11-13", ["2026-11-13T09:45:00Z"], null, { water: true, diary: true, wall_sit_seconds: 75, lights_out: true }),
          ]);
          const after = yield* readView(root, NOW * 1000);
          expect(after.habits.map((habit) => [habit.id, habit.field])).toEqual(TEST_HABITS.map((habit) => [habit.id, habit.id === "wall_sit" ? "wall_sit_seconds" : habit.id]));
          const cells = (date: string) => after.daily.rows.find((row) => row.date === date)!.cells;
          expect(cells("2026-11-12").yoga).toMatchObject({ status: "not_applicable" });
          expect(cells("2026-11-13").wall_sit).toMatchObject({ status: "done", text: "1:15" });
          expect(cells("2026-11-13").lights_out!.deadline).toMatchObject({ on_time: false, time_basis: "user_stated" });
          expect(after.events.map((event) => [event.date, event.habit, event.basis])).toEqual([
            ["2026-11-13", "water", "user_stated"],
            ["2026-11-13", "lights_out", "user_stated"],
            ["2026-11-13", "wall_sit", "unknown"],
          ]);
          // A request in the shape the store took before (the column's name as the field) still works.
          yield* store.request({ op: "ritual_put", date: "2026-11-14", patch: { wall_sit_seconds: 90 }, events: untimed("wall_sit"), ...said() });
          const today = ((yield* store.request({ op: "rituals", from: "2026-11-14", to: "2026-11-14" })) as any).records[0];
          expect(today).toMatchObject({ wall_sit_seconds: 90, water: null });
          // The audit, written before the move, still reads as it was written.
          const history = (yield* store.request({ op: "history", entity: "rituals", id: "2026-11-13" })) as any[];
          expect(JSON.parse(history[0].after_json)).toMatchObject({ water: true, wall_sit_seconds: 75 });
        }),
      ),
    ),
  );

  it.effect("goes back to the store it moved from, and only while the list is as the move left it", () =>
    atNow(
      Effect.scoped(
        Effect.gen(function* () {
          const { root, data, file, definitions } = yield* version13;
          const days = () => inspect(file, (db) => db.prepare("SELECT * FROM rituals ORDER BY date").all());
          const original = days();
          yield* migrate(root, definitions);
          yield* Effect.scoped(Effect.flatMap(openStore(data), (moved) => moved.migrateDown));
          expect(days()).toEqual(original);
          yield* migrate(root, definitions);
          const store = yield* openStore(data);
          yield* store.request({ op: "habit_add", record: { name: "Cold shower", measure: "tick" }, ...said() });
          expect(yield* failure(store.migrateDown)).toMatch(/The habit list has changed since the migration/);
          expect(yield* store.request({ op: "status" })).toMatchObject({ schema_version: 14 });
        }),
      ),
    ),
  );
});
