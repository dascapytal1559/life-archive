import { describe, expect, it } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import { due, inNight, lastMorning, nightBegan } from "./arrival.ts";

// Made-up instants in the archive's zone, as its clock reads them.
const at = (day: string, time: string) => wallClock(day, time);

describe("the night the agent takes a recording as it arrives in", () => {
  it("runs from its start through midnight to 06:00", () => {
    for (const time of ["18:00", "21:30", "23:59", "00:00", "03:24", "05:59"]) expect(inNight(at("2026-12-02", time), "18:00")).toBe(true);
    for (const time of ["06:00", "09:00", "12:00", "17:59"]) expect(inNight(at("2026-12-02", time), "18:00")).toBe(false);
  });

  it("begins the same morning when it starts after midnight, and is no night at all when it starts at 06:00", () => {
    expect(inNight(at("2026-12-02", "00:30"), "01:00")).toBe(false);
    expect(inNight(at("2026-12-02", "01:00"), "01:00")).toBe(true);
    expect(inNight(at("2026-12-02", "23:00"), "01:00")).toBe(false);
    for (const time of ["00:00", "03:00", "06:00", "12:00", "23:00"]) expect(inNight(at("2026-12-02", time), "06:00")).toBe(false);
  });
});

describe("when the night began", () => {
  it("is the evening after the last 06:00, on either side of midnight, and nothing by day", () => {
    expect(nightBegan(at("2026-12-02", "20:00"), "18:00")).toBe(at("2026-12-02", "18:00"));
    expect(nightBegan(at("2026-12-03", "02:00"), "18:00")).toBe(at("2026-12-02", "18:00"));
    expect(nightBegan(at("2026-12-02", "18:00"), "18:00")).toBe(at("2026-12-02", "18:00"));
    expect(nightBegan(at("2026-12-02", "17:59"), "18:00")).toBeNull();
    expect(nightBegan(at("2026-12-02", "06:00"), "18:00")).toBeNull();
  });

  it("is the same morning for a night that starts after midnight", () => {
    expect(nightBegan(at("2026-12-02", "01:30"), "01:00")).toBe(at("2026-12-02", "01:00"));
    expect(nightBegan(at("2026-12-02", "03:00"), "00:00")).toBe(at("2026-12-02", "00:00"));
    expect(nightBegan(at("2026-12-02", "00:30"), "01:00")).toBeNull();
  });
});

describe("the last 06:00", () => {
  it("is today's from 06:00 on, and yesterday's before it", () => {
    expect(lastMorning(at("2026-12-02", "06:00"))).toBe(at("2026-12-02", "06:00"));
    expect(lastMorning(at("2026-12-02", "23:30"))).toBe(at("2026-12-02", "06:00"));
    expect(lastMorning(at("2026-12-03", "05:59"))).toBe(at("2026-12-02", "06:00"));
  });
});

describe("which recordings a pass of the agent's takes, when nobody asked for the bedtime pass", () => {
  it("at night takes that night's: one made since the night began, on either side of midnight", () => {
    expect(due(at("2026-12-02", "02:38"), at("2026-12-02", "03:17"), "18:00")).toBe(true);
    expect(due(at("2026-12-01", "23:10"), at("2026-12-02", "03:17"), "18:00")).toBe(true);
    expect(due(at("2026-12-01", "18:00"), at("2026-12-01", "18:05"), "18:00")).toBe(true);
  });

  it("at night leaves the day's, made between the last 06:00 and the night, for the bedtime pass or 06:00", () => {
    // Made in the afternoon, a pass at 20:00 and another after midnight: still the day's.
    expect(due(at("2026-12-01", "14:00"), at("2026-12-01", "20:00"), "18:00")).toBe(false);
    expect(due(at("2026-12-01", "14:00"), at("2026-12-02", "03:17"), "18:00")).toBe(false);
    expect(due(at("2026-12-01", "06:00"), at("2026-12-01", "23:00"), "18:00")).toBe(false);
    expect(due(at("2026-12-01", "17:59"), at("2026-12-01", "18:05"), "18:00")).toBe(false);
  });

  it("at night takes what was left from before the last 06:00", () => {
    expect(due(at("2026-12-01", "05:59"), at("2026-12-01", "20:00"), "18:00")).toBe(true);
    expect(due(at("2026-11-30", "14:00"), at("2026-12-02", "03:17"), "18:00")).toBe(true);
  });

  it("at 06:00 takes every one made before it, the day before's among them", () => {
    expect(due(at("2026-12-01", "14:00"), at("2026-12-02", "06:00"), "18:00")).toBe(true);
    expect(due(at("2026-12-02", "05:59"), at("2026-12-02", "06:00"), "18:00")).toBe(true);
  });

  it("by day takes only those begun before the last 06:00, leaving the day's", () => {
    // The pass launchd runs when the Mac wakes after 06:00, and one a change to the folder starts.
    expect(due(at("2026-12-02", "05:59"), at("2026-12-02", "10:00"), "18:00")).toBe(true);
    expect(due(at("2026-12-02", "07:30"), at("2026-12-02", "10:00"), "18:00")).toBe(false);
    expect(due(at("2026-12-02", "06:00"), at("2026-12-02", "17:59"), "18:00")).toBe(false);
  });

  it("with a night that starts after midnight, leaves the evening's recordings too", () => {
    expect(due(at("2026-12-01", "22:00"), at("2026-12-02", "00:30"), "01:00")).toBe(false);
    expect(due(at("2026-12-01", "22:00"), at("2026-12-02", "01:30"), "01:00")).toBe(false);
    expect(due(at("2026-12-02", "01:10"), at("2026-12-02", "01:30"), "01:00")).toBe(true);
    expect(due(at("2026-12-01", "05:00"), at("2026-12-02", "00:30"), "01:00")).toBe(true);
  });

  it("with no night, takes each recording at the first pass after the 06:00 that follows it", () => {
    expect(due(at("2026-12-02", "03:00"), at("2026-12-02", "04:00"), "06:00")).toBe(false);
    expect(due(at("2026-12-02", "03:00"), at("2026-12-02", "06:00"), "06:00")).toBe(true);
  });
});
