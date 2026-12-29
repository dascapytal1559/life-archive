// When each reading of a copy is, on made-up copies only (../fixtures/polar.ts, ../fixtures/garmin.ts): Polar's samples
// one interval into the timer's running time and none across its pauses, as Polar's own FIT of the same exercise puts
// them (its pauses from that FIT, or the export's own pauseTimes); Garmin's records at their own times, its timer's
// pauses from its FIT; and a pause counting for no reading's seconds.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readActivity } from "../connectors/garmin/activity.ts";
import { FIT_EPOCH_S } from "../connectors/garmin/fit.ts";
import { encodeFit, madeUpGarminFit, runStart } from "../fixtures/garmin.ts";
import { madeUpExercise, madeUpSession, TESTING_RUNS } from "../fixtures/polar.ts";
import { readCopy } from "./copies.ts";
import { exerciseTrack, garminTrack, irregularSeconds, movingSeconds, onClock, sessionTrack, splitsOf } from "./track.ts";

const run = TESTING_RUNS.october;
const seconds = run.minutes * 60;

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-track-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("Polar's samples", () => {
  it("are each one interval into the timer's running time, the first one interval after the start, as Polar's FIT puts them", () => {
    const track = exerciseTrack(madeUpExercise("Ab12Cd", run));
    expect(track.heartRate[0].t).toBe(1);
    expect(track.heartRate.at(-1)!.t).toBe(seconds);
    expect(track.distance[0].t).toBe(1);
    // A sample every 5 s: the first at 5 s.
    const every5 = madeUpExercise("Ab12Cd", run);
    every5.samples = every5.samples!.map((s) => ({ ...s, recording_rate: 5 }));
    expect(exerciseTrack(every5).heartRate.slice(0, 3).map((h) => h.t)).toEqual([5, 10, 15]);
  });

  it("skip a pause of the timer, its samples being of running time alone", () => {
    // Paused from 600 s to 900 s: sample 599 is the last before it, sample 600 a second after it.
    const track = exerciseTrack(madeUpExercise("Ab12Cd", run), [[0, 600], [900, Number.POSITIVE_INFINITY]]);
    expect(track.heartRate[599].t).toBe(600);
    expect(track.heartRate[600].t).toBe(901);
    expect(track.heartRate.at(-1)!.t).toBe(seconds + 300);
    expect(track.running).toEqual([[0, 600], [900, Number.POSITIVE_INFINITY]]);
    // Past the end of the last stretch the clock runs on (a timer's stop is to the whole second, its last sample after it).
    expect(onClock(1001, [[0, 1000]])).toBe(1001);
    expect(onClock(10, undefined)).toBe(10);
  });

  it("take an AccessLink exercise's pauses from Polar's FIT of it, its JSON saying none", async () => {
    const at = runStart(run) / 1000 - FIT_EPOCH_S;
    const timer = (s: number, type: number) => ({ num: 21, fields: [{ num: 253, type: 0x86, value: at + s }, { num: 0, type: 0x00, value: 0 }, { num: 1, type: 0x00, value: type }] });
    await writeFile(join(root, "paused.json"), JSON.stringify(madeUpExercise("Ab12Cd", run)));
    await writeFile(join(root, "paused.fit"), encodeFit([timer(0, 0), timer(600, 1), timer(900, 0), timer(seconds + 300, 4)]));
    const { track } = await readCopy(root, { origin: "polar", nativeId: "Ab12Cd", file: "paused.json", rawFile: "paused.fit" });
    expect(track.running).toEqual([[0, 600], [900, seconds + 300]]);
    expect(track.heartRate[600].t).toBe(901);
    // Without its FIT, no pause is known.
    const alone = await readCopy(root, { origin: "polar", nativeId: "Ab12Cd", file: "paused.json", rawFile: null });
    expect(alone.track.running).toBeUndefined();
    expect(alone.track.heartRate[600].t).toBe(601);
    expect([track.pausesUnknown, alone.track.pausesUnknown]).toEqual([undefined, true]);
    // Nor from a FIT that says nothing of its timer.
    await writeFile(join(root, "timerless.fit"), encodeFit([{ num: 0, fields: [{ num: 0, type: 0x00, value: 4 }] }]));
    expect(await readCopy(root, { origin: "polar", nativeId: "Ab12Cd", file: "paused.json", rawFile: "timerless.fit" })).toEqual(alone);
    // Nor with one gone: the exercise reads from its JSON all the same. One that cannot be read is said, and tried again.
    expect(await readCopy(root, { origin: "polar", nativeId: "Ab12Cd", file: "paused.json", rawFile: "gone.fit" })).toEqual(alone);
    await writeFile(join(root, "broken.fit"), "not a FIT file");
    await expect(readCopy(root, { origin: "polar", nativeId: "Ab12Cd", file: "paused.json", rawFile: "broken.fit" })).rejects.toThrow();
  });

  it("take an exported session's pauses from its pauseTimes, a pause as it stops being its stop", () => {
    const session = madeUpSession("7000000002", run);
    const exercise = session.exercises![0];
    const local = (s: number) => new Date(Date.parse(`${run.start}Z`) + s * 1000).toISOString().slice(0, 23);
    exercise.stopTime = local(seconds + 300).slice(0, 19);
    exercise.pauseTimes = [{ startTime: local(600), endTime: local(900) }, { startTime: local(seconds + 300.4), endTime: local(seconds + 306) }];
    const track = sessionTrack(session, "export/7000000002");
    expect(track.running).toEqual([[0, 600], [900, Number.POSITIVE_INFINITY]]);
    expect(track.heartRate[600].t).toBe(901);
    // A pause at its stop alone is no pause.
    exercise.pauseTimes = [{ startTime: local(seconds + 0.4), endTime: local(seconds + 6) }];
    exercise.stopTime = local(seconds).slice(0, 19);
    expect(sessionTrack(session, "export/7000000002").running).toBeUndefined();
  });
});

describe("the time moving and the splits", () => {
  it("count no paused second, whether the pause is short enough to ride through or too long to be a step", () => {
    // A ride at 8 m/s, a sample each second of running time, paused after 100 s for 5 s, then after 60 s more for 40 s.
    const running = [[0, 100], [105, 165], [205, Number.POSITIVE_INFINITY]] as const;
    const distance = Array.from({ length: 251 }, (_, s) => ({ t: onClock(s, running), v: s * 8 }));
    expect(movingSeconds(distance, "ride", running)).toBe(250);
    expect(splitsOf(distance, [], "ride", running).map((s) => [s.distanceM, s.seconds])).toEqual([[1000, 125], [1000, 125]]);
  });
});

describe("Garmin's records", () => {
  it("say when the watch's timer ran, from its FIT's timer events", () => {
    const activity = readActivity(madeUpGarminFit(run, { wrist: true }, { paused: { from: 600, to: 603 } }));
    expect(activity.running).toEqual([[0, 600], [603, seconds]]);
    expect(activity.records.filter((r) => r.t > 600 && r.t < 603)).toEqual([]);
    expect(activity.records.filter((r) => r.t === 600 || r.t === 603)).toHaveLength(2);
  });

  it("stand for no second the watch's timer was stopped: the record as it stops for none, the one before it to the stop", () => {
    const track = garminTrack(readActivity(madeUpGarminFit(run, { wrist: true }, { paused: { from: 600, to: 603 } })));
    const at = (t: number) => track.heartRateSeconds![track.heartRate.findIndex((h) => h.t === t)];
    expect([at(599), at(600), at(603)]).toEqual([1, 0, 1]);
    // In all, the timer's time: the run less its 3 s pause.
    expect(track.heartRateSeconds!.reduce((a, b) => a + b, 0)).toBe(seconds - 3);
    // A reading's own seconds end at the next stop, a reading outside the timer's stretches stands for none.
    const readings = [{ t: 0, v: 1 }, { t: 4, v: 1 }, { t: 8, v: 1 }, { t: 30, v: 1 }];
    expect(irregularSeconds(readings, 2, [[0, 6], [30, 31]])).toEqual([4, 2, 0, 1]);
    expect(irregularSeconds(readings, 2)).toEqual([4, 4, 2, 2]);
  });
});
