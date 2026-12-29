// Habit events: when each habit was done, under the unchanged daily tick.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { pack, sha } from "../src/encoding.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { followDayClosesFile, instantZ, ritualDate } from "../src/instants.ts";
import { openStore } from "../src/store.ts";
import { BUNDLE, messageOf, tempDirectory, untimed } from "./helpers/fixtures.ts";

const SOURCE = "Fictional words. Source ID FICTIONAL-1. Received at 2026-10-10T21:30:00+11:00.";

const put = (date: string, patch: object, events: Array<object>, request_id: string, source_text = SOURCE) => ({
  op: "ritual_put",
  date,
  patch,
  events,
  request_id,
  source_text,
});

const setup = Effect.gen(function* () {
  const dir = yield* tempDirectory;
  const store = yield* openStore(dir);
  yield* store.request({ op: "import", bundle: BUNDLE });
  return { dir, store };
});

const failure = <A, E>(effect: Effect.Effect<A, E>) => effect.pipe(Effect.flip, Effect.map(messageOf));

const eventsOf = (store: { request: (r: unknown) => Effect.Effect<unknown, unknown> }, from: string, to = from) =>
  store.request({ op: "habit_events", from, to }).pipe(Effect.map((r: any) => r.records as Array<any>));

layer(NodeServices.layer, { excludeTestServices: true })("habit events", (it) => {
  it.effect("a new store has the events table: id, date, habit, done_at, basis and when it was told", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const columns = yield* store.sql.unsafe<{ name: string }>("PRAGMA table_info(habit_events)");
      expect(columns.map((c) => c.name)).toEqual(["id", "date", "habit", "done_at", "basis", "time_source", "received_at"]);
      const status = (yield* store.request({ op: "status" })) as any;
      expect([status.schema_version, status.migration_required, status.counts.habit_events]).toEqual([14, false, 0]);
    }),
  );

  it.effect("a report with times sets the ticks and records each event, audited, with exact retries", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const request = put(
        "2026-10-10",
        { yoga: true },
        [
          { habit: "water", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" },
          { habit: "fruit", done_at: "2026-10-10T21:30:00+11:00", basis: "message_received" },
          { habit: "yoga", done_at: null, basis: "unknown" },
        ],
        "FICTIONAL-1:ritual",
      );
      const ack = (yield* store.request(request)) as any;
      expect([ack.record.water, ack.record.fruit, ack.record.yoga, ack.record.diary]).toEqual([
        true,
        true,
        true,
        null,
      ]);
      expect(ack.events.map(({ id: _id, revision: _r, ...rest }: any) => rest)).toEqual([
        { date: "2026-10-10", habit: "water", done_at: "2026-10-10T10:00:00Z", basis: "user_stated", time_source: null, received_at: "2026-10-10T10:30:00Z" },
        // No time stated: placed at the message's receipt, which is also when he told it.
        { date: "2026-10-10", habit: "fruit", done_at: "2026-10-10T10:30:00Z", basis: "message_received", time_source: null, received_at: "2026-10-10T10:30:00Z" },
        { date: "2026-10-10", habit: "yoga", done_at: null, basis: "unknown", time_source: null, received_at: "2026-10-10T10:30:00Z" },
      ]);
      expect(ack.events.every((e: any) => e.revision < ack.revision)).toBe(true);
      // A lost acknowledgement is retried with the identical payload and gets the same answer, no new events.
      expect(yield* store.request(request)).toEqual({ ...ack, replayed: true });
      expect((yield* eventsOf(store, "2026-10-10")).length).toBe(3);
      expect(yield* failure(store.request({ ...request, events: [request.events[0]] }))).toBe(
        "request_id already used for different content",
      );
      // Each event has its own audit carrying the report's source text.
      const history = (yield* store.request({ op: "history", entity: "habit_events", id: ack.events[0].id })) as any;
      expect(history.map((h: any) => [h.action, h.before_json, h.source_text])).toEqual([["ritual_put", null, SOURCE]]);
      // A report without events (a note alone needs none) has no events key in its acknowledgement.
      const plain = (yield* store.request(put("2026-10-10", { notes: "Fictional note" }, [], "FICTIONAL-2:ritual"))) as any;
      expect("events" in plain).toBe(false);
    }),
  );

  it.effect("several events of one habit on one day, each with its own time or unknown", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request(
        put(
          "2026-10-10",
          {},
          [{ habit: "fruit", done_at: "2026-10-10T08:15:00+11:00", basis: "user_stated" }],
          "FICTIONAL-3:ritual",
        ),
      );
      yield* store.request(
        put(
          "2026-10-10",
          { fruit: true },
          [
            { habit: "fruit", done_at: "2026-10-10T15:00:00+11:00", basis: "user_stated" },
            { habit: "fruit", basis: "unknown" },
          ],
          "FICTIONAL-4:ritual",
        ),
      );
      const records = yield* eventsOf(store, "2026-10-10");
      expect(records.map((r) => [r.habit, r.done_at, r.basis])).toEqual([
        ["fruit", "2026-10-09T21:15:00Z", "user_stated"],
        ["fruit", "2026-10-10T04:00:00Z", "user_stated"],
        ["fruit", null, "unknown"],
      ]);
      expect(new Set(records.map((r) => r.id)).size).toBe(3);
      expect(records.every((r) => Number.isInteger(r.revision) && r.revision > 0)).toBe(true);
    }),
  );

  it.effect("unknown stays unknown and a time is never accepted without its basis", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const day = "2026-10-10";
      const at = "2026-10-10T21:00:00+11:00";
      const cases: Array<[object, RegExp]> = [
        [{ habit: "fruit", done_at: at, basis: "unknown" }, /null exactly when its basis is unknown/],
        [{ habit: "fruit", basis: "user_stated" }, /null exactly when its basis is unknown/],
        [{ habit: "fruit", done_at: "2026-10-10T21:00:00", basis: "user_stated" }, /UTC offset/],
        [{ habit: "fruit", done_at: at, basis: "scheduled" }, /basis must be one of/],
        [{ habit: "wall_sit_seconds", done_at: at, basis: "user_stated" }, /Unknown habit/],
        [{ habit: "fruit", done_at: at, basis: "user_stated", note: "x" }, /only habit, done_at, basis and time_source/],
        // Outside the logical date: before its 06:00 open (that still belongs to the day before), or, while the next
        // morning's sleep is not in, at or after its noon.
        [{ habit: "fruit", done_at: "2026-10-10T05:59:59+11:00", basis: "user_stated" }, /outside ritual date/],
        [{ habit: "fruit", done_at: "2026-10-11T12:00:00+11:00", basis: "user_stated" }, /outside ritual date/],
        // A receipt-time basis must be the receipt instant the source text states.
        [{ habit: "fruit", done_at: "2026-10-10T21:31:00+11:00", basis: "message_received" }, /Received at/],
      ];
      for (const [i, [event, message]] of cases.entries())
        expect(yield* failure(store.request(put(day, {}, [event], `bad-${i}`)))).toMatch(message);
      expect(yield* failure(store.request({ ...put(day, {}, [], "bad-shape"), events: {} }))).toMatch(
        /events must be an array/,
      );
      expect(yield* failure(store.request(put(day, {}, [], "empty")))).toMatch(/reported fields, events/);
      // An hour from now, on its own logical ritual date (before 06:00 that is the evening before), so only the future
      // rule can refuse it.
      const later = (Date.now() + 3_600_000) * 1000;
      const future = { habit: "fruit", done_at: instantZ(later), basis: "user_stated" };
      expect(yield* failure(store.request(put(ritualDate(later), {}, [future], "future")))).toMatch(/in the future/);
      expect((yield* store.counts).habit_events).toBe(0);
      expect((yield* store.get("rituals", day)) ?? null).toBeNull();
    }),
  );

  // The captain, 24 December 2026: "it's not a static 6 a.m. but it's a tentative 6 a.m. until a sleep tells us
  // otherwise". While the morning's sleep is not in, a doing he dates to the evening before is taken up to noon; once
  // the archive's closes' file says he fell asleep at 07:10, the evening ends there, and the next date opens then.
  it.effect("takes the evening's doing past 06:00 until noon while the morning is tentative, and to the close a sleep settled after", () =>
    Effect.gen(function* () {
      const { dir, store } = yield* setup;
      const tentative = (yield* store.request(
        put("2026-10-10", { water: true }, [{ habit: "water", done_at: "2026-10-11T07:04:00+11:00", basis: "user_stated" }], "pre-bed"),
      )) as any;
      expect(tentative.events[0].done_at).toBe("2026-10-10T20:04:00Z");
      const closes = path.join(dir, "day-closes.json");
      const asleep = Date.parse("2026-10-11T07:10:00+11:00");
      fs.writeFileSync(closes, JSON.stringify({ format: 1, closes: [{ day: "2026-10-10", at: asleep + 1, night: { module: "made-up-sleep", origin: "made-up", nativeId: "night-1" } }] }));
      followDayClosesFile(closes);
      try {
        expect([ritualDate(Date.parse("2026-10-11T07:09:00+11:00") * 1000), ritualDate(Date.parse("2026-10-11T07:11:00+11:00") * 1000)]).toEqual(["2026-10-10", "2026-10-11"]);
        expect(yield* failure(store.request(put("2026-10-10", {}, [{ habit: "fruit", done_at: "2026-10-11T07:30:00+11:00", basis: "user_stated" }], "past-sleep")))).toMatch(
          /outside ritual date 2026-10-10 \(06:00 that day to 07:10 the next, when that morning's sleep closed it/,
        );
        const morning = (yield* store.request(
          put("2026-10-11", {}, [{ habit: "fruit", done_at: "2026-10-11T07:30:00+11:00", basis: "user_stated" }], "after-sleep"),
        )) as any;
        expect(morning.events[0].done_at).toBe("2026-10-10T20:30:00Z");
      } finally {
        followDayClosesFile(undefined);
      }
    }),
  );

  it.effect("an after-midnight continuation belongs to the previous evening until 06:00", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const ack = (yield* store.request(
        put(
          "2026-10-10",
          {},
          [
            { habit: "water", done_at: "2026-10-11T00:40:00+11:00", basis: "user_stated" },
            { habit: "water", done_at: "2026-10-11T05:59:59+11:00", basis: "user_stated" },
          ],
          "late",
        ),
      )) as any;
      expect(ack.events.map((e: any) => e.done_at)).toEqual(["2026-10-10T13:40:00Z", "2026-10-10T18:59:59Z"]);
      const morning = (yield* store.request(
        put("2026-10-11", {}, [{ habit: "fruit", done_at: "2026-10-11T06:00:00+11:00", basis: "user_stated" }], "am"),
      )) as any;
      expect(morning.events[0].done_at).toBe("2026-10-10T19:00:00Z");
    }),
  );

  it.effect("a wall sit event needs the day's seconds; a recorded 'not done' needs correct first", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const wallSit = { habit: "wall_sit", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" };
      expect(yield* failure(store.request(put("2026-10-10", {}, [wallSit], "p1")))).toMatch(/wall_sit/);
      const ack = (yield* store.request(put("2026-10-10", { wall_sit: 60 }, [wallSit], "p2"))) as any;
      expect([ack.record.wall_sit, ack.events[0].habit]).toEqual([60, "wall_sit"]);
      // 2026-09-25 recorded fruit as not done in the fixtures.
      const fruit = { habit: "fruit", done_at: "2026-09-25T20:00:00+10:00", basis: "user_stated" };
      expect(yield* failure(store.request(put("2026-09-25", {}, [fruit], "p3")))).toMatch(/requires correct/);
      expect((yield* store.get("rituals", "2026-09-25"))!.fruit).toBe(false);
    }),
  );

  it.effect("an event conflicts with an applicability exception like any positive report", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request({
        op: "exception_add",
        record: { habit: "fruit", start_date: "2026-10-09", end_date: "2026-10-11", reason: "Fictional pause" },
        request_id: "pause",
        source_text: "Fictional pause",
      });
      const event = { habit: "fruit", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" };
      expect(yield* failure(store.request(put("2026-10-10", {}, [event], "x")))).toMatch(/applicability exception/);
      expect((yield* store.counts).habit_events).toBe(0);
    }),
  );

  it.effect("a past day's time is added later with a fresh report; the tick stays as it was", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      // 2026-09-30 was imported with fruit ticked and no times.
      const before = (yield* store.request({ op: "rituals", from: "2026-09-30", to: "2026-09-30" })) as any;
      const ack = (yield* store.request(
        put(
          "2026-09-30",
          {},
          [{ habit: "fruit", done_at: "2026-09-30T19:00:00+10:00", basis: "user_stated" }],
          "LATER-MSG:ritual:2026-09-30",
          "Fictional later words: 'I had fruit at 7 that night'. Source ID LATER-MSG. Received at 2026-10-12T09:00:00+11:00.",
        ),
      )) as any;
      const { revision: _r, ...unchanged } = before.records[0];
      expect(ack.record).toEqual(unchanged);
      expect((yield* eventsOf(store, "2026-09-30")).map((r) => r.done_at)).toEqual(["2026-09-30T09:00:00Z"]);
    }),
  );

  it.effect("corrections keep the revision guard; removal is audited; a tick waits for its events to go", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const ack = (yield* store.request(
        put("2026-10-10", {}, [{ habit: "water", basis: "unknown" }], "FICTIONAL-5:ritual"),
      )) as any;
      const event = ack.events[0];
      const correct = (patch: object, expected_revision: number, request_id: string, source_text = SOURCE) =>
        store.request({
          op: "correct",
          entity: "habit_events",
          id: event.id,
          patch,
          expected_revision,
          reason: "User later said when",
          request_id,
          source_text,
        });
      expect(yield* failure(correct({ done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" }, 1, "c0"))).toMatch(
        /Revision conflict/,
      );
      expect(yield* failure(correct({ habit: "fruit" }, event.revision, "c1"))).toMatch(/identity/);
      expect(yield* failure(correct({ basis: "user_stated" }, event.revision, "c2"))).toMatch(/null exactly/);
      const fixed = (yield* correct(
        { done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" },
        event.revision,
        "c3",
      )) as any;
      expect([fixed.record.done_at, fixed.record.basis]).toEqual(["2026-10-10T10:00:00Z", "user_stated"]);
      // The tick cannot be taken back while the event remains.
      const day = (yield* store.request({ op: "rituals", from: "2026-10-10", to: "2026-10-10" })) as any;
      const untick = (expected_revision: number, request_id: string) =>
        store.request({
          op: "correct",
          entity: "rituals",
          id: "2026-10-10",
          patch: { water: false },
          expected_revision,
          reason: "User said it was not taken",
          request_id,
          source_text: SOURCE,
        });
      expect(yield* failure(untick(day.records[0].revision, "u1"))).toMatch(
        /Remove the water events of 2026-10-10/,
      );
      const remove = (expected_revision: number, request_id: string) =>
        store.request({
          op: "habit_event_remove",
          id: event.id,
          expected_revision,
          reason: "User said it was not taken",
          request_id,
          source_text: SOURCE,
        });
      expect(yield* failure(remove(event.revision, "r0"))).toMatch(/Revision conflict/);
      const removed = (yield* remove(fixed.revision, "r1")) as any;
      expect(removed.record).toBeNull();
      expect(yield* remove(fixed.revision, "r1")).toEqual({ ...removed, replayed: true });
      expect(yield* eventsOf(store, "2026-10-10")).toEqual([]);
      const history = (yield* store.request({ op: "history", entity: "habit_events", id: event.id })) as any;
      expect(history.map((h: any) => [h.action, h.after_json === null])).toEqual([
        ["ritual_put", false],
        ["correct", false],
        ["habit_event_remove", true],
      ]);
      expect(JSON.parse(history[2].before_json).done_at).toBe("2026-10-10T10:00:00Z");
      expect(yield* failure(remove(removed.revision, "r2"))).toBe("Record not found");
      const unticked = (yield* untick(day.records[0].revision, "u2")) as any;
      expect(unticked.record.water).toBe(false);
    }),
  );

  it.effect("the events read filters by date range and habit", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request(
        put(
          "2026-10-10",
          {},
          [
            { habit: "fruit", done_at: "2026-10-10T08:00:00+11:00", basis: "user_stated" },
            { habit: "water", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" },
          ],
          "read-1",
        ),
      );
      const only = (yield* store.request({
        op: "habit_events",
        from: "2026-10-01",
        to: "2026-10-31",
        habit: "water",
      })) as any;
      expect([only.count, only.records[0].habit]).toEqual([1, "water"]);
      expect(
        yield* failure(store.request({ op: "habit_events", from: "2026-10-01", to: "2026-10-31", habit: "fish" })),
      ).toBe("Unknown habit");
    }),
  );

  it.effect("export and restore keep events; a snapshot event without its tick is refused", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request(
        put(
          "2026-10-10",
          {},
          [{ habit: "fruit", done_at: "2026-10-10T08:00:00+11:00", basis: "user_stated" }],
          "exp-1",
        ),
      );
      const snapshot = (yield* store.request({ op: "export" })) as any;
      expect(snapshot.schema_version).toBe(14);
      expect(snapshot.tables.habit_events.length).toBe(1);
      const other = yield* openStore(yield* tempDirectory);
      const restored = (yield* other.request({ op: "restore", snapshot })) as any;
      expect(restored.data_sha256).toBe(snapshot.data_sha256);
      const broken = JSON.parse(JSON.stringify(snapshot));
      // The day's fruit tick is its answer row; without it the event has no done tick above it.
      broken.tables.habit_answers = broken.tables.habit_answers.filter(
        (a: any) => !(a.date === "2026-10-10" && a.habit === "fruit"),
      );
      broken.data_sha256 = sha(pack(broken.tables));
      const third = yield* openStore(yield* tempDirectory);
      expect(yield* failure(third.request({ op: "restore", snapshot: broken }))).toMatch(/has no done tick/);
      expect((yield* third.counts).habit_events).toBe(0);
    }),
  );

  it.effect("ticking a habit without its event is refused, naming how to give the time", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const day = "2026-10-10";
      for (const habit of ["water", "fruit", "yoga", "diary"]) {
        const message = yield* failure(store.request(put(day, { [habit]: true }, [], `bare-${habit}`)));
        expect(message).toContain(`Ticking ${habit} needs its time`);
        expect(message).toContain('"basis":"unknown"');
      }
      // An event for a different habit does not cover it, and nothing was saved by any refusal.
      const other = [{ habit: "fruit", done_at: null, basis: "unknown" }];
      expect(yield* failure(store.request(put(day, { water: true }, other, "wrong-habit")))).toContain(
        "Ticking water needs its time",
      );
      expect([(yield* store.counts).habit_events, (yield* store.get("rituals", day)) ?? null]).toEqual([0, null]);
      // Saying the time is unknown is enough; so is a stated time.
      const unknown = (yield* store.request(
        put(day, { water: true }, [{ habit: "water", done_at: null, basis: "unknown" }], "unknown-ok"),
      )) as any;
      expect(unknown.events.map((e: any) => e.revision > 0)).toEqual([true]);
      // A wall sit too: its seconds say how long, not when, so it needs its time like any habit.
      expect(yield* failure(store.request(put(day, { wall_sit: 45 }, [], "wall_sit-bare")))).toContain(
        "Ticking wall_sit needs its time",
      );
      const wall_sit = (yield* store.request(put(day, { wall_sit: 45 }, untimed("wall_sit"), "wall_sit-ok"))) as any;
      expect([wall_sit.record.wall_sit, wall_sit.events[0].habit]).toEqual([45, "wall_sit"]);
      // A wall sit of 0 seconds is no wall sit done, so it needs no time.
      expect(((yield* store.request(put("2026-10-11", { wall_sit: 0 }, [], "wall_sit-zero"))) as any).record.wall_sit).toBe(0);
      // A restatement of a habit the day already has ticked is not a new tick, so it needs no event; a false or an
      // untouched habit needs none either.
      const again = (yield* store.request(put(day, { water: true }, [], "restated"))) as any;
      expect(again.record.water).toBe(true);
      const notDone = (yield* store.request(put(day, { fruit: false }, [], "not-done"))) as any;
      expect(notDone.record.fruit).toBe(false);
      // An old request id still replays as it did, whatever the rule says today.
      expect(
        (
          (yield* store.request(
            put(day, { water: true }, [{ habit: "water", done_at: null, basis: "unknown" }], "unknown-ok"),
          )) as any
        ).replayed,
      ).toBe(true);
    }),
  );

  it.effect("journal_entry_at also records the diary event at that instant", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const stamp = "2026-10-10T22:15:00+11:00";
      const journal = (patch: object, id: string, source = `Fictional journal. Received at ${stamp}.`) => ({
        op: "ritual_put",
        date: "2026-10-10",
        patch,
        journal_entry_at: stamp,
        request_id: id,
        source_text: source,
      });
      // An empty patch only sets the check-in, as before: diary is not done, so there is nothing to time.
      const bare = (yield* store.request(journal({}, "j-bare"))) as any;
      expect([bare.record.diary, "events" in bare, bare.record.checkins]).toEqual([
        null,
        false,
        ["2026-10-10T11:15:00Z"],
      ]);
      // Ticking diary with it records the event: a receipt when source_text says so ...
      const ack = (yield* store.request(journal({ diary: true }, "j-receipt"))) as any;
      expect(ack.events.map(({ id: _id, revision: _r, ...rest }: any) => rest)).toEqual([
        { date: "2026-10-10", habit: "diary", done_at: "2026-10-10T11:15:00Z", basis: "message_received", time_source: null, received_at: "2026-10-10T11:15:00Z" },
      ]);
      expect(yield* eventsOf(store, "2026-10-10")).toHaveLength(1);
      // ... and the exact retry replays without a second event.
      expect(((yield* store.request(journal({ diary: true }, "j-receipt"))) as any).replayed).toBe(true);
      expect(yield* eventsOf(store, "2026-10-10")).toHaveLength(1);
      // The day already has a diary event, so a later journal report adds none.
      yield* store.request(journal({ diary: true }, "j-later"));
      expect(yield* eventsOf(store, "2026-10-10")).toHaveLength(1);
    }),
  );

  it.effect("journal_entry_at is a stated time when no receipt is named, and yields to the request's own event", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const stamp = "2026-10-11T22:15:00+11:00";
      const request = (date: string, id: string, events?: Array<object>) => ({
        op: "ritual_put",
        date,
        patch: { diary: true },
        ...(events ? { events } : {}),
        journal_entry_at: stamp,
        request_id: id,
        source_text: "Fictional journal with the time taken from its own recording, no receipt named.",
      });
      const stated = (yield* store.request(request("2026-10-11", "j-stated"))) as any;
      expect(stated.events.map((e: any) => [e.habit, e.done_at, e.basis])).toEqual([
        ["diary", "2026-10-11T11:15:00Z", "user_stated"],
      ]);
      // The request's own diary event wins; the instant is not recorded twice.
      const own = [{ habit: "diary", done_at: "2026-10-12T21:00:00+11:00", basis: "user_stated" }];
      const explicit = (yield* store.request(request("2026-10-12", "j-own", own))) as any;
      expect(explicit.events.map((e: any) => e.done_at)).toEqual(["2026-10-12T10:00:00Z"]);
      // An instant outside its logical date is refused, as an explicit event would be, and saves nothing.
      expect(yield* failure(store.request(request("2026-10-13", "j-wrong-day")))).toMatch(/outside ritual date/);
      expect((yield* store.get("rituals", "2026-10-13")) ?? null).toBeNull();
    }),
  );
});
