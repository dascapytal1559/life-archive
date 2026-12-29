// The calendar's arithmetic (calendar.ts), its days (dates.ts) and its address (state.ts), on made-up modules' kinds
// (testing.ts: a made-up street's waves, knocks and picnics, a made-up post, and a made-up home's chores and trips),
// the core declaring none. The real kinds, their cards and their words, are their modules' own tests' (modules/).

import { describe, expect, it } from "vitest";
import { dayStart, MIDNIGHT, wallClock } from "../../../src/time.ts";
import type { Row } from "../../wire.ts";
import { allDayDates, cardDay, cardsForDays, cardsOfKinds, CALENDAR_PATH, countedOn, foldParts, countOn, drawnOnAnyDay, dayCounts, daysOf, glancesOf, glanceText, initials, kindFilters, kindsServed, lineCount, onAnyDay, onDay, onTheDay, readFrom, shadeOf, type CalendarEvent } from "./calendar.ts";
import { calendarDayOf, calendarDayStart, EVENTS_DAY_BEGINS, monthGrid, monthOf, monthStart, monthText, rangeText, shownDays, spanText, stepMonth, weekdayOf, weekdayText, weekNumber, weekOf, zoneText } from "./dates.ts";
import { calendarAddress as addressOf, openOf as openOfKinds, PHONE_MODES, readCalendarState as readState, type CalendarMode, type CalendarState } from "./state.ts";
import { ALL_KEYS, CHORES, choreRow, HOME_KINDS, KINDS, KNOCKS, knockRow, kindsOf, letterRow, parcelRow, PICNICS, picnicRow, POST, TRIPS, tripRow, waveRow, WAVES } from "./testing.ts";

/** Every kind on: the made-up modules' kinds' keys. */
const ALL_KINDS = ALL_KEYS;

/** The address read, written and its card named, of the made-up kinds. */
const readCalendarState = (search: string, today: string, modes?: readonly CalendarMode[]) => readState(search, today, KINDS, modes);
const calendarAddress = (state: CalendarState, path: string, today: string) => addressOf(state, path, today, KINDS);
const openOf = (open: string) => openOfKinds(open, KINDS);

/** The Knocks chip's menu: every tick on (all knocks), and none (known, answered knocks alone). */
const ALL_KNOCKS: ReadonlySet<string> = new Set(["unknown", "missed"]);
const NO_TICKS: ReadonlySet<string> = new Set();

/** Made-up people, as a rows answer names them. */
const PEOPLE: Record<number, string> = { 1: "Ada Sample", 2: "Bruno Example", 3: "Cleo Demo" };

/** The instant Melbourne's clocks read `time` on `day`. */
const at = (day: string, time: string) => wallClock(day, time);

const MONDAY = "2026-10-26";
const TUESDAY = "2026-10-27";

/** A knock at `time` on `day`, the door open `seconds` (none: missed), by `ids`. */
const knock = (id: string, day: string, time: string, seconds: number | null, ids: number[], others = 0): Row => knockRow(id, at(day, time), seconds, ids, others);

/** A picnic at `time` on `day`, or on its date alone, of `hours`, with `ids`. */
const picnic = (id: string, day: string, time: string | null, hours: number, ids: number[]): Row => (time === null ? picnicRow(id, dayStart(day), false, hours, ids) : picnicRow(id, at(day, time), true, hours, ids));

/** A chore done at `time` on `day`. */
const chore = (id: string, day: string, time: string, what: string): Row => choreRow(id, at(day, time), true, what);

/** The made-up modules' cards of their rows. */
const knocks = (rows: Row[]) => KNOCKS.cards!.of(rows, PEOPLE);
const picnics = (rows: Row[]) => PICNICS.cards!.of(rows, PEOPLE);
const chores = (rows: Row[]) => CHORES.cards!.of(rows, PEOPLE);
const trips = (rows: Row[]) => TRIPS.cards!.of(rows, PEOPLE);

describe("the kinds on the calendar", () => {
  it("are the modules' kinds alone, each in its place by its order: a day's total is never a card", () => {
    expect(ALL_KINDS).toEqual(["waves", "knocks", "picnics", "post", "chores", "trips"]);
    expect(WAVES.cards).toBeUndefined();
    expect(KNOCKS.cards).toBeDefined();
  });

  it("are those the server has a tab for, and a day's total alone always: a module's tab goes with its module", () => {
    const served = (tabs: string[]) => kindsServed(KINDS, tabs).map((kind) => kind.kind);
    expect(served(["events", "knocks", "picnics", "post", "chores", "trips", "people"])).toEqual([...ALL_KINDS]);
    // A table switched off with its module: no chip for it, and none asked for.
    expect(served(["events", "knocks", "picnics", "chores", "people"])).toEqual(["waves", "knocks", "picnics", "chores"]);
    expect(served(["events"])).toEqual(["waves"]);
    expect(kindsServed(HOME_KINDS, ["events"])).toEqual([]);
  });

  it("are drawn at their time on the day and the week for the kinds of card alone: a day's total, and a module's day total whose cards are never drawn, are summaries", () => {
    expect(KINDS.filter(onTheDay).map((kind) => kind.kind)).toEqual(["knocks", "picnics", "chores", "trips"]);
  });

  it("ask a kind's table for what its menu's ticks choose, and nothing more for a kind with no menu", () => {
    expect(kindFilters(KNOCKS, 1, 2, ALL_KNOCKS)).toEqual({ from: 1, to: 2, choices: {}, person: null, search: null });
    expect(kindFilters(POST, 1, 2, ALL_KNOCKS).choices).toEqual({});
    const known = new Set(["missed"]);
    expect(kindFilters(KNOCKS, 1, 2, known).choices).toEqual({ knocker: ["known"] });
    expect(kindFilters(PICNICS, 1, 2, known).choices).toEqual({});
    expect(kindFilters(KNOCKS, 1, 2, NO_TICKS).choices).toEqual({ knocker: ["known"], answered: ["yes"] });
    expect(kindFilters(PICNICS, 1, 2, NO_TICKS).choices).toEqual({});
    expect(kindFilters(CHORES, 1, 2, ALL_KNOCKS).choices).toEqual({});
  });

  it("place a card over several whole days on each of its dates, read from a month before the first day shown", () => {
    const [late] = knocks([knock("81", MONDAY, "22:30", 9300, [1])]);
    const [day, away] = trips([tripRow("82", TUESDAY, null, "Hill park"), tripRow("83", "2026-10-24", MONDAY, "Weekend away")]);
    // A timed card over midnight is the evening's, by the 06:00 boundary.
    expect(cardDay(late, EVENTS_DAY_BEGINS)).toBe(MONDAY);
    expect(day).toMatchObject({ key: "trips:82", kind: "trips", title: "Hill park", detail: null, allDay: true, at: dayStart(TUESDAY), until: dayStart(TUESDAY), row: { kind: "trips", id: "82" } });
    expect(allDayDates(day)).toEqual([TUESDAY, TUESDAY]);
    // Over several days: its days in its words, and on each of its dates (its last one too), not the day after.
    expect(away).toMatchObject({ title: "Weekend away", detail: "24 – 26 Oct", allDay: true, until: dayStart(TUESDAY) });
    expect(allDayDates(away)).toEqual(["2026-10-24", MONDAY]);
    expect(onAnyDay(away, [MONDAY, TUESDAY], EVENTS_DAY_BEGINS)).toBe(true);
    expect(onAnyDay(away, [TUESDAY], EVENTS_DAY_BEGINS)).toBe(false);
    expect(onAnyDay(late, [TUESDAY], EVENTS_DAY_BEGINS)).toBe(false);
    // Read from a month before the first day shown, so one begun before it is still on the days it runs over.
    expect(readFrom(TRIPS, MONDAY, calendarDayStart(MONDAY))).toBe(dayStart("2026-09-25"));
    // At a glance too: on each of its dates shown, though it began before the first.
    expect(glancesOf([away], ["2026-10-25", MONDAY, TUESDAY], EVENTS_DAY_BEGINS, {}, KINDS).map((g) => g.counts.trips)).toEqual([1, 1, 0]);
    // A kind whose cards may have no time from the first date's midnight; one whose cards all have a time from its day's start.
    expect(readFrom(PICNICS, MONDAY, calendarDayStart(MONDAY))).toBe(dayStart(MONDAY));
    expect(readFrom(KNOCKS, MONDAY, calendarDayStart(MONDAY))).toBe(calendarDayStart(MONDAY));
    // One whose cards run overnight from the date before's midnight, so one begun the evening before is drawn on the first.
    expect(readFrom({ ...KNOCKS, cards: { ...KNOCKS.cards!, overnight: true } }, MONDAY, calendarDayStart(MONDAY))).toBe(dayStart("2026-10-25"));
  });

  it("put a moment of the small hours on the day before, by the 06:00 boundary, and one with no time on its own date", () => {
    const [late, untimed] = chores([chore("74", "2026-11-02", "01:00", "Sweep"), choreRow("75", dayStart("2026-11-02"), false, "Dishes")]);
    expect(cardDay(late, EVENTS_DAY_BEGINS)).toBe("2026-11-01");
    expect(onDay([late], "2026-11-01", EVENTS_DAY_BEGINS).map((c) => c.key)).toEqual(["chores:74"]);
    expect(onDay([late], "2026-11-02", EVENTS_DAY_BEGINS)).toEqual([]);
    expect(untimed).toMatchObject({ allDay: true, at: dayStart("2026-11-02"), until: dayStart("2026-11-02") });
    expect(cardDay(untimed, EVENTS_DAY_BEGINS)).toBe("2026-11-02");
  });
});

describe("the days a card touches", () => {
  it("runs from the day it begins to the day it ends, one ending at midnight ending the day before", () => {
    const [late] = knocks([knock("1", MONDAY, "23:00", 7200, [1])]);
    const [toMidnight] = knocks([knock("2", MONDAY, "22:00", 7200, [1])]);
    expect(daysOf(late, MIDNIGHT)).toEqual([MONDAY, TUESDAY]);
    expect(daysOf(toMidnight, MIDNIGHT)).toEqual([MONDAY, MONDAY]);
  });
});

describe("the calendar's address", () => {
  const today = "2026-10-26";

  it("is the day picked, the kinds on and the card open, each left out at its default", () => {
    expect(readCalendarState("", today)).toEqual({ mode: "week", day: today, kinds: [...ALL_KINDS], ticked: {}, showHidden: false, open: null });
    const state = readCalendarState("?day=2026-10-20&show=chores&show=knocks&open=knocks:record:12", today);
    expect(state).toEqual({ mode: "week", day: "2026-10-20", kinds: ["knocks", "chores"], ticked: {}, showHidden: false, open: "knocks:record:12" });
    expect(calendarAddress(state, CALENDAR_PATH, today)).toBe("/life-archive/events?day=2026-10-20&show=knocks&show=chores&open=knocks%3Arecord%3A12");
    expect(readCalendarState(calendarAddress(state, CALENDAR_PATH, today).slice(CALENDAR_PATH.length), today)).toEqual(state);
    expect(calendarAddress(readCalendarState("", today), CALENDAR_PATH, today)).toBe(CALENDAR_PATH);
    // Known, answered knocks alone by default; knocks=unknown and knocks=missed show the others, and only those are written.
    expect(readCalendarState("", today).ticked).toEqual({});
    const unknown = readCalendarState("?view=day&knocks=unknown", today);
    expect(unknown.ticked).toEqual({ knocks: ["unknown"] });
    expect(calendarAddress(unknown, CALENDAR_PATH, today)).toBe("/life-archive/events?view=day&knocks=unknown");
    expect(readCalendarState("?knocks=all", today).ticked).toEqual({});
    const missed = readCalendarState("?knocks=missed", today);
    expect(missed.ticked).toEqual({ knocks: ["missed"] });
    expect(calendarAddress(missed, CALENDAR_PATH, today)).toBe("/life-archive/events?knocks=missed");
    const both = readCalendarState("?knocks=missed&knocks=unknown", today);
    expect(both.ticked).toEqual({ knocks: ["unknown", "missed"] });
    expect(calendarAddress(both, CALENDAR_PATH, today)).toBe("/life-archive/events?knocks=unknown&knocks=missed");
  });

  it("leaves the hidden people out unless hidden=show, and writes only that", () => {
    expect(readCalendarState("?view=day", today).showHidden).toBe(false);
    expect(readCalendarState("?hidden=yes", today).showHidden).toBe(false);
    const shown = readCalendarState("?view=day&hidden=show", today);
    expect(shown.showHidden).toBe(true);
    expect(calendarAddress(shown, CALENDAR_PATH, today)).toBe("/life-archive/events?view=day&hidden=show");
    expect(calendarAddress({ ...shown, showHidden: false }, CALENDAR_PATH, today)).toBe("/life-archive/events?view=day");
  });

  it("leaves an old address's person (person=, when a face narrowed the calendar) unread and unwritten", () => {
    const old = readCalendarState("?view=day&day=2026-10-20&person=3", today);
    expect(old).toEqual(readCalendarState("?view=day&day=2026-10-20", today));
    expect(calendarAddress(old, CALENDAR_PATH, today)).toBe(`${CALENDAR_PATH}?view=day&day=2026-10-20`);
  });

  it("ignores the week's old layout (layout=grid): the week is its list alone", () => {
    const old = readCalendarState("?layout=grid&day=2026-10-20", today);
    expect(old).toEqual(readCalendarState("?day=2026-10-20", today));
    expect(calendarAddress(old, CALENDAR_PATH, today)).toBe(`${CALENDAR_PATH}?day=2026-10-20`);
  });

  it("says the month when it is shown, the week being the default, so a reload opens the same month", () => {
    const month = readCalendarState("?view=month&day=2026-09-01&show=picnics", today);
    expect(month).toEqual({ mode: "month", day: "2026-09-01", kinds: ["picnics"], ticked: {}, showHidden: false, open: null });
    expect(calendarAddress(month, CALENDAR_PATH, today)).toBe("/life-archive/events?view=month&day=2026-09-01&show=picnics");
    expect(calendarAddress({ ...month, day: today, kinds: [...ALL_KINDS] }, CALENDAR_PATH, today)).toBe("/life-archive/events?view=month");
    expect(readCalendarState("?view=week", today).mode).toBe("week");
    expect(readCalendarState("?view=decade", today).mode).toBe("week");
    expect(calendarAddress(readCalendarState("?view=week", today), CALENDAR_PATH, today)).toBe(CALENDAR_PATH);
  });

  it("says the year when it is shown, with the day picked, so a reload opens the same year", () => {
    const year = readCalendarState("?view=year&day=2025-01-01", today);
    expect(year).toEqual({ mode: "year", day: "2025-01-01", kinds: [...ALL_KINDS], ticked: {}, showHidden: false, open: null });
    expect(calendarAddress(year, CALENDAR_PATH, today)).toBe("/life-archive/events?view=year&day=2025-01-01");
    expect(calendarAddress({ ...year, day: today }, CALENDAR_PATH, today)).toBe("/life-archive/events?view=year");
  });

  it("says the day when it is shown; a phone, which has no day, opens its week with the day it names picked", () => {
    const day = readCalendarState("?view=day&day=2026-10-21", today);
    expect(day).toEqual({ mode: "day", day: "2026-10-21", kinds: [...ALL_KINDS], ticked: {}, showHidden: false, open: null });
    expect(calendarAddress(day, CALENDAR_PATH, today)).toBe("/life-archive/events?view=day&day=2026-10-21");
    // A phone's: no view is the week, as on a desk, and a desk's link to the day opens its week with that day picked.
    expect(readCalendarState("?day=2026-10-21", today, PHONE_MODES).mode).toBe("week");
    const onPhone = readCalendarState("?view=day&day=2026-10-21", today, PHONE_MODES);
    expect(onPhone).toEqual({ ...day, mode: "week" });
    expect(calendarAddress(onPhone, CALENDAR_PATH, today)).toBe("/life-archive/events?day=2026-10-21");
    expect(readCalendarState("?view=month&day=2026-10-21", today, PHONE_MODES).mode).toBe("month");
    expect(readCalendarState("?view=year", today, PHONE_MODES).mode).toBe("year");
  });

  it("leaves what it cannot read at the default: a day that is none, a kind the calendar has not", () => {
    expect(readCalendarState("?day=2026-13-40&show=people", today)).toEqual({ mode: "week", day: today, kinds: [...ALL_KINDS], ticked: {}, showHidden: false, open: null });
    expect(readCalendarState("?day=soon&show=knocks&show=people", today).kinds).toEqual(["knocks"]);
  });

  it("names the card open by its tab and its row's id there, a card's kinds alone", () => {
    expect(openOf("knocks:record:12")).toEqual({ kind: "knocks", id: "record:12" });
    expect(openOf("trips:40")).toEqual({ kind: "trips", id: "40" });
    // A kind whose cards are never drawn opens all the same: its drawer reads its own row.
    expect(openOfKinds("post:41", KINDS)).toEqual({ kind: "post", id: "41" });
    expect(openOf("waves:40")).toBeNull();
    expect(openOf("people:3")).toBeNull();
    expect(openOf("knocks:")).toBeNull();
    expect(openOf("nothing")).toBeNull();
  });
});

describe("the week's days and words", () => {
  it("run Monday to Sunday around the day picked", () => {
    expect(weekdayOf("2026-10-26")).toBe(0);
    expect(weekdayOf("2026-11-01")).toBe(6);
    expect(weekOf("2026-10-28")).toEqual(["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"]);
    expect(shownDays("2026-11-01")).toEqual(weekOf("2026-10-26"));
    expect(weekdayText("2026-10-26")).toBe("Mon");
    expect(weekdayText("2026-10-26", true)).toBe("Monday");
  });

  it("are numbered as ISO 8601 numbers them, for the month's week selectors: week 1 the one with the year's first Thursday", () => {
    expect(weekNumber("2026-10-29")).toBe(44);
    expect(weekNumber("2026-10-26")).toBe(44);
    expect(weekNumber("2026-01-01")).toBe(1);
    // 1 January 2027 is a Friday: its week is 2026's 53rd.
    expect(weekNumber("2027-01-01")).toBe(53);
    expect(weekNumber("2027-01-04")).toBe(1);
    // 29 December 2025 is a Monday whose Thursday is 1 January 2026.
    expect(weekNumber("2025-12-29")).toBe(1);
  });

  it("name the month and the span, across a month or a year", () => {
    expect(monthText(weekOf("2026-10-19"))).toBe("October 2026");
    expect(monthText(weekOf("2026-10-26"))).toBe("Oct – Nov 2026");
    expect(monthText(weekOf("2026-12-28"))).toBe("Dec 2026 – Jan 2027");
    expect(spanText(weekOf("2026-10-19"))).toBe("19 – 25 Oct");
    expect(spanText(weekOf("2026-10-26"))).toBe("26 Oct – 1 Nov");
  });

  it("write a time range once its half of the day is shared, and a point in time alone", () => {
    expect(rangeText(at(MONDAY, "14:50"), at(MONDAY, "15:10"))).toBe("2:50 – 3:10 pm");
    expect(rangeText(at(MONDAY, "11:50"), at(MONDAY, "12:10"))).toBe("11:50 am – 12:10 pm");
    expect(rangeText(at(MONDAY, "14:50"), at(MONDAY, "14:50"))).toBe("2:50 pm");
  });

  it("give Melbourne's zone and a face's letters", () => {
    expect(zoneText(at("2026-01-10", "12:00"))).toBe("AEDT");
    expect(zoneText(at("2026-07-10", "12:00"))).toBe("AEST");
    expect(initials("Ada Sample")).toBe("AS");
    expect(initials("Cleo")).toBe("C");
    expect(initials("周伟")).toBe("周");
    expect(initials("  ")).toBe("?");
  });
});

describe("the month", () => {
  it("is its days, the 1st to the last, in a grid of whole weeks, Monday first, four to six rows", () => {
    expect(monthStart("2026-10-29")).toBe("2026-10-01");
    expect(monthOf("2026-10-29")).toHaveLength(31);
    expect(monthOf("2028-02-10")).toHaveLength(29);
    expect(monthOf("2027-02-10").at(-1)).toBe("2027-02-28");
    // October 2026 begins on a Thursday and ends on a Saturday: five rows, from Monday 28 September to Sunday 1 November.
    const october = monthGrid("2026-10-29");
    expect(october).toHaveLength(35);
    expect([october[0], october.at(-1)]).toEqual(["2026-09-28", "2026-11-01"]);
    expect(october.slice(0, 7)).toEqual(weekOf("2026-09-28"));
    // February 2027 begins on a Monday and has 28 days: four rows exactly; August 2026, from a Saturday to a Monday: six.
    expect(monthGrid("2027-02-14")).toEqual(Array.from({ length: 28 }, (_, i) => monthOf("2027-02-01")[i]));
    expect(monthGrid("2026-08-01")).toHaveLength(42);
    expect(monthText([monthStart("2026-10-29")])).toBe("October 2026");
  });

  it("steps a month at a time, to its 1st, or to today in today's month, across a year", () => {
    const today = "2026-10-29";
    expect(stepMonth("2026-10-31", 1, today)).toBe("2026-11-01");
    expect(stepMonth("2026-10-29", -1, today)).toBe("2026-09-01");
    expect(stepMonth("2026-09-01", 1, today)).toBe(today);
    expect(stepMonth("2026-12-15", 1, today)).toBe("2027-01-01");
    expect(stepMonth("2026-01-10", -1, today)).toBe("2025-12-01");
    expect(stepMonth("2026-10-29", 12, today)).toBe("2027-10-01");
  });

  it("holds each day at a glance: its cards counted by kind on the day they begin, a kind's cards in order, a day's total and a module's", () => {
    const events: CalendarEvent[] = [
      ...knocks([knock("record:1", MONDAY, "09:00", 600, [1]), knock("record:2", MONDAY, "23:50", 1200, [2])]),
      ...picnics([picnic("8", MONDAY, "19:00", 2, [3]), picnic("7", MONDAY, null, 3, [1, 2])]),
      ...POST.cards!.of([parcelRow("40", at(TUESDAY, "10:00"), "Ada Sample", 1800)], PEOPLE),
      ...chores([chore("c1", "2026-11-02", "07:00", "Sweep")]),
    ];
    const rows = { [MONDAY]: [waveRow(142)], [TUESDAY]: [letterRow(37)], "2026-10-28": [waveRow(3), letterRow(1)] };
    const [monday, tuesday, wednesday] = glancesOf(events, [MONDAY, TUESDAY, "2026-10-28"], MIDNIGHT, rows, KINDS);
    // The knock over midnight is Monday's alone; the picnic with no time comes first, at the day's start; a day not asked for is left out.
    expect(monday).toMatchObject({ day: MONDAY, counts: { knocks: 2, picnics: 2, post: 0, chores: 0, trips: 0 } });
    expect(countOn(monday, WAVES)).toBe(142);
    expect(monday.cards.picnics.map((event) => event.title)).toEqual(["Ada Sample, Bruno Example", "Cleo Demo"]);
    expect(tuesday).toMatchObject({ counts: { knocks: 0, picnics: 0, post: 1, chores: 0 }, cards: { picnics: [] } });
    expect([countOn(tuesday, WAVES), countOn(tuesday, POST)]).toEqual([0, 37]);
    expect([countOn(wednesday, WAVES), countOn(wednesday, POST)]).toEqual([3, 1]);
    expect(countOn(monday, POST)).toBe(0);
    // A kind with a total is said as its total, not its cards.
    expect(glanceText(monday, KINDS)).toBe("142 waves · 2 knocks · 2 picnics");
    expect(glanceText(tuesday, KINDS)).toBe("37 letters");
    expect(glanceText(wednesday, KINDS)).toBe("3 waves · 1 letter");
    expect(glanceText(monday, kindsOf("knocks"))).toBe("2 knocks");
    expect(glanceText(tuesday, kindsOf("knocks", "waves"))).toBe("Nothing");
  });

  it("lines a day's counts up in one row, in the kinds' order, a module's in its place among them, of the kinds on that it has", () => {
    const events = [
      ...knocks([knock("record:1", MONDAY, "09:00", 600, [1])]),
      ...picnics([picnic("8", MONDAY, "19:00", 2, [3]), picnic("7", MONDAY, null, 3, [1, 2])]),
      ...chores([chore("c1", MONDAY, "21:00", "Sweep"), chore("c2", MONDAY, "21:40", "Dishes")]),
      ...trips([tripRow("t1", MONDAY, null, "Hill park")]),
    ];
    const [monday] = glancesOf(events, [MONDAY], MIDNIGHT, { [MONDAY]: [waveRow(1250), letterRow(4)] }, KINDS);
    // Its picnics are a count like the rest; who was at each is in its title (the kind's `who`). The made-up post sits fourth, by its order.
    expect(dayCounts(monday, KINDS).map((n) => [n.kind, n.count, n.text, n.title])).toEqual([
      ["waves", 1250, "1,250 waves", "1,250 waves"],
      ["knocks", 1, "1 knock", "1 knock"],
      ["picnics", 2, "2 picnics", "2 picnics: Ada Sample, Bruno Example · Cleo Demo"],
      ["post", 4, "4 letters", "4 letters"],
      ["chores", 2, "2 chores", "2 chores"],
      ["trips", 1, "1 trip", "1 trip"],
    ]);
    expect(dayCounts(monday, kindsOf("post", "knocks")).map((n) => n.kind)).toEqual(["knocks", "post"]);
    expect(dayCounts(monday, kindsOf("picnics", "waves")).map((n) => n.kind)).toEqual(["waves", "picnics"]);
    expect([0, 193, 999, 1000, 1250, 12_400].map(lineCount)).toEqual(["0", "193", "999", "1K", "1.3K", "12.4K"]);
    expect(dayCounts(glancesOf([], [MONDAY], MIDNIGHT, {}, KINDS)[0], KINDS)).toEqual([]);
  });

  it("gives a day's count of a kind the look its cards of the day all share, and none when they differ or have none", () => {
    const two = picnics([picnic("8", MONDAY, "19:00", 2, [3]), picnic("7", MONDAY, "12:00", 3, [1, 2])]);
    const lookOf = (looks: Array<string | undefined>) => {
      const events = two.map((event, i) => (looks[i] === undefined ? event : { ...event, cardLook: looks[i] }));
      return dayCounts(glancesOf(events, [MONDAY], MIDNIGHT, {}, KINDS)[0]!, kindsOf("picnics"))[0]!.look;
    };
    expect(lookOf(["unproven", "unproven"])).toBe(" is-unproven");
    expect(lookOf(["unproven", "missed"])).toBe("");
    expect(lookOf(["unproven", undefined])).toBe("");
    expect(lookOf([undefined, undefined])).toBe("");
  });

  it("tints a day by its total, a quarter of the month's busiest a step, any at all showing", () => {
    expect(shadeOf(0, 500)).toBe(0);
    expect(shadeOf(12, 0)).toBe(0);
    expect(shadeOf(1, 500)).toBe(1);
    expect(shadeOf(125, 500)).toBe(1);
    expect(shadeOf(126, 500)).toBe(2);
    expect(shadeOf(375, 500)).toBe(3);
    expect(shadeOf(500, 500)).toBe(4);
    expect(shadeOf(900, 500)).toBe(4);
  });
});

describe("the Events calendar's days begin at 06:00", () => {
  const card = (key: string, at: number, kind: CalendarEvent["kind"] = "knocks", allDay = false): CalendarEvent =>
    ({ key, kind, at, until: at, length: 0, allDay, title: key, detail: null, people: [], others: 0, row: { kind, id: key } });

  it("is one setting, 06:00", () => {
    expect(EVENTS_DAY_BEGINS).toBe("06:00");
    expect(calendarDayStart("2026-11-03")).toBe(wallClock("2026-11-03", "06:00"));
  });

  it("keeps Today on yesterday's date before 6 am", () => {
    expect(calendarDayOf(wallClock("2026-11-04", "02:30"))).toBe("2026-11-03");
    expect(calendarDayOf(wallClock("2026-11-04", "05:59"))).toBe("2026-11-03");
    expect(calendarDayOf(wallClock("2026-11-04", "06:00"))).toBe("2026-11-04");
  });

  it("counts a card on the day it began by them, one with no time on its own date", () => {
    expect(cardDay(card("late", wallClock("2026-11-04", "05:59")), EVENTS_DAY_BEGINS)).toBe("2026-11-03");
    expect(cardDay(card("picnic", dayStart("2026-11-04"), "picnics", true), EVENTS_DAY_BEGINS)).toBe("2026-11-04");
    const cards = [card("late", wallClock("2026-11-04", "05:59")), card("early", wallClock("2026-11-04", "06:00")), card("picnic", dayStart("2026-11-04"), "picnics", true)];
    const [tuesday, wednesday] = glancesOf(cards, ["2026-11-03", "2026-11-04"], EVENTS_DAY_BEGINS, {}, KINDS);
    expect([tuesday.counts.knocks, wednesday.counts.knocks, wednesday.counts.picnics]).toEqual([1, 1, 1]);
    // An event drawn as two cards of its one row counts once, both cards kept for who was at it.
    const twice = [{ ...card("first", wallClock("2026-11-04", "09:00")), row: { kind: "knocks", id: "7" } }, { ...card("second", wallClock("2026-11-04", "10:00")), row: { kind: "knocks", id: "7" } }];
    const [both] = glancesOf(twice, ["2026-11-04"], EVENTS_DAY_BEGINS, {}, KINDS);
    expect([both.counts.knocks, both.cards.knocks.length]).toEqual([1, 2]);
    // An event whose cards begin on two days (a night's in bed on the evening, its out of bed the next morning) is
    // counted on the first alone, by the month and by a chip, its cards each still on its own day.
    const split = [{ ...card("bed", wallClock("2026-11-03", "23:00")), row: { kind: "knocks", id: "8" } }, { ...card("up", wallClock("2026-11-04", "07:00")), row: { kind: "knocks", id: "8" } }];
    const [evening, morning] = glancesOf(split, ["2026-11-03", "2026-11-04"], EVENTS_DAY_BEGINS, {}, KINDS);
    expect([evening.counts.knocks, morning.counts.knocks, morning.cards.knocks.length]).toEqual([1, 0, 1]);
    expect(countedOn(split, ["2026-11-04"], EVENTS_DAY_BEGINS)).toEqual([]);
    expect(countedOn(split, ["2026-11-03"], EVENTS_DAY_BEGINS)).toEqual(split);
    // A read of the morning keeps the evening's card of it too, so its count knows where it began.
    expect(cardsForDays(split, ["2026-11-04"], EVENTS_DAY_BEGINS)).toEqual(split);
    expect(cardsForDays(split, ["2026-11-05"], EVENTS_DAY_BEGINS)).toEqual([]);
    expect(onDay(cards, "2026-11-03", EVENTS_DAY_BEGINS).map((c) => c.key)).toEqual(["late"]);
    // A night begun the evening before the first day read is drawn at the top of its morning, but counted on its evening.
    const night = { ...card("night", wallClock("2026-11-03", "23:30")), until: wallClock("2026-11-04", "07:00") };
    expect([drawnOnAnyDay(night, ["2026-11-04"], EVENTS_DAY_BEGINS), onAnyDay(night, ["2026-11-04"], EVENTS_DAY_BEGINS)]).toEqual([true, false]);
    expect(drawnOnAnyDay({ ...night, until: wallClock("2026-11-04", "05:30") }, ["2026-11-04"], EVENTS_DAY_BEGINS)).toBe(false);
    expect(drawnOnAnyDay(card("picnic", dayStart("2026-11-04"), "picnics", true), ["2026-11-04"], EVENTS_DAY_BEGINS)).toBe(true);
  });
});

describe("a card that is part of another", () => {
  /** A made-up card of `kind`, its row `id`, at `time` on Monday, part of the row `partOf` when given. */
  const card = (kind: string, id: string, time: string, partOf?: string, eventPart?: string): CalendarEvent => ({
    key: `${kind}:${id}${eventPart ? `:${eventPart}` : ""}`, kind, at: at(MONDAY, time), until: at(MONDAY, time) + 3_600_000, length: 3600, allDay: false, title: `${kind} ${id}`,
    detail: null, people: [], others: 0, row: { kind, id }, ...(partOf === undefined ? {} : { foldedInto: partOf }), ...(eventPart === undefined ? {} : { eventPart }),
  });

  it("is drawn inside the card of the row it names, in the order they began, the other's time standing, and not on its own", () => {
    const evening = card("picnics", "58", "18:21");
    const carols = card("waves", "7", "17:00", "58");
    const encore = card("waves", "8", "20:00", "58");
    const folded = foldParts([carols, evening, encore, card("knocks", "9", "12:00")]);
    expect(folded.map((one) => one.key)).toEqual(["picnics:58", "knocks:9"]);
    expect(folded[0]).toMatchObject({ at: at(MONDAY, "18:21"), foldedIn: [carols, encore] });
  });

  it("stays its own while the row it names is not drawn, or is itself a part, or is only another event of a row", () => {
    const alone = card("waves", "7", "17:00", "58");
    expect(foldParts([alone, card("knocks", "9", "12:00")]).map((one) => one.key)).toEqual(["waves:7", "knocks:9"]);
    const chained = [card("waves", "7", "17:00", "8"), card("waves", "8", "18:00", "58")];
    expect(foldParts(chained).map((one) => one.key)).toEqual(["waves:7", "waves:8"]);
    expect(foldParts([card("waves", "7", "17:00", "58"), card("picnics", "58", "18:00", undefined, "start")]).map((one) => one.key)).toEqual(["waves:7", "picnics:58:start"]);
  });

  it("is folded only among the kinds on: on its own while its event's kind is off, and not inside it while its own kind is off", () => {
    const evening = card("picnics", "58", "18:21");
    const carols = card("waves", "7", "17:00", "58");
    const day = [carols, evening, card("knocks", "9", "12:00")];
    const both = cardsOfKinds(day, [{ kind: "waves" }, { kind: "picnics" }]);
    expect(both.map((one) => [one.key, one.foldedIn?.map((part) => part.key)])).toEqual([["picnics:58", ["waves:7"]]]);
    expect(cardsOfKinds(day, [{ kind: "waves" }]).map((one) => one.key)).toEqual(["waves:7"]);
    const hostAlone = cardsOfKinds(day, [{ kind: "picnics" }, { kind: "knocks" }]);
    expect(hostAlone.map((one) => [one.key, one.foldedIn])).toEqual([["picnics:58", undefined], ["knocks:9", undefined]]);
  });

  // The captain, 22 December 2026, of short calls: "we still want to be able to see it. We just don't want to see it in the timeline."
  it("stands on its own while its event is kept off the timeline, which the month still counts", () => {
    const evening = { ...card("picnics", "58", "18:21"), offTimeline: true };
    const day = [card("waves", "7", "17:00", "58"), evening];
    expect(cardsOfKinds(day, [{ kind: "waves" }, { kind: "picnics" }]).map((one) => one.key)).toEqual(["waves:7"]);
    expect(glancesOf([evening], [MONDAY], EVENTS_DAY_BEGINS, {}, [PICNICS])[0].counts).toEqual({ picnics: 1 });
  });
});
