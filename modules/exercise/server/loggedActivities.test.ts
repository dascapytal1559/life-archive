// The workouts logged in Rituals on the calendar (loggedActivities.ts), on made-up data only: a made-up day with one
// recorded ride and three logs (a ride as long as the recording, a shorter ride, a long walk), as the rituals agent
// found a day of three logged workouts that the calendar counted none of. The log the Fitness page lays on the
// recording is that activity's row, not a second one; the other two are rows of their own on their day with no time;
// the calendar's drift check agrees with what the watch pushed; a look with nothing changed pushes nothing; and a log
// taken out of Rituals leaves the calendar.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Effect, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import { NO_FILTERS, rowsOf, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { LoggedWorkout } from "../services.ts";
import { dayStart } from "life-archive/sdk/wire.ts";
import { writeMadeUpPolar } from "../fixtures/polar.ts";
import exercise from "../module.ts";
import type { RitualsLog } from "../wire.ts";
import { exerciseRows } from "./calendar.ts";
import { keptLogged, LOGGED_ORIGIN, loggedSync } from "./loggedActivities.ts";
import { mapStore, type MapStore } from "./maps/tiles.ts";
import { exerciseLoader, exerciseReads } from "./service.ts";
import { WORKOUTS } from "./workoutsTab.ts";

const DAY = "2026-11-11";

const logged = (place: number, type: string, family: LoggedWorkout["family"], minutes: number): LoggedWorkout => {
  const log: RitualsLog = { type, title: `${type} ${minutes} min`, details: `${minutes} minutes`, startedAt: null, endedAt: null, minutes, zone2Share: null, zoneSplit: null };
  return { id: `rituals-${DAY}-${place}`, day: DAY, family, log };
};

let root: string;
let life: TestingLifeArchive;
let context: ModuleStore & ModuleLive;
let logs: LoggedWorkout[];
let lines: string[];
let look: Effect.Effect<void>;
let maps: MapStore;
let unreadable = false;
let pushFails = false;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-exercise-logged-"));
  const dataDir = join(root, "data");
  life = await testingLifeArchive(dataDir, exercise);
  context = life.module.context as ModuleStore & ModuleLive;
  // One recorded ride that evening, 20 minutes.
  await writeMadeUpPolar(context.db, dataDir, { recent: { MadeUpRide: { start: `${DAY}T17:40:00`, offset: 660, minutes: 20, km: 7, sport: "CYCLING", seed: 5 } } });
  life.archive.calendar.rebuild();
  logs = [logged(1, "bike", "ride", 20), logged(2, "bike", "ride", 15), logged(3, "walk", "walk", 140)];
  lines = [];
  const load = exerciseLoader(context.folder, Effect.succeed([]), Effect.suspend((): Effect.Effect<readonly LoggedWorkout[], Error> => (unreadable ? Effect.fail(new Error("the made-up store cannot be read")) : Effect.succeed(logs))));
  maps = mapStore(context.folder);
  const calendar = {
    replace: (rows: Parameters<ModuleLive["calendar"]["replace"]>[0]) => {
      if (pushFails) throw new Error("the made-up calendar refused the push");
      return context.calendar.replace(rows);
    },
  } as ModuleLive["calendar"];
  look = loggedSync(context.db, { calendar }, exerciseReads(load, context.db, maps).activitiesWithLogs, () => exerciseRows(context.db), (line) => lines.push(line));
});

afterAll(async () => {
  await maps?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

const db = () => context.db;
const dayWorkouts = () => rowsOf(life.reads(), WORKOUTS, { ...NO_FILTERS, from: dayStart(DAY), to: dayStart("2026-11-12") }, { offset: 0, limit: 50, sort: "when", direction: "asc", after: null });

describe("a workout logged in Rituals on the calendar", () => {
  it("is a row of its own when no other source has it, and the recorded activity's when one does", async () => {
    await Effect.runPromise(look);
    expect(keptLogged(db()).map((a) => [a.id, a.family, a.sport, a.minutes])).toEqual([
      [`rituals-${DAY}-2`, "ride", "Cycling", 15],
      [`rituals-${DAY}-3`, "walk", "Walking", 140],
    ]);
    const answer = dayWorkouts();
    // The recorded ride (its two Polar copies one row), and the two logs of their own, on their date with no time.
    expect(answer.total).toBe(3);
    const rows = answer.rows.map((row) => row.cells);
    expect(rows.filter((cells) => cells.origin === "Rituals")).toEqual([
      expect.objectContaining({ when: "11 Nov 2026", sport: "Cycling", length: 900, distance: null }),
      expect.objectContaining({ when: "11 Nov 2026", sport: "Walking", length: 8400, distance: null }),
    ]);
    expect(rows.filter((cells) => cells.origin !== "Rituals")).toEqual([expect.objectContaining({ sport: "Cycling", length: 1200 })]);
    expect(lines.some((line) => /workout rows: 2 added/.test(line))).toBe(true);
  });

  it("is what the calendar's rebuild would push, so the drift check finds nothing", () => {
    expect(life.archive.calendar.drift()).toEqual([]);
    const expected = life.archive.calendar.expected().get("exercise") ?? [];
    expect(expected.filter((row) => row.origin === LOGGED_ORIGIN).map((row) => [row.nativeId, row.at, row.atEnd, row.day])).toEqual([
      [`rituals-${DAY}-2`, dayStart(DAY), null, DAY],
      [`rituals-${DAY}-3`, dayStart(DAY), null, DAY],
    ]);
  });

  it("pushes nothing when nothing changed, and forgets a log taken out of Rituals", async () => {
    const said = lines.length;
    await Effect.runPromise(look);
    expect(lines.length).toBe(said);
    logs = logs.filter((log) => log.id !== `rituals-${DAY}-3`);
    await Effect.runPromise(look);
    expect(keptLogged(db()).map((a) => a.id)).toEqual([`rituals-${DAY}-2`]);
    expect(dayWorkouts().total).toBe(2);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("stays as it was while Rituals cannot be read, never taken for no logs", async () => {
    unreadable = true;
    await Effect.runPromise(look);
    unreadable = false;
    expect(keptLogged(db()).map((a) => a.id)).toEqual([`rituals-${DAY}-2`]);
    expect(dayWorkouts().total).toBe(2);
    expect(lines.at(-1)).toMatch(/could not be laid on the calendar/);
  });

  it("is pushed again on the next look when a push failed", async () => {
    logs = [...logs, logged(3, "walk", "walk", 140)];
    pushFails = true;
    await Effect.runPromise(look);
    pushFails = false;
    expect(keptLogged(db()).map((a) => a.id)).toEqual([`rituals-${DAY}-2`]);
    expect(dayWorkouts().total).toBe(2);
    await Effect.runPromise(look);
    expect(keptLogged(db()).map((a) => a.id)).toEqual([`rituals-${DAY}-2`, `rituals-${DAY}-3`]);
    expect(dayWorkouts().total).toBe(3);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("is at the time he gave it, to its end, when Rituals keeps its time; a walk past midnight ends the next morning", async () => {
    const walk = logged(3, "walk", "walk", 140);
    logs = [logged(1, "bike", "ride", 20), logged(2, "bike", "ride", 15), { ...walk, log: { ...walk.log, details: "140 minutes", startedAt: `${DAY}T23:15:00+11:00`, endedAt: "2026-11-12T01:35:00+11:00", timeBasis: "user_stated" } }];
    await Effect.runPromise(look);
    const starts = Date.parse(`${DAY}T23:15:00+11:00`);
    const ends = Date.parse("2026-11-12T01:35:00+11:00");
    expect(keptLogged(db()).map((a) => [a.id, a.at, a.atEnd])).toEqual([
      [`rituals-${DAY}-2`, null, null],
      [`rituals-${DAY}-3`, starts, ends],
    ]);
    const expected = life.archive.calendar.expected().get("exercise") ?? [];
    const walkRow = expected.find((row) => row.nativeId === `rituals-${DAY}-3`)!;
    expect([walkRow.at, walkRow.atEnd, walkRow.day, walkRow.facts.timed, walkRow.timeBasis]).toEqual([starts, ends, DAY, true, "user_stated"]);
    // The untimed ride says nothing of how a time is known: it has none.
    expect(expected.find((row) => row.nativeId === `rituals-${DAY}-2`)!.timeBasis).toBeUndefined();
    expect(life.archive.calendar.drift()).toEqual([]);
    // The table (which calendar_day reads) gives the timed walk its time, the untimed ride its date alone.
    const rows = dayWorkouts().rows.map((row) => row.cells).filter((cells) => cells.origin === "Rituals");
    expect(rows).toEqual([
      expect.objectContaining({ when: "11 Nov 2026", sport: "Cycling" }),
      expect.objectContaining({ when: starts, sport: "Walking", length: 8400 }),
    ]);
  });

  it("keeps a time read from his recorded data as such, with where it was read, on its row", async () => {
    const walk = logged(3, "walk", "walk", 45);
    const source = "location history: left home 18:05, back home 18:50";
    logs = [logged(1, "bike", "ride", 20), logged(2, "bike", "ride", 15), { ...walk, log: { ...walk.log, details: "45 minutes", startedAt: `${DAY}T18:05:00+11:00`, endedAt: `${DAY}T18:50:00+11:00`, timeBasis: "data_recorded", timeSource: source } }];
    await Effect.runPromise(look);
    expect(keptLogged(db()).find((a) => a.id === `rituals-${DAY}-3`)).toMatchObject({ timeBasis: "data_recorded", timeSource: source });
    const row = (life.archive.calendar.expected().get("exercise") ?? []).find((one) => one.nativeId === `rituals-${DAY}-3`)!;
    expect([row.at, row.timeBasis, row.timeSource]).toEqual([Date.parse(`${DAY}T18:05:00+11:00`), "data_recorded", source]);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("leaves out alone a log read from his recorded data that does not say where, saying its address once, and keeps the rest", async () => {
    const walk = logged(3, "walk", "walk", 45);
    logs = [logged(1, "bike", "ride", 20), logged(2, "bike", "ride", 15), { ...walk, log: { ...walk.log, details: "45 minutes", startedAt: `${DAY}T18:05:00+11:00`, endedAt: `${DAY}T18:50:00+11:00`, timeBasis: "data_recorded", timeSource: " " } }];
    await Effect.runPromise(look);
    expect(keptLogged(db()).map((a) => a.id)).toEqual([`rituals-${DAY}-2`]);
    expect(dayWorkouts().total).toBe(2);
    expect(life.archive.calendar.drift()).toEqual([]);
    const said = lines.filter((line) => line.includes("left off the calendar"));
    expect(said).toEqual([expect.stringContaining(`rituals-${DAY}-3`)]);
    expect(said[0]).not.toContain("45 minutes");
    await Effect.runPromise(look);
    expect(lines.filter((line) => line.includes("left off the calendar"))).toHaveLength(1);
  });
});
