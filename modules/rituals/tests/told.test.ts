// When a report was told (told.ts): every record that keeps a time keeps when it was told, beside its own time, which is
// one he stated, else his message's receipt; on made-up data.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { openStore } from "../src/store.ts";
import { receiptOf } from "../src/told.ts";
import { BUNDLE, tempDirectory } from "./helpers/fixtures.ts";

const RECEIVED = "2026-10-10T21:30:00+11:00";
const RECEIVED_Z = "2026-10-10T10:30:00Z";
const SOURCE = `Fictional words. Source ID FICTIONAL-TOLD. Received at ${RECEIVED}.`;
const TABLES = ["habit_events", "workouts", "ritual_attachment_checks", "weekly_target_entries"];

const setup = Effect.gen(function* () {
  const dir = yield* tempDirectory;
  const store = yield* openStore(dir);
  yield* store.request({ op: "import", bundle: BUNDLE });
  return { dir, store };
});

const put = (events: Array<object>, request_id: string, source_text = SOURCE) => ({ op: "ritual_put", date: "2026-10-10", patch: {}, events, request_id, source_text });

layer(NodeServices.layer, { excludeTestServices: true })("when a report was told", (it) => {
  it("is the latest receipt its source text names, or none", () => {
    expect(receiptOf(`Received at 2026-10-10T21:00:00+11:00, then received at ${RECEIVED}.`)).toBe(Date.parse(RECEIVED) * 1000);
    expect(receiptOf("Fictional words with no receipt.")).toBeNull();
  });

  it.effect("is a column the store adds as it opens to each table that keeps a time, its rows kept", () =>
    Effect.gen(function* () {
      const { dir, store } = yield* setup;
      const columns = (sql: typeof store.sql, table: string) => Effect.map(sql.unsafe<{ name: string }>(`PRAGMA table_info(${table})`), (rows) => rows.map((row) => row.name));
      for (const table of TABLES) expect(yield* columns(store.sql, table)).toContain("received_at");
      // A store from before it: the column gone, its workouts there.
      const workouts = (yield* store.sql.unsafe<{ n: number }>("SELECT COUNT(*) AS n FROM workouts"))[0]!.n;
      for (const table of TABLES) yield* store.sql.unsafe(`ALTER TABLE ${table} DROP COLUMN received_at`);
      const again = yield* openStore(dir);
      for (const table of TABLES) expect(yield* columns(again.sql, table)).toContain("received_at");
      expect((yield* again.sql.unsafe<{ n: number; told: number }>("SELECT COUNT(*) AS n, COUNT(received_at) AS told FROM workouts"))[0]).toEqual({ n: workouts, told: 0 });
    }),
  );

  it.effect("is never added to a store at a schema version this release does not know, which is refused first", () =>
    Effect.gen(function* () {
      const { dir, store } = yield* setup;
      const columns = (table: string) => Effect.map(store.sql.unsafe<{ name: string }>(`PRAGMA table_info(${table})`), (rows) => rows.map((row) => row.name));
      for (const table of TABLES) yield* store.sql.unsafe(`ALTER TABLE ${table} DROP COLUMN received_at`);
      yield* store.sql.unsafe("INSERT INTO schema_migrations VALUES(99, '2026-10-10T10:30:00Z')");
      const refused = yield* openStore(dir).pipe(Effect.flip);
      expect(refused.message).toMatch(/^Unsupported schema version 99/);
      for (const table of TABLES) expect(yield* columns(table)).not.toContain("received_at");
    }),
  );

  it.effect("places a report that states no time at its message's receipt; a stated time and \"just now\" stay his", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      // Made-up words: "water at 9, just had fruit, did my stretches", the last stating no time.
      const ack = (yield* store.request(
        put(
          [
            { habit: "water", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" },
            { habit: "fruit", done_at: RECEIVED, basis: "user_stated" },
            { habit: "yoga", done_at: RECEIVED, basis: "message_received" },
          ],
          "told-receipt",
        ),
      )) as any;
      expect(ack.events.map((e: any) => [e.habit, e.done_at, e.basis, e.received_at])).toEqual([
        ["water", "2026-10-10T10:00:00Z", "user_stated", RECEIVED_Z],
        ["fruit", RECEIVED_Z, "user_stated", RECEIVED_Z],
        ["yoga", RECEIVED_Z, "message_received", RECEIVED_Z],
      ]);
      // As stored and as the view shows it: at the receipt, not on its day with no time.
      const events = ((yield* store.request({ op: "habit_events", from: "2026-10-10", to: "2026-10-10" })) as any).records;
      expect(events.find((e: any) => e.habit === "yoga")).toMatchObject({ done_at: RECEIVED_Z, basis: "message_received", received_at: RECEIVED_Z });
      // A receipt that is not the message's is refused, as it always was.
      const wrong = yield* store.request(put([{ habit: "diary", done_at: "2026-10-10T21:10:00+11:00", basis: "message_received" }], "told-wrong")).pipe(Effect.flip);
      expect(wrong.message).toMatch(/Received at/);
      // So are a workout, an item's check and a weekly target entry with no stated time: each at the receipt.
      const walk = (yield* store.request({
        op: "workout_add", record: { date: "2026-10-10", type: "walk", details: "", started_at: null, ended_at: RECEIVED, basis: "message_received" }, request_id: "told-walk", source_text: SOURCE,
      })) as any;
      expect([walk.record.started_at, walk.record.ended_at, walk.record.basis, walk.record.received_at]).toEqual([null, RECEIVED_Z, "message_received", RECEIVED_Z]);
    }),
  );

  it.effect("stays when a received time is corrected to his stated one, and the receipt stays the record's time until then", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const [event] = ((yield* store.request(put([{ habit: "fruit", done_at: RECEIVED, basis: "message_received" }], "told-5"))) as any).events;
      const fixed = (yield* store.request({
        op: "correct", entity: "habit_events", id: event.id, patch: { done_at: "2026-10-10T19:00:00+11:00", basis: "user_stated" },
        expected_revision: event.revision, reason: "He said when", request_id: "told-5:time", source_text: "Fictional later words. Received at 2026-10-11T09:00:00+11:00.",
      })) as any;
      expect([fixed.record.done_at, fixed.record.basis, fixed.record.received_at]).toEqual(["2026-10-10T08:00:00Z", "user_stated", RECEIVED_Z]);
    }),
  );

  it.effect("is kept for every report, beside its own time or its lack of one", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const ack = (yield* store.request(
        put([{ habit: "water", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" }, { habit: "fruit", done_at: null, basis: "unknown" }], "told-1"),
      )) as any;
      expect(ack.events.map((e: any) => [e.habit, e.done_at, e.basis, e.received_at])).toEqual([
        ["water", "2026-10-10T10:00:00Z", "user_stated", RECEIVED_Z],
        ["fruit", null, "unknown", RECEIVED_Z],
      ]);
      // A source text that names no receipt: when the store wrote it.
      const before = Date.now();
      const bare = (yield* store.request(put([{ habit: "yoga", done_at: null, basis: "unknown" }], "told-2", "Fictional words, typed by hand."))) as any;
      const told = Date.parse(bare.events[0].received_at);
      expect(told).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
      expect(told).toBeLessThanOrEqual(Date.now());
    }),
  );

  it.effect("stays what it first was when the record is corrected, and is never a request's to set", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const [event] = ((yield* store.request(put([{ habit: "fruit", done_at: null, basis: "unknown" }], "told-3"))) as any).events;
      const fixed = (yield* store.request({
        op: "correct", entity: "habit_events", id: event.id, patch: { done_at: "2026-10-10T19:00:00+11:00", basis: "user_stated" },
        expected_revision: event.revision, reason: "He said when", request_id: "told-3:time", source_text: "Fictional later words. Received at 2026-10-11T09:00:00+11:00.",
      })) as any;
      expect([fixed.record.done_at, fixed.record.basis, fixed.record.received_at]).toEqual(["2026-10-10T08:00:00Z", "user_stated", RECEIVED_Z]);
      const workout = (yield* store.request({
        op: "workout_add", record: { date: "2026-10-10", type: "walk", details: "", started_at: null, ended_at: null, basis: "unknown", received_at: "2020-01-01T00:00:00Z" },
        request_id: "told-4", source_text: SOURCE,
      })) as any;
      expect(workout.record.received_at).toBe(RECEIVED_Z);
    }),
  );
});
