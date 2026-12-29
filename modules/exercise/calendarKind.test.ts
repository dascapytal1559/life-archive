// The Workouts kind's shared half (calendarKind.ts), as the core's calendar tests held it while it was the core's: its
// place, key and words, and its table's icon; a workout a card with its sport, its distance and its length, one logged
// in Rituals with no time on its date alone, its stated length in its words; and the same declaration in both of the
// module's halves (module.ts, viewer.tsx). How the calendar places, counts and draws cards is the core's tests'
// (viewer/console/calendar/), on made-up kinds standing where this stands.

import { describe, expect, it } from "vitest";
import { cardDay, type Row } from "life-archive/sdk/calendar.ts";
import { EVENTS_DAY_BEGINS } from "life-archive/sdk/testing.ts";
import { dayStart, wallClock } from "life-archive/sdk/wire.ts";
import { WORKOUTS, workoutEvents } from "./calendarKind.ts";
import exercise from "./module.ts";
import viewer from "./viewer.tsx";

const MONDAY = "2026-10-26";

/** A workout's row, as the Workouts table answers one: its time, sport, distance and length. */
function workout(id: string, day: string, time: string, seconds: number, sport = "Run", distance: string | null = "5.2 km"): Row {
  const when = wallClock(day, time);
  return { id, at: when, cells: { when, sport, distance, length: seconds, recorder: "the watch", origin: "Polar" } };
}

describe("the Workouts kind", () => {
  it("is fifth among the kinds, under the key the address and the table have always had, in its words", () => {
    const { kind, label, one, many, icon, order } = WORKOUTS;
    expect({ kind, label, one, many, icon, order }).toEqual({ kind: "workouts", label: "Workouts", one: "workout", many: "workouts", icon: "workout", order: 5 });
    // Cards, dated, counted in the year; no day total, no menu, nothing said to the agents' door but its table.
    expect(WORKOUTS.cards).toMatchObject({ dated: true, year: { measure: "workouts" } });
    expect(WORKOUTS.cards!.spanning).toBeUndefined();
    expect([WORKOUTS.total, WORKOUTS.options, WORKOUTS.say]).toEqual([undefined, undefined, undefined]);
    // Its words at the agents' door: a row listed by its `one` ("workout"), and what it adds to the calendar.
    expect({ says: WORKOUTS.says, listedAs: WORKOUTS.listedAs, adds: WORKOUTS.adds }).toEqual({ says: undefined, listedAs: undefined, adds: "workouts" });
  });

  it("makes a workout a card with its sport, distance and length", () => {
    const [run, swim] = workoutEvents([workout("5", MONDAY, "06:30", 1800), workout("6", MONDAY, "07:30", 2400, "Swim", null)]);
    expect(run).toMatchObject({ key: "workouts:5", kind: "workouts", title: "Run", detail: "5.2 km · 30 min", details: ["5.2 km", "30 min"], people: [], allDay: false, row: { kind: "workouts", id: "5" } });
    expect(run!.until - run!.at).toBe(1_800_000);
    expect(swim).toMatchObject({ detail: "40 min", details: ["40 min"] });
    expect(WORKOUTS.cards!.of([workout("5", MONDAY, "06:30", 1800)], {})).toEqual([run]);
  });

  it("puts one logged in Rituals that no other source has on its date with no time, its stated length in its words", () => {
    const [logged] = workoutEvents([{ id: "7", at: dayStart(MONDAY), cells: { when: "26 Oct 2026", sport: "Cycling", distance: null, length: 900 } }]);
    expect(logged).toMatchObject({ title: "Cycling", detail: "15 min", allDay: true, at: dayStart(MONDAY), until: dayStart(MONDAY), length: 900 });
    expect(cardDay(logged!, EVENTS_DAY_BEGINS)).toBe(MONDAY);
    // A workout with no sport kept is a workout.
    expect(workoutEvents([{ id: "8", at: dayStart(MONDAY), cells: { when: "26 Oct 2026", sport: null, distance: null, length: 0 } }])[0]).toMatchObject({ title: "Workout", detail: null, details: [] });
  });

  it("is declared by both of the module's halves alike, and its page half names no icon of its own for the Workouts table, which takes the kind's", () => {
    expect(exercise.calendar).toEqual([WORKOUTS]);
    expect(viewer.calendar).toEqual([WORKOUTS]);
    expect(viewer.tableIcons).toBeUndefined();
  });
});
