// The walks and rides kept from the location history (tripWorkouts.ts, ../services.ts's TripWorkouts), on made-up ones
// alone, through the module's own services as the server builds them: each is a workout's row in the calendar at its
// times, read from his recorded data, a session (sessions.ts), a row of the Workouts table with its stops counted and
// told, and an activity on the Fitness page that says where to take it away; handed over again without it, over its
// days, every one of those goes; and one a device's workout overlaps is one session, one activity, with it.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, type ModuleStore } from "life-archive/sdk/server.ts";
import { NO_FILTERS, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { WorkoutEvent } from "../events.ts";
import exercise from "../module.ts";
import { ExerciseSessions, TRIP_ORIGIN, TripWorkouts, type TripToKeep } from "../services.ts";
import { TRIP_KEEPS_IT } from "./activities.ts";
import { applyWorkouts } from "./apply.ts";
import { exerciseRows } from "./calendar.ts";
import { EXERCISE } from "./db.ts";
import { ExerciseReads } from "./service.ts";
import { keptTrips } from "./tripWorkouts.ts";
import { WORKOUTS } from "./workoutsTab.ts";

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+11:00`);
const TRIP = "walk-from-00000000-0000-4000-8000-000000001003";
/** A made-up evening walk with a stop on it, as the location history hands it over. */
const WALK: TripToKeep = {
  trip: TRIP, family: "walk", start: at("2026-03-10", "19:28"), end: at("2026-03-10", "20:28"), meters: 4_240.4, saidAt: null, timeSource: `location history: the phone's walking motion ${TRIP}, 19:28 to 20:28`,
  stops: [{ from: at("2026-03-10", "19:50"), to: at("2026-03-10", "20:01"), named: null }],
};
/** The days it is handed over with. */
const DAYS = { from: at("2026-03-08", "06:00"), to: at("2026-03-12", "06:00") };

let root: string;
let life: TestingLifeArchive;
let db: DatabaseSync;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-exercise-trips-"));
  life = await testingLifeArchive(join(root, "data"), exercise);
  db = (life.module.context as ModuleStore).db!;
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

/** Runs `effect` with the module's services, as the server builds them. */
const served = <A, E>(effect: Effect.Effect<A, E, TripWorkouts | ExerciseSessions | ExerciseReads>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provide(life.module.answers.services!), Effect.scoped) as Effect.Effect<A, E>);
const keep = (trips: TripToKeep[], span = DAYS) => served(Effect.gen(function* () { return yield* (yield* TripWorkouts).keep(span, trips); }));
const tripRow = () => life.module.context.calendar.rowsAt([{ module: EXERCISE, origin: TRIP_ORIGIN, nativeId: TRIP }])[0] ?? null;
const sessions = () => served(Effect.gen(function* () { return yield* (yield* ExerciseSessions).between(at("2026-03-10", "00:00"), at("2026-03-11", "00:00")); }));
const activities = () => served(Effect.gen(function* () { return yield* (yield* ExerciseReads).activities; }));
const workoutRows = () => WORKOUTS.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "desc", after: null }).rows;

describe("a walk kept from the location history", () => {
  it("is a workout's row in the calendar at its times, a session, a Workouts row that tells its stops, and an activity", async () => {
    expect(await keep([WALK])).toEqual({ written: 1, withdrawn: 0 });
    expect(tripRow()).toMatchObject({
      kind: "workout", subkind: "walk", at: WALK.start, atEnd: WALK.end, timeBasis: "data_recorded", timeSource: WALK.timeSource,
      facts: { sport: "WALKING", distance_m: 4240, recorder: "iPhone recorder", timed: true, stops: 1 },
    });
    // The calendar's row is the module's rows' own: a rebuild makes the same.
    expect(exerciseRows(db).filter((row) => row.origin === TRIP_ORIGIN).map((row) => row.nativeId)).toEqual([TRIP]);

    const key = { module: EXERCISE, origin: TRIP_ORIGIN, nativeId: TRIP };
    expect(await sessions()).toEqual([{ key, copies: [key], family: "walk", start: WALK.start, end: WALK.end }]);

    const [row] = workoutRows();
    expect(row.cells).toMatchObject({ when: WALK.start, recorder: "iPhone recorder", origin: "Location history", distance: "4.2 km" });
    expect(WORKOUTS.detail(life.reads(), row.id).more.map((field) => [field.label, field.value])).toEqual(expect.arrayContaining([["Stop", "7:50 pm to 8:01 pm, 11 min"]]));
    // What it counts as is the one thing of it to change; its times are the phone's.
    expect(Object.keys(life.edits().locks(WORKOUTS.spec.kind, [row.id])[row.id]!).sort()).toEqual(["distance", "ended", "note", "sport", "when"]);

    const [activity] = await activities();
    expect(activity.detail).toMatchObject({ cannotDelete: TRIP_KEEPS_IT });
  });

  it("follows what is handed over: written once, changed in its place, and gone from everywhere once left out of its days", async () => {
    await keep([WALK]);
    expect(await keep([WALK])).toEqual({ written: 0, withdrawn: 0 });
    const saidAt = at("2026-03-10", "21:10");
    expect(await keep([{ ...WALK, family: "ride", saidAt }])).toEqual({ written: 1, withdrawn: 0 });
    expect(tripRow()).toMatchObject({ subkind: "ride", facts: { sport: "CYCLING" }, toldAt: saidAt });

    // Other days' being handed over says nothing of it.
    expect(await keep([], { from: DAYS.to, to: DAYS.to + 1 })).toEqual({ written: 0, withdrawn: 0 });
    expect(await keep([])).toEqual({ written: 0, withdrawn: 1 });
    expect([keptTrips(db), tripRow(), await sessions(), workoutRows(), await activities()]).toEqual([[], null, [], [], []]);
  });

  it("is one session with a device's workout over the same time", async () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('polar', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
    const walk: WorkoutEvent = { kind: "workout", id: "made-up-walk", sport: "WALKING", family: "walk", at: WALK.start + 60_000, endAt: WALK.end, streams: {}, file: "/home/sample/made-up-walk.json", bytes: 100 };
    applyWorkouts([walk], db, { id: source, platform: "polar", kind: "export", seenAt: 0, folder: join(root, "data") });
    await keep([WALK]);
    const [session, ...more] = await sessions();
    expect(more).toEqual([]);
    expect(session.copies.map((copy) => copy.origin).sort()).toEqual(["polar", TRIP_ORIGIN].sort());
  });
});
