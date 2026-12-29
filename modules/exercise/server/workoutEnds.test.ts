// Where his workouts ended, for the other modules (workoutEnds.ts, ../services.ts's WorkoutEnds), on made-up workouts:
// a ride whose Polar copy holds a route ends at its route's last point; a run whose copy holds none is left out; and
// only the sessions that ended in the span asked about are answered.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Effect, type ModuleStore } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { WorkoutEvent } from "../events.ts";
import exercise from "../module.ts";
import { applyWorkouts } from "./apply.ts";
import { workoutEnds } from "./workoutEnds.ts";

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+11:00`);
const MINUTE = 60_000;

let root: string;
let data: string;
let life: TestingLifeArchive;
let db: DatabaseSync;

const RIDE_START = at("2026-03-08", "17:00");
const RUN_START = at("2026-03-08", "07:00");

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-exercise-ends-"));
  data = join(root, "data");
  life = await testingLifeArchive(data, exercise);
  db = (life.module.context as ModuleStore).db;
  await mkdir(join(data, "copies"), { recursive: true });
  // A made-up ride across a made-up town: from a park to a market.
  await writeFile(join(data, "copies", "ride1.json"), JSON.stringify({ route: [{ latitude: -37.8001, longitude: 144.9001 }, { latitude: -37.8102, longitude: 144.9203 }, { latitude: -37.8205, longitude: 144.9304 }] }));
  await writeFile(join(data, "copies", "run1.json"), JSON.stringify({ route: [] }));
  const workout = (id: string, family: WorkoutEvent["family"], start: number, minutes: number): WorkoutEvent =>
    ({ kind: "workout", id, sport: family === "run" ? "RUNNING" : "ROAD_BIKING", family, at: start, endAt: start + minutes * MINUTE, streams: {}, file: join(data, "copies", `${id}.json`), bytes: 100 });
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('polar', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
  applyWorkouts([workout("run1", "run", RUN_START, 30), workout("ride1", "ride", RIDE_START, 40)], db, { id: source, platform: "polar", kind: "export", seenAt: 0, folder: data });
});

afterAll(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const between = (from: number, to: number) => Effect.runPromise(workoutEnds(db, data).between(from, to));

it("says where a ride ended, at its route's last point, and leaves out a run whose copy holds no route", async () => {
  expect(await between(at("2026-03-08", "06:00"), at("2026-03-08", "23:00"))).toEqual([
    { key: { module: "exercise", origin: "polar", nativeId: "ride1" }, family: "ride", start: RIDE_START, end: RIDE_START + 40 * MINUTE, lat: -37.8205, lng: 144.9304 },
  ]);
});

it("answers only the workouts that ended in the span", async () => {
  expect(await between(RIDE_START, RIDE_START + 39 * MINUTE)).toEqual([]);
  expect(await between(RIDE_START + 40 * MINUTE, RIDE_START + 41 * MINUTE)).toHaveLength(1);
});
