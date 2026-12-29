// The walks the phone's motion shows (outings.ts, ground.ts) and how each stands (walksAndRides.ts), on made-up evenings
// about the made-up town (fixtures/), never anyone's location: the shape of a walk with two rests on it, over which the
// phone made visits back to back, and each way one ends, splits, or is no walk at all.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, wallClock } from "life-archive/sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_INSTALLATION, NO_SIGNALS } from "../fixtures/recorder.ts";
import { exportText, HOME, localStamp, newerExport } from "../fixtures/timeline.ts";
import { keepExport, keepRecorderBatches } from "../fixtures/write.ts";
import locationModule from "../module.ts";
import { LOCATION_HISTORY } from "../wire.ts";
import { walksAndRides, type Logged } from "./walksAndRides.ts";

const DAY = "2026-03-09";
/** HH:MM on the day, or the next for an hour past 24. */
const at = (time: string): number => {
  const [hours, minutes] = time.split(":").map(Number);
  return wallClock(hours >= 24 ? addDays(DAY, 1) : DAY, `${String(hours % 24).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`);
};
/** The archive's clock: the next day's noon. */
const NOW = at("36:00");

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  root = await mkdtemp(join(tmpdir(), `${LOCATION_HISTORY}-walks-`));
  life = await testingLifeArchive(root, locationModule);
  // Google's newer export, which names home and work.
  keepExport(life.module.db!, exportText(newerExport(addDays(DAY, -9))), "made-up/Timeline.json", at("09:00"));
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const placed = (north: number): { lat: number; lng: number } => ({ lat: HOME[0] + north / 111_320, lng: HOME[1] });

/** What the phone kept of an evening: its changes of motion, its fixes (metres north of home, 12 m accurate) and its visits. */
interface Evening {
  motion: Array<[time: string, activity: string]>;
  fixes?: Array<[time: string, north: number]>;
  visits?: Array<[from: string, to: string, north: number]>;
}

/** Keeps it as the recorder's door would; the n-th change of motion has the id of n. */
function keep({ motion, fixes = [], visits = [] }: Evening): void {
  const events = [
    ...motion.map(([time, activity], n) => ({ id: id(n), kind: "activity", capturedAt: localStamp(at(time)), activities: [activity], confidence: "high" })),
    ...fixes.map(([time, north], n) => ({ id: id(1000 + n), kind: "point", capturedAt: localStamp(at(time)), ...placed(north), accuracyM: 12, ...NO_SIGNALS })),
    ...visits.map(([from, to, north], n) => ({ id: id(2000 + n), kind: "visit", capturedAt: localStamp(at(to)), ...placed(north), accuracyM: 60, arrivedAt: localStamp(at(from)), departedAt: localStamp(at(to)) })),
  ];
  keepRecorderBatches(life.module.db!, [{ version: 4, installation: MADE_UP_INSTALLATION, events }], NOW);
}

/** A workout a device logged. */
const device = (family: Logged[number]["family"], from: string, to: string): Logged[number] => ({ key: { module: "exercise", origin: "polar", nativeId: `made-up-${from}` }, family, start: at(from), end: at(to) });

/** The evening's walks at `now`: each its standing, its start and end, and its stops. */
const walks = (logged: Logged = [], now = NOW) =>
  walksAndRides(life.module.db!, now, at("06:00"), at("30:00"), logged).map((one) => [one.standing, one.start, one.end, one.stops.map((stop) => [stop.from, stop.to, stop.named])]);

/** Out from home at 21:00 to 900 m north, a rest there of 12 minutes and one of 35 further on, and home at 22:40, the phone's visits back to back over it. */
const WALK: Evening = {
  motion: [["20:00", "stationary"], ["21:00", "walking"], ["21:15", "stationary"], ["21:27", "walking"], ["21:40", "stationary"], ["22:15", "walking"], ["22:40", "stationary"]],
  fixes: [["21:02", 100], ["21:07", 450], ["21:12", 800], ["21:30", 1_000], ["21:36", 1_400], ["22:20", 1_200], ["22:28", 700], ["22:36", 200]],
  visits: [["18:00", "21:03", 0], ["21:03", "21:27", 900], ["21:27", "22:15", 1_500], ["22:36", "32:00", 0]],
};
const STOPS = [[at("21:15"), at("21:27"), null], [at("21:40"), at("22:15"), null]];

describe("a walk", () => {
  it("is one outing from its first step to its last, its rests its stops, uncut by the phone's visits, and written with no question", () => {
    keep(WALK);
    expect(walks()).toEqual([["written", at("21:00"), at("22:40"), STOPS]]);
  });

  it("is asked of where the phone says he walked and his fixes are too few to say it took him anywhere", () => {
    keep({ ...WALK, fixes: [] });
    expect(walks()).toEqual([["asked", at("21:00"), at("22:40"), STOPS]]);
  });

  it("is nothing where his fixes say he stayed: pacing about indoors", () => {
    keep({ ...WALK, fixes: WALK.fixes!.map(([time], n) => [time, n % 2 === 0 ? 0 : 25]), visits: [["18:00", "32:00", 0]] });
    expect(walks()).toEqual([]);
  });

  it("ends at a ride the phone called walking: too fast between his fixes", () => {
    // On foot to 21:20, then 3 km in ten minutes, and on foot again from 21:30.
    keep({
      motion: [["20:00", "stationary"], ["21:00", "walking"], ["21:50", "stationary"]],
      fixes: [["21:00", 0], ["21:05", 350], ["21:10", 700], ["21:15", 1_000], ["21:20", 1_300], ["21:25", 2_800], ["21:30", 4_300], ["21:35", 4_600], ["21:40", 4_900], ["21:50", 5_500]],
    });
    expect(walks()).toEqual([
      ["written", at("21:00"), at("21:20"), []],
      ["written", at("21:30"), at("21:50"), []],
    ]);
  });

  it.each([
    ["he moved another way for five minutes between", "automotive", "21:20"],
    ["he stayed at home for longer than it takes to fetch something", "stationary", "21:35"],
  ])("is two where %s", (_, between, again) => {
    keep({
      motion: [["20:00", "stationary"], ["21:00", "walking"], ["21:15", between], [again, "walking"], ["22:00", "stationary"]],
      fixes: [["21:01", 0], ["21:05", 300], ["21:09", 300], ["21:14", 0], ["21:30", 0], ["21:40", 400], ["21:50", 400], ["21:59", 0]],
    });
    expect(walks().map(([, start, end]) => [start, end])).toEqual([[at("21:00"), at("21:15")], [at(again), at("22:00")]]);
  });

  it("cut twice within one change of motion is three walks, each with its own record", () => {
    keep({ motion: [["20:00", "stationary"], ["21:00", "walking"], ["22:30", "stationary"]] });
    const cut = walksAndRides(life.module.db!, NOW, at("06:00"), at("30:00"), [device("run", "21:20", "21:30"), device("run", "21:50", "22:00")]);
    expect(cut.map((one) => [one.id, one.start, one.end])).toEqual([
      [`walk-from-${id(1)}`, at("21:00"), at("21:20")],
      [`walk-from-${id(1)}-at-${at("21:30") / 1000}`, at("21:30"), at("21:50")],
      [`walk-from-${id(1)}-at-${at("22:00") / 1000}`, at("22:00"), at("22:30")],
    ]);
  });

  it("waits until it is over: the phone's record a quarter of an hour past it, or an hour gone by with nothing sent", () => {
    keep(WALK);
    const sent = life.module.db!.prepare("DELETE FROM recorder_event WHERE kind = 'visit' AND captured_at > ?").run(at("22:40"));
    expect(sent.changes).toBe(1);
    expect(walks([], at("23:00"))).toEqual([]);
    expect(walks([], at("23:40"))).toHaveLength(1);
  });

  it("is never kept beside what a device logged, nor what is left of it either side", () => {
    keep(WALK);
    // His watch, started late and stopped early: the walk is that workout alone.
    expect(walks([device("walk", "21:12", "22:30")])).toEqual([]);
    // A run logged in the middle ends one walk and begins another, each on its own.
    expect(walks([device("run", "21:27", "21:40")]).map(([, start, end]) => [start, end])).toEqual([[at("21:00"), at("21:15")], [at("22:15"), at("22:40")]]);
  });
});
