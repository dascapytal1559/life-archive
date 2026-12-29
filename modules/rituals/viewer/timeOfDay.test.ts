// A habit's time of day, its arithmetic (timeOfDay.ts), on made-up times: the ritual day from 06:00 to 06:00 and past
// it where a morning's sleep moved a close (the captain, 24 December 2026: "not a static 6 a.m. but ... a tentative 6
// a.m. until a sleep tells us otherwise"), the
// known times of a habit and of a check, their spread and words, and the days a plot spans.

import { describe, expect, test } from "vitest";
import type { RitualsAttachment, RitualsDashboard } from "../wire.ts";
import { binsOf, clockText, coverageText, dueMinuteOf, minuteOf, plotDays, spansMore, spreadOf, timesOf, usuallyText, type HabitTime } from "./timeOfDay.ts";

const at = (date: string, minute: number, basis: HabitTime["basis"] = "user_stated"): HabitTime => ({ date, minute, basis });

describe("a time's minute in its ritual day", () => {
  test("counts from the day's 06:00, an evening's time after midnight still the evening's", () => {
    expect(minuteOf("2026-11-23", "2026-11-23T06:00:00+11:00")).toBe(0);
    expect(minuteOf("2026-11-23", "2026-11-23T23:50:00+11:00")).toBe(1070);
    expect(minuteOf("2026-11-23", "2026-11-24T00:00:00+11:00")).toBe(1080);
    expect(minuteOf("2026-11-23", "2026-11-24T05:59:00+11:00")).toBe(1439);
  });

  test("reads the wall clock rituals wrote, its offset whatever it is", () => {
    expect(minuteOf("2026-04-05", "2026-04-05T21:30:00+10:00")).toBe(930);
  });

  test("keeps a time past the next 06:00 on a day a sleep closed later, and before 06:00 on one that opened earlier", () => {
    expect(minuteOf("2026-12-18", "2026-12-19T07:04:00+11:00")).toBe(1504);
    expect(minuteOf("2026-12-01", "2026-12-01T05:55:00+11:00")).toBe(-5);
  });

  test("leaves out a time no day of its date could hold, or not a time", () => {
    expect(minuteOf("2026-11-23", "2026-11-22T23:59:00+11:00")).toBeNull();
    expect(minuteOf("2026-11-23", "2026-11-24T12:01:00+11:00")).toBeNull();
    expect(minuteOf("2026-11-23", "soon")).toBeNull();
  });

  test("says a minute on the clock", () => {
    expect(clockText(0)).toBe("06:00");
    expect(clockText(1110)).toBe("00:30");
    expect(clockText(1440)).toBe("06:00");
  });
});

describe("a row's known times", () => {
  const check: RitualsAttachment = {
    id: "lights-out",
    ritual: "evening",
    text: "Lights out",
    role: "required_check",
    start_date: "2026-11-20",
    end_date: null,
    weekday: null,
    active: true,
    days: [
      { date: "2026-11-22", display_date: "", full_date: "", status: "done", text: "✓", label: "Done", done_at: "2026-11-23T00:20:00+11:00", basis: "message_received" },
      { date: "2026-11-21", display_date: "", full_date: "", status: "done", text: "✓", label: "Done", done_at: null, basis: "unknown" },
      { date: "2026-11-20", display_date: "", full_date: "", status: "not_done", text: "×", label: "Not done", done_at: null, basis: null },
    ],
  };
  const dashboard: Pick<RitualsDashboard, "times" | "attachments"> = {
    times: [
      { date: "2026-11-22", habit: "yoga", done_at: "2026-11-22T21:00:00+11:00", basis: "user_stated" },
      { date: "2026-11-20", habit: "yoga", done_at: "2026-11-21T01:15:00+11:00", basis: "message_received" },
      { date: "2026-11-21", habit: "tea", done_at: "2026-11-21T08:00:00+11:00", basis: "user_stated" },
    ],
    attachments: { active_date: "2026-11-23", items: [check] },
  };

  test("a habit's, oldest first, stated and told alike", () => {
    expect(timesOf(dashboard, "yoga")).toEqual([at("2026-11-20", 1155, "message_received"), at("2026-11-22", 900)]);
  });

  test("a check's, from its ticked days with a time only", () => {
    expect(timesOf(dashboard, "lights-out")).toEqual([at("2026-11-22", 1100, "message_received")]);
  });

  test("none for a row never done at a known time", () => {
    expect(timesOf(dashboard, "walk")).toEqual([]);
  });
});

describe("where a habit's times sit", () => {
  test("its middle half and median, said to five minutes", () => {
    const spread = spreadOf([at("2026-11-01", 1000), at("2026-11-02", 1100), at("2026-11-03", 1080), at("2026-11-04", 1200), at("2026-11-05", 900)])!;
    expect(spread).toMatchObject({ count: 5, from: 1000, median: 1080, to: 1100, earliest: 900, latest: 1200 });
    expect(usuallyText(spread)).toBe("Usually 22:40–00:20");
  });

  test("one time is said as one", () => {
    expect(usuallyText(spreadOf([at("2026-11-01", 1072)])!)).toBe("At 23:50");
  });

  test("none for no times", () => {
    expect(spreadOf([])).toBeNull();
  });

  test("how many done days it is drawn from", () => {
    const days = (count: number) => Array.from({ length: count }, (_, n) => at(`2026-09-${String(n + 1).padStart(2, "0")}`, 600));
    expect(coverageText(days(20), 25)).toBe("20 of 25 done days have a time");
    expect(coverageText(days(1), 1)).toBe("1 of 1 done day has a time");
  });

  test("a day done twice at known times is one done day with a time", () => {
    const twice = Array.from({ length: 10 }, (_, n) => `2026-09-${String(n + 1).padStart(2, "0")}`).flatMap((day) => [at(day, 600), at(day, 900)]);
    expect(coverageText(twice, 10)).toBe("10 of 10 done days have a time");
  });

  test("half-hour bins from 06:00", () => {
    const bins = binsOf([at("2026-11-01", 0), at("2026-11-02", 29), at("2026-11-03", 1439)]);
    expect(bins).toHaveLength(48);
    expect(bins[0]).toBe(2);
    expect(bins[47]).toBe(1);
  });

  test("a due-by time on the day's clock", () => {
    expect(dueMinuteOf("00:00")).toBe(1080);
    expect(dueMinuteOf("21:30")).toBe(930);
    expect(dueMinuteOf("06:00")).toBe(1440);
    expect(dueMinuteOf("06:01")).toBe(1);
    expect(dueMinuteOf("05:59")).toBe(1439);
    expect(dueMinuteOf(null)).toBeNull();
  });
});

describe("the days a plot spans", () => {
  test("from the latest back to the oldest, newest first", () => {
    expect(plotDays([at("2026-11-20", 0), at("2026-11-22", 0)], true)).toEqual(["2026-11-22", "2026-11-21", "2026-11-20"]);
  });

  test("a span past twelve weeks opens on its latest twelve, all of it a switch away", () => {
    const long = [at("2026-06-01", 0), at("2026-11-22", 0)];
    expect(spansMore(long)).toBe(true);
    expect(plotDays(long, true)).toHaveLength(84);
    expect(plotDays(long, false)).toHaveLength(175);
    expect(spansMore([at("2026-11-01", 0), at("2026-11-22", 0)])).toBe(false);
  });
});
