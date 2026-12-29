// The Apple Health workouts the iPhone recorder sends, with the two real modules side by side: the location history
// storing each as the phone sent it and handing it over (modules/location-history/server/healthWorkouts.ts), and the
// exercise module keeping it as a copy of origin apple-health (modules/exercise/server/healthWorkouts.ts), which gives
// the recorder trip it covers its mode. The intent: a ride a bike's app (Bosch's eBike Flow) wrote to Health labels the
// trip it covers as cycling, a ride left running after he got off labels no later trip, and the device's own copy of a
// ride outranks Health's. On the made-up town (the location history's fixtures) and made-up workouts, never anyone's data.

import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, Effect, Layer, wallClock, type AnyModuleDefinition } from "../../../sdk/server.ts";
import { setClock } from "../../../sdk/testing.ts";
import { Archive } from "../../../server/archive/index.ts";
import { CALENDAR_FILE } from "../../../server/calendar/db.ts";
import { moduleOwners } from "../../../server/modules/compose.ts";
import { moduleReads } from "../../../server/modules/loader.ts";
import { moduleDatabaseFile, openModuleDatabase, type ModuleStore } from "../../../server/modules/store.ts";
import { closeReads, openReads } from "../../../server/viewer/connection.ts";
import type { Reads } from "../../../server/viewer/tab.ts";
import { NO_FILTERS } from "../../../viewer/wire.ts";
import exerciseModule from "../../../modules/exercise/module.ts";
import { exerciseActivities } from "../../../modules/exercise/server/activities.ts";
import { applyWorkouts } from "../../../modules/exercise/server/apply.ts";
import { layTombstones } from "../../../modules/exercise/server/deletedWorkouts.ts";
import { healthCopyFile } from "../../../modules/exercise/server/healthWorkouts.ts";
import { WorkoutIndex } from "../../../modules/exercise/server/workoutIndex.ts";
import { WORKOUTS } from "../../../modules/exercise/server/workoutsTab.ts";
import { MADE_UP_INSTALLATION, recorderBatches, RIDE_HOME } from "../../../modules/location-history/fixtures/recorder.ts";
import { localStamp } from "../../../modules/location-history/fixtures/timeline.ts";
import { keepRecorderBatches } from "../../../modules/location-history/fixtures/write.ts";
import locationModule from "../../../modules/location-history/module.ts";
import { offerWorkouts } from "../../../modules/location-history/server/healthWorkouts.ts";
import { storeBatch } from "../../../modules/location-history/server/recorder.ts";
import { readBatch } from "../../../modules/location-history/server/recorderBatch.ts";
import { recorderTrips } from "../../../modules/location-history/server/recorderTrips.ts";
import { tripWorkouts } from "../../../modules/location-history/server/workoutsOver.ts";
import { RECORDER_VERSION } from "../../../modules/location-history/wire.ts";

const FIRST = "2026-03-02";
const day = (n: number) => addDays(FIRST, n);
const at = (n: number, time: string) => wallClock(day(n), time);
const stamp = (n: number, time: string) => localStamp(at(n, time));
const NOW = at(10, "12:00");
/** Day 10's tram to work, from the visit at home it leaves. */
const TRAM = "trip-from-00000000-0000-4000-8000-000000001009";

/** A made-up cycling workout the bike's app wrote to Health, from `from` to `to` on day `n`, paused at the times in `pauses` and never resumed after the last. */
const ride = (uuid: string, n: number, from: string, to: string, events: Array<[string, string]> = []) => ({
  id: uuid, kind: "workout", capturedAt: stamp(n, from), endedAt: stamp(n, to), activityType: "cycling", sourceName: "eBike Flow",
  sourceBundleId: "com.example.ebike-flow", distanceM: 8200, energyKcal: 240, events: events.map(([type, time]) => ({ type, at: stamp(n, time) })),
  route: [[0, -37.81, 144.96, 5], [60, -37.811, 144.961, 5]],
});
const HOME_RIDE = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a01";
const PARK_RIDE = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a02";
const LEFT_RUNNING = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a03";

let dataDir: string;
let dbs: DatabaseSync[];
let archive: Archive;
let reads: Reads;
let services: Layer.Layer<never>;
let device: number;

/** `definition`'s database in `dataDir`, opened as the server opens it, and its store. */
function opened(definition: AnyModuleDefinition): ModuleStore {
  const { db } = openModuleDatabase(moduleDatabaseFile(dataDir, definition.id, definition.database!), definition.database!, { folder: dataDir });
  dbs.push(db);
  return { id: definition.id, folder: join(dataDir, "modules", definition.id), mark: null, lines: {}, definition, db };
}

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  dataDir = await mkdtemp(join(tmpdir(), "life-archive-health-workouts-"));
  dbs = [];
  const exercise = opened(exerciseModule);
  const location = opened(locationModule);
  keepRecorderBatches(location.db!, recorderBatches(FIRST), NOW);
  device = (location.db!.prepare("SELECT id FROM recorder_device WHERE name = 'sample-phone'").get() as { id: number }).id;
  // His watch's ride over the way from work to the park, as the exercise module's testing data holds one.
  const source = Number(exercise.db!.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('polar', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
  applyWorkouts(
    [{ kind: "workout", id: "made-up-ride", sport: "ROAD_BIKING", family: "ride", at: at(8, "17:52"), endAt: at(8, "18:40"), streams: {}, file: "/home/sample/made-up-ride.json", bytes: 100 }],
    exercise.db!,
    { id: source, platform: "polar", kind: "export", seenAt: 0, folder: dataDir },
  );
  archive = await Archive.open(dataDir, { stores: { on: [exercise, location], off: [], broken: [] }, warn: () => {} });
  archive.calendar.rebuild();
  reads = openReads(join(dataDir, CALENDAR_FILE), moduleOwners(archive.modules), moduleReads({ on: archive.modules }, dataDir));
  services = archive.modules.reduce<Layer.Layer<never>>((all, module) => (module.answers.services ? Layer.merge(all, module.answers.services) : all), Layer.empty);
});

afterEach(async () => {
  closeReads(reads);
  archive.close();
  for (const db of dbs) db.close();
  await rm(dataDir, { recursive: true, force: true });
});

const served = <A, E, R>(effect: Effect.Effect<A, E, R>): Promise<A> => Effect.runPromise(effect.pipe(Effect.provide(services), Effect.scoped) as Effect.Effect<A, E>);
const location = () => archive.modules.find((module) => module.id === locationModule.id)!.db as DatabaseSync;
const exercise = () => archive.modules.find((module) => module.id === exerciseModule.id)!.db as DatabaseSync;
/** Sends `events` as the phone would, then hands what came over, as the door does after a batch. */
async function sent(events: unknown[]): Promise<void> {
  storeBatch(location(), device, readBatch({ version: RECORDER_VERSION, installation: MADE_UP_INSTALLATION, events }, NOW, RECORDER_VERSION), NOW);
  await served(offerWorkouts(location()));
}
/** Each trip of day `n` the Location page shows: its id, its mode and the origin of the workout it is read from. */
async function trips(n: number): Promise<Array<[string, string, string | null]>> {
  const [from, to] = [at(n, "00:00"), at(n + 1, "00:00")];
  const workouts = await served(tripWorkouts(location(), NOW, from, to));
  return recorderTrips(location(), NOW, from, to, workouts).map((trip) => [trip.id, trip.mode, trip.workout?.origin ?? null]);
}
const trip = async (n: number, id: string) => (await trips(n)).find(([one]) => one === id);
/** The Fitness page's activities, newest first: each its copies' sources, the one shown first. */
const fitness = async () => (await exerciseActivities({ byHand: [], workouts: new WorkoutIndex(exercise()).all() })).map((built) => built.copies.map((one) => one.copy.origin));
/** The Workouts table's rows, one an activity: when, and the source of its first copy. */
const listed = () => WORKOUTS.rows(reads, NO_FILTERS, { offset: 0, limit: 50, sort: "when", direction: "asc", after: null }).rows.map((row) => [row.cells.when, row.cells.origin]);
const inCalendar = (uuid: string) =>
  archive.calendarDb.prepare("SELECT subkind, at, at_end AS atEnd FROM main.event WHERE module = 'exercise' AND origin = 'apple-health' AND native_id = ?").get(uuid) ?? null;

describe("an Apple Health workout the recorder sends", () => {
  it("labels the trip it covers as its sport, and one left running in its app labels no trip after it stopped", async () => {
    expect(await trip(8, RIDE_HOME)).toEqual([RIDE_HOME, "in a vehicle", null]);
    expect(await trip(10, TRAM)).toEqual([TRAM, "in a vehicle", null]);
    await sent([
      ride(HOME_RIDE, 8, "19:27", "20:00"),
      // Ridden to the tram stop, then left running in the app through the tram ride and paused only at work.
      ride(LEFT_RUNNING, 10, "07:30", "09:30", [["pause", "08:05"], ["resume", "08:06"], ["motion-paused", "08:08"], ["pause", "09:20"]]),
    ]);
    expect(await trip(8, RIDE_HOME)).toEqual([RIDE_HOME, "cycling", "apple-health"]);
    expect(inCalendar(HOME_RIDE)).toEqual({ subkind: "ride", at: at(8, "19:27"), atEnd: at(8, "20:00") });
    // Stopped at 08:08, when the device paused for lack of motion and never moved again: the tram stays a vehicle.
    expect(await trip(10, TRAM)).toEqual([TRAM, "in a vehicle", null]);
    expect(inCalendar(LEFT_RUNNING)).toEqual({ subkind: "ride", at: at(10, "07:30"), atEnd: at(10, "08:08") });
  });

  it("joins his watch's copy of the same ride, which outranks it, though only Health's holds a route", async () => {
    await sent([ride(PARK_RIDE, 8, "17:51", "18:41"), ride(HOME_RIDE, 8, "19:27", "20:00")]);
    expect(await fitness()).toEqual([["apple-health"], ["polar", "apple-health"]]);
    expect(listed()).toEqual([[at(8, "17:52"), "Polar"], [at(8, "19:27"), "Apple Health"]]);
  });

  it("is changed when the phone sends it changed, and taken away, its copy's file too, when it is deleted from Health, for good", async () => {
    await sent([ride(HOME_RIDE, 8, "19:27", "20:00")]);
    await sent([{ ...ride(HOME_RIDE, 8, "19:27", "20:00"), activityType: "running" }]);
    expect(await trip(8, RIDE_HOME)).toEqual([RIDE_HOME, "running", "apple-health"]);
    expect(existsSync(healthCopyFile(dataDir, HOME_RIDE))).toBe(true);

    await sent([{ id: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4b01", kind: "workout-deleted", capturedAt: stamp(9, "07:00"), workout: HOME_RIDE }]);
    expect([await trip(8, RIDE_HOME), inCalendar(HOME_RIDE), existsSync(healthCopyFile(dataDir, HOME_RIDE))]).toEqual([[RIDE_HOME, "in a vehicle", null], null, false]);
    // A phone that read it before the deletion reached it sends it once more: it stays deleted.
    await sent([ride(HOME_RIDE, 8, "19:27", "20:00")]);
    expect(inCalendar(HOME_RIDE)).toBeNull();
  });

  it("stays deleted, with no file, once he deleted it from the Fitness page, though the phone sends it changed", async () => {
    await sent([ride(HOME_RIDE, 8, "19:27", "20:00")]);
    // What the Fitness page's delete leaves (modules/exercise/server/delete.ts): the tombstone, then no row and no file.
    layTombstones(exercise(), [{ origin: "apple-health", id: HOME_RIDE, family: "ride", at: at(8, "19:27"), endAt: at(8, "20:00") }], NOW);
    exercise().prepare("DELETE FROM workout WHERE native_id = ?").run(HOME_RIDE);
    await rm(healthCopyFile(dataDir, HOME_RIDE));
    await sent([{ ...ride(HOME_RIDE, 8, "19:27", "20:00"), distanceM: 8300 }]);
    expect([existsSync(healthCopyFile(dataDir, HOME_RIDE)), await trip(8, RIDE_HOME)]).toEqual([false, [RIDE_HOME, "in a vehicle", null]]);
  });
});
