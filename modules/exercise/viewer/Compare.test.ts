// The Garmin and Polar copies' charts (Compare.tsx's TwoLines), on made-up readings: a scale of round values with each
// number level with its line, a pace's faster readings drawn higher, round marks of time from a later start, and the
// watch's line apart from the strap's by its own colour, dashed where it read the wrist. And their facts, on a made-up
// comparison: each value on short lines, broken only where its words part, so it stands in four columns of twelve.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Comparison, HeartRateDiff, HeartRateSensor } from "../wire.ts";
import { BPM_STEPS, PACE_STEPS } from "./Chart.tsx";
import { ClauseFacts, heartRateFacts, paceFacts, TwoLines } from "./Compare.tsx";

type Row = readonly [number, number | null, number | null, HeartRateSensor | null];
const minutes = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const draw = (series: readonly Row[], invert = false) =>
  renderToStaticMarkup(
    createElement(TwoLines, { label: "made-up", unit: invert ? "/km" : "bpm", series, steps: invert ? PACE_STEPS : BPM_STEPS, format: invert ? minutes : String, invert }),
  );
/** The scale's numbers, each with how far down the plot it sits, in percent. */
const scale = (html: string) => [...html.matchAll(/<span style="top:([\d.]+)%">([\d:]+)<\/span>/g)].map((m) => [m[2], Number(m[1])]);

describe("the copies compared, drawn", () => {
  it("scales heart rates on round values, each number at its line's height, and numbers round times past a later start", () => {
    // From 2:10 to 31:40: marks every five minutes from 5:00, the last (30:00, near the end) a line without its number.
    const html = draw([[130, 121, 124, "wrist"], [700, 139, 135, "external"], [1900, 128, 130, "external"]]);
    // 121 to 139 with a little room: 120 to 140 in fives.
    expect(scale(html)).toEqual([["120", 100], ["125", 75], ["130", 50], ["135", 25], ["140", 0]]);
    expect([...html.matchAll(/<span style="left:[\d.]+%"[^>]*>([\d:]+)<\/span>/g)].map((m) => m[1])).toEqual(["5:00", "10:00", "15:00", "20:00", "25:00"]);
  });

  it("draws the strap's line plain and the watch's apart, dashed where it read the wrist", () => {
    const html = draw([[0, 121, 124, "wrist"], [600, 139, 135, "external"], [1200, 128, 130, "external"]]);
    expect(html).toContain('class="ex-chart__line"');
    expect(html).toContain('class="ex-chart__line cmp__line--watch cmp__line--wrist"');
    expect(html).toContain('class="ex-chart__line cmp__line--watch"');
  });

  it("draws a faster pace higher, on round minutes", () => {
    const html = draw([[0, 540, 550, null], [600, 600, 610, null], [1200, 700, 690, null]], true);
    // 9:00 to 11:40 a kilometre with a little room: 8:00 (at the top) to 12:00 (at the foot) by the minute.
    expect(scale(html)).toEqual([["8:00", 0], ["9:00", 25], ["10:00", 50], ["11:00", 75], ["12:00", 100]]);
  });
});

const diff = (mean: number, meanAbsolute: number, within5: number, seconds: number): HeartRateDiff => ({ seconds, mean, meanAbsolute, rootMeanSquare: meanAbsolute, within5, within10: 100, correlation: 0.9 });
/** A made-up run read by a watch's wrist and a chest strap: the watch a little low, lagging 9 s, most apart early on. */
const compared: Comparison = {
  garmin: { source: "Garmin Connect", recorder: "Forerunner 965", start: 0, averageHeartRate: 139, maxHeartRate: 161, distanceM: 6020, sensors: { wrist: 2400 } },
  polar: { source: "Polar Flow", recorder: "Polar Flow app", start: 0, averageHeartRate: 141, maxHeartRate: 163, distanceM: 6100, sensors: null },
  startGapS: -2,
  heartRate: {
    all: diff(-1.8, 2.6, 91, 2400),
    bySensor: { wrist: diff(-1.8, 2.6, 91, 2400) },
    bestShift: { seconds: -9, diff: diff(-0.4, 1.9, 97, 2390) },
    worstMinutes: [
      { minute: 3, meanAbsolute: 14, garmin: 118, polar: 132, sensor: "wrist" },
      { minute: 4, meanAbsolute: 7, garmin: 125, polar: 132, sensor: "wrist" },
      { minute: 21, meanAbsolute: 2, garmin: 140, polar: 142, sensor: "wrist" },
    ],
  },
  pace: { splits: [], meanAbsoluteSPerKm: 12.5, meanSPerKm: 4.1, seconds: 2300 },
  gps: { seconds: 2300, medianM: 2.1, p90M: 4.8, maxM: 11 },
  series: [],
};

describe("the copies compared, said", () => {
  it("puts each value of the heart rate on short lines, broken where its words part", () => {
    expect(heartRateFacts(compared)).toEqual([
      { key: "Heart rate", clauses: ["Garmin -1.8 bpm on average", "2.6 bpm apart", "within 5 bpm 91% of the time"] },
      { key: "· the watch's wrist", clauses: ["-1.8 bpm on average", "2.6 bpm apart", "within 5 bpm 91% of the time", "(40 min)"] },
      { key: "· shifted", clauses: ["closest with the strap 9 s earlier:", "1.9 bpm apart (a wrist sensor lags)"] },
      // Only the minutes 5 bpm apart or more.
      { key: "· apart most", clauses: ["minute 3: 118 against 132", "minute 4: 125 against 132"] },
      { key: "Averages", clauses: ["Forerunner 965 139 (max 161)", "Polar Flow app 141 (max 163)"] },
    ]);
  });

  it("puts each value of the pace and the positions on short lines, and says when there is nothing to compare", () => {
    expect(paceFacts(compared)).toEqual([
      { key: "Distance", clauses: ["Forerunner 965 6.02 km", "Polar Flow app 6.10 km"] },
      { key: "Pace", clauses: ["Garmin 4.1 s/km slower on average", "12.5 s/km apart"] },
      { key: "GPS", clauses: ["2.1 m apart at the same second (median)", "4.8 m at the 90th percentile", "11 m at most"] },
      { key: "Clocks", clauses: ["Garmin started 2 s before Polar"] },
    ]);
    const none = paceFacts({ ...compared, pace: { ...compared.pace, meanSPerKm: null, meanAbsoluteSPerKm: null }, gps: null });
    expect(none.map((f) => f.clauses)).toEqual([["Forerunner 965 6.02 km", "Polar Flow app 6.10 km"], ["no stretch where both were moving"], ["no second where both had a position"], ["Garmin started 2 s before Polar"]]);
    expect(heartRateFacts({ ...compared, heartRate: { all: null, bySensor: {}, bestShift: null, worstMinutes: [] } })[0]).toEqual({ key: "Heart rate", clauses: ["no second where both read one"] });
  });

  it("writes a value a clause a line, the clauses apart as text too", () => {
    const html = renderToStaticMarkup(createElement(ClauseFacts, { facts: [{ key: "Distance", clauses: ["Forerunner 965 6.02 km", "Polar Flow app 6.10 km"] }] }));
    expect(html).toBe(
      '<ul class="facts"><li><span class="facts__key">Distance</span><span class="facts__value"><span class="cmp__clause">Forerunner 965 6.02 km</span> <span class="cmp__clause">Polar Flow app 6.10 km</span></span></li></ul>',
    );
  });
});
