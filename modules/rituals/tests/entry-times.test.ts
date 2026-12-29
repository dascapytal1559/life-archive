// Every entry carries its time (schema version 13), on made-up data: a workout's start and end, a weekly target entry's
// time, a wall sit's doing, and a ritual day's correction that saves the time sent with its tick.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { HELP } from "../src/help.ts";
import { FIELDS } from "../src/records.ts";
import { openStore } from "../src/store.ts";
import { BUNDLE, messageOf, tempDirectory, untimed } from "./helpers/fixtures.ts";

const RECEIVED = "2026-10-10T21:30:00+11:00";
const SOURCE = `Fictional words. Source ID FICTIONAL-1. Received at ${RECEIVED}.`;

const setup = Effect.gen(function* () {
  const dir = yield* tempDirectory;
  const store = yield* openStore(dir);
  yield* store.request({ op: "import", bundle: BUNDLE });
  return { dir, store };
});

const failure = <A, E>(effect: Effect.Effect<A, E>) => effect.pipe(Effect.flip, Effect.map(messageOf));

const workout = (record: object, request_id: string, source_text = SOURCE) => ({ op: "workout_add", record, request_id, source_text });

layer(NodeServices.layer, { excludeTestServices: true })("entry times", (it) => {
  it.effect("a workout is logged with its start and end in their own fields, or says its time is unknown", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const bare = { date: "2026-10-10", type: "walk", details: "2 hours" };
      expect(yield* failure(store.request(workout(bare, "bare")))).toContain("Logging a workout needs its time");
      // An evening walk past midnight belongs to the evening's date, its end the next morning.
      const late = (yield* store.request(
        workout({ ...bare, started_at: "2026-10-10T23:15:00+11:00", ended_at: "2026-10-11T01:35:00+11:00", basis: "user_stated" }, "late"),
      )) as any;
      expect([late.record.started_at, late.record.ended_at, late.record.basis]).toEqual(["2026-10-10T12:15:00Z", "2026-10-10T14:35:00Z", "user_stated"]);
      // "Just finished": its end is the message's receipt, his time as clearly implied.
      const just = (yield* store.request(workout({ ...bare, type: "bike", ended_at: RECEIVED, basis: "user_stated" }, "just"))) as any;
      expect([just.record.started_at, just.record.ended_at]).toEqual([null, "2026-10-10T10:30:00Z"]);
      // No time stated: placed when he told it, its end the message's receipt, which is also when he told it.
      const told = (yield* store.request(workout({ ...bare, type: "run", ended_at: RECEIVED, basis: "message_received" }, "told"))) as any;
      expect([told.record.started_at, told.record.ended_at, told.record.basis, told.record.received_at]).toEqual([null, "2026-10-10T10:30:00Z", "message_received", "2026-10-10T10:30:00Z"]);
      // Unknown only when not even the receipt is known; the store still keeps when it was told.
      const unknown = (yield* store.request(workout({ ...bare, type: "swim", basis: "unknown" }, "unknown"))) as any;
      expect([unknown.record.started_at, unknown.record.ended_at, unknown.record.basis, unknown.record.received_at]).toEqual([null, null, "unknown", "2026-10-10T10:30:00Z"]);
      const read = (yield* store.request({ op: "workouts", from: "2026-10-10", to: "2026-10-10" })) as any;
      expect(read.records.map((r: any) => [r.type, r.basis]).toSorted()).toEqual([["bike", "user_stated"], ["run", "message_received"], ["swim", "unknown"], ["walk", "user_stated"]]);
    }),
  );

  it.effect("a workout's time keeps the habit events' rules", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const base = { date: "2026-10-10", type: "walk", details: "" };
      const refused = (record: object, id: string) => failure(store.request(workout({ ...base, ...record }, id)));
      expect(yield* refused({ started_at: "2026-10-10T05:00:00+11:00", basis: "user_stated" }, "early")).toMatch(/started_at .* is outside ritual date 2026-10-10/);
      expect(yield* refused({ started_at: "2026-10-10T20:00:00+11:00", ended_at: "2026-10-10T19:00:00+11:00", basis: "user_stated" }, "backwards")).toContain(
        "ended_at must be after started_at",
      );
      expect(yield* refused({ started_at: "2026-10-10T20:00:00+11:00", basis: "unknown" }, "unknown-with-time")).toContain("basis is unknown exactly when");
      expect(yield* refused({ basis: "user_stated" }, "stated-with-none")).toContain("basis is unknown exactly when");
      expect(yield* refused({ started_at: "2026-10-10T20:00:00+11:00", basis: "message_received" }, "not-the-receipt")).toContain("Received at");
      expect(yield* refused({ started_at: "2099-01-01T20:00:00+11:00", date: "2099-01-01", basis: "user_stated" }, "future")).toContain("in the future");
    }),
  );

  it.effect("a workout logged before times were kept gets its time with correct, its audit keeping it untimed before", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const [legacy] = ((yield* store.request({ op: "workouts", from: "2026-01-01", to: "2026-10-31" })) as any).records;
      expect([legacy.started_at, legacy.ended_at, legacy.basis]).toEqual([null, null, null]);
      const day = legacy.date as string;
      const ack = (yield* store.request({
        op: "correct",
        entity: "workouts",
        id: legacy.id,
        patch: { started_at: `${day}T18:00:00+10:00`, basis: "user_stated" },
        expected_revision: legacy.revision,
        reason: "Its time, stated",
        request_id: "time-legacy",
        source_text: "Fictional: started at six.",
      })) as any;
      expect([ack.record.started_at, ack.record.basis]).toEqual([`${day}T08:00:00Z`, "user_stated"]);
      const history = (yield* store.request({ op: "history", entity: "workouts", id: legacy.id })) as any;
      expect(JSON.parse(history.at(-1).before_json).basis ?? null).toBeNull();
    }),
  );

  it.effect("a weekly target entry carries its time", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request({ op: "target_add", record: { id: "fictional-laps", name: "Fictional laps", unit: "count", minimum: 2, start_date: "2026-10-05" }, request_id: "t", source_text: SOURCE });
      const log = (record: object, id: string) => store.request({ op: "target_log", record: { target_id: "fictional-laps", date: "2026-10-10", logged_by: "fictional", ...record }, request_id: id, source_text: SOURCE });
      expect(yield* failure(log({}, "bare"))).toContain("Logging an entry needs its time");
      expect(yield* failure(log({ done_at: "2026-10-12T09:00:00+11:00", basis: "user_stated" }, "outside"))).toContain("outside ritual date 2026-10-10");
      const entry = (yield* log({ done_at: RECEIVED, basis: "message_received" }, "now")) as any;
      // No time stated: at the message's receipt, which is also when he told it.
      expect([entry.record.done_at, entry.record.basis, entry.record.received_at]).toEqual(["2026-10-10T10:30:00Z", "message_received", "2026-10-10T10:30:00Z"]);
      const fixed = (yield* store.request({
        op: "correct",
        entity: "weekly_target_entries",
        id: entry.record.id,
        patch: { done_at: "2026-10-10T19:00:00+11:00", basis: "user_stated" },
        expected_revision: entry.revision,
        reason: "He said when",
        request_id: "entry-time",
        source_text: "Fictional: at seven.",
      })) as any;
      // Its time given later; when he first told it stays.
      expect([fixed.record.done_at, fixed.record.received_at]).toEqual(["2026-10-10T08:00:00Z", "2026-10-10T10:30:00Z"]);
    }),
  );

  it.effect("a ritual day's correct saves the time sent with a tick, and refuses a tick sent without one", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request({ op: "ritual_put", date: "2026-10-10", patch: { water: false }, request_id: "no", source_text: SOURCE });
      const correct = (extra: object, id: string) =>
        Effect.gen(function* () {
          return yield* store.request({
            op: "correct",
            entity: "rituals",
            id: "2026-10-10",
            patch: { water: true },
            expected_revision: yield* store.revision("rituals", "2026-10-10"),
            reason: "He took it after all",
            request_id: id,
            source_text: SOURCE,
            ...extra,
          });
        });
      expect(yield* failure(correct({}, "tick-bare"))).toContain("Ticking water needs its time");
      const ack = (yield* correct({ events: [{ habit: "water", done_at: "2026-10-10T21:00:00+11:00", basis: "user_stated" }] }, "tick-timed")) as any;
      expect([ack.record.water, ack.events.length]).toEqual([true, 1]);
      const events = (yield* store.request({ op: "habit_events", from: "2026-10-10", to: "2026-10-10" })) as any;
      expect(events.records.map((e: any) => [e.habit, e.done_at, e.basis])).toEqual([["water", "2026-10-10T10:00:00Z", "user_stated"]]);
      // Any other record has no events to take: refused, never dropped.
      const [w] = ((yield* store.request({ op: "workouts", from: "2026-01-01", to: "2026-10-31" })) as any).records;
      expect(
        yield* failure(
          store.request({ op: "correct", entity: "workouts", id: w.id, patch: { title: "Walk" }, events: untimed("water"), expected_revision: w.revision, reason: "x", request_id: "w-events", source_text: SOURCE }),
        ),
      ).toContain("events go with a ritual day");
    }),
  );

  it.effect("a wall sit done has its doing, by ritual_put or by correct", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const put = (patch: object, events: Array<object>, id: string) => store.request({ op: "ritual_put", date: "2026-10-10", patch, events, request_id: id, source_text: SOURCE });
      expect(yield* failure(put({ wall_sit: 75 }, [], "bare"))).toContain("Ticking wall_sit needs its time");
      const ack = (yield* put({ wall_sit: 75 }, [{ habit: "wall_sit", done_at: RECEIVED, basis: "user_stated" }], "timed")) as any;
      expect([ack.record.wall_sit, ack.events[0].done_at]).toEqual([75, "2026-10-10T10:30:00Z"]);
      // A day whose wall sit was saved before the rule gets its time as a fresh report with the event alone.
      yield* store.request({ op: "ritual_put", date: "2026-10-09", patch: { wall_sit: 0 }, request_id: "zero", source_text: SOURCE });
      const later = (yield* store.request({
        op: "correct",
        entity: "rituals",
        id: "2026-10-09",
        patch: { wall_sit: 60 },
        events: untimed("wall_sit"),
        expected_revision: yield* store.revision("rituals", "2026-10-09"),
        reason: "He did hold one",
        request_id: "wall-sit-correct",
        source_text: SOURCE,
      })) as any;
      expect([later.record.wall_sit, later.events[0].habit]).toEqual([60, "wall_sit"]);
    }),
  );

  it("rituals_help names every entity a correct takes, with an example of each", () => {
    const { about, ...entities } = HELP.corrections;
    expect(about).toContain("events");
    expect(Object.keys(entities).toSorted()).toEqual(Object.keys(FIELDS).toSorted());
    for (const [entity, words] of Object.entries(entities)) expect(words).toContain(`"entity":"${entity}"`);
  });
});
