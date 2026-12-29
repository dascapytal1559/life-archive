// The Sleep kind's shared half (calendarKind.ts): its place, key and words; a night as three events of the night's one
// row, In bed, its sleep from asleep to woke (drawn on the evening it began and, by the calendar's 06:00 rule, the next
// morning, there saying "Wake after 8.4hrs") and Out of bed; a gap he was up in the night as an Out of bed and a Back in
// bed; a night that ends before 06:00, a nap and a night missing
// times; its chip's line; and the same declaration in both of the module's halves. How the calendar places, links, counts and draws cards is the core's tests' (viewer/console/calendar/),
// on made-up kinds.

import { describe, expect, it } from "vitest";
import { cardDay, type CalendarEvent, type Row } from "life-archive/sdk/calendar.ts";
import { EVENTS_DAY_BEGINS } from "life-archive/sdk/testing.ts";
import { addDays, wallClock } from "life-archive/sdk/wire.ts";
import { awakeText, BACK_TITLE, BED_ICON, hoursText, SLEEP_CALENDAR, SLEEP_ICON, sleepEvents, sleepNote, sleepSpan, wakeText } from "./calendarKind.ts";
import sleep from "./module.ts";
import viewer from "./viewer.tsx";

const MONDAY = "2026-10-26";
const TUESDAY = addDays(MONDAY, 1);

/** A night's times, each "HH:MM" on its day, or null. */
type Times = Partial<Record<"bed" | "asleep" | "woke" | "up", [day: string, clock: string] | null>>;

/** A night's row, as the Sleep table answers one. */
function night(id: string, times: Times, slept: number | null = 8.4 * 3600, awake: string | null = "14hr day"): Row {
  const at = (key: keyof Times) => (times[key] ? wallClock(times[key]![0], times[key]![1]) : null);
  const clock = { bed: at("bed"), asleep: at("asleep"), woke: at("woke"), up: at("up") };
  const when = sleepSpan(clock)?.from ?? null;
  return { id, ...(when === null ? {} : { at: when }), cells: { when, night: "26 Oct 2026", ...clock, slept, awake } };
}

/** Monday night: in bed 11:20 pm, asleep 11:40 pm, woke 7:05 am, out of bed 7:20 am. */
const MONDAY_NIGHT = night("7", { bed: [MONDAY, "23:20"], asleep: [MONDAY, "23:40"], woke: [TUESDAY, "07:05"], up: [TUESDAY, "07:20"] });

/** The sleep of `cards` (the card that is no part of its night). */
const sleepOf = (cards: readonly CalendarEvent[]) => cards.filter((card) => card.eventPart === undefined);

/** A card's day by the calendar's 06:00 rule, and the day its last instant is on: where the week draws it. */
const days = (card: CalendarEvent) => [cardDay(card, EVENTS_DAY_BEGINS), cardDay({ at: Math.max(card.at, card.until - 1), allDay: false }, EVENTS_DAY_BEGINS)];

describe("the Sleep kind", () => {
  it("sits after the Workouts, a night a row, a line a card, read from the day before, with no measure for the year", () => {
    const { kind, label, one, many, icon, order } = SLEEP_CALENDAR;
    expect({ kind, label, one, many, icon, order }).toEqual({ kind: "sleep", label: "Sleep", one: "night", many: "nights", icon: "moon", order: 5.5 });
    expect(SLEEP_CALENDAR.cards).toMatchObject({ line: true, overnight: true });
    expect([SLEEP_CALENDAR.cards!.dated, SLEEP_CALENDAR.cards!.spanning, SLEEP_CALENDAR.cards!.year, SLEEP_CALENDAR.total, SLEEP_CALENDAR.options, SLEEP_CALENDAR.say]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(SLEEP_CALENDAR.adds).toBe("each night's sleep and each nap (in bed, asleep, woke, out of bed)");
  });

  it("makes a night three events of its one row: In bed, its sleep from asleep to woke, and Out of bed", () => {
    const cards = sleepEvents([MONDAY_NIGHT]);
    expect(cards.map((card) => [card.title, card.detail, card.at, card.until, card.endTitle])).toEqual([
      ["In bed", "after 14hr day", wallClock(MONDAY, "23:20"), wallClock(MONDAY, "23:20"), undefined],
      ["Sleep", "8.4hr", wallClock(MONDAY, "23:40"), wallClock(TUESDAY, "07:05"), "Wake after 8.4hrs"],
      ["Out of bed", null, wallClock(TUESDAY, "07:20"), wallClock(TUESDAY, "07:20"), undefined],
    ]);
    expect(cards[1]).toMatchObject({ key: "sleep:7", kind: "sleep", row: { kind: "sleep", id: "7" }, people: [], allDay: false, length: (7 * 60 + 25) * 60 });
    expect(cards.map((card) => card.key)).toEqual(["sleep:7:bed", "sleep:7", "sleep:7:up"]);
    // One row, opening one drawer and counted once; three events (the calendar's eventOf), each marked and lit apart.
    expect(cards.map((card) => [card.row.id, card.eventPart])).toEqual([["7", "bed"], ["7", undefined], ["7", "up"]]);
    expect(SLEEP_CALENDAR.cards!.of([MONDAY_NIGHT], {})).toEqual(cards);
  });

  // How the Sleep page reads a broken night, the recommended option A of the call on it: each half hour or more he was
  // up inside the night drawn as a gap.
  it("draws a gap he was up in the night as an Out of bed and a Back in bed, each an event of its own of the night's row", () => {
    const gap = [wallClock(TUESDAY, "03:10"), wallClock(TUESDAY, "04:25")];
    const broken: Row = { ...MONDAY_NIGHT, cells: { ...MONDAY_NIGHT.cells, gaps: JSON.stringify([gap]) } };
    const cards = sleepEvents([broken]);
    expect(cards.map((card) => [card.key, card.title, card.at, card.eventPart, card.dotIcon === BED_ICON])).toEqual([
      ["sleep:7:bed", "In bed", wallClock(MONDAY, "23:20"), "bed", true],
      ["sleep:7", "Sleep", wallClock(MONDAY, "23:40"), undefined, false],
      ["sleep:7:gap-1-up", "Out of bed", gap[0], "gap-1-up", true],
      ["sleep:7:gap-1-back", BACK_TITLE, gap[1], "gap-1-back", true],
      ["sleep:7:up", "Out of bed", wallClock(TUESDAY, "07:20"), "up", true],
    ]);
    // The chip's line says the night by its sleep alone.
    expect(sleepNote(cards, null)).toBe(sleepNote(sleepEvents([MONDAY_NIGHT]), null));
  });

  it("draws In bed and Out of bed with a bed and the sleep with a Z, in place of the kind's moon", () => {
    expect(sleepEvents([MONDAY_NIGHT]).map((card) => card.dotIcon)).toEqual([BED_ICON, SLEEP_ICON, BED_ICON]);
    expect(BED_ICON).not.toEqual(SLEEP_ICON);
  });

  it("says how long he slept on the morning he woke, in hours with an s", () => {
    expect([wakeText("9.5hr"), wakeText("9hr"), wakeText(null)]).toEqual(["Wake after 9.5hrs", "Wake after 9hrs", "Wake"]);
    const noSleep = sleepEvents([night("15", { bed: [MONDAY, "23:20"], asleep: [MONDAY, "23:40"], woke: [TUESDAY, "07:05"], up: [TUESDAY, "07:20"] }, null)]);
    expect(sleepOf(noSleep)[0].endTitle).toBe("Wake");
  });

  it("draws the sleep on the evening it began and on the next morning until he woke, In bed on the evening and Out of bed on the morning", () => {
    expect(sleepEvents([MONDAY_NIGHT]).map(days)).toEqual([[MONDAY, MONDAY], [MONDAY, TUESDAY], [TUESDAY, TUESDAY]]);
    // A night begun after midnight is still the evening's: at that day's foot.
    const late = sleepEvents([night("8", { bed: [TUESDAY, "00:30"], asleep: [TUESDAY, "00:50"], woke: [TUESDAY, "08:00"], up: [TUESDAY, "08:10"] })]);
    expect(sleepOf(late).map(days)).toEqual([[MONDAY, TUESDAY]]);
  });

  it("draws a night that ended before 06:00 on its one day alone", () => {
    const early = sleepEvents([night("9", { bed: [MONDAY, "21:30"], asleep: [MONDAY, "21:45"], woke: [TUESDAY, "05:30"], up: [TUESDAY, "06:20"] })]);
    expect(sleepOf(early).map(days)).toEqual([[MONDAY, MONDAY]]);
  });

  it("draws a nap (under three hours asleep) as a short sleep on its day, saying Nap", () => {
    const nap = sleepEvents([night("10", { bed: [TUESDAY, "14:00"], asleep: [TUESDAY, "14:10"], woke: [TUESDAY, "15:00"], up: [TUESDAY, "15:05"] }, 50 * 60, awakeText(5 * 3600, true))]);
    expect(nap.map((card) => [card.title, card.detail, card.at, card.until])).toEqual([
      ["In bed", "after 5hr", wallClock(TUESDAY, "14:00"), wallClock(TUESDAY, "14:00")],
      ["Nap", "0.8hr", wallClock(TUESDAY, "14:10"), wallClock(TUESDAY, "15:00")],
      ["Out of bed", null, wallClock(TUESDAY, "15:05"), wallClock(TUESDAY, "15:05")],
    ]);
    expect(nap.map(days)).toEqual([[TUESDAY, TUESDAY], [TUESDAY, TUESDAY], [TUESDAY, TUESDAY]]);
  });

  it("draws a night missing times from those it has: in bed for a missing asleep, out of bed for a missing woke, with no In bed or Out of bed of the same time", () => {
    const noAsleep = sleepEvents([night("11", { bed: [MONDAY, "23:20"], woke: [TUESDAY, "07:05"], up: [TUESDAY, "07:20"] })]);
    expect(noAsleep.map((card) => [card.title, card.at, card.until])).toEqual([["Sleep", wallClock(MONDAY, "23:20"), wallClock(TUESDAY, "07:05")], ["Out of bed", wallClock(TUESDAY, "07:20"), wallClock(TUESDAY, "07:20")]]);
    const noWoke = sleepEvents([night("12", { bed: [MONDAY, "23:20"], asleep: [MONDAY, "23:40"], up: [TUESDAY, "07:20"] })]);
    expect(noWoke.map((card) => [card.title, card.at, card.until])).toEqual([["In bed", wallClock(MONDAY, "23:20"), wallClock(MONDAY, "23:20")], ["Sleep", wallClock(MONDAY, "23:40"), wallClock(TUESDAY, "07:20")]]);
    // One time alone: a moment at it. No sleep kept: a nap of none, plain "Nap". No time at all: no card.
    const one = sleepEvents([night("13", { woke: [TUESDAY, "07:05"] }, null, null)]);
    expect(one.map((card) => [card.title, card.detail, card.at, card.until])).toEqual([["Nap", null, wallClock(TUESDAY, "07:05"), wallClock(TUESDAY, "07:05")]]);
    expect(sleepEvents([night("14", {}, null, null)])).toEqual([]);
  });

  it("says on its chip each night begun on a day, how long and from when to when (its sleep alone), and on how many days over several", () => {
    const tuesday = sleepEvents([night("16", { bed: [TUESDAY, "22:45"], asleep: [TUESDAY, "23:10"], woke: [addDays(TUESDAY, 1), "06:50"], up: [addDays(TUESDAY, 1), "07:00"] }, 7.6 * 3600)]);
    expect(sleepNote(tuesday, null)).toBe("Sleep 7.6hr 11:10 pm – 6:50 am");
    expect(sleepNote([...sleepEvents([MONDAY_NIGHT]), ...tuesday], null)).toBe("Sleep 8.4hr 11:40 pm – 7:05 am · Sleep 7.6hr 11:10 pm – 6:50 am");
    expect(sleepNote([], null)).toBe("No nights");
    expect(sleepNote([...sleepEvents([MONDAY_NIGHT]), ...tuesday], EVENTS_DAY_BEGINS)).toBe("On 2 days");
  });

  it("says hours to a tenth, and none when it rounds to a whole number", () => {
    expect([9 * 3600, 9.5 * 3600, 10 * 3600, 9.04 * 3600, 9.96 * 3600, 9.3 * 3600, 0.5 * 3600].map(hoursText)).toEqual(["9hr", "9.5hr", "10hr", "9hr", "10hr", "9.3hr", "0.5hr"]);
    expect([0, 60, 170].map(hoursText)).toEqual([null, null, null]);
  });

  it("says how long he had been awake before he lay down in hours and the word day, which a nap's waking drops, and nothing with no count", () => {
    expect(awakeText(14 * 3600, false)).toBe("14hr day");
    expect(awakeText(15.5 * 3600, false)).toBe("15.5hr day");
    expect(awakeText(5 * 3600, true)).toBe("5hr");
    expect(awakeText(5.25 * 3600, true)).toBe("5.3hr");
    expect([awakeText(0, false), awakeText(null, true)]).toEqual([null, null]);
  });

  it("is declared by both of the module's halves alike", () => {
    expect(sleep.calendar).toEqual([SLEEP_CALENDAR]);
    expect(viewer.calendar).toEqual([SLEEP_CALENDAR]);
  });
});
