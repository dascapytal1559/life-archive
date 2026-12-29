// The day and the week event by event (day.ts): their lists, the kind chips' counts, a kind's row over the week, a
// card's height and the quiet between rows, on made-up modules' kinds (testing.ts: a made-up street's waves, knocks
// and picnics, a made-up post, and a made-up home's chores, drawn as one short line in a row over the week, and trips
// over several whole days), the core declaring none.

import { describe, expect, it } from "vitest";
import { dayStart, MIDNIGHT, wallClock } from "../../../src/time.ts";
import { inTheLanes, type CalendarEvent } from "./calendar.ts";
import { calendarDayOf } from "./dates.ts";
import { dayListOf, drawnAt, hidesMoments, idleGap, idleNow, idleRows, isFutureDay, momentsOf, noMomentsText, nowIndex, spanTally, lineText, isLineRow, rowWords, stepMoment, untimedFrom, weekListOf, weekOf } from "./day.ts";
import { KINDS, kindsOf, letterRow, TRIPS, wavedRow, waveRow } from "./testing.ts";

const DAY = "2026-10-27";
const at = (time: string, day = DAY) => wallClock(day, time);

/** A moment as the calendar's cards make one: of `kind`, from `from` for `minutes`, with `people`. */
function moment(key: string, kind: string, from: number, minutes: number, people: number[] = [], allDay = false): CalendarEvent {
  return { key, kind, at: from, until: allDay ? from : from + minutes * 60_000, length: minutes * 60, allDay, title: key, detail: null, people, others: 0, row: { kind, id: key } };
}

describe("the day event by event", () => {
  it("says a row in its lines: its time alone, its title with one part of its details beside it, two parts or more under it", () => {
    const run = { ...moment("Run", "chores", at("19:41"), 56), details: ["5.8 km", "56 min"] };
    expect(rowWords({ event: run, before: false })).toEqual({ when: "7:41 pm", title: "Run", aside: null, under: "5.8 km · 56 min", foldedIn: [], words: "7:41 pm · Run · 5.8 km · 56 min" });
    // A card drawn inside it (a plan that was this outing) on a line of its own, and in its words.
    const carols = { ...moment("Carols", "waves", at("19:00"), 60), key: "waves:7" };
    expect(rowWords({ event: { ...run, foldedIn: [carols] }, before: false })).toMatchObject({ foldedIn: [{ key: "waves:7", kind: "waves", title: "Carols" }], words: "7:41 pm · Run · 5.8 km · 56 min · Carols" });
    const plank = { ...moment("Plank", "chores", at("03:00", "2026-10-28"), 0), details: ["1:14"] };
    expect(rowWords({ event: plank, before: false })).toMatchObject({ when: "3:00 am", title: "Plank", aside: "1:14", under: null });
    expect(rowWords({ event: moment("Voted", "knocks", at("16:43"), 0), before: false })).toMatchObject({ when: "4:43 pm", title: "Voted", aside: null, under: null, words: "4:43 pm · Voted" });
    // A detail with no parts given (a module's from before them) is one part, beside the title.
    expect(rowWords({ event: { ...moment("Picnic", "picnics", dayStart(DAY), 180, [], true), detail: "3 h · by the lake" }, before: false })).toMatchObject({ when: null, aside: "3 h · by the lake", under: null });
    // Begun the day before: until when it ended, or what it says there at when it ended, its details left to where it began.
    const late = { ...moment("Late call", "knocks", at("23:30", "2026-10-26"), 60), details: ["Phone", "1 h"] };
    expect(rowWords({ event: late, before: true })).toEqual({ when: "Until 12:30 am", title: "Late call", aside: null, under: "Phone · 1 h", foldedIn: [], words: "From the day before, until 12:30 am · Late call · Phone · 1 h" });
    expect(rowWords({ event: { ...late, endTitle: "Hung up" }, before: true })).toMatchObject({ when: "12:30 am", title: "Hung up", aside: null, under: null });
  });

  it("says a day's chores in their kind's own words: from the first timed to the last, those with no time not among them", () => {
    const read = (events: CalendarEvent[]) => spanTally({ events, days: [] }, kindsOf("chores")).chores?.note;
    const untimed = moment("Dishes", "chores", dayStart(DAY), 0, [], true);
    expect(read([untimed, moment("Sweep", "chores", at("20:32"), 0), moment("Mop", "chores", at("22:54"), 0)])).toBe("8:32 – 10:54 pm");
    expect(read([untimed])).toBe("No time kept");
  });

  const events = [
    moment("run", "chores", at("07:00"), 30),
    moment("late call", "knocks", at("23:30", "2026-10-26"), 60),
    moment("lunch", "picnics", at("12:30"), 90, [1]),
    moment("call at lunch", "knocks", at("13:00"), 10, [2]),
    moment("missed", "knocks", at("15:00"), 0, [3]),
    moment("picnic", "picnics", dayStart(DAY), 180, [2], true),
    moment("parcel", "post", at("09:00"), 120),
    moment("tomorrow", "knocks", at("09:00", "2026-10-28"), 5),
    moment("yesterday's", "knocks", at("10:00", "2026-10-26"), 5),
    moment("brunch", "picnics", at("11:00"), 0, [1], true),
  ];
  const items = momentsOf(events, DAY, MIDNIGHT, KINDS);
  const keys = items.map((item) => item.event.key);

  it("draws a card that is part of another inside it while both kinds are on, and on its own while its event's kind is off", () => {
    const evening = { ...moment("evening", "picnics", at("18:21"), 120), row: { kind: "picnics", id: "58" } };
    const carols = { ...moment("carols", "knocks", at("17:00"), 60), foldedInto: "58" };
    const list = (on: string[]) => momentsOf([carols, evening], DAY, MIDNIGHT, kindsOf(...on)).map((item) => [item.event.key, item.event.foldedIn?.map((part) => part.key)]);
    expect(list(["picnics", "knocks"])).toEqual([["evening", ["carols"]]]);
    expect(list(["knocks"])).toEqual([["carols", undefined]]);
    expect(list(["picnics"])).toEqual([["evening", undefined]]);
  });

  it("orders what has no time by kind, then title, under everything at a time", () => {
    const list = dayListOf([moment("run", "knocks", at("07:00"), 30), moment("Sweep", "chores", dayStart(DAY), 0, [], true), moment("Dishes", "chores", dayStart(DAY), 0, [], true), moment("zoo", "picnics", dayStart(DAY), 0, [], true)], DAY, MIDNIGHT);
    expect(list.map((item) => item.event.key)).toEqual(["run", "Dishes", "Sweep", "zoo"]);
  });

  it("lists each knock, picnic and chore by when it began, then what has no time, with no card of a kind never drawn and nothing of another day", () => {
    // Those with no time by kind, then title: brunch before picnic, both picnics.
    expect(keys).toEqual(["late call", "run", "lunch", "call at lunch", "missed", "brunch", "picnic"]);
  });

  it("parts what has no time from the rows at a time where it begins, and nothing when the day has rows of one sort", () => {
    expect(untimedFrom(items)).toBe(keys.indexOf("brunch"));
    expect(untimedFrom(items.filter((item) => !item.event.allDay))).toBeNull();
    expect(untimedFrom(items.filter((item) => item.event.allDay))).toBeNull();
    expect(untimedFrom([])).toBeNull();
  });

  it("lists a card over several days on each of its dates with no time, said as begun before after its first, and in the week's lanes", () => {
    const away = { ...moment("away", "trips", dayStart("2026-10-26"), 0, [], true), until: dayStart("2026-10-29") };
    const on = (day: string) => dayListOf([away, moment("run", "knocks", at("07:00", day), 30)], day, "06:00").map((item) => [item.event.key, item.before]);
    expect(on("2026-10-26")).toEqual([["run", false], ["away", false]]);
    expect(on("2026-10-28")).toEqual([["run", false], ["away", true]]);
    expect(on("2026-10-29")).toEqual([["run", false]]);
    expect(inTheLanes(TRIPS)).toBe(true);
  });

  it("keeps a knock begun the night before at the top, said as begun before", () => {
    expect(items.filter((item) => item.before).map((item) => item.event.key)).toEqual(["late call"]);
  });

  it("orders events that begin together by when they end, the shorter first", () => {
    const same = dayListOf([moment("long", "knocks", at("09:00"), 60), moment("short", "knocks", at("09:00"), 5)], DAY, MIDNIGHT);
    expect(same.map((item) => item.event.key)).toEqual(["short", "long"]);
  });

  it("puts the present before the first event at a time still to begin, after the last at a time (above what has no time) when none is, and nowhere without one", () => {
    expect(nowIndex(items, at("12:00"))).toBe(keys.indexOf("lunch"));
    expect(nowIndex(items, at("06:00"))).toBe(keys.indexOf("run"));
    expect(nowIndex(items, at("22:00"))).toBe(keys.indexOf("brunch"));
    expect(nowIndex(items.filter((item) => !item.event.allDay), at("22:00"))).toBe(keys.indexOf("brunch"));
    expect(nowIndex(items, null)).toBeNull();
    expect(nowIndex(dayListOf([moment("picnic", "picnics", dayStart(DAY), 0, [], true)], DAY, MIDNIGHT), at("12:00"))).toBeNull();
  });

  it("steps one at a time, from none to the first going down and the last going up, stopping at either end", () => {
    expect(stepMoment(null, 1, 4)).toBe(0);
    expect(stepMoment(null, -1, 4)).toBe(3);
    expect(stepMoment(1, 1, 4)).toBe(2);
    expect(stepMoment(3, 1, 4)).toBe(3);
    expect(stepMoment(0, -1, 4)).toBe(0);
    expect(stepMoment(null, 1, 0)).toBeNull();
  });
});

describe("the day's summaries", () => {
  const events = [
    moment("call", "knocks", at("09:00"), 25, [1]),
    moment("missed", "knocks", at("10:00"), 0, [2]),
    moment("lunch", "picnics", at("12:30"), 90, [1]),
    moment("picnic", "picnics", dayStart(DAY), 120, [3], true),
    moment("parcel", "post", at("20:00"), 45),
  ];
  const read = { events, days: [[waveRow(142), wavedRow(1, 100), wavedRow(2, 42), letterRow(37)]] };

  it("are the kind chips' counts: a count a kind on, with the line under it", () => {
    expect(spanTally(read, kindsOf("waves", "knocks", "picnics", "post", "trips"))).toEqual({
      waves: { label: "Waves", value: "142", note: "To 2 neighbours" },
      knocks: { label: "Knocks", value: "2", note: "25 min in all" },
      picnics: { label: "Picnics", value: "2", note: "3 h 30 min in all" },
      post: { label: "Letters", value: "37", note: " " },
      trips: { label: "Trips", value: "0", note: "No trips" },
    });
  });

  it("count each card with no time by the length it keeps", () => {
    const untimed = [moment("1", "picnics", dayStart(DAY), 20, [], true), moment("2", "picnics", dayStart(DAY), 15, [], true), moment("3", "picnics", dayStart(DAY), 140, [], true)];
    const tally = (events: CalendarEvent[]) => spanTally({ events, days: [] }, kindsOf("picnics")).picnics?.note;
    expect(tally(untimed)).toBe("2 h 55 min in all");
    expect(tally([...untimed, moment("4", "picnics", at("07:00"), 20)])).toBe("3 h 15 min in all");
  });

  it("count an event drawn as several cards once: a kind's several cards of one row", () => {
    const twice = [{ ...moment("5", "knocks", at("09:00"), 10), key: "knocks:5/a" }, { ...moment("5", "knocks", at("10:00"), 0), key: "knocks:5/b" }, moment("6", "knocks", at("11:00"), 5)];
    expect(spanTally({ events: twice, days: [] }, kindsOf("knocks")).knocks?.value).toBe("2");
  });

  it("put an event over the day's end on each day it touches, one card of one event on each, the second begun the day before", () => {
    const night = moment("night", "picnics", at("23:00"), 8 * 60);
    const [tuesday, wednesday, thursday] = weekListOf([night], [DAY, "2026-10-28", "2026-10-29"], "06:00");
    expect([tuesday.items, wednesday.items, thursday.items]).toEqual([[{ event: night, before: false }], [{ event: night, before: true }], []]);
  });

  it("count a row drawn as several events once: a kind's events of one row, each its own part", () => {
    const parts = [{ ...moment("5", "knocks", at("09:00"), 0), key: "knocks:5/a", eventPart: "a" }, moment("5", "knocks", at("10:00"), 10), { ...moment("5", "knocks", at("11:00"), 0), key: "knocks:5/b", eventPart: "b" }];
    expect(spanTally({ events: parts, days: [] }, kindsOf("knocks")).knocks?.value).toBe("1");
  });

  it("draw one begun the day before with words of its own for a later day at when it ended, among the day's events by that time", () => {
    const night = { ...moment("night", "picnics", at("23:00", "2026-10-26"), 8 * 60 + 30), endTitle: "Home again" };
    const early = moment("early", "knocks", at("06:30"), 5);
    const items = dayListOf([night, early], DAY, "06:00");
    expect(items.map((item) => [item.event.key, item.before, drawnAt(item)])).toEqual([["early", false, at("06:30")], ["night", true, at("07:30")]]);
    // Without such words it is at the top, at when it began.
    expect(dayListOf([{ ...night, endTitle: undefined }, early], DAY, "06:00").map((item) => [item.event.key, drawnAt(item)])).toEqual([["night", at("23:00", "2026-10-26")], ["early", at("06:30")]]);
    // The present and the quiet go by that time too.
    expect(nowIndex(items, at("07:00"))).toBe(1);
    expect(idleRows(items)).toEqual([0, idleGap(at("07:30") - at("06:35"))]);
  });

  it("leave out the kinds off", () => {
    expect(spanTally(read, kindsOf("knocks"))).toEqual({ knocks: { label: "Knocks", value: "2", note: "25 min in all" } });
  });

  it("say a day total with no note of its own, and a card with no length", () => {
    const quiet = { events: [], days: [[letterRow(6)]] };
    expect([spanTally(quiet, kindsOf("waves", "post")).waves?.note, spanTally(quiet, kindsOf("post")).post?.note]).toEqual(["To nobody", " "]);
    expect(spanTally({ events: [moment("x", "knocks", at("09:00"), 0)], days: [] }, kindsOf("knocks")).knocks?.note).toBe("No length kept");
  });

  it("say a kind's cards in its own words where it has them: the chores by how many and from the first to the last, never a length", () => {
    const done = { events: [moment("sweep", "chores", at("21:00"), 0), moment("mop", "chores", at("21:40"), 0), moment("dishes", "chores", at("01:00", "2026-10-28"), 0)], days: [] };
    expect(spanTally(done, kindsOf("chores")).chores).toEqual({ label: "Chores", value: "3", note: "9:00 pm – 1:00 am" });
    expect(spanTally({ ...done, events: [] }, kindsOf("chores")).chores?.note).toBe("No chores");
  });

  it("hand a kind's own words, over a week or a month, where the span's days begin: the chores on how many days", () => {
    // 01:00 on the 28th is still the 27th's (its days begin at 06:00); 07:00 on the 29th is the 29th's.
    const done = { events: [moment("sweep", "chores", at("21:00"), 0), moment("dishes", "chores", at("01:00", "2026-10-28"), 0), moment("mop", "chores", at("07:00", "2026-10-29"), 0)], days: [] };
    expect(spanTally(done, kindsOf("chores"), "06:00").chores).toEqual({ label: "Chores", value: "3", note: "On 2 days" });
    expect(spanTally(done, kindsOf("chores"), MIDNIGHT).chores?.note).toBe("On 3 days");
  });

  it("say once, in one plain line, that a day has nothing, or that nothing is shown while a kind drawn on the day is off", () => {
    expect(noMomentsText(false)).toBe("Nothing on this day.");
    expect(noMomentsText(true)).toBe("Nothing shown on this day.");
    const all = kindsOf("waves", "knocks", "picnics", "post", "trips");
    expect(hidesMoments(all, all)).toBe(false);
    // The waves and the post are never drawn on the day: one of them off hides no moment.
    expect(hidesMoments(all, kindsOf("knocks", "picnics", "trips"))).toBe(false);
    expect(hidesMoments(all, kindsOf("knocks", "picnics"))).toBe(true);
  });
});

describe("the week event by event", () => {
  const week = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"];
  const events = [
    moment("dinner", "picnics", at("19:00", "2026-10-28"), 120, [1]),
    moment("over midnight", "knocks", at("23:40", "2026-10-27"), 50, [2]),
    moment("run", "knocks", at("07:00", "2026-10-28"), 30),
    moment("picnic", "picnics", dayStart("2026-10-28"), 0, [3], true),
    moment("standup", "knocks", at("09:00", "2026-10-26"), 15),
    moment("last week", "knocks", at("09:00", "2026-10-25"), 15),
    moment("next week", "knocks", at("09:00", "2026-11-02"), 15),
    moment("short at nine", "knocks", at("09:00", "2026-10-26"), 5),
  ];
  const lists = weekListOf(events, week, MIDNIGHT);
  const keysOn = (day: string) => lists.find((d) => d.day === day)!.items.map((item) => item.event.key);

  it("is a list for each day of the week, Monday to Sunday, in order", () => {
    expect(lists.map((d) => d.day)).toEqual(week);
  });

  it("orders each day as the day does: by when it began, the shorter first among those begun together, then what has no time", () => {
    expect(keysOn("2026-10-26")).toEqual(["short at nine", "standup"]);
    expect(keysOn("2026-10-28")).toEqual(["over midnight", "run", "dinner", "picnic"]);
  });

  it("puts an event over midnight on both its days, said as begun before on the second, at its top", () => {
    expect(keysOn("2026-10-27")).toEqual(["over midnight"]);
    const second = lists.find((d) => d.day === "2026-10-28")!.items.find((item) => item.event.key === "over midnight")!;
    expect(second.before).toBe(true);
    expect(lists.find((d) => d.day === "2026-10-27")!.items[0].before).toBe(false);
  });

  it("leaves a quiet day empty and nothing from another week in", () => {
    expect(keysOn("2026-10-29")).toEqual([]);
    expect(keysOn("2026-11-01")).toEqual([]);
    expect(lists.flatMap((d) => d.items.map((item) => item.event.key))).not.toContain("last week");
    expect(lists.flatMap((d) => d.items.map((item) => item.event.key))).not.toContain("next week");
  });
});

describe("the Events week's chores, a row of their own over the lanes", () => {
  const week = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"];
  const sweep = { ...moment("Sweep", "chores", at("21:40", "2026-10-28"), 0), detail: "0:45" };
  const events = [
    moment("run", "knocks", at("07:00", "2026-10-28"), 30),
    moment("standup", "knocks", at("09:00", "2026-10-28"), 15),
    moment("dinner", "picnics", at("19:00", "2026-10-28"), 120, [1]),
    sweep,
    moment("Mop", "chores", at("08:10", "2026-10-28"), 0),
    moment("Dishes", "chores", dayStart("2026-10-28"), 0, [], true),
    moment("Windows", "chores", at("01:00", "2026-10-29"), 0),
    moment("parcel", "post", at("10:00", "2026-10-28"), 0),
  ];
  const split = weekOf(events, week, "06:00", KINDS);
  const keys = (items: readonly { event: CalendarEvent }[]) => items.map((item) => item.event.key);

  it("keeps knocks, picnics and trips in the lanes, never a chore or a card of a kind never drawn", () => {
    expect(keys(split.lanes[2].items)).toEqual(["run", "standup", "dinner"]);
    expect(split.lanes.flatMap((d) => d.items).some((item) => item.event.kind === "chores")).toBe(false);
    expect(kindsOf("knocks", "picnics", "post", "chores", "trips").filter(inTheLanes).map((kind) => kind.kind)).toEqual(["knocks", "picnics", "trips"]);
  });

  it("lists each day's chores as the day orders them: by their time, the small hours the day before's, then those with no time", () => {
    expect(Object.keys(split.rows)).toEqual(["chores"]);
    expect(Object.keys(split.rows.chores)).toEqual(week);
    expect(keys(split.rows.chores["2026-10-28"])).toEqual(["Mop", "Sweep", "Windows", "Dishes"]);
    expect(split.rows.chores["2026-10-29"]).toEqual([]);
  });

  it("draws a chore on the day as one line of its title and its words", () => {
    expect(lineText(sweep)).toBe("Sweep 0:45");
    expect(lineText(moment("Dishes", "chores", dayStart(DAY), 0, [], true))).toBe("Dishes");
    expect(isLineRow(sweep, KINDS)).toBe(true);
    expect(isLineRow(moment("Dishes", "chores", dayStart(DAY), 0, [], true), KINDS)).toBe(true);
  });

  it("draws every other card whole, as tall as its words, however short it ran, or with no time", () => {
    expect(isLineRow(moment("instant", "knocks", at("12:15"), 0), KINDS)).toBe(false);
    expect(isLineRow(moment("quick", "knocks", at("12:15"), 12), KINDS)).toBe(false);
    expect(isLineRow(moment("long", "knocks", at("16:05"), 48), KINDS)).toBe(false);
    expect(isLineRow(moment("lunch", "picnics", dayStart(DAY), 35, [], true), KINDS)).toBe(false);
  });
});

describe("the Events calendar's day, 06:00 to 06:00", () => {
  const SIX = "06:00";
  const NEXT = "2026-10-28";
  const events = [
    moment("small hours", "knocks", at("01:30", NEXT), 20),
    moment("evening", "picnics", at("21:00"), 60, [1]),
    moment("breakfast", "knocks", at("06:00"), 5),
    moment("last of the night before", "knocks", at("05:59"), 0),
    moment("next morning", "knocks", at("06:00", NEXT), 5),
    moment("picnic", "picnics", dayStart(DAY), 0, [2], true),
  ];

  it("lists its small hours last, after its evening, and leaves 05:59 to the day before", () => {
    const keys = dayListOf(events, DAY, SIX).map((item) => item.event.key);
    expect(keys).toEqual(["breakfast", "evening", "small hours", "picnic"]);
    expect(dayListOf(events, "2026-10-26", SIX).map((item) => item.event.key)).toEqual(["last of the night before"]);
    expect(dayListOf(events, NEXT, SIX).map((item) => item.event.key)).toEqual(["next morning"]);
  });

  it("keeps a knock over 06:00 on both days, at the top of the second", () => {
    const over = moment("over six", "knocks", at("05:50"), 20);
    expect(dayListOf([over], DAY, SIX)).toEqual([{ event: over, before: true }]);
    expect(dayListOf([over], "2026-10-26", SIX)).toEqual([{ event: over, before: false }]);
  });

  it("ends a week as the next Monday's 06:00 begins: Monday 05:59 is still Sunday's", () => {
    const week = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"];
    const sundayNight = moment("sunday night", "knocks", at("05:59", "2026-11-02"), 5);
    const monday = moment("monday", "knocks", at("06:00", "2026-11-02"), 5);
    const lists = weekListOf([sundayNight, monday], week, SIX);
    expect(lists.at(-1)!.items.map((item) => item.event.key)).toEqual(["sunday night"]);
    expect(lists.flatMap((d) => d.items.map((item) => item.event.key))).not.toContain("monday");
  });
});

describe("how far rows sit apart after a quiet", () => {
  it("grows 4 px per doubling from an hour, smoothly, nothing under", () => {
    const h = 3_600_000;
    expect([0, h - 1, h, 2 * h, 4 * h, 8 * h, 16 * h].map(idleGap)).toEqual([0, 0, 4, 8, 12, 16, 20]);
    expect(idleGap(3 * h)).toBeCloseTo(10.34, 2);
  });

  it("measures each row's quiet from the end of every earlier one, and never parts overlapping or untimed rows", () => {
    const list = dayListOf(
      [
        moment("picnic", "picnics", dayStart(DAY), 0, [], true),
        moment("run", "knocks", at("07:00"), 30),
        moment("call", "knocks", at("08:20"), 10),
        moment("missed", "knocks", at("09:30"), 0),
        moment("lunch", "picnics", at("12:00"), 180),
        moment("in lunch", "knocks", at("12:30"), 5),
        moment("after lunch", "knocks", at("14:30"), 5),
        moment("night", "knocks", at("23:00"), 5),
      ],
      DAY,
      MIDNIGHT,
    );
    // 07:30 to 08:20 under an hour; 08:30 to 09:30 an hour; 09:30 to 12:00 two and a half; lunch until 15:00 holds the
    // two calls; 15:00 to 23:00 eight.
    expect(Object.fromEntries(list.map((item, i) => [item.event.key, idleRows(list)[i]]))).toEqual({
      picnic: 0, run: 0, call: 0, missed: 4, lunch: 4 + 4 * Math.log2(2.5), "in lunch": 0, "after lunch": 0, night: 16,
    });
  });
});

describe("how far the present sits apart, on the same scale", () => {
  const list = dayListOf([moment("run", "knocks", at("07:00"), 30), moment("lunch", "picnics", at("12:00"), 60), moment("call", "knocks", at("20:00"), 10)], DAY, MIDNIGHT);
  const h = 3_600_000;

  it("parts the present after the last row by the quiet since it ended, as a row would be", () => {
    // The captain's own case: the last row ended, an hour and 19 minutes later the present is apart by that quiet.
    expect(idleNow(list, at("21:29"))).toBe(idleGap(at("21:29") - at("20:10")));
    expect(idleNow(list, at("21:29"))).toBeGreaterThan(0);
    expect(idleRows(list, at("21:29"))).toEqual(idleRows(list));
  });

  it("parts the present between two rows by the quiet since the one before, and the row after it by the quiet since the present", () => {
    const now = at("16:00");
    expect(idleNow(list, now)).toBe(idleGap(3 * h));
    expect(idleRows(list, now)).toEqual([0, idleGap(at("12:00") - at("07:30")), idleGap(at("20:00") - now)]);
    // Without the present the row after is apart by the quiet since lunch ended instead.
    expect(idleRows(list)[2]).toBe(idleGap(at("20:00") - at("13:00")));
  });

  it("gives the present no room under an hour of quiet, and the row after it the room since the present", () => {
    const now = at("13:40");
    expect(idleNow(list, now)).toBe(0);
    expect(idleRows(list, now)[2]).toBe(idleGap(at("20:00") - now));
  });

  it("parts the present at the day's start from nothing, and the first row after it from the present", () => {
    const now = at("04:00");
    expect(idleNow(list, now)).toBe(0);
    expect(idleRows(list, now)).toEqual([idleGap(at("07:00") - now), idleGap(at("12:00") - at("07:30")), idleGap(at("20:00") - at("13:00"))]);
  });

  it("measures the row after the present from the end of a row still going when it falls", () => {
    // Lunch (12:00 to 13:00) runs on at 12:30: the present has no quiet above it, and the call is apart by lunch's end.
    expect(idleNow(list, at("12:30"))).toBe(0);
    expect(idleRows(list, at("12:30"))[2]).toBe(idleGap(at("20:00") - at("13:00")));
  });

  it("leaves rows alone with no present, and parts nothing for a day with no row at a time", () => {
    expect(idleRows(list, null)).toEqual(idleRows(list));
    const untimed = dayListOf([moment("picnic", "picnics", dayStart(DAY), 0, [], true)], DAY, MIDNIGHT);
    expect(idleNow(untimed, at("12:00"))).toBe(0);
    expect(idleRows(untimed, at("12:00"))).toEqual([0]);
  });
});

describe("a day still to come says no Nothing", () => {
  it("counts today and the days before as come, the day after as to come, by the calendar's 06:00 day", () => {
    // 04:30 on Tuesday 3 November is still Monday 2 November's night.
    const today = calendarDayOf(wallClock("2026-11-03", "04:30"));
    expect(today).toBe("2026-11-02");
    expect(isFutureDay("2026-11-01", today)).toBe(false);
    expect(isFutureDay("2026-11-02", today)).toBe(false);
    expect(isFutureDay("2026-11-03", today)).toBe(true);
    expect(isFutureDay("2026-12-01", today)).toBe(true);
  });
});
