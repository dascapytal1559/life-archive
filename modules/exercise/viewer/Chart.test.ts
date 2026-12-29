// The Fitness charts' shared arithmetic (Chart.tsx), on made-up readings: round marks of time from any start, scales of
// round heart rates and paces, and the reading nearest a time.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BPM_STEPS, ChartTimes, nearest, PACE_STEPS, roundScale, timeTicks } from "./Chart.tsx";

describe("the marks of time", () => {
  it("marks time at the shortest round step that leaves at most six marks", () => {
    expect(timeTicks(4403)).toEqual([0, 900, 1800, 2700, 3600]);
    expect(timeTicks(1300)).toEqual([0, 300, 600, 900, 1200]);
  });

  it("leaves at most six marks when the span ends on a mark, and over the longest steps", () => {
    // An hour on steps of ten minutes would be seven marks, 0 to 60: a quarter hour leaves five.
    expect(timeTicks(3600)).toEqual([0, 900, 1800, 2700, 3600]);
    for (const end of [60, 600, 3600, 7200, 10_800, 21_600, 64_800, 86_400, 200_000]) expect(timeTicks(end).length).toBeLessThanOrEqual(6);
  });

  it("starts at the first round time past a later start", () => {
    expect(timeTicks(1900, 130)).toEqual([300, 600, 900, 1200, 1500, 1800]);
  });

  it("chooses its step by the marks between a later start and the end, at most six", () => {
    // Ten minutes from 50:00 to 60:00: two minutes leaves six marks, where a step chosen as if from 0 leaves one.
    expect(timeTicks(3600, 3000)).toEqual([3000, 3120, 3240, 3360, 3480, 3600]);
    // An hour from 10:00 to 70:00: ten minutes would be seven marks, so a quarter hour.
    expect(timeTicks(4200, 600)).toEqual([900, 1800, 2700, 3600]);
    for (const [start, end] of [[600, 4200], [300, 3900], [1800, 9000], [3600, 25_200], [7200, 93_600], [130, 1900]]) {
      expect(timeTicks(end, start).length, `${start} to ${end}`).toBeLessThanOrEqual(6);
      expect(timeTicks(end, start).length, `${start} to ${end}`).toBeGreaterThanOrEqual(2);
    }
  });

  it("numbers each mark but one near the plot's end, the first set inside the plot", () => {
    // A run of 63:35: its hour mark at 94.4% of the plot keeps its line but not its number.
    const html = renderToStaticMarkup(createElement(ChartTimes, { times: timeTicks(3815), left: (t: number) => (t / 3815) * 100, format: (t: number) => `${t / 60}` }));
    expect([...html.matchAll(/<span [^>]*>(\d+)<\/span>/g)].map((m) => m[1])).toEqual(["0", "15", "30", "45"]);
    expect(html).toContain('class="ex-chart__time--first"');
  });
});

describe("a scale of round values", () => {
  it("holds heart rates on the shortest step leaving six marks at most, its ends on marks", () => {
    expect(roundScale(96, 163, BPM_STEPS)).toEqual({ low: 80, high: 180, ticks: [80, 100, 120, 140, 160, 180] });
    expect(roundScale(121, 139, BPM_STEPS)).toEqual({ low: 120, high: 140, ticks: [120, 125, 130, 135, 140] });
  });

  it("holds paces in round minutes", () => {
    // 8:25 to 15:15 a kilometre: two-minute steps, 8:00 to 16:00.
    expect(roundScale(505, 915, PACE_STEPS)).toEqual({ low: 480, high: 960, ticks: [480, 600, 720, 840, 960] });
  });

  it("gives a single value a step of height", () => {
    expect(roundScale(130, 130, BPM_STEPS)).toEqual({ low: 130, high: 135, ticks: [130, 135] });
  });
});

describe("the reading under the pointer", () => {
  it("is the nearest in time", () => {
    const series = [[0, 1], [10, 2], [30, 3]] as const;
    expect([-5, 4, 6, 19, 21, 99].map((t) => nearest(series, t))).toEqual([0, 0, 1, 1, 2, 2]);
  });
});
