// The one rule for the time of anything an agent logs (entryTime.ts), on made-up times in the testing settings' zone
// (Melbourne, +11:00 in November): a stated time is his, none takes the arrival as time told, his words putting it
// earlier keep it untimed on its day, a day not the arrival's is untimed by itself, and the small hours belong to the
// evening before; and start_here says it once, in the captain's words.

import { describe, expect, it } from "vitest";
import { setDayCloses } from "../../src/dayCloses.ts";
import { InvalidInputError } from "../errors.ts";
import { endingAt, placedOnDay, placedScope, placeEntry, TIME_FIELDS, TIME_RULE, toldAtOf } from "./entryTime.ts";
import { guideText } from "./guide.ts";

const NOW = Date.parse("2026-11-19T22:00:00+11:00");
const ARRIVED = "2026-11-19T21:40:00+11:00";

describe("an entry's time", () => {
  it("is the time he states, as said, whatever the arrival", () => {
    expect(placeEntry({ day: "2026-11-19", time: "09:15", told: ARRIVED }, NOW)).toEqual({ day: "2026-11-19", time: "09:15", basis: "user_stated", timeSource: null, toldAt: Date.parse(ARRIVED) });
    // "Just now" is the arrival's time, which he stated.
    expect(placeEntry({ day: "2026-11-19", time: "21:40", told: ARRIVED }, NOW)).toMatchObject({ time: "21:40", basis: "user_stated" });
  });

  it("is the arrival when he states none, marked as time told, and the moment of the call when the arrival is not given", () => {
    expect(placeEntry({ day: "2026-11-19", told: ARRIVED }, NOW)).toEqual({ day: "2026-11-19", time: "21:40", basis: "message_received", timeSource: null, toldAt: Date.parse(ARRIVED) });
    expect(placeEntry({ day: "2026-11-19" }, NOW)).toEqual({ day: "2026-11-19", time: "22:00", basis: "message_received", timeSource: null, toldAt: NOW });
  });

  it("is none when his words put it earlier, and none for a day that is not the arrival's", () => {
    expect(placeEntry({ day: "2026-11-19", untimed: true, told: ARRIVED }, NOW)).toEqual({ day: "2026-11-19", time: null, basis: null, timeSource: null, toldAt: Date.parse(ARRIVED) });
    expect(placeEntry({ day: "2026-11-18", told: ARRIVED }, NOW)).toEqual({ day: "2026-11-18", time: null, basis: null, timeSource: null, toldAt: Date.parse(ARRIVED) });
  });

  it("belongs to the evening before when told in the small hours, at the arrival's own date and time", () => {
    const smallHours = "2026-11-20T00:30:00+11:00";
    const later = Date.parse("2026-11-20T01:00:00+11:00");
    // Logged for the evening (the 19th) or for the date it is (the 20th), it is at 00:30 on the 20th.
    for (const day of ["2026-11-19", "2026-11-20"]) expect(placeEntry({ day, told: smallHours }, later)).toEqual({ day: "2026-11-20", time: "00:30", basis: "message_received", timeSource: null, toldAt: Date.parse(smallHours) });
  });

  it("is the small hours ending the day it is logged for when he states a time before 06:00, its date the next", () => {
    // "Weighed at 00:15", told at 00:40 on the 20th: the 19th's day, at 00:15 on the 20th.
    const told = "2026-11-20T00:40:00+11:00";
    const at = Date.parse("2026-11-20T00:41:00+11:00");
    expect(placeEntry({ day: "2026-11-19", time: "00:15", told }, at)).toEqual({ day: "2026-11-20", time: "00:15", basis: "user_stated", timeSource: null, toldAt: Date.parse(told) });
    expect(placeEntry({ day: "2026-11-19", time: "5:59", told }, Date.parse("2026-11-20T07:00:00+11:00"))).toMatchObject({ day: "2026-11-20", time: "5:59" });
    // From 06:00 on, the day's own date.
    expect(placeEntry({ day: "2026-11-19", time: "06:00", told }, at)).toMatchObject({ day: "2026-11-19", time: "06:00" });
    // Logged for the small hours' own date, it would be a night still to come: refused, saying so.
    expect(() => placeEntry({ day: "2026-11-20", time: "00:15", told }, at)).toThrow(/small hours after its evening, 2026-11-21 00:15, still to come/);
  });

  // The plan for days that close at sleep: "A time you state for the day before is accepted up to 12:00 while that morning is tentative".
  it("is the small hours of the day before while he is still up from it, a past time to noon stated for it while its night is not in", () => {
    const told = "2026-11-20T07:20:00+11:00";
    const at = Date.parse("2026-11-20T07:21:00+11:00");
    try {
      // "Bed at 07:10", told at 07:20 on the 20th for the 19th, and his "just now": the 19th's small hours, on the 20th.
      expect(placeEntry({ day: "2026-11-19", time: "07:10", told }, at)).toMatchObject({ day: "2026-11-20", time: "07:10", basis: "user_stated" });
      expect(placeEntry({ day: "2026-11-19", told }, at)).toMatchObject({ day: "2026-11-20", time: "07:20", basis: "message_received" });
      // A time still to come, and one past noon, are the 19th's own.
      expect(placeEntry({ day: "2026-11-19", time: "07:40", told }, at)).toMatchObject({ day: "2026-11-19", time: "07:40" });
      expect(placeEntry({ day: "2026-11-19", time: "12:00", told }, Date.parse("2026-11-20T12:30:00+11:00"))).toMatchObject({ day: "2026-11-19", time: "12:00" });
      // Once the night is in and he slept through 06:00, 07:10 of the 19th is its own morning.
      setDayCloses([{ day: "2026-11-19", at: Date.parse("2026-11-20T06:00:00+11:00"), night: { module: "made-up-tracker", origin: "made-up-tracker", nativeId: "made-up" } }]);
      expect(placeEntry({ day: "2026-11-19", time: "07:10", told }, at)).toMatchObject({ day: "2026-11-19", time: "07:10" });
    } finally {
      setDayCloses([]);
    }
  });

  it("is the time read from his recorded data when he asks for that, marked so with where it was read, placed as a stated one", () => {
    const source = "location history: left home 17:12, the phone's recorder";
    expect(placeEntry({ day: "2026-11-19", time: "17:12", told: ARRIVED, timeSource: ` ${source} ` }, NOW)).toEqual({ day: "2026-11-19", time: "17:12", basis: "data_recorded", timeSource: source, toldAt: Date.parse(ARRIVED) });
    // The small hours end the day it is logged for, as a stated time's do; with a length, it is still its start.
    const told = "2026-11-20T00:40:00+11:00";
    const late = placeEntry({ day: "2026-11-19", time: "00:15", told, timeSource: source }, Date.parse("2026-11-20T00:41:00+11:00"));
    expect(late).toMatchObject({ day: "2026-11-20", time: "00:15", basis: "data_recorded" });
    expect(endingAt(late, 25 * 60_000)).toEqual(late);
    // It needs that time, and words for where it was read.
    expect(() => placeEntry({ day: "2026-11-19", told: ARRIVED, timeSource: source }, NOW)).toThrow(/give `time` with `timeSource`/);
    expect(() => placeEntry({ day: "2026-11-19", time: "17:12", timeSource: " " }, NOW)).toThrow(/which data and which record/);
  });

  it("refuses a stated time with untimed, and an arrival that is no instant or still to come", () => {
    expect(() => placeEntry({ day: "2026-11-19", time: "09:15", untimed: true }, NOW)).toThrow(InvalidInputError);
    expect(() => toldAtOf("2026-11-19 21:40", NOW)).toThrow(/not an instant with its offset/);
    expect(() => toldAtOf("2026-11-19T23:00:00+11:00", NOW)).toThrow(/still to come/);
    // A phone's stamp a little ahead of this clock is its arrival still.
    expect(toldAtOf("2026-11-19T22:03:00+11:00", NOW)).toBe(Date.parse("2026-11-19T22:03:00+11:00"));
  });
});

describe("where an entry went, for the call log", () => {
  it("says the archive's day, as every tool answers one: the small hours after an evening that evening's day", () => {
    const told = "2026-11-20T00:40:00+11:00";
    const at = Date.parse("2026-11-20T00:41:00+11:00");
    // A stated 00:15 for the 19th, and a 00:40 arrival logged for the 19th or the 20th: all the 19th's.
    expect(placedOnDay({ day: "2026-11-19", time: "00:15", told }, at)).toEqual({ day: "2026-11-19", time: "00:15" });
    for (const day of ["2026-11-19", "2026-11-20"]) expect(placedOnDay({ day, told }, at)).toEqual({ day: "2026-11-19", time: "00:40" });
    expect(placedOnDay({ day: "2026-11-19", time: "09:15", told: ARRIVED }, NOW)).toEqual({ day: "2026-11-19", time: "09:15" });
    expect(placedOnDay({ day: "2026-11-18", told: ARRIVED }, NOW)).toEqual({ day: "2026-11-18", untimed: true });
    // Refused, as asked: its day is the archive's already.
    expect(placedOnDay({ day: "2026-11-20", time: "00:15", told }, at)).toEqual({ day: "2026-11-20", time: "00:15" });
    // placedScope, on its way out, says the date of the moment.
    expect(placedScope({ day: "2026-11-19", time: "00:15", told }, at)).toEqual({ day: "2026-11-20", time: "00:15" });
  });
});

describe("something with a length", () => {
  it("ends at the arrival when it takes the arrival's time, beginning that long before", () => {
    const told = placeEntry({ day: "2026-11-19", told: ARRIVED }, NOW);
    expect(endingAt(told, 25 * 60_000)).toEqual({ day: "2026-11-19", time: "21:15", basis: "message_received", timeSource: null, toldAt: Date.parse(ARRIVED) });
    // Long enough to begin the date before: its day is that date.
    expect(endingAt(told, 22 * 3_600_000)).toMatchObject({ day: "2026-11-18", time: "23:40" });
    // Near instant, it is the arrival.
    expect(endingAt(told, 0)).toEqual(told);
  });

  it("keeps a start he stated, and stays untimed with none", () => {
    const stated = placeEntry({ day: "2026-11-19", time: "09:15", told: ARRIVED }, NOW);
    expect(endingAt(stated, 25 * 60_000)).toEqual(stated);
    const untimed = placeEntry({ day: "2026-11-19", untimed: true, told: ARRIVED }, NOW);
    expect(endingAt(untimed, 25 * 60_000)).toEqual(untimed);
  });
});

describe("start_here", () => {
  it("says the rule once, in the captain's words, with how every write tool takes it", () => {
    const guide = guideText({ owner: null, timeZone: "UTC", now: "now", today: "2026-11-19", agent: "tester", grants: [], parts: [], off: [] });
    expect(guide).toContain("**Times on anything you log**, one rule for every module:");
    for (const line of TIME_RULE) expect(guide.split(line)).toHaveLength(2);
    expect(guide).toContain(TIME_FIELDS);
    expect(guide).toContain('no time given → the arrival time, marked as "time told" so it can be told apart from a stated one.');
  });
});
