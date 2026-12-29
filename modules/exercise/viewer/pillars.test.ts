// The five pillars' arithmetic (pillars.ts), on made-up activities and ritual days: the weeks, each pillar's value,
// target and reading, and the names; balance from the single-legged exercises logged, never from planks.

import { describe, expect, it } from "vitest";
import type { ActivitySummary, PillarHabitDay } from "../wire.ts";
import { countedOf, countedText, emptyText, isoWeek, isSingleLegged, loggedExercises, PILLARS, pillarWeeks, readingText, targetOf, targetsOf, valueOf, weekName, type Targets } from "./pillars.ts";

/** A made-up activity: its start, and what the pillars read of it. */
const activity = (start: string, { zone2 = 0, z45 = [] as string[], gym = "", details = "" } = {}) =>
  ({
    start,
    zone2: zone2 > 0 ? { minutes: zone2, from: "heart-rate" } : null,
    zones: z45.map((time, i) => ({ zone: 4 + i, share: 0, time, from: null })),
    logged: gym ? { type: gym, title: gym, details, minutes: null, zone2Share: null } : null,
    distanceM: null,
    movingS: null,
  }) as unknown as ActivitySummary;

const day = (date: string, mobility?: string, _held?: string): PillarHabitDay => ({ day: date, habits: { ...(mobility && { mobility }) } as PillarHabitDay["habits"] });

const TARGETS: Targets = targetsOf({ zone2: { amount: 300 }, lift: { amount: 3 }, hiit: { amount: 20 } });

// Today is Wednesday 4 November 2026, in the week of Monday the 2nd (ISO week 45).
const TODAY = "2026-11-04";
const ACTIVITIES = [
  activity("2026-10-13T07:00", { zone2: 40 }),
  activity("2026-10-27", { gym: "gym push", details: "Bench press: 40 kg x 10\nSide plank on one leg: 3 x 30s" }),
  activity("2026-10-29T18:00", { zone2: 45, z45: ["9:00", "3:30"] }),
  activity("2026-11-02", { gym: "gym legs", details: "Squats: 60 kg x 5\nBulgarian split squat: 20 kg x 8; 20 kg x 8" }),
  activity("2026-11-03T06:30", { zone2: 62.5 }),
  activity("2026-11-03", { gym: "gym pull", details: "Rows: 40 kg x 10\nSingle-leg calf raises:\n- 3 x 12" }),
  activity("2026-11-03T19:00", { gym: "gym other", details: "Walking lunges: 3 x 10" }),
];
const HABITS = [
  day("2026-10-26", "done", "done"),
  day("2026-10-27", "not_done", "done"),
  day("2026-10-28", "not_applicable", "not_done"),
  day("2026-11-02", "done", "done"),
  day("2026-11-03", "done", "not_done"),
  day("2026-11-04", "unreported", "unreported"),
  day("2026-11-05", "unreported"),
];

describe("the five pillars", () => {
  it("are named in the captain's order, mobility above balance", () => {
    expect(PILLARS.map((p) => p.name)).toEqual(["Strength Training", "Low Intensity Cardio", "High Intensity Cardio", "Mobility & Flexibility", "Balance"]);
  });
});

describe("the pillars' weeks", () => {
  const weeks = pillarWeeks(ACTIVITIES, HABITS, TODAY);

  it("run from the first week with anything to count to today's, Monday to Sunday, this one in progress", () => {
    expect(weeks.map((w) => [w.from, w.to, w.week, w.current])).toEqual([
      ["2026-10-12", "2026-10-18", 42, false],
      ["2026-10-19", "2026-10-25", 43, false],
      ["2026-10-26", "2026-11-01", 44, false],
      ["2026-11-02", "2026-11-08", 45, true],
    ]);
  });

  it("count the gym sessions, the minutes in zone 2 and in zones 4 and 5, the days stretched of the ritual days counted, and the single-legged days, never the plank days", () => {
    // A plank never counts as balance, even one on one leg.
    expect(weeks[2].totals).toEqual({ lift: 1, z2: 45, hiit: 12.5, mob: 1, mobOf: 2, bal: 0 });
    // Today's open day and the days after it are not over, so not counted; two single-legged logs on one day are one day.
    expect(weeks[3].totals).toEqual({ lift: 3, z2: 62.5, hiit: 0, mob: 2, mobOf: 2, bal: 2 });
    // A week with no ritual day to count has no mobility at all, not a zero.
    expect(weeks[0].totals).toMatchObject({ z2: 40, mob: null, mobOf: 0, bal: 0 });
    expect([countedOf(weeks[2], "mob"), countedOf(weeks[2], "bal"), countedOf(weeks[2], "lift")]).toEqual([2, null, null]);
  });

  it("have no habits with the rituals module off, and a single week with nothing at all", () => {
    expect(pillarWeeks(ACTIVITIES, null, TODAY).every((w) => w.totals.mob === null)).toBe(true);
    expect(pillarWeeks([], null, TODAY).map((w) => w.from)).toEqual(["2026-11-02"]);
  });

  it("name the ISO week and a week with its year", () => {
    expect([isoWeek("2026-01-01"), isoWeek("2025-12-29"), isoWeek("2026-11-02"), isoWeek("2027-01-03"), isoWeek("2020-12-31")]).toEqual([1, 1, 45, 53, 53]);
    expect(weekName(weeks[3])).toBe("Week 45 · 2–8 Nov 2026");
    expect(weekName(weeks[2])).toBe("Week 44 · 26 Oct – 1 Nov 2026");
  });
});

describe("a pillar's value", () => {
  const [week] = pillarWeeks([activity("2026-11-03T06:30", { zone2: 400, z45: ["10:00"] })], [day("2026-11-02", "done", "done")], TODAY);

  it("is what its week counted, against its weekly target", () => {
    expect(PILLARS.map((p) => valueOf(week, p.key))).toEqual([0, 400, 10, 1, 0]);
    expect(PILLARS.map((p) => targetOf(TARGETS, p.key))).toEqual([3, 300, 20, 7, 7]);
  });

  it("counts no balance from the plank days", () => {
    // The week's one ritual day planked; planks are not balance.
    expect(valueOf(week, "bal")).toBe(0);
    expect(readingText(week, "bal", TARGETS)).toEqual({ value: 0, of: "/ 7 days" });
  });

  it("says why when there is no target set, or no ritual day to count", () => {
    const none = targetsOf({ zone2: { amount: 300 }, lift: { amount: null, why: "no target is set: set liftWeeklySessions in exercise.json" }, hiit: { amount: 20 } });
    expect(readingText(week, "lift", none)).toEqual({ value: 0, of: "· no target set" });
    expect(readingText(week, "z2", TARGETS)).toEqual({ value: 400, of: "/ 300 min" });
    expect(readingText(week, "lift", targetsOf({ zone2: { amount: 300 }, lift: { amount: 1 }, hiit: { amount: 20 } }))).toEqual({ value: 0, of: "/ 1 session" });
    const [quiet] = pillarWeeks([activity("2026-11-03", { zone2: 10 })], [], TODAY);
    expect(readingText(quiet, "mob", TARGETS)).toEqual({ value: null, of: "no ritual days" });
  });
});

describe("single-legged exercises, for balance", () => {
  it("are single-leg and one-leg work, split squats, pistols, skater and shrimp squats, step-ups and lunges", () => {
    const yes = ["Single-leg deadlift", "single leg RDL", "SL RDL", "One-legged squat", "Single-leg calf raise", "Bulgarian split squat", "Bulgarians", "Split squats", "Pistol squat", "Skater squat", "Shrimp squats", "Step-ups", "Box step up", "Lunges", "Walking lunge", "Reverse lunges"];
    expect(yes.filter((name) => !isSingleLegged(name))).toEqual([]);
  });

  it("are never a plank, nor two-legged work", () => {
    const no = ["Plank", "Single-leg plank", "Side plank on one leg", "Squats", "Leg press", "Deadlift", "Romanian deadlift", "Calf raises", "Leg curl", "Single-arm row"];
    expect(no.filter(isSingleLegged)).toEqual([]);
  });

  it("are read from the exercises a log names, with their sets or as a heading, never from words alone", () => {
    expect(loggedExercises("Squats: 60 kg x 5\nStep-ups:\n- 3 x 10\nThen some lunges to finish.")).toEqual(["Squats", "Step-ups"]);
    expect(loggedExercises("")).toEqual([]);
    expect(loggedExercises('Step-ups (16" box): 3 x 10\nLunges: 3 x 10, his note: "knee off\nstill fine"')).toEqual(['Step-ups (16" box)', "Lunges"]);
    expect(loggedExercises('Lunges: 3 x 10\nLunges, his note: "Left knee\nfine"')).toEqual(["Lunges"]);
    // An exercise logged with no number is still an exercise, and counts toward Balance.
    expect(loggedExercises("Single-leg RDL: bodyweight to failure")).toEqual(["Single-leg RDL"]);
  });
});

describe("what a week's card says of what it counted", () => {
  const weeks = pillarWeeks(ACTIVITIES, HABITS, TODAY);

  it("names mobility's ritual days counted, a day with no answer among them as not done, never as reported", () => {
    expect(countedText(weeks[2], "mob")).toBe(" (2 ritual days counted, no answer as not done)");
    const [one] = pillarWeeks([], [day("2026-11-02", "not_done")], TODAY);
    expect(countedText(one, "mob")).toBe(" (1 ritual day counted, no answer as not done)");
    expect([countedText(weeks[0], "mob"), countedText(weeks[2], "bal")]).toEqual(["", ""]);
  });

  it("says why a chart is empty: mobility with no ritual day, balance with no single-legged day", () => {
    expect(emptyText("mob", [null, null])).toBe("No ritual days yet.");
    expect(emptyText("mob", [null, null], 'no habit is named for Mobility & Flexibility: put "mobilityHabit" in exercise.json')).toBe(
      'No habit is named for Mobility & Flexibility: put "mobilityHabit" in exercise.json.',
    );
    expect(emptyText("mob", [null, 1], "no habit is named")).toBeNull();
    expect(emptyText("bal", [0, 0])).toBe("No single-legged exercise logged yet.");
    expect([emptyText("mob", [null, 1]), emptyText("bal", [0, 1]), emptyText("lift", [0, 0])]).toEqual([null, null, null]);
  });
});
