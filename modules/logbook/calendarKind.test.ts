// The Logbook, Coffee and Meal kinds' shared half (calendarKind.ts), as the core's calendar tests held it while it was the core's: its
// place, key and words, and its table's icon; an entry a card at its time with its length, one with no time on its date
// alone, and one over several whole days on each of its dates, its days in its words, read from before the days shown
// (`spanning`); Coffee the same over the coffees' table, right after it under its own key, words and cup, a line; Meals
// the same over the meals' table, right after Coffee under its own key, words and plate, a card; and the same
// declarations in both of the module's halves (module.ts, viewer.tsx), the page half bringing
// nothing else. How the calendar places, counts and draws cards is the core's tests' (viewer/console/calendar/), on
// made-up kinds standing where this stands.

import { describe, expect, it } from "vitest";
import { cardDay } from "life-archive/sdk/calendar.ts";
import { EVENTS_DAY_BEGINS } from "life-archive/sdk/testing.ts";
import { dayStart, wallClock } from "life-archive/sdk/wire.ts";
import { COFFEE, LOGBOOK, logbookEvents, MEAL } from "./calendarKind.ts";
import { COFFEE_ICON, LOGBOOK_ICON, MEAL_ICON } from "./icons.ts";
import logbook from "./module.ts";
import viewer from "./viewer.tsx";

const MONDAY = "2026-10-26";
const TUESDAY = "2026-10-27";
const at = (day: string, time: string) => wallClock(day, time);

describe("the Logbook kind", () => {
  it("is seventh among the kinds, under the key the address and the table have always had, in its words", () => {
    const { kind, label, one, many, icon, order } = LOGBOOK;
    expect({ kind, label, one, many, icon, order }).toEqual({ kind: "logbook", label: "Logbook", one: "entry", many: "entries", icon: LOGBOOK_ICON, order: 7 });
    // Cards, dated, read from before the days shown so one over several days begun earlier is there, counted in the year.
    expect(LOGBOOK.cards).toMatchObject({ dated: true, spanning: true, year: { measure: "entries" } });
    expect([LOGBOOK.total, LOGBOOK.options, LOGBOOK.say]).toEqual([undefined, undefined, undefined]);
    // Its words at the agents' door: an entry as the day's rows list it, and nothing the door's word of the calendar names.
    expect({ says: LOGBOOK.says, listedAs: LOGBOOK.listedAs, adds: LOGBOOK.adds }).toEqual({ says: undefined, listedAs: "logbook entry (the one-off things he logged by hand)", adds: undefined });
  });

  it("makes each entry a card: at its time with its length, with no time on its date, over several days on each of its dates", () => {
    const [film, haircut, away] = logbookEvents("logbook", [
      { id: "81", at: at(MONDAY, "22:30"), cells: { when: at(MONDAY, "22:30"), day: MONDAY, what: "Late film", ends: at(TUESDAY, "01:05"), until: null, note: "Yes" } },
      { id: "82", at: dayStart(TUESDAY), cells: { when: "27 Oct 2026", day: TUESDAY, what: "Haircut", ends: null, until: null, lastDay: null, note: null } },
      { id: "83", at: dayStart("2026-10-24"), cells: { when: "24 Oct 2026", day: "2026-10-24", what: "Weekend away alone", ends: null, until: "26 Oct 2026", lastDay: MONDAY, note: null } },
    ]);
    expect(film).toMatchObject({ key: "logbook:81", kind: "logbook", title: "Late film", detail: "2 h 35 min", allDay: false, until: at(TUESDAY, "01:05"), row: { kind: "logbook", id: "81" } });
    // Over midnight it is the evening's, by the 06:00 boundary.
    expect(cardDay(film!, EVENTS_DAY_BEGINS)).toBe(MONDAY);
    expect(haircut).toMatchObject({ title: "Haircut", detail: null, allDay: true, at: dayStart(TUESDAY), until: dayStart(TUESDAY) });
    // Over several days: its days in its words, until the end of its last one (not the day after's).
    expect(away).toMatchObject({ title: "Weekend away alone", detail: "24 – 26 Oct", allDay: true, at: dayStart("2026-10-24"), until: dayStart(TUESDAY) });
    // An entry with no time and no words kept.
    expect(logbookEvents("logbook", [{ id: "84", at: dayStart(MONDAY), cells: { when: null, day: null, what: null, ends: null, until: null, note: null } }])[0]).toMatchObject({ title: "Logbook entry", detail: null, allDay: true });
  });

  it("is declared by both of the module's halves alike, with Coffee and Meals, the page half bringing nothing else", () => {
    expect(logbook.calendar).toEqual([LOGBOOK, COFFEE, MEAL]);
    expect(viewer).toEqual({ aspects: [], views: [], calendar: [LOGBOOK, COFFEE, MEAL] });
  });
});

describe("the Coffee kind", () => {
  it("comes right after the Logbook, under its own key and words, with a cup for its icon", () => {
    const { kind, label, one, many, icon, order } = COFFEE;
    expect({ kind, label, one, many, icon, order }).toEqual({ kind: "coffee", label: "Coffee", one: "coffee", many: "coffees", icon: COFFEE_ICON, order: 7.5 });
    expect(COFFEE.cards).toMatchObject({ dated: true, spanning: true, year: { measure: "entries" } });
    expect(COFFEE_ICON).not.toEqual(LOGBOOK_ICON);
  });

  it("is a routine moment, one quiet line on the day and in the week as a ritual done is; a logbook entry stays a card", () => {
    // The captain's "yes" to Coffee shown "as one muted line like Rituals and Sleep's Woke and Out of bed", which the
    // calendar draws for every kind drawn as a line (viewer/console/calendar/routineLook.test.ts).
    expect(COFFEE.cards?.line).toBe(true);
    expect(LOGBOOK.cards?.line).toBeUndefined();
  });

  it("makes each coffee a card of its own kind, at its time", () => {
    const [coffee] = COFFEE.cards!.of([{ id: "91", at: at(MONDAY, "13:30"), cells: { when: at(MONDAY, "13:30"), day: MONDAY, what: "Last coffee", ends: null, until: null, note: null } }], {});
    expect(coffee).toMatchObject({ key: "coffee:91", kind: "coffee", title: "Last coffee", detail: null, allDay: false, at: at(MONDAY, "13:30"), row: { kind: "coffee", id: "91" } });
  });
});

describe("the Meal kind", () => {
  it("comes right after Coffee, before the media's Films, under its own key and words, with a plate, fork and knife for its icon", () => {
    const { kind, label, one, many, icon, order } = MEAL;
    expect({ kind, label, one, many, icon, order }).toEqual({ kind: "meal", label: "Meals", one: "meal", many: "meals", icon: MEAL_ICON, order: 7.75 });
    expect(order).toBeGreaterThan(COFFEE.order!);
    expect(order).toBeLessThan(8);
    expect(MEAL.cards).toMatchObject({ dated: true, spanning: true, year: { measure: "entries" } });
    expect(new Set([LOGBOOK_ICON, COFFEE_ICON, MEAL_ICON]).size).toBe(3);
    expect(MEAL.listedAs).toBe("meal he had");
  });

  it("is a card as a logbook entry is, not a routine line: a meal carries photos and his notes", () => {
    expect(MEAL.cards?.line).toBeUndefined();
    const [dinner] = MEAL.cards!.of([{ id: "92", at: at(MONDAY, "19:00"), cells: { when: at(MONDAY, "19:00"), day: MONDAY, what: "Dinner", ends: at(MONDAY, "20:00"), until: null, note: "Yes" } }], {});
    expect(dinner).toMatchObject({ key: "meal:92", kind: "meal", title: "Dinner", detail: "1 h", allDay: false, at: at(MONDAY, "19:00"), row: { kind: "meal", id: "92" } });
  });
});
