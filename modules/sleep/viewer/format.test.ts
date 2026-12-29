// The Sleep page's arithmetic and words (summary.ts, format.ts): a time of night averaged round the clock face, so a
// bedtime either side of midnight averages to about midnight; the words for days, times and lengths; what a run of
// nights came to and the newest fortnight's; the nights grouped by week (from Monday) and by month, a period with none
// kept; where a time falls on the night; and the Nights tab's bars and columns. Made-up nights only.

import { describe, expect, it } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import type { SleepNight } from "../wire.ts";
import { clockText, dayText, hourText, hoursText, minutesFromNoon, monthText, nightTime, shareText, weekdayText } from "./format.ts";
import { asleepBars, nightColumns } from "./Nights.tsx";
import { periodBars } from "./Trends.tsx";
import { averageClock, minutesIntoNight, nightScale, onTheTurnOf, periods, recent, stageSpans, summary, timesScale, usualTimes, weekOf } from "./summary.ts";

const night = (day: string, bed: string, nextDay: string, woke: string, sleep: number, extra: Partial<SleepNight> = {}): SleepNight => ({
  id: Number(day.replaceAll("-", "")),
  day,
  nap: false,
  origin: "eight-sleep",
  at: wallClock(day, bed),
  endAt: wallClock(nextDay, woke),
  bedAt: wallClock(day, bed),
  asleepAt: null,
  wokeAt: wallClock(nextDay, woke),
  upAt: null,
  sleep,
  light: sleep / 2,
  deep: sleep / 4,
  rem: sleep / 4,
  awake: 1800,
  out: 0,
  score: null,
  heartRate: { average: 60, lowest: 50, highest: 70 },
  hrv: null,
  rmssd: 40, nightlyHeartRate: null, nightlyHrv: null,
  breathingRate: null,
  roomCelsius: null,
  bedCelsius: null,
  tossTurns: null,
  snoring: null,
  stages: null,
  ...extra,
});

describe("the Sleep page's words", () => {
  it("counts a time of night from noon, and says it on a twelve-hour clock", () => {
    expect(minutesFromNoon(wallClock("2026-03-01", "12:00"))).toBe(0);
    expect(minutesFromNoon(wallClock("2026-03-02", "00:30"))).toBe(750);
    expect(clockText(750)).toBe("12:30 am");
    expect(clockText(690)).toBe("11:30 pm");
    expect(clockText(1140)).toBe("7:00 am");
    expect(nightTime(null)).toBe("—");
    expect([hourText(600), hourText(720), hourText(1080), hourText(1440)]).toEqual(["10 pm", "midnight", "6 am", "noon"]);
    expect(hoursText(7 * 3600 + 5 * 60)).toBe("7 h 5 min");
    expect(hoursText(48 * 60)).toBe("48 min");
    expect(hoursText(7 * 3600)).toBe("7 h");
    expect(hoursText(20)).toBe("0 min");
    expect(shareText(0.914)).toBe("91%");
  });

  it("says a night's day, its weekday and its month", () => {
    expect(dayText("2026-11-28")).toBe("28 Nov 2026");
    expect(weekdayText("2026-11-28")).toBe("Sat 28 Nov");
    expect(monthText("2026-11")).toBe("Nov 2026");
  });
});

describe("the Sleep page's arithmetic", () => {
  it("averages times of day round the clock face, either side of midnight or of noon", () => {
    const at = (day: string, time: string) => minutesFromNoon(wallClock(day, time));
    expect(clockText(averageClock([at("2026-03-01", "23:30"), at("2026-03-02", "00:30")])!)).toBe("12:00 am");
    // A lie-in ending either side of noon is about noon, not the evening.
    expect(clockText(averageClock([at("2026-03-02", "11:50"), at("2026-03-02", "12:10")])!)).toBe("12:00 pm");
    expect(clockText(averageClock([at("2026-03-02", "11:00"), at("2026-03-02", "12:00"), at("2026-03-02", "13:00")])!)).toBe("12:00 pm");
    expect(averageClock([])).toBeNull();
  });

  it("averages the newest nights, a bedtime either side of midnight to midnight, and the share of the time in bed asleep", () => {
    const nights = [night("2026-03-02", "00:30", "2026-03-02", "08:00", 7 * 3600), night("2026-03-01", "23:30", "2026-03-02", "07:00", 6 * 3600), night("2026-02-28", "21:00", "2026-03-01", "05:00", 3600)];
    const latest = recent(nights, 2);
    expect(latest.nights).toBe(2);
    expect(clockText(latest.bed!)).toBe("12:00 am");
    expect(clockText(latest.woke!)).toBe("7:30 am");
    expect(latest.asleep).toBe(6.5 * 3600);
    expect(latest.inBed).toBe(6.5 * 3600 + 1800);
    expect(latest.efficiency).toBeCloseTo(13 / 14);
    expect(latest.fellAsleep).toBeNull();
    expect(latest.score).toBeNull();
    expect(latest.heartRate).toEqual({ value: 50, nightly: false });
    expect(latest.hrv).toEqual({ value: 40, nightly: false });
    expect(asleepBars(nights, 2).map((bar) => bar.value)).toEqual([6, 7]);
    expect(summary([])).toMatchObject({ nights: 0, asleep: null, efficiency: null, bed: null });
  });

  it("averages a heart rate and an HRV over one measure alone, the one more of the nights have, and says which", () => {
    const measured = (d: number) => night(`2026-03-0${d}`, "23:00", `2026-03-0${d + 1}`, "07:00", 7 * 3600);
    const own = (d: number) => ({ ...measured(d), heartRate: null, rmssd: null, nightlyHeartRate: 60, nightlyHrv: 30 });
    expect(summary([measured(1), own(2), own(3)])).toMatchObject({ heartRate: { value: 60, nightly: true }, hrv: { value: 30, nightly: true } });
    expect(summary([measured(1), own(2)])).toMatchObject({ heartRate: { value: 50, nightly: false }, hrv: { value: 40, nightly: false } });
  });

  it("leaves the naps out of every count and average: seven 8 h nights and two 1 h naps are seven nights of 8 h", () => {
    const nights = [21, 22, 23, 24, 25, 26, 27].map((d) => night(`2026-11-${d}`, "23:00", `2026-11-${d + 1}`, "07:00", 8 * 3600, { rmssd: 40 }));
    // Two afternoon naps, an hour each, with vitals of their own that would pull the nights' averages.
    const naps = ["2026-11-26", "2026-11-29"].map((day) => night(day, "14:00", day, "15:00", 3600, { nap: true, rmssd: 80, heartRate: { average: 70, lowest: 65, highest: 80 } }));
    const all = [...nights, ...naps].toSorted((a, b) => b.at - a.at);
    for (const figures of [summary(all), recent(all), periods(all, "month")[0]]) {
      expect(figures).toMatchObject({ nights: 7, asleep: 8 * 3600, hrv: { value: 40 }, heartRate: { value: 50 } });
      expect(clockText(figures.bed!)).toBe("11:00 pm");
    }
    expect(periods(all, "week").reduce((sum, p) => sum + p.nights, 0)).toBe(7);
    expect(asleepBars(all).map((bar) => bar.value)).toEqual(Array(7).fill(8));
    // The table alone shows them, each marked a nap.
    expect(nightColumns(all)[0].cell(naps[0])).toBe("26 Nov 2026 · nap");
    expect(nightColumns(all)[0].cell(nights[0])).toBe("21 Nov 2026");
  });

  it("groups the nights by week from Monday and by month, oldest first, keeping a period with none", () => {
    expect(weekOf("2026-11-30")).toBe("2026-11-30"); // a Monday
    expect(weekOf("2026-11-29")).toBe("2026-11-23"); // a Sunday, the week before's
    const nights = [night("2026-12-01", "23:00", "2026-12-02", "07:00", 7 * 3600), night("2026-11-10", "23:00", "2026-11-11", "07:00", 6 * 3600), night("2026-11-09", "23:00", "2026-11-10", "07:00", 8 * 3600)];
    const weeks = periods(nights, "week");
    expect(weeks.map((p) => [p.key, p.nights])).toEqual([["2026-11-09", 2], ["2026-11-16", 0], ["2026-11-23", 0], ["2026-11-30", 1]]);
    expect(weeks[0].asleep).toBe(7 * 3600);
    expect(periods(nights, "month").map((p) => [p.key, p.nights])).toEqual([["2026-11", 2], ["2026-12", 1]]);
    expect(periods([], "month")).toEqual([]);
  });

  it("places a night's times on the night from its day's noon, on past midnight and the next noon", () => {
    expect(minutesIntoNight("2026-03-01", wallClock("2026-03-01", "23:00"))).toBe(660);
    expect(minutesIntoNight("2026-03-01", wallClock("2026-03-02", "07:00"))).toBe(1140);
    expect(minutesIntoNight("2026-03-01", wallClock("2026-03-02", "13:30"))).toBe(1530);
    expect(nightScale([])).toEqual({ from: 600, to: 1200 });
    expect(nightScale([590, 1250])).toEqual({ from: 540, to: 1260 });
    const staged = night("2026-03-01", "23:00", "2026-03-02", "00:00", 1800, { stages: [["awake", 1800], ["light", 1800]] });
    expect(stageSpans(staged)).toEqual([{ stage: "awake", from: 660, to: 690 }, { stage: "light", from: 690, to: 720 }]);
  });

  it("shows the usual night on the times' chart, a stray left out of its span, an hour named every two or four", () => {
    // Half a year of nights to bed about midnight and up about seven, in minutes from noon.
    const bed = Array.from({ length: 60 }, (_, i) => 690 + (i % 7) * 10);
    const woke = Array.from({ length: 60 }, (_, i) => 1110 + (i % 9) * 10);
    expect(timesScale(bed, woke)).toEqual({ from: 600, to: 1200, step: 2 });
    // One night slept into the next afternoon, another begun before the evening: both strays, and the span stays.
    expect(timesScale([...bed, 300], [...woke, 1800])).toEqual({ from: 600, to: 1200, step: 2 });
    expect(usualTimes([...woke, 1800])).toHaveLength(60);
    // A habit of lying in past noon is no stray: the span grows to hold it, an hour named every four once it is long.
    const late = Array.from({ length: 60 }, (_, i) => 1380 + (i % 9) * 10);
    expect(timesScale(bed, late)).toEqual({ from: 600, to: 1500, step: 4 });
    // Too few to say which is a stray: all of them count.
    expect(usualTimes([690, 700, 1800])).toEqual([690, 700, 1800]);
    expect(timesScale([], [])).toEqual({ from: 600, to: 1200, step: 2 });
  });

  it("puts an average on the turn its times are on, across noon as well as midnight", () => {
    // A week of waking at 12:20 pm: past 1,440 on the night, and its average beside it.
    expect(onTheTurnOf(20, [1460, 1455])).toBe(1460);
    // Waking at 11 am is the same turn it was, and a bedtime of 11:30 am is before the day's noon.
    expect(onTheTurnOf(1380, [1380])).toBe(1380);
    expect(onTheTurnOf(1410, [-30, -25])).toBe(-30);
    expect(onTheTurnOf(690, [])).toBe(690);
  });

  it("places each stage by the clock on a night the clocks change", () => {
    // Melbourne's clocks went forward at 2 am on 4 October 2026, and back at 3 am on 5 April.
    const stages: SleepNight["stages"] = [["light", 4 * 3600], ["deep", 1800], ["rem", 90]];
    const forward = night("2026-10-03", "23:00", "2026-10-04", "08:00", 1800, { stages });
    expect(stageSpans(forward)).toEqual([{ stage: "light", from: 660, to: 960 }, { stage: "deep", from: 960, to: 990 }, { stage: "rem", from: 990, to: 991.5 }]);
    const back = night("2026-04-04", "23:00", "2026-04-05", "06:00", 1800, { stages });
    expect(stageSpans(back).map((span) => [span.from, span.to])).toEqual([[660, 840], [840, 870], [870, 871.5]]);
  });

  it("names a week with its year, and says of a period without a figure whether it had no nights or the figure was not recorded", () => {
    const nights = [night("2026-03-02", "23:00", "2026-03-03", "07:00", 3600, { rmssd: null }), night("2026-03-16", "23:00", "2026-03-17", "07:00", 3600)];
    expect(periodBars(periods(nights, "week"), "week", (p) => p.hrv?.value ?? null, (v) => `${v} ms`).map((bar) => bar.title)).toEqual(["Week of 2 Mar 2026: not recorded", "Week of 9 Mar 2026: no nights", "Week of 16 Mar 2026: 40 ms"]);
  });

  it("shows the score's column only when a night has a score", () => {
    const none = [night("2026-03-01", "23:00", "2026-03-02", "07:00", 7 * 3600)];
    expect(nightColumns(none).map((c) => c.label)).not.toContain("Score");
    const scored = [...none, night("2026-03-02", "23:00", "2026-03-03", "07:00", 7 * 3600, { score: 80 })];
    const labels = nightColumns(scored).map((c) => c.label);
    expect(labels.indexOf("Score")).toBe(labels.indexOf("REM") + 1);
  });
});
