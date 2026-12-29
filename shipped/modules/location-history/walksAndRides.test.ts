// His walks and rides with the two real modules side by side: the location history saying which they are and writing
// them (modules/location-history/server/writer.ts), and the exercise module keeping each as a workout of his
// (modules/exercise/server/tripWorkouts.ts) and saying what a device logged, each reaching the other through the services
// the server provides (ExerciseSessions, TripWorkouts, WalksAndRides). On the made-up town (the location history's
// fixtures) and a made-up ride a device logged over one of its trips, never anyone's data. The location history's own
// tests hold the rest with a stand-in.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, Effect, Layer, wallClock, type AnyModuleDefinition } from "../../../sdk/server.ts";
import { setClock } from "../../../sdk/testing.ts";
import { Archive } from "../../../server/archive/index.ts";
import { CALENDAR_FILE } from "../../../server/calendar/db.ts";
import { tableEditsOf, type TableEdits } from "../../../server/edits/edits.ts";
import { moduleOwners } from "../../../server/modules/compose.ts";
import { moduleReads, moduleTabs } from "../../../server/modules/loader.ts";
import { moduleDatabaseFile, openModuleDatabase, type ModuleStore } from "../../../server/modules/store.ts";
import { closeReads, openReads } from "../../../server/viewer/connection.ts";
import type { Reads } from "../../../server/viewer/tab.ts";
import { rowsOf, tabsWith } from "../../../server/viewer/tabs.ts";
import { NO_FILTERS } from "../../../viewer/wire.ts";
import exerciseModule from "../../../modules/exercise/module.ts";
import { applyWorkouts } from "../../../modules/exercise/server/apply.ts";
import { WORKOUTS } from "../../../modules/exercise/server/workoutsTab.ts";
import { recorderBatches } from "../../../modules/location-history/fixtures/recorder.ts";
import { exportText, newerExport, PARK } from "../../../modules/location-history/fixtures/timeline.ts";
import { keepExport, keepRecorderBatches } from "../../../modules/location-history/fixtures/write.ts";
import locationModule from "../../../modules/location-history/module.ts";
import { recordNumber } from "../../../modules/location-history/server/walksAndRides.ts";
import { WALKS_AND_RIDES } from "../../../modules/location-history/server/walksTab.ts";
import { walksTools } from "../../../modules/location-history/server/walksTools.ts";
import { sayAndWrite } from "../../../modules/location-history/server/writer.ts";
import { TRIP_ORIGIN } from "../../../modules/location-history/services.ts";

const FIRST = "2026-03-02";
const day = (n: number) => addDays(FIRST, n);
const at = (n: number, time: string) => wallClock(day(n), time);
const NOW = at(10, "12:00");
/** Day 8's trip home from the park, which he rode, and day 9's evening walk, written by the phone's two signals. */
const RIDE_HOME = "trip-from-00000000-0000-4000-8000-000000001003";
const EVENING = "walk-from-00000000-0000-4000-8000-000000002007";
const APP = { surface: "app" as const, who: null, why: "made-up: that was no walk" };

let dataDir: string;
let dbs: DatabaseSync[];
let archive: Archive;
let reads: Reads;
let edits: TableEdits;
let services: Layer.Layer<never>;

/** `definition`'s database in `dataDir`, opened as the server opens it, and its store. */
function opened(definition: AnyModuleDefinition): ModuleStore {
  const { db } = openModuleDatabase(moduleDatabaseFile(dataDir, definition.id, definition.database!), definition.database!, { folder: dataDir });
  dbs.push(db);
  return { id: definition.id, folder: join(dataDir, "modules", definition.id), mark: null, lines: {}, definition, db };
}

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  dataDir = await mkdtemp(join(tmpdir(), "life-archive-walks-and-rides-"));
  dbs = [];
  const exercise = opened(exerciseModule);
  const location = opened(locationModule);
  keepExport(location.db!, exportText(newerExport(FIRST)), "made-up/Timeline.json", at(10, "09:00"));
  keepRecorderBatches(location.db!, recorderBatches(FIRST), NOW);
  // A device's ride over the way from work to the park, as the exercise module's testing data holds one.
  const source = Number(exercise.db!.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('polar', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
  applyWorkouts(
    [{ kind: "workout", id: "made-up-ride", sport: "ROAD_BIKING", family: "ride", at: at(8, "17:52"), endAt: at(8, "18:40"), streams: {}, file: "/home/sample/made-up-ride.json", bytes: 100 }],
    exercise.db!,
    { id: source, platform: "polar", kind: "export", seenAt: 0, folder: dataDir },
  );
  archive = await Archive.open(dataDir, { stores: { on: [exercise, location], off: [], broken: [] }, warn: () => {} });
  archive.calendar.rebuild();
  reads = openReads(join(dataDir, CALENDAR_FILE), moduleOwners(archive.modules), moduleReads({ on: archive.modules }, dataDir));
  edits = tableEditsOf(archive, tabsWith(moduleTabs({ on: archive.modules, off: [], broken: [] })));
  services = archive.modules.reduce<Layer.Layer<never>>((all, module) => (module.answers.services ? Layer.merge(all, module.answers.services) : all), Layer.empty);
});

afterEach(async () => {
  closeReads(reads);
  archive.close();
  for (const db of dbs) db.close();
  await rm(dataDir, { recursive: true, force: true });
});

/** Runs `effect` with every module's services, as the server provides them. */
const served = <A, E, R>(effect: Effect.Effect<A, E, R>): Promise<A> => Effect.runPromise(effect.pipe(Effect.provide(services), Effect.scoped) as Effect.Effect<A, E>);
const PAGE = { sort: "when", direction: "asc" as const, offset: 0, limit: 50, after: null };
const walksTable = () => tabsWith(moduleTabs({ on: archive.modules, off: [], broken: [] })).find((tab) => tab.spec.kind === WALKS_AND_RIDES)!;
const walks = () => rowsOf(reads, walksTable(), NO_FILTERS, PAGE).rows.map((row) => [row.cells.when, row.cells.what, row.cells.standing]);
/** The Workouts table's rows: when, the sport's family, where it is from. */
const workouts = () => WORKOUTS.rows(reads, NO_FILTERS, { offset: 0, limit: 50, sort: "when", direction: "asc", after: null }).rows;
const listed = () => workouts().map((row) => [row.cells.when, row.cells.origin]);
const inCalendar = (record: string) =>
  archive.calendarDb.prepare("SELECT subkind, at, at_end AS atEnd, time_basis AS basis, time_source AS source FROM main.event WHERE module = 'exercise' AND origin = ? AND native_id = ?").get(TRIP_ORIGIN, record) ?? null;
const location = () => archive.modules.find((module) => module.id === locationModule.id)!.db as DatabaseSync;

describe("his walks and rides, with both modules on", () => {
  it("write a ride on his word and a walk with none, each a workout everywhere, beside the one a device logged", async () => {
    const tool = walksTools(location()).find((one) => one.name === "location_history_rode")!;
    // He rode to the park and back on day 8; his watch had the way there.
    const rode = (await served(tool.run({ day: day(8), lat: PARK[0], lng: PARK[1] } as never, { agent: "albert", grants: [] }))) as { legs: Array<{ record: string }>; alreadyLogged: unknown[] };
    expect([rode.legs.map((leg) => leg.record), rode.alreadyLogged.length]).toEqual([[RIDE_HOME], 1]);
    expect(inCalendar(RIDE_HOME)).toEqual({ subkind: "ride", at: at(8, "19:28"), atEnd: at(8, "19:58"), basis: "data_recorded", source: `location history: recorder trip ${RIDE_HOME}, 19:28 to 19:58` });
    // The days about what he said are written whole, the next evening's walk among them.
    await served(sayAndWrite(location(), [EVENING], null));
    expect(inCalendar(EVENING)).toMatchObject({ subkind: "walk", at: at(9, "19:12"), atEnd: at(9, "20:36") });
    expect(listed()).toEqual([[at(8, "17:52"), "Polar"], [at(8, "19:28"), "Location history"], [at(9, "08:58"), "Location history"], [at(9, "19:12"), "Location history"]]);
    expect(walks().slice(1)).toEqual([[at(8, "19:28"), "Ride", "On your calendar"], [at(9, "08:58"), "Walk", "On your calendar"], [at(9, "19:12"), "Walk", "On your calendar"]]);
  });

  it("takes a walk away from the Workouts drawer, for good, and puts it back by the edit's undo", async () => {
    await served(sayAndWrite(location(), [EVENING], null));
    const row = workouts().find((one) => one.cells.when === at(9, "19:12"))!;
    const done = await served(edits.edit(WORKOUTS.spec.kind, row.id, "counts", "neither", APP));
    expect([done.gone, inCalendar(EVENING)]).toEqual([true, null]);
    expect(walks().at(-1)).toEqual([at(9, "19:12"), "Walk", "Neither, by your word"]);

    await served(edits.undo(done.edit!, APP));
    expect(inCalendar(EVENING)).toMatchObject({ subkind: "walk" });
    // Said again in its own table's drawer, an undo of what was said before is refused, so nothing said since is lost.
    const again = await served(edits.edit(WORKOUTS.spec.kind, workouts().find((one) => one.cells.when === at(9, "19:12"))!.id, "counts", "neither", APP));
    await served(edits.edit(WALKS_AND_RIDES, String(recordNumber(EVENING)), "counts", "ride", APP));
    await expect(served(edits.undo(again.edit!, APP))).rejects.toThrow(/has changed since: it is A ride now/);
  });
});
