// The workouts as sessions for the other modules (sessions.ts, ../services.ts's ExerciseSessions), on made-up workouts:
// a run two sources kept a copy of is one session known by both keys, from its earliest start to its latest end; a ride
// is one of its own; a workout logged in Rituals is a session when he gave it a start and an end, and none on its day
// alone; and a session is found by any time it overlaps.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Effect, type ModuleStore } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { WorkoutEvent } from "../events.ts";
import exercise from "../module.ts";
import { applyWorkouts } from "./apply.ts";
import { EXERCISE } from "./db.ts";
import { keepLogged, LOGGED_ORIGIN } from "./loggedActivities.ts";
import { exerciseSessions, sessionsOf } from "./sessions.ts";

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+11:00`);
const MINUTE = 60_000;
const workout = (id: string, family: WorkoutEvent["family"], start: number, minutes: number): WorkoutEvent =>
  ({ kind: "workout", id, sport: family === "run" ? "RUNNING" : "ROAD_BIKING", family, at: start, endAt: start + minutes * MINUTE, streams: {}, file: `/home/sample/${id}.json`, bytes: 100 });

const RUN = workout("run1", "run", at("2026-03-08", "07:00"), 30);
const RUN_COPY = workout("run1-copy", "run", at("2026-03-08", "07:01"), 31);
const RIDE = workout("ride1", "ride", at("2026-03-08", "17:00"), 60);

let root: string;
let life: TestingLifeArchive;
let db: DatabaseSync;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-exercise-sessions-"));
  life = await testingLifeArchive(join(root, "data"), exercise);
  db = (life.module.context as ModuleStore).db;
  const apply = (platform: string, events: WorkoutEvent[]) => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES (?, 'test', 'export', 'test', 0, 'ok')").run(platform).lastInsertRowid);
    applyWorkouts(events, db, { id: source, platform, kind: "export", seenAt: 0, folder: join(root, "data") });
  };
  apply("polar", [RUN, RIDE]);
  apply("strava", [RUN_COPY]);
  keepLogged(db, [
    { id: "rituals-2026-03-09-1", day: "2026-03-09", family: "other", sport: "Gym push", minutes: 45, at: at("2026-03-09", "18:00"), atEnd: at("2026-03-09", "18:45"), toldAt: null, timeBasis: "user_stated", timeSource: null },
    { id: "rituals-2026-03-10-1", day: "2026-03-10", family: "other", sport: "Gym pull", minutes: 40, at: null, atEnd: null, toldAt: null, timeBasis: null, timeSource: null },
  ]);
});

afterAll(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const key = (origin: string, nativeId: string) => ({ module: EXERCISE, origin, nativeId });

describe("the workouts as sessions", () => {
  it("makes the copies of one run one session, start to end, with its family of sport, and leaves a logged workout with no time out", () => {
    expect(sessionsOf(db)).toEqual([
      { key: key("polar", "run1"), copies: [key("polar", "run1"), key("strava", "run1-copy")], family: "run", start: RUN.at, end: RUN_COPY.endAt },
      { key: key("polar", "ride1"), copies: [key("polar", "ride1")], family: "ride", start: RIDE.at, end: RIDE.endAt },
      { key: key(LOGGED_ORIGIN, "rituals-2026-03-09-1"), copies: [key(LOGGED_ORIGIN, "rituals-2026-03-09-1")], family: "other", start: at("2026-03-09", "18:00"), end: at("2026-03-09", "18:45") },
    ]);
  });

  it("answers the sessions a stretch of time overlaps, and every copy of the one a key is of", async () => {
    const service = exerciseSessions(db);
    const morning = await Effect.runPromise(service.between(at("2026-03-08", "07:20"), at("2026-03-08", "12:00")));
    expect(morning.map((session) => session.key.nativeId)).toEqual(["run1"]);
    expect(await Effect.runPromise(service.between(at("2026-03-08", "06:00"), at("2026-03-08", "07:00")))).toEqual([]);
    expect(await Effect.runPromise(service.copiesOf(key("strava", "run1-copy")))).toEqual([key("strava", "run1-copy"), key("polar", "run1")]);
    expect(await Effect.runPromise(service.copiesOf(key("polar", "nothing")))).toEqual([]);
    expect(await Effect.runPromise(service.copiesOf({ module: "logbook", origin: "logbook", nativeId: "run1" }))).toEqual([]);
  });
});
