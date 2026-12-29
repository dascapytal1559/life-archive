// A time read from his own recorded data (recordedTime.ts): basis data_recorded, with where it was read as time_source,
// on every record that keeps a time, and a store made before it widened as it opens, every row kept; on made-up data.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { HABIT_REF_SQL } from "../src/applicability.ts";
import { describe } from "../src/errors.ts";
import { openStore } from "../src/store.ts";
import { BUNDLE, messageOf, tempDirectory } from "./helpers/fixtures.ts";

const RECEIVED = "2026-10-10T21:30:00+11:00";
const SOURCE = `Fictional words: "log my ride from my location pins". Source ID FICTIONAL-READ. Received at ${RECEIVED}.`;
const PINS = "location history: left home 18:05, back home 18:50";
const TABLES = ["habit_events", "workouts", "ritual_attachment_checks", "weekly_target_entries"];

const setup = Effect.gen(function* () {
  const dir = yield* tempDirectory;
  const store = yield* openStore(dir);
  yield* store.request({ op: "import", bundle: BUNDLE });
  return { dir, store };
});

const failure = <A, E>(effect: Effect.Effect<A, E>) => effect.pipe(Effect.flip, Effect.map(messageOf));

const ride = (record: object, request_id: string) => ({
  op: "workout_add",
  record: { date: "2026-10-10", type: "bike", details: "Fictional ride", started_at: "2026-10-10T18:05:00+11:00", ended_at: "2026-10-10T18:50:00+11:00", ...record },
  request_id,
  source_text: SOURCE,
});

const columns = (sql: { unsafe: <A extends object>(statement: string) => Effect.Effect<ReadonlyArray<A>, unknown> }, table: string) =>
  Effect.map(sql.unsafe<{ name: string }>(`PRAGMA table_info(${table})`), (rows) => rows.map((row) => row.name));

layer(NodeServices.layer, { excludeTestServices: true })("a time read from his recorded data", (it) => {
  it.effect("is a workout's time with where it was read, and is refused without it, or with a source on any other time", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const read = (yield* store.request(ride({ basis: "data_recorded", time_source: `  ${PINS} ` }, "read"))) as any;
      expect([read.record.started_at, read.record.ended_at, read.record.basis, read.record.time_source, read.record.received_at]).toEqual([
        "2026-10-10T07:05:00Z",
        "2026-10-10T07:50:00Z",
        "data_recorded",
        PINS,
        "2026-10-10T10:30:00Z",
      ]);
      expect(yield* failure(store.request(ride({ basis: "data_recorded" }, "no-source")))).toContain("time_source names where");
      expect(yield* failure(store.request(ride({ basis: "data_recorded", time_source: " " }, "blank")))).toContain("time_source must be a non-empty string");
      expect(yield* failure(store.request(ride({ basis: "user_stated", time_source: PINS }, "said-with-source")))).toContain("time_source names where");
      // A time read from his data is still a time: one is needed, inside its day and passed.
      expect(yield* failure(store.request(ride({ started_at: null, ended_at: null, basis: "data_recorded", time_source: PINS }, "none")))).toContain("basis is unknown exactly when");

      // Moved without its source, it names where again, or becomes a time of another kind, which keeps none.
      const moved = { op: "correct", entity: "workouts", id: read.record.id, expected_revision: read.revision, reason: "Fictional: the pins were a minute out", source_text: SOURCE };
      expect(yield* failure(store.request({ ...moved, patch: { started_at: "2026-10-10T18:06:00+11:00" }, request_id: "moved-bare" }))).toContain("time_source names where");
      const said = (yield* store.request({ ...moved, patch: { started_at: "2026-10-10T18:06:00+11:00", basis: "user_stated" }, request_id: "moved-said" })) as any;
      expect([said.record.basis, said.record.time_source, said.record.received_at]).toEqual(["user_stated", null, "2026-10-10T10:30:00Z"]);
    }),
  );

  it.effect("is a habit's doing, a check's tick and a target entry's time, each with where it was read", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const at = "2026-10-10T19:05:00+11:00";
      const put = (event: object, request_id: string) => store.request({ op: "ritual_put", date: "2026-10-10", patch: {}, events: [{ habit: "fruit", done_at: at, ...event }], request_id, source_text: SOURCE });
      const doing = (yield* put({ basis: "data_recorded", time_source: PINS }, "doing")) as any;
      expect(doing.events.map((e: any) => [e.done_at, e.basis, e.time_source])).toEqual([["2026-10-10T08:05:00Z", "data_recorded", PINS]]);
      expect(yield* failure(put({ basis: "data_recorded" }, "doing-bare"))).toContain("time_source names where");
      expect(yield* failure(put({ basis: "message_received", time_source: PINS }, "doing-told"))).toContain("time_source names where");

      yield* store.request({ op: "attachment_add", record: { id: "fictional-check", ritual: "evening", text: "Fictional check", start_date: "2026-10-03", end_date: null, role: "required_check" }, request_id: "check:setup", source_text: "Fictional scope" });
      const ticked = (yield* store.request({ op: "attachment_check", attachment_id: "fictional-check", date: "2026-10-10", done: true, done_at: at, basis: "data_recorded", time_source: PINS, request_id: "check", source_text: SOURCE })) as any;
      expect([ticked.record.basis, ticked.record.time_source]).toEqual(["data_recorded", PINS]);

      yield* store.request({ op: "target_add", record: { id: "fictional-laps", name: "Fictional laps", unit: "count", minimum: 2, start_date: "2026-10-05" }, request_id: "t", source_text: SOURCE });
      const entry = (yield* store.request({ op: "target_log", record: { target_id: "fictional-laps", date: "2026-10-10", logged_by: "fictional", done_at: at, basis: "data_recorded", time_source: PINS }, request_id: "entry", source_text: SOURCE })) as any;
      expect([entry.record.basis, entry.record.time_source]).toEqual(["data_recorded", PINS]);
      const unsourced = store.request({ op: "target_log", record: { target_id: "fictional-laps", date: "2026-10-10", logged_by: "fictional", done_at: at, basis: "data_recorded" }, request_id: "entry-bare", source_text: SOURCE });
      expect(yield* failure(unsourced)).toContain("time_source names where");
    }),
  );

  it.effect("is let in as a store made before it opens: each table widened, every row and its basis kept", () =>
    Effect.gen(function* () {
      const { dir, store } = yield* setup;
      yield* store.request(ride({ basis: "user_stated" }, "before"));
      // A store from before it: no time_source, and a basis CHECK that knows three bases.
      const narrow = "basis IN ('user_stated','message_received','unknown')";
      for (const table of TABLES.filter((t) => t !== "habit_events"))
        for (const statement of [
          `ALTER TABLE ${table} DROP COLUMN time_source`,
          `ALTER TABLE ${table} ADD COLUMN basis_old TEXT CHECK(${narrow.replace("basis", "basis_old")})`,
          `UPDATE ${table} SET basis_old=basis`,
          `ALTER TABLE ${table} DROP COLUMN basis`,
          `ALTER TABLE ${table} RENAME COLUMN basis_old TO basis`,
        ])
          yield* store.sql.unsafe(statement);
      for (const statement of [
        "DROP INDEX idx_habit_events_date",
        "DROP INDEX idx_habit_events_habit_done_at",
        "ALTER TABLE habit_events RENAME TO habit_events_new",
        `CREATE TABLE habit_events(
 id TEXT PRIMARY KEY,
 date TEXT NOT NULL REFERENCES rituals(date),
 habit TEXT NOT NULL ${HABIT_REF_SQL},
 done_at TEXT,
 basis TEXT NOT NULL CHECK(${narrow}),
 received_at TEXT,
 CHECK((done_at IS NULL) = (basis = 'unknown'))
)`,
        "CREATE INDEX idx_habit_events_date ON habit_events(date)",
        "CREATE INDEX idx_habit_events_habit_done_at ON habit_events(habit,done_at)",
        "INSERT INTO habit_events SELECT id,date,habit,done_at,basis,received_at FROM habit_events_new",
        "DROP TABLE habit_events_new",
      ])
        yield* store.sql.unsafe(statement);
      const rows = (sql: typeof store.sql, table: string) => sql.unsafe<Record<string, unknown>>(`SELECT id,basis${table === "workouts" ? ",started_at,ended_at" : ",done_at"},received_at FROM ${table} ORDER BY id`);
      const before = yield* Effect.forEach(TABLES, (table) => rows(store.sql, table));
      expect(before.flat().length).toBeGreaterThan(0);

      const again = yield* openStore(dir);
      for (const table of TABLES) expect(yield* columns(again.sql, table)).toContain("time_source");
      expect(yield* Effect.forEach(TABLES, (table) => rows(again.sql, table))).toEqual(before);
      const indexes = yield* again.sql.unsafe<{ name: string }>("SELECT name FROM sqlite_schema WHERE type='index' AND tbl_name='habit_events' AND sql IS NOT NULL ORDER BY name");
      expect(indexes.map((index) => index.name)).toEqual(["idx_habit_events_date", "idx_habit_events_habit_done_at"]);
      // It takes a time read from his data now, and its CHECKs hold the rule below the store's own.
      yield* again.request(ride({ type: "run", basis: "data_recorded", time_source: PINS }, "after"));
      const refused = yield* again.sql.unsafe("UPDATE workouts SET time_source=NULL WHERE basis='data_recorded'").pipe(Effect.flip);
      expect(describe(refused)).toMatch(/CHECK constraint failed/);
      // Opened again, it is left as it is.
      const third = yield* openStore(dir);
      expect((yield* third.sql.unsafe<{ n: number }>("SELECT COUNT(*) AS n FROM workouts WHERE basis='data_recorded'"))[0]!.n).toBe(1);
    }),
  );
});
