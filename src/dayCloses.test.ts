// Where the Events calendar's days part once a night is in (dayCloses.ts's closesOf, read by calendarDay.ts): the
// captain, 24 December 2026, "it's not a static 6 a.m. but it's a tentative 6 a.m. until a sleep tells us otherwise".
// Each night here is made up, shaped like the mornings he was still up past 06:00.

import { afterEach, expect, it } from "vitest";
import { calendarDateOf, calendarDayAt, calendarDayOf, calendarDayStart } from "./calendarDay.ts";
import { closesOf, setDayCloses, type NightSlept } from "./dayCloses.ts";
import { wallClock } from "./time.ts";

afterEach(() => setDayCloses([]));

/** A made-up night of the sleep module's, from `asleep` to `woke` (each a date and clock time). */
const night = (nativeId: string, asleep: [string, string], woke: [string, string]): NightSlept & { module: string } => {
  const [asleepAt, wokeAt] = [wallClock(...asleep), wallClock(...woke)];
  return { module: "made-up-tracker", origin: "made-up-tracker", nativeId, asleepAt, wokeAt, sleptSeconds: Math.round((wokeAt - asleepAt) / 1000) };
};

it("closes a day he was still up at 06:00 for when he fell asleep, so that morning is the evening's and the next day opens then", () => {
  // Up through the night of Sunday 29 November 2026, asleep at 07:22 on the Monday, awake at 13:41.
  const stayedUp = night("2026-11-30T07:12", ["2026-11-30", "07:22"], ["2026-11-30", "13:41"]);
  setDayCloses(closesOf([stayedUp]));
  expect(calendarDayOf(wallClock("2026-11-30", "07:05"))).toBe("2026-11-29");
  // The instant he fell asleep is still the evening's, so a night whose In bed and Asleep are one instant stays whole.
  expect(calendarDayOf(stayedUp.asleepAt)).toBe("2026-11-29");
  expect(calendarDayOf(stayedUp.asleepAt + 60_000)).toBe("2026-11-30");
  expect(calendarDayStart("2026-11-30")).toBe(stayedUp.asleepAt + 1);
  // A time kept as its date and clock time, read as its day and back, by the same close.
  expect(calendarDayAt("2026-11-30", "07:05")).toBe("2026-11-29");
  expect(calendarDateOf("2026-11-29", "07:05")).toBe("2026-11-30");
  expect(calendarDayAt("2026-11-30", "07:30")).toBe("2026-11-30");
  // The days after it keep 06:00.
  expect(calendarDayOf(wallClock("2026-12-01", "05:59"))).toBe("2026-11-30");
  expect(calendarDayOf(wallClock("2026-12-01", "06:00"))).toBe("2026-12-01");
});

it("closes a day at 06:00 when the sleep spans it, at waking when he woke before it, and at 06:00 with no night", () => {
  const spans = night("2026-11-09T23:30", ["2026-11-09", "23:41"], ["2026-11-10", "07:02"]);
  const early = night("2026-11-11T21:50", ["2026-11-11", "22:04"], ["2026-11-12", "04:47"]);
  setDayCloses(closesOf([spans, early]));
  expect(calendarDayStart("2026-11-10")).toBe(wallClock("2026-11-10", "06:00"));
  expect(calendarDayStart("2026-11-12")).toBe(early.wokeAt);
  expect(calendarDayOf(wallClock("2026-11-12", "05:10"))).toBe("2026-11-12");
  expect(calendarDayStart("2026-11-11")).toBe(wallClock("2026-11-11", "06:00"));
});

it("settles a morning by its longest night, leaving out one that ends before its midnight or begins after its noon", () => {
  // A doze of the evening before, one cut off from his night, and an afternoon nap's night of another day.
  const dozed = night("2026-11-19T20:10", ["2026-11-19", "20:15"], ["2026-11-19", "23:55"]);
  const main = night("2026-11-20T08:05", ["2026-11-20", "08:16"], ["2026-11-20", "11:20"]);
  const second = night("2026-11-20T11:40", ["2026-11-20", "11:50"], ["2026-11-20", "17:30"]);
  const afternoon = night("2026-11-20T12:30", ["2026-11-20", "12:30"], ["2026-11-20", "20:30"]);
  expect(closesOf([dozed, main, second, afternoon])).toEqual([
    { day: "2026-11-19", at: second.asleepAt + 1, night: { module: "made-up-tracker", origin: "made-up-tracker", nativeId: "2026-11-20T11:40" } },
  ]);
});
