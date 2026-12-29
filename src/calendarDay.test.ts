// Where the Events calendar places a row (calendarDay.ts's calendarPlace): a day's summary on its day, a moment with no
// time of its own (kept at its date's midnight) on that date, and any other moment on the calendar day its time falls
// in, the small hours the day before's; and a moment kept as its date and clock time read as the calendar's day it is
// in (calendarDayAt), and back (calendarDateOf).

import { expect, it } from "vitest";
import { calendarDateOf, calendarDayAt, calendarPlace } from "./calendarDay.ts";
import { wallClock } from "./time.ts";

it("places a timed moment on the calendar day its time falls in, the small hours on the day before", () => {
  expect(calendarPlace({ shape: "moment", at: wallClock("2026-12-08", "22:12"), day: "2026-12-08" })).toEqual({ day: "2026-12-08", timed: true });
  expect(calendarPlace({ shape: "moment", at: wallClock("2026-12-09", "01:30"), day: "2026-12-09" })).toEqual({ day: "2026-12-08", timed: true });
  expect(calendarPlace({ shape: "moment", at: wallClock("2026-12-09", "06:00"), day: "2026-12-09" })).toEqual({ day: "2026-12-09", timed: true });
});

it("places a moment with no time of its own on its date, and a day's summary on its day", () => {
  expect(calendarPlace({ shape: "moment", at: wallClock("2026-12-09", "00:00"), day: "2026-12-09" })).toEqual({ day: "2026-12-09", timed: false });
  expect(calendarPlace({ shape: "day", at: wallClock("2026-12-09", "06:00"), day: "2026-12-09" })).toEqual({ day: "2026-12-09", timed: false });
});

it("reads a moment kept as its date and clock time as the calendar day it is in, the small hours the day before's, and back", () => {
  // A photo's meal at 00:20 on 10 December is kept as 2026-12-10 00:20, and is the day 2026-12-09's.
  expect(calendarDayAt("2026-12-10", "00:20")).toBe("2026-12-09");
  expect(calendarDayAt("2026-12-10", "05:59")).toBe("2026-12-09");
  expect(calendarDayAt("2026-12-10", "06:00")).toBe("2026-12-10");
  expect(calendarDayAt("2026-12-10", "9:05")).toBe("2026-12-10");
  // One with no time is on its date.
  expect(calendarDayAt("2026-12-10", null)).toBe("2026-12-10");
  // A month's and a year's turn.
  expect(calendarDayAt("2027-01-01", "01:00")).toBe("2026-12-31");
  expect(calendarDateOf("2026-12-09", "00:20")).toBe("2026-12-10");
  expect(calendarDateOf("2026-12-09", "23:40")).toBe("2026-12-09");
  expect(calendarDateOf("2026-12-31", "01:00")).toBe("2027-01-01");
  // Each the way back of the other, and the calendar's own placing of the instant.
  for (const [day, time] of [["2026-12-09", "00:20"], ["2026-12-09", "06:00"], ["2026-12-09", "23:59"], ["2026-12-09", "05:59"]] as const) {
    const date = calendarDateOf(day, time);
    expect(calendarDayAt(date, time)).toBe(day);
    expect(calendarPlace({ shape: "moment", at: wallClock(date, time), day: date }).day).toBe(day);
  }
});
