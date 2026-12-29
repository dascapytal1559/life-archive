// Friend map's kinds' shared half (calendarKinds.ts), as the core's calendar tests held it while it was the core's: the
// three kinds in their places, keys and words; whom he messaged a day's total, never a card, its line and what the
// agents' door's calendar_day says of it; a call a card with whom, its app and how it went, its chip's menu choosing
// which calls the Calls table is asked for; a hangout a card, one with no time on its date alone; and who a card is
// with. How the calendar places, counts and draws them is the core's tests' (viewer/console/calendar/), on made-up
// kinds standing where these stand.

import { describe, expect, it } from "vitest";
import type { DayRow, Row } from "life-archive/sdk/calendar.ts";
import { dayStart } from "life-archive/sdk/wire.ts";
import { CALLS, callEvents, callOutcome, callsChoices, hangoutEvents, HANGOUTS, MESSAGES, messagedOf, whoText } from "./calendarKinds.ts";

/** Made-up people, as a rows answer names them. */
const PEOPLE: Record<number, string> = { 1: "Ada Sample", 2: "Bruno Example", 3: "Cleo Demo" };

const MONDAY = "2026-10-26";
/** The instant `time` on `day` in the archive's zone (+11:00 that week). */
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+11:00`);

/** A call's row, as the Calls tab answers one. */
function call(id: string, day: string, time: string, seconds: number | null, ids: number[], others = 0): Row {
  const when = at(day, time);
  return { id, at: when, cells: { when, with: { ids, others }, app: "FaceTime video", way: "They called", answered: seconds === null ? "No" : "Yes", length: seconds, origin: "Chat" } };
}

/** A hangout's row: with a time, or on its day alone (its When cell the date as words, its `at` the day's start). */
function hangout(id: string, day: string, time: string | null, hours: number, ids: number[]): Row {
  const when = time === null ? dayStart(day) : at(day, time);
  return { id, at: when, cells: { when: time === null ? "26 Oct 2026" : when, with: { ids, others: 0 }, hours: hours * 3600, size: ids.length } };
}

/** A day's messages, and someone he messaged, as the module pushes them. */
const messagesRow = (messages: number): DayRow => ({ module: "friend-map", kind: "messages", people: [], summary: { messages } });
const messagedRow = (id: number, messages: number): DayRow => ({ module: "friend-map", kind: "messaged", people: [id], summary: { messages } });

describe("friend map's kinds on the Events calendar", () => {
  it("are Messages, Calls and Hangouts, first to third, under the keys the address and the tables have always had", () => {
    expect([MESSAGES, CALLS, HANGOUTS].map(({ kind, label, one, many, icon, order }) => ({ kind, label, one, many, icon, order }))).toEqual([
      { kind: "messages", label: "Messages", one: "person", many: "people", icon: "message", order: 1 },
      { kind: "calls", label: "Calls", one: "call", many: "calls", icon: "call", order: 2 },
      { kind: "hangouts", label: "Hangouts", one: "hangout", many: "hangouts", icon: "hangout", order: 3 },
    ]);
    // Messages are never cards: a day's total, which tints the month.
    expect(MESSAGES.cards).toBeUndefined();
    expect(MESSAGES.total).toMatchObject({ label: "Messages", one: "message", many: "messages", shades: true });
    expect(CALLS.cards).toMatchObject({ dated: true, year: { measure: "calls" } });
    expect(HANGOUTS.cards).toMatchObject({ dated: true, year: { measure: "hangouts" } });
    // The Calls chip's menu, kept in the address under calls= (calls=unknown, calls=missed).
    expect(CALLS.options).toEqual({ label: "Which calls", ticks: [{ key: "unknown", label: "Unknown calls" }, { key: "missed", label: "Missed calls" }] });
    expect(HANGOUTS.options).toBeUndefined();
    // Their words at the agents' door: calendar_day's description says what Messages says and lists each call and
    // hangout by its `one`; the door's word of the calendar names all three.
    expect([MESSAGES, CALLS, HANGOUTS].map(({ says, listedAs, adds }) => ({ says, listedAs, adds }))).toEqual([
      { says: "how many messages and with whom", listedAs: undefined, adds: "messages (how many, with whom)" },
      { says: undefined, listedAs: undefined, adds: "calls" },
      { says: undefined, listedAs: undefined, adds: "hangouts" },
    ]);
  });

  it("count a day's messages, its line whom he messaged over the days, each once", () => {
    const day = [messagesRow(142), messagedRow(1, 100), messagedRow(2, 42)];
    expect(MESSAGES.total!.of(day)).toBe(142);
    expect(MESSAGES.total!.of([])).toBe(0);
    expect(MESSAGES.total!.note!([day, [messagesRow(3), messagedRow(1, 3)]])).toBe("With 2 people");
    expect(MESSAGES.total!.note!([[messagedRow(3, 1)]])).toBe("With 1 person");
    expect(MESSAGES.total!.note!([[]])).toBe("With nobody");
  });

  it("say whom he messaged the most first, then by id, each with the module that names them", () => {
    expect(messagedOf([messagedRow(3, 3), messagedRow(5, 9), messagedRow(2, 9), messagesRow(12)])).toEqual([
      { id: 2, count: 9, module: "friend-map" },
      { id: 5, count: 9, module: "friend-map" },
      { id: 3, count: 3, module: "friend-map" },
    ]);
  });

  it("say a day to the agents' door's calendar_day as messages and messaged, by name, the most first", () => {
    const rows = [messagesRow(12), messagedRow(3, 3), messagedRow(5, 9)];
    expect(MESSAGES.say!(rows, { "friend-map": { 5: "Ada Sample" } })).toEqual({
      messages: 12,
      messaged: [{ name: "Ada Sample", messages: 9 }, { name: "Person 3", messages: 3 }],
    });
    expect(Object.keys(MESSAGES.say!([], {}))).toEqual(["messages", "messaged"]);
    expect(CALLS.say).toBeUndefined();
    expect(HANGOUTS.say).toBeUndefined();
  });

  it("make a call a card with whom, its app and how it went; one never answered a point in time", () => {
    const [answered, missed] = callEvents([call("record:12", MONDAY, "14:30", 720, [1, 2]), call("call:9", MONDAY, "16:00", null, [3], 2)], PEOPLE);
    expect(answered).toMatchObject({ key: "calls:record:12", kind: "calls", title: "Ada Sample, Bruno Example", detail: "FaceTime video · 12 min", details: ["FaceTime video", "12 min"], people: [1, 2], others: 0, allDay: false, row: { kind: "calls", id: "record:12" } });
    expect(answered.until - answered.at).toBe(720_000);
    expect(missed).toMatchObject({ title: "Cleo Demo +2", detail: "FaceTime video · Missed", people: [3], others: 2 });
    expect(missed.until).toBe(missed.at);
    expect(CALLS.cards!.of([call("record:12", MONDAY, "14:30", 720, [1, 2])], PEOPLE)).toEqual([answered]);
  });

  it("say how a call went: its length, missed when they called, no answer when he did, nothing when nobody knows", () => {
    expect(callOutcome({ answered: "Yes", way: "You called" }, 95)).toBe("2 min");
    expect(callOutcome({ answered: "No", way: "They called" }, 0)).toBe("Missed");
    expect(callOutcome({ answered: "No", way: "You called" }, 0)).toBe("No answer");
    expect(callOutcome({ answered: "No", way: "Logged" }, 0)).toBe("Not answered");
    expect(callOutcome({ answered: "Not known", way: null }, 0)).toBeNull();
    const [bare] = callEvents([{ id: "x", at: 0, cells: { when: at(MONDAY, "09:00"), with: { ids: [1], others: 0 }, app: null, answered: "Not known", length: null } }], PEOPLE);
    expect(bare).toMatchObject({ detail: "Call", details: ["Call"] });
  });

  it("labels a Discord call's elapsed span on its card", () => {
    const row = call("record:12", MONDAY, "14:30", null, [1]);
    Object.assign(row.cells, { app: "Discord", answered: "Yes", elapsed: 180 });
    const [card] = callEvents([row], PEOPLE);
    expect(card.detail).toBe("Discord · 3 min elapsed");
    expect(card.until - card.at).toBe(180_000);
  });

  it("give a call not known to be answered no span and no elapsed length, as its calendar row has no end", () => {
    const row = call("record:13", MONDAY, "14:30", null, [1]);
    Object.assign(row.cells, { app: "Discord", answered: "Not known", elapsed: 180 });
    const [card] = callEvents([row], PEOPLE);
    expect(card.detail).toBe("Discord");
    expect(card.until).toBe(card.at);
  });

  it("make a call logged with no time an all-day item on its date, as a hangout with none is", () => {
    const [untimed] = callEvents([{ id: "logged:7", at: dayStart(MONDAY), cells: { when: "Mon 26 Oct", with: { ids: [1], others: 0 }, app: "Phone", way: "Logged", answered: "Yes", length: 1800 } }], PEOPLE);
    expect(untimed).toMatchObject({ title: "Ada Sample", detail: "Phone · 30 min", allDay: true, at: dayStart(MONDAY), until: dayStart(MONDAY) });
  });

  it("make a hangout a card with its length, or an all-day item when the captain gave it no time", () => {
    const [timed, dateOnly] = hangoutEvents([hangout("3", MONDAY, "19:00", 2.5, [1, 2]), hangout("4", MONDAY, null, 4, [3])], PEOPLE);
    expect(timed).toMatchObject({ key: "hangouts:3", title: "Ada Sample, Bruno Example", detail: "Hangout · 2 h 30 min", details: ["Hangout", "2 h 30 min"], allDay: false });
    expect(timed.until - timed.at).toBe(9_000_000);
    expect(dateOnly).toMatchObject({ title: "Cleo Demo", detail: "Hangout · 4 h", allDay: true, at: dayStart(MONDAY), until: dayStart(MONDAY) });
    // A month's day's title says who was at each.
    expect(HANGOUTS.cards!.who!([timed, dateOnly])).toBe("Ada Sample, Bruno Example · Cleo Demo");
  });

  it("ask the Calls table for the calls its chip's menu shows: known, answered calls alone by default", () => {
    expect(CALLS.cards!.choices).toBe(callsChoices);
    expect(callsChoices(new Set(["unknown", "missed"]))).toEqual({});
    // Unknown calls hidden: the Calls tab is asked for its known callers' alone.
    expect(callsChoices(new Set(["missed"]))).toEqual({ caller: ["known"] });
    // Missed calls hidden: only calls not known to be unanswered (answered, or not known either way); the two combine.
    expect(callsChoices(new Set(["unknown"]))).toEqual({ answered: ["yes", "unknown"] });
    expect(callsChoices(new Set())).toEqual({ caller: ["known"], answered: ["yes", "unknown"] });
    expect(HANGOUTS.cards!.choices).toBeUndefined();
  });

  it("say who a card is with", () => {
    expect(whoText([1], 0, PEOPLE)).toBe("Ada Sample");
    expect(whoText([1, 2], 1, PEOPLE)).toBe("Ada Sample, Bruno Example +1");
    expect(whoText([9], 0, PEOPLE)).toBe("Person 9");
    expect(whoText([], 0, PEOPLE)).toBe("Someone");
    expect(whoText([], 3, PEOPLE)).toBe("3 people");
  });
});

// The captain, 22 December 2026: "Let's stop calls from ten minutes or under from showing on our calendar calendar's
// timeline. Like we still want to be able to see it. We just don't want to see it in the timeline."
describe("a call of ten minutes or under", () => {
  const row = (id: string, cells: Row["cells"]): Row => ({ ...call(id, MONDAY, "14:30", 60, [1]), cells: { ...call(id, MONDAY, "14:30", 60, [1]).cells, ...cells } });
  const off = (rows: Row[], minutes?: number) => callEvents(rows, PEOPLE, minutes).filter((event) => event.offTimeline).map((event) => event.row.id);

  it("is off the timeline to the second, while one of no known length, or a missed one ticked to show, is on it", () => {
    const rows = [
      row("9:59", { length: 599 }), row("10:00", { length: 600 }), row("10:01", { length: 601 }),
      row("logged with no time", { when: "Mon 26 Oct", length: 300 }),
      row("elapsed 8 min", { length: null, elapsed: 480 }), row("elapsed 12 min", { length: null, elapsed: 720 }),
      row("no length", { length: null }), row("missed", { answered: "No", length: 0 }),
    ];
    expect(off(rows)).toEqual(["9:59", "10:00", "logged with no time", "elapsed 8 min"]);
    expect(callEvents(rows, PEOPLE)).toHaveLength(8);
  });

  it("follows the module's setting, 0 hiding none", () => {
    const rows = [row("5 min", { length: 300 }), row("6 min", { length: 360 })];
    expect(off(rows, 5)).toEqual(["5 min"]);
    expect(off(rows, 0)).toEqual([]);
  });
});
