// Garmin's copies beside Polar's, on made-up copies only (../fixtures/garmin.ts, ../fixtures/polar.ts): the two joined
// into one activity, Polar's copy shown with its heart rate whenever there is one, a Garmin copy alone shown with all
// its heart rate whatever each reading's sensor (strap, wrist or not known), its zones counted from every reading, and
// the comparison of the two copies, which finds what the made-up watch was made to differ by (its heart rate low and
// late, its distance short, its route off to the north), at the route and at the terminal.

import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpGarminFit, runStart, TESTING_GARMIN, WATCH, writeMadeUpGarmin } from "../fixtures/garmin.ts";
import { FLOW_APP, heartRateCurve, madeUpExercise, MADE_UP_ZONES, TESTING_RUNS, writeMadeUpPolar } from "../fixtures/polar.ts";
import { readActivity } from "../connectors/garmin/activity.ts";
import exercise from "../module.ts";
import type { Comparison } from "../wire.ts";
import { copyReader, exerciseActivities, sensorName } from "./activities.ts";
import { compareActivity, compareCopies, diffOf } from "./compare.ts";
import { comparisonText } from "./compareCommand.ts";
import { createExerciseApi } from "./http.ts";
import { exerciseTrack, garminTrack, irregularSeconds } from "./track.ts";
import { WorkoutIndex } from "./workoutIndex.ts";
import { trustRule } from "./workouts.ts";
import { heartRateTime } from "./zones.ts";

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-compare-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const RULES = { polar: [{ device: FLOW_APP, sensor: "Polar H10" }], garmin: [{ device: WATCH, sensor: "Polar H10" }] };

describe("a Garmin copy's heart rate", () => {
  it("is trusted whole, whatever each reading's sensor, when the captain's rule names the watch", () => {
    const copy = (sensors: Record<string, number>) => ({ recorder: WATCH, summaryHeartRate: false, streams: { heartRate: { samples: 10, everySeconds: 1, sensors } } });
    expect(trustRule(RULES.garmin, copy({ wrist: 10 }))).toEqual(RULES.garmin[0]);
    expect(trustRule(RULES.garmin, copy({ unknown: 10 }))).toEqual(RULES.garmin[0]);
    expect(trustRule(RULES.garmin, copy({ wrist: 4, unknown: 6 }))).toEqual(RULES.garmin[0]);
    expect(trustRule(RULES.garmin, copy({ external: 4, wrist: 6 }))).toEqual(RULES.garmin[0]);
    expect(trustRule([], copy({ external: 10 }))).toBeNull();
    // A Polar copy says nothing of its sensors: the rule alone decides, as before.
    expect(trustRule(RULES.polar, { recorder: FLOW_APP, summaryHeartRate: false, streams: { heartRate: { samples: 10, everySeconds: 1 } } })).toEqual(RULES.polar[0]);
  });

  it("is named by its readings' sensors, the rule's strap standing for the external one", () => {
    const copy = (sensors: Record<string, number>) => ({ streams: { heartRate: { samples: 10, everySeconds: 1, sensors } } });
    const rule = RULES.garmin[0];
    expect(sensorName(rule, copy({ external: 10 }))).toBe("Polar H10");
    expect(sensorName(rule, copy({ wrist: 10 }))).toBe("wrist");
    expect(sensorName(rule, copy({ external: 4, wrist: 6 }))).toBe("Polar H10 and wrist");
    expect(sensorName(rule, copy({ external: 4, unknown: 6 }))).toBe("Polar H10 or wrist");
    expect(sensorName(rule, copy({ wrist: 4, unknown: 6 }))).toBe("Polar H10 or wrist");
    expect(sensorName({ device: WATCH }, copy({ unknown: 10 }))).toBe("external sensor or wrist");
    // A Polar copy's is its rule's word alone.
    expect(sensorName(RULES.polar[0], { streams: { heartRate: { samples: 10, everySeconds: 1 } } })).toBe("Polar H10");
    expect(sensorName({ device: FLOW_APP }, { streams: { heartRate: { samples: 10, everySeconds: 1 } } })).toBeNull();
  });

  it("keeps every reading, each standing for its own seconds", () => {
    const track = garminTrack(readActivity(madeUpGarminFit(TESTING_RUNS.latest, { strap: true, wrist: true, rrFor: 0.5 })));
    expect(new Set(track.heartRateSensor)).toEqual(new Set(["external", "unknown"]));
    const seconds = heartRateTime(track.heartRate, track.heartRateEvery, track.heartRateSeconds).reduce((n, [, s]) => n + s, 0);
    expect(seconds).toBe(track.heartRate.length);
    // A gap longer than a reading holds (a pause) counts the usual step, not the gap.
    expect(irregularSeconds([{ t: 0, v: 1 }, { t: 1, v: 1 }, { t: 61, v: 1 }, { t: 62, v: 1 }], 1)).toEqual([1, 1, 1, 1]);
    expect(irregularSeconds([{ t: 0, v: 1 }, { t: 4, v: 1 }], 1)).toEqual([4, 1]);
  });
});

describe("Garmin's copies and Polar's, one activity each", () => {
  let dataDir: string;
  let db: DatabaseSync;
  let close: () => void;
  let context: Parameters<typeof createExerciseApi>[0];
  beforeAll(async () => {
    dataDir = join(root, "both");
    const life = await testingLifeArchive(dataDir, exercise);
    context = life.module.context as Parameters<typeof createExerciseApi>[0];
    db = context.db;
    close = () => life.close();
    await writeMadeUpPolar(db, dataDir);
    await writeMadeUpGarmin(db, dataDir);
  });
  afterAll(() => close());

  it("joins each Garmin copy to the Polar copies of its run, shown from Polar's copy with Polar's heart rate", async () => {
    const built = await exerciseActivities({ byHand: [], workouts: new WorkoutIndex(db).all(), rules: RULES, read: copyReader(dataDir), zones: { starts: [112, 130, 148, 160], source: MADE_UP_ZONES.source } });
    const october = built.find((b) => b.detail.start === "2026-10-14T06:50")!;
    expect(october.detail.source).toBe("Polar Flow");
    expect(october.detail.alsoIn).toEqual(["Polar Flow's account export", "Garmin Connect"]);
    // Both trusted (the watch's wrist readings too), but Polar's copy is the one shown, its heart rate the strap's.
    expect(october.copies.map((c) => [c.copy.origin, c.copy.trustedHeartRate])).toEqual([["polar", true], ["polar", true], ["garmin", true]]);
    expect(october.heartRateFrom).toEqual({ source: "Polar Flow", recorder: FLOW_APP });
    expect(october.detail.heartRate?.sensor).toBe("Polar H10");
    const latest = built.find((b) => b.detail.start === "2026-10-15T17:30")!;
    // The watch's copy holds RR, GPS and more streams, yet Polar's is shown.
    expect(latest.copies.map((c) => [c.copy.origin, c.copy.trustedHeartRate])).toEqual([["polar", true], ["garmin", true]]);
    expect(latest.heartRateFrom).toEqual({ source: "Polar Flow", recorder: FLOW_APP });
    expect(latest.detail.heartRate?.sensor).toBe("Polar H10");
  });

  it("shows a Garmin copy alone with all its heart rate, from the wrist or a sensor not known", async () => {
    const garminOnly = new WorkoutIndex(db).all().filter((w) => w.origin === "garmin");
    const built = await exerciseActivities({ byHand: [], workouts: garminOnly, rules: RULES, read: copyReader(dataDir), zones: { starts: [112, 130, 148, 160], source: MADE_UP_ZONES.source } });
    const secondsIn = (zones: typeof built[number]["detail"]["zones"]) => zones.reduce((n, z) => n + (Number(z.time!.split(":")[0]) * 60 + Number(z.time!.split(":")[1])), 0);
    // October's watch read the wrist alone.
    const october = built.find((b) => b.detail.start.startsWith("2026-10-14"))!;
    expect(october.detail.heartRate).toMatchObject({ sensor: "wrist" });
    expect(october.detail.heartRateNote).toBeNull();
    expect(october.heartRateFrom).toEqual({ source: "Garmin Connect", recorder: WATCH });
    expect(october.detail.zonesBy).toBe("archive");
    expect(secondsIn(october.detail.zones)).toBe(TESTING_RUNS.october.minutes * 60);
    // The latest's strap and wrist were both listed, its RR logged for two thirds: the last third's readings are not known, and shown too.
    const latest = built.find((b) => b.detail.start.startsWith("2026-10-15"))!;
    expect(latest.detail.heartRate).toMatchObject({ sensor: "Polar H10 or wrist" });
    const curve = heartRateCurve(TESTING_RUNS.latest.minutes * 60, TESTING_RUNS.latest.seed);
    // The hard finish, among the readings not known, is in it.
    expect(latest.detail.heartRate!.maximum).toBe(Math.max(...curve));
    expect(latest.detail.zonesBy).toBe("archive");
    expect(secondsIn(latest.detail.zones)).toBe(curve.length);
  });

  it("compares the two copies: the watch's heart rate low and late, its distance short, its route to the north", async () => {
    const built = await exerciseActivities({ byHand: [], workouts: new WorkoutIndex(db).all(), rules: RULES, read: copyReader(dataDir) });
    const october = built.find((b) => b.detail.start === "2026-10-14T06:50")!;
    const answer = await compareActivity(dataDir, october.copies, "run");
    if (!("comparison" in answer)) throw new Error(answer.none);
    const c = answer.comparison;
    const drift = TESTING_GARMIN.october.drift;
    expect(c.startGapS).toBe(drift.startS);
    expect(c.garmin).toMatchObject({ source: "Garmin Connect", recorder: WATCH, sensors: { wrist: 35 * 60 } });
    expect(c.polar).toMatchObject({ source: "Polar Flow", recorder: FLOW_APP, sensors: null });
    expect(c.heartRate.all!.mean).toBeLessThan(0);
    expect(Object.keys(c.heartRate.bySensor)).toEqual(["wrist"]);
    // Shifted by its lag (the wrist reads each beat that late), the two differ by the made-up bias alone.
    expect(c.heartRate.bestShift!.seconds).toBe(-drift.heartRateLagS);
    expect(c.heartRate.bestShift!.diff.mean).toBeCloseTo(drift.heartRateBpm, 0);
    expect(c.heartRate.bestShift!.diff.meanAbsolute).toBeLessThan(c.heartRate.all!.meanAbsolute);
    expect(c.garmin.distanceM! / c.polar.distanceM!).toBeCloseTo(drift.distance, 2);
    expect(c.pace.meanSPerKm!).toBeGreaterThan(0);
    expect(c.pace.splits[0].garmin!.seconds).toBeGreaterThan(c.pace.splits[0].polar!.seconds);
    expect(c.gps!.medianM).toBeGreaterThan(drift.northM - 1.5);
    expect(c.gps!.medianM).toBeLessThan(drift.northM + 1.5);
    expect(c.series[0].slice(0, 4)).toEqual([0, expect.any(Number), expect.any(Number), "wrist"]);
    expect(c.series[100]).toEqual([500, expect.any(Number), expect.any(Number), "wrist", expect.any(Number), expect.any(Number)]);
    const text = comparisonText(c).join("\n");
    expect(text).toMatch(/the watch's wrist sensor: bias -/);
    expect(text).toMatch(/GPS: the two routes put you \d+(\.\d)? m apart/);

    // A Polar copy that says nothing of its pauses is laid beside no watch's; one that does is taken before it.
    const unsaid = october.copies.filter((x) => !x.copy.nativeId.startsWith("export/")).map((x) => (x.copy.origin === "polar" && x.event ? { ...x, event: { ...x.event, workout: { ...x.event.workout, rawFile: null } } } : x));
    expect(await compareActivity(dataDir, unsaid, "run")).toEqual({ none: expect.stringMatching(/does not say when its timer was paused/) });
    expect(await compareActivity(dataDir, [...unsaid, ...october.copies.filter((x) => x.copy.nativeId.startsWith("export/"))], "run")).toHaveProperty("comparison");
    // One whose FIT, or itself, cannot be read is passed over for one that can.
    const broken = join(dataDir, "broken.fit");
    await writeFile(broken, "not a FIT file");
    const unread = unsaid.map((x) => (x.copy.origin === "polar" && x.event ? { ...x, event: { ...x.event, workout: { ...x.event.workout, rawFile: broken } } } : x));
    expect(await compareActivity(dataDir, unread, "run")).toEqual({ none: expect.stringMatching(/could not be read/) });
    expect(await compareActivity(dataDir, [...unread, ...october.copies.filter((x) => x.copy.nativeId.startsWith("export/"))], "run")).toHaveProperty("comparison");

    const polarOnly = built.find((b) => !b.copies.some((x) => x.copy.origin === "garmin"))!;
    expect(await compareActivity(dataDir, polarOnly.copies, "run")).toEqual({ none: expect.stringMatching(/no Garmin copy/) });
  });

  it("answers the comparison at the route, and 409 for an activity without both", async () => {
    const server = createServer(createExerciseApi(context));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/life-archive/api/m/exercise/activities`;
      const built = await exerciseActivities({ byHand: [], workouts: new WorkoutIndex(db).all(), rules: RULES, read: copyReader(dataDir) });
      const ask = async (id: string) => {
        const res = await fetch(`${url}/${id}/compare`);
        return { status: res.status, body: (await res.json()) as Comparison & { error?: string } };
      };
      const october = built.find((b) => b.detail.start === "2026-10-14T06:50")!;
      const answered = await ask(october.detail.id);
      expect(answered.status).toBe(200);
      expect(answered.body.garmin.recorder).toBe(WATCH);
      const alone = built.find((b) => !b.copies.some((x) => x.copy.origin === "garmin"))!;
      expect(await ask(alone.detail.id)).toMatchObject({ status: 409 });
    } finally {
      server.close();
    }
  });
});

describe("the comparison's numbers", () => {
  it("are the bias, the mean absolute and RMS difference, the share within 5 and 10 bpm and the correlation", () => {
    expect(diffOf([[150, 140], [130, 130], [120, 125], [100, 100]])).toEqual({ seconds: 4, mean: 1.3, meanAbsolute: 3.8, rootMeanSquare: 5.6, within5: 75, within10: 100, correlation: 0.965 });
    expect(diffOf([])).toBeNull();
    expect(diffOf([[120, 130], [120, 140]])!.correlation).toBeNull();
  });

  it("lays two copies on one clock by their starts", () => {
    const run = TESTING_RUNS.october;
    const polar = exerciseTrack(madeUpExercise("x", run));
    const at = Date.parse("2026-10-13T19:50:00Z");
    // The same track, its start 30 s later on its own clock: the same readings, 30 s on.
    const shifted = { ...polar, heartRate: polar.heartRate.slice(30).map((h) => ({ t: h.t - 30, v: h.v })) };
    const c = compareCopies({ track: shifted, at: at + 30_000, source: "a", recorder: null }, { track: polar, at, source: "b", recorder: null }, "run");
    expect(c.heartRate.all).toMatchObject({ mean: 0, meanAbsolute: 0, within5: 100 });
    expect(c.heartRate.bestShift!.seconds).toBe(0);
  });

  it("counts no second across a gap in a copy's readings longer than a reading's reach", () => {
    const polar = exerciseTrack(madeUpExercise("x", TESTING_RUNS.october));
    const at = Date.parse("2026-10-13T19:50:00Z");
    // A dropout: no reading between 100 s and 160 s. Only 101-102 and 158-159 stand within READING_REACH_S (2 s) of a reading.
    const holed = { ...polar, heartRate: polar.heartRate.filter((h) => h.t <= 100 || h.t >= 160) };
    const whole = compareCopies({ track: polar, at, source: "a", recorder: null }, { track: polar, at, source: "b", recorder: null }, "run");
    const c = compareCopies({ track: holed, at, source: "a", recorder: null }, { track: polar, at, source: "b", recorder: null }, "run");
    expect(whole.heartRate.all!.seconds - c.heartRate.all!.seconds).toBe(55);
    expect(c.series.find(([t]) => t === 130)![1]).toBeNull();
    expect(c.series.find(([t]) => t === 130)![2]).not.toBeNull();
  });

  it("counts no second while either recorder's timer was stopped, however short the pause", () => {
    const run = TESTING_RUNS.october;
    const at = runStart(run);
    const polar = { track: exerciseTrack(madeUpExercise("x", run)), at, source: "b", recorder: null };
    const watch = (paused?: { from: number; to: number }) => ({ track: garminTrack(readActivity(madeUpGarminFit(run, { wrist: true }, paused ? { paused } : {}))), at, source: "a", recorder: null });
    const paired = (garmin: ReturnType<typeof watch>, p = polar) => compareCopies(garmin, p, "run").heartRate.all!.seconds;
    const whole = paired(watch());
    // The watch paused 3 s: its records as it stopped (600) and started again (603) stand within a reading's reach of
    // every second between, yet none is the watch's. And paused 2 minutes.
    expect(whole - paired(watch({ from: 600, to: 603 }))).toBe(3);
    expect(whole - paired(watch({ from: 600, to: 720 }))).toBe(120);
    const series = compareCopies(watch({ from: 600, to: 720 }), polar, "run").series.find(([t]) => t === 660)!;
    expect([series[1], series[2]]).toEqual([null, null]);
    // Polar's pause alike, on its own clock.
    const pausedPolar = { ...polar, track: exerciseTrack(madeUpExercise("x", run), [[0, 600], [720, Number.POSITIVE_INFINITY]]) };
    expect(whole - paired(watch(), pausedPolar)).toBe(120);
  });
});
