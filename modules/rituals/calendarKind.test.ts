// The Rituals kind's shared half (calendarKind.ts), as the core's calendar tests held it while it was the core's: its
// place, key and words, and its table's icon; each habit done a moment at its time in its own words, a wall sit with
// how long it was held, one with no time on its day; a ritual said in one line with its time; the line under its chip
// (from the first timed to the last on a day, on how many days over several); what it says to the agents' door's
// calendar_day, from rituals' day summary (wire.ts's RitualsDaySummary); and the same declaration in both of the
// module's halves (module.ts, viewer.tsx). How the calendar places, counts and draws them is the core's tests'
// (viewer/console/calendar/), on made-up kinds standing where this stands.

import { describe, expect, it } from "vitest";
import { cardDay, type CalendarEvent, type DayRow, type Row } from "life-archive/sdk/calendar.ts";
import { EVENTS_DAY_BEGINS } from "life-archive/sdk/testing.ts";
import { dayStart, wallClock } from "life-archive/sdk/wire.ts";
import { habitEvents, ritualDayOf, RITUALS, ritualsNote, ritualText } from "./calendarKind.ts";
import { RITUALS_ICON } from "./icons.ts";
import rituals from "./module.ts";
import viewer from "./viewer.tsx";
import type { RitualsDaySummary } from "./wire.ts";

const MONDAY = "2026-10-26";
const DAY = "2026-10-27";
const at = (time: string, day = DAY) => wallClock(day, time);

/** A habit done's row, as the Rituals table answers one: its time, the doing in words, how long a wall sit was held. */
function habit(id: string, day: string, time: string, doing: string, held: string | null = null): Row {
  const when = wallClock(day, time);
  return { id, at: when, cells: { when, habit: doing, held, basis: "As you said", day } };
}

/** A ritual as the kind's cards make one: titled `title`, at `from` (or on its day with no time), its hold its words. */
function moment(title: string, from: number, allDay = false, detail: string | null = null): CalendarEvent {
  return { key: `habits:${title}`, kind: "habits", at: from, until: from, length: 0, allDay, title, detail, people: [], others: 0, row: { kind: "habits", id: title } };
}

/** Rituals' day summary as the calendar holds it: which habits were done, not done and not yet, in rituals' order, and a wall sit's hold. */
const summary = (done: string[], notDone: string[] = [], notYet: string[] = [], held: Record<string, string> = {}): RitualsDaySummary => ({ done, notDone, notYet, held });

/** Rituals' day row, as the module pushes it (server/calendar.ts's dayRows). */
const ritualDay = (day: RitualsDaySummary): DayRow => ({ module: "rituals", kind: "ritual_day", people: [], summary: day });

describe("the Rituals kind", () => {
  it("is sixth among the kinds, under the key the address and the table have always had, in its words: a line each at its time, on the day and in the week alike", () => {
    const { kind, label, one, many, icon, order } = RITUALS;
    expect({ kind, label, one, many, icon, order }).toEqual({ kind: "habits", label: "Rituals", one: "ritual", many: "rituals", icon: RITUALS_ICON, order: 6 });
    expect(RITUALS.cards).toMatchObject({ dated: true, line: true, year: { measure: "rituals" } });
    // Drawn as moments (the default), so in the week's lanes as on the day, with no row of its own over the week.
    expect(RITUALS.cards!.shown).toBeUndefined();
    // No menu: its table is asked for every habit done.
    expect([RITUALS.cards!.choices, RITUALS.options, RITUALS.total]).toEqual([undefined, undefined, undefined]);
    // Its words at the agents' door: what calendar_day says of a day, a habit done as the day's rows list it, what it adds.
    expect({ says: RITUALS.says, listedAs: RITUALS.listedAs, adds: RITUALS.adds }).toEqual({
      says: "how the day's rituals went (done, not done, not reported yet)",
      listedAs: "habit done",
      adds: "rituals",
    });
  });

  it("makes each habit done a moment at its time, in its own words, a wall sit with how long it was held, one with no time on its day", () => {
    const [water, wallSit, untimed] = habitEvents([
      habit("71", MONDAY, "21:00", "Water"),
      habit("72", MONDAY, "21:40", "Wall sit", "1:06"),
      { id: "73", at: dayStart(MONDAY), cells: { when: null, habit: "Fruit", held: null } },
    ]);
    expect(water).toMatchObject({ key: "habits:71", kind: "habits", title: "Water", detail: null, people: [], allDay: false, row: { kind: "habits", id: "71" } });
    expect(water!.until).toBe(water!.at);
    // A wall sit is a moment too: how long it was held is its third line, in minutes:seconds, not a range.
    expect(wallSit).toMatchObject({ title: "Wall sit", detail: "1:06", length: 0 });
    expect(wallSit!.until).toBe(wallSit!.at);
    // A doing with no time is on its day, with no time.
    expect(untimed).toMatchObject({ title: "Fruit", allDay: true, at: dayStart(MONDAY), until: dayStart(MONDAY) });
    expect(habitEvents([{ id: "74", at: dayStart(MONDAY), cells: { when: null, habit: null, held: null } }])[0]!.title).toBe("Ritual");
  });

  it("puts a ritual of the small hours on the day before, by the 06:00 boundary", () => {
    const [late] = habitEvents([habit("74", "2026-11-02", "01:00", "Water")]);
    expect(cardDay(late!, EVENTS_DAY_BEGINS)).toBe("2026-11-01");
  });

  it("says a ritual by its label, a wall sit's hold and its time when one is known", () => {
    expect(ritualText(moment("Wall sit", at("21:40", "2026-10-28"), false, "1:15"))).toBe("Wall sit 1:15 · 9:40 pm");
    expect(ritualText(moment("Diary", dayStart(DAY), true))).toBe("Diary");
  });

  it("says a day's rituals from the first timed to the last, those with no time not among them", () => {
    const untimed = moment("Diary", dayStart(DAY), true);
    expect(ritualsNote([untimed, moment("Fruit", at("20:32")), moment("Wall sit", at("22:54"))], null)).toBe("8:32 – 10:54 pm");
    expect(ritualsNote([moment("Water", at("21:00")), moment("Wall sit", at("21:40")), moment("Diary", at("01:00", "2026-10-28"))], null)).toBe("9:00 pm – 1:00 am");
    expect(ritualsNote([untimed], null)).toBe("No time kept");
    expect(ritualsNote([], null)).toBe("No rituals");
    expect(RITUALS.cards!.note).toBe(ritualsNote);
  });

  it("says a week's or a month's rituals on how many days, each counted on its own day from where the days begin", () => {
    // 01:00 on the 28th is still the 27th's (its days begin at 06:00); 07:00 on the 29th is the 29th's.
    const habits = [moment("Water", at("21:00")), moment("Diary", at("01:00", "2026-10-28")), moment("Wall sit", at("07:00", "2026-10-29"))];
    expect(ritualsNote(habits, "06:00")).toBe("On 2 days");
    expect(ritualsNote(habits, "00:00")).toBe("On 3 days");
    expect(ritualsNote([moment("Water", at("21:00"))], "06:00")).toBe("On 1 day");
  });

  it("is declared by both of the module's halves alike, with no row over the week and no panel beside the day, its table taking the kind's icon", () => {
    expect(rituals.calendar).toEqual([RITUALS]);
    expect(viewer.calendar).toEqual([RITUALS]);
    expect(viewer.tableIcons).toBeUndefined();
  });
});

describe("a day's rituals as the agents' door says them", () => {
  it("reads rituals' day of a day's rows, its own kind of row alone, and says it to the agents' door's calendar_day under rituals", () => {
    const day = summary(["fruit", "yoga"], ["wall_sit"]);
    const other: DayRow = { module: "made-up-sea", kind: "tide_day", people: [], summary: { high: 2 } };
    expect(ritualDayOf([other, ritualDay(day)])).toEqual(day);
    expect(ritualDayOf([other])).toBeNull();
    expect(RITUALS.say!([other, ritualDay(day)], {})).toEqual({ rituals: day });
    expect(RITUALS.say!([], {})).toEqual({ rituals: null });
  });
});
