// What the calendar's tests build their days from: made-up modules' kinds, picked by key (in the kinds' order, as the
// page has those on), and made-up day rows as their owners push them (viewer/wire.ts's DayRow). The core declares no
// kind, so the made-up modules stand in for the real ones the calendar must not need (npm run core-alone), each made to
// exercise something the calendar does for a kind: a made-up street's waves, knocks and picnics (1st to 3rd: a day's
// total that tints the month, cards with a chip's menu of ticks, and cards that may have no time), a made-up post (4th:
// a day's total whose cards are never drawn), and a made-up home's chores and trips (5th and 6th: moments drawn as one
// short line, handed to a row over the week that sums each day, done over asked ("3/4"); and cards over several whole
// days). Each has its words for the agents' door (`says`, `listedAs`, `adds`) where it has something to say: the
// picnics' rows are listed by their `one`, and the post and the trips add nothing the door names. The real kinds are
// their modules' tests' (modules/). Never a real day's.

import { createElement } from "react";
import { addDays, dayKey, dayStart } from "../../../src/time.ts";
import { countText } from "../../format.ts";
import type { DayRow, Row } from "../../wire.ts";
import { cardDay } from "./calendar.ts";
import { longDateText, rangeText, spanText } from "./dates.ts";
import { cardOf, isPeopleCell, rowsOfKind, secondsCell, summaryNumber, textCell, type CalendarEvent, type CalendarKind } from "./kind.ts";
import { calendarKinds } from "./kinds.ts";
import type { CalendarKindView } from "./kindView.ts";
import { WeekSum } from "./WeekSum.tsx";

/** A kind chip's name, to find it by: its kind's, then its count once it has one ("Waves 120": Kinds.tsx's chipName). */
export const chipNamed = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\S+)?$`);

/** The made-up street's module, and its day rows: a day's waves, and one a neighbour he waved to that day, each `{ waves }`. */
export const STREET = "made-up-street";
const WAVE_DAY = "wave_day";
const WAVED = "waved";

/** The made-up post's module, and its day rows: the letters he sent and was sent that day. */
export const POST_MODULE = "made-up-post";
const LETTER_DAY = "letter_day";

/** The made-up home's module, and its day rows: a day's chores, how many were done of how many it asked for, `{ done, asked }`. */
export const HOME = "made-up-home";
const CHORE_DAY = "chore_day";

/** Whom he waved to on a day, of its rows: each once. */
const wavedOn = (rows: readonly DayRow[]): number[] => rowsOfKind(rows, WAVED).flatMap((row) => row.people.slice(0, 1));

/** "Ada Sample, Bruno Example +1", "Someone": who a made-up card names. */
function names(cell: unknown, people: Readonly<Record<number, string>>): string {
  const who = isPeopleCell(cell) ? cell : { ids: [], others: 0 };
  const named = who.ids.map((id) => people[id] ?? `Person ${id}`);
  if (named.length === 0) return "Someone";
  return who.others > 0 ? `${named.join(", ")} +${who.others}` : named.join(", ");
}

/** The made-up street's waves: a day's total of its day rows, whom he waved to its line, tinting the month; never a card. */
export const WAVES: CalendarKind = {
  kind: "waves",
  label: "Waves",
  one: "neighbour",
  many: "neighbours",
  icon: "message",
  order: 1,
  total: {
    label: "Waves",
    one: "wave",
    many: "waves",
    of: (rows) => rowsOfKind(rows, WAVE_DAY).reduce((sum, row) => sum + summaryNumber(row, "waves"), 0),
    note: (days) => {
      const neighbours = new Set(days.flatMap(wavedOn)).size;
      return neighbours === 0 ? "To nobody" : `To ${neighbours} ${neighbours === 1 ? "neighbour" : "neighbours"}`;
    },
    shades: true,
  },
  say: (rows) => ({ waves: WAVES.total!.of(rows) }),
  says: "how many waves he gave",
  adds: "waves",
};

/**
 * The made-up street's knocks at his door: each a card, with whom, at its time, as long as the door was open; its chip's
 * menu ticks the knocks it shows beside known, answered ones (unknown: nobody he knows; missed: never answered).
 */
export const KNOCKS: CalendarKind = {
  kind: "knocks",
  label: "Knocks",
  one: "knock",
  many: "knocks",
  icon: "call",
  order: 2,
  cards: {
    of: (rows, people) => rows.map((row) => cardOf("knocks", row, Number(row.cells.when), secondsCell(row.cells.length), row.cells.by, names(row.cells.by, people), textCell(row.cells.door))),
    choices: (ticked) => ({ ...(ticked.has("unknown") ? {} : { knocker: ["known"] }), ...(ticked.has("missed") ? {} : { answered: ["yes"] }) }),
    year: { measure: "knocks" },
  },
  options: { label: "Which knocks", ticks: [{ key: "unknown", label: "Unknown knocks" }, { key: "missed", label: "Missed knocks" }] },
  listedAs: "knock at his door",
  adds: "knocks",
};

/**
 * The made-up street's picnics: each a card with whom and how long; one with no time on its date alone, its title its
 * people, its hours kept as its length (counted in the time in all).
 */
export const PICNICS: CalendarKind = {
  kind: "picnics",
  label: "Picnics",
  one: "picnic",
  many: "picnics",
  icon: "hangout",
  order: 3,
  cards: {
    of: (rows, people) =>
      rows.map((row) => {
        const timed = typeof row.cells.when === "number";
        const at = timed ? Number(row.cells.when) : (row.at ?? 0);
        const made = cardOf("picnics", row, at, secondsCell(row.cells.hours), row.cells.with, names(row.cells.with, people), "Picnic");
        return timed ? made : { ...made, until: at, allDay: true };
      }),
    dated: true,
    who: (events) => events.map((event) => event.title).join(" · "),
    year: { measure: "picnics" },
  },
  adds: "picnics",
};

/**
 * A made-up module's kind, declared as a module declares one and placed among the others by its `order` (4, after the
 * picnics): the post, a day's total of the letters he sent and was sent (its day rows, `letter_day`), and its cards,
 * its table's parcels, never drawn (read for their drawers alone), as a module's day total with cards may be.
 */
export const POST: CalendarKind = {
  kind: "post",
  label: "Post",
  one: "parcel",
  many: "parcels",
  icon: "file",
  order: 4,
  cards: { of: (rows: readonly Row[]) => rows.map((row) => cardOf("post", row, Number(row.cells.when), secondsCell(row.cells.length), null, textCell(row.cells.to) ?? "Parcel", null)), shown: "none" },
  listedAs: "parcel sent",
  total: {
    label: "Letters",
    one: "letter",
    many: "letters",
    of: (rows) => rowsOfKind(rows, LETTER_DAY).reduce((sum, row) => sum + summaryNumber(row, "sent") + summaryNumber(row, "received"), 0),
  },
};

/**
 * The line under the Chores chip's count: chores are moments, not lengths, so on a day from the first timed to the last
 * (those with no time not among them: "No time kept" when every one is so); over several days (`daysBegin`, where the
 * span's days begin) on how many days they were done.
 */
function choresNote(events: readonly CalendarEvent[], daysBegin: string | null): string {
  if (events.length === 0) return "No chores";
  if (daysBegin !== null) {
    const days = new Set(events.map((event) => cardDay(event, daysBegin))).size;
    return `On ${countText(days)} ${days === 1 ? "day" : "days"}`;
  }
  const at = events.filter((e) => !e.allDay).map((e) => e.at);
  return at.length === 0 ? "No time kept" : rangeText(Math.min(...at), Math.max(...at));
}

/** A day's chores as the made-up home's day row says them, or null for a day it has none of. */
function choreDayOf(rows: readonly DayRow[]): { done: number; asked: number } | null {
  const row = rowsOfKind(rows, CHORE_DAY)[0];
  return row ? { done: summaryNumber(row, "done"), asked: summaryNumber(row, "asked") } : null;
}

/**
 * The made-up home's chores: each chore done a moment of its day ("Sweep", how long it took its words: "0:45"), one
 * whose time is not known on its day at the top; drawn on the day as one short line, and in the week handed to a row
 * of its own over the lanes (CHORES_VIEW's), charted for the year by chores; its day rows its words to the agents.
 */
export const CHORES: CalendarKind = {
  kind: "chores",
  label: "Chores",
  one: "chore",
  many: "chores",
  icon: "check",
  order: 5,
  cards: {
    of: (rows) =>
      rows.map((row) => {
        const timed = typeof row.cells.when === "number";
        const at = timed ? Number(row.cells.when) : (row.at ?? 0);
        const made = cardOf("chores", row, at, 0, null, textCell(row.cells.chore) ?? "Chore", textCell(row.cells.took));
        return timed ? made : { ...made, allDay: true };
      }),
    dated: true,
    shown: "row",
    line: true,
    note: choresNote,
    year: { measure: "chores" },
  },
  say: (rows) => ({ chores: choreDayOf(rows) }),
  says: "how the day's chores went (done of asked)",
  listedAs: "chore done",
  adds: "chores",
};

/** A day's chores summed up for its row over the week: done over asked ("3/4"), and its words; null for a day that asked for none. */
function choresSumOf(rows: readonly DayRow[]): { text: string; title: string; all: boolean } | null {
  const day = choreDayOf(rows);
  if (!day || day.asked === 0) return null;
  return { text: `${day.done}/${day.asked}`, title: `${day.done} of ${day.asked} ${day.asked === 1 ? "chore" : "chores"} done`, all: day.done === day.asked };
}

/** The chores as the made-up home's page half declares them: a row over the week, each day summed up, opening the day. */
const CHORES_VIEW: CalendarKindView = {
  ...CHORES,
  weekRow: {
    label: "Chores",
    title: "The chores done each day, over those the day asked for",
    height: 30,
    cell: ({ day, loading, rows, openDay }) => {
      const sum = loading ? null : choresSumOf(rows);
      if (!sum) return null;
      return createElement(WeekSum, {
        stop: `${day}:chores`,
        className: `cal-card--chores${sum.all ? " is-all" : ""}`,
        icon: CHORES.icon,
        title: `${sum.title}. Open the day`,
        label: `${longDateText(day)}: ${sum.text}, ${sum.title}. Open the day.`,
        onOpen: openDay,
        children: sum.text,
      });
    },
  },
};

/**
 * The made-up home's trips away: each on its date with no time, or over several whole days (its Until, its last day)
 * on each of its dates, its days in its words ("24 – 26 Oct"), read from a month before so one begun earlier is there.
 */
export const TRIPS: CalendarKind = {
  kind: "trips",
  label: "Trips",
  one: "trip",
  many: "trips",
  icon: "sun",
  order: 6,
  cards: {
    of: (rows) =>
      rows.map((row) => {
        const at = row.at ?? 0;
        const first = textCell(row.cells.day) ?? dayKey(at);
        const last = textCell(row.cells.until);
        const made = cardOf("trips", row, at, 0, null, textCell(row.cells.where) ?? "Trip", last === null ? null : spanText([first, last]));
        return { ...made, allDay: true, until: last === null ? at : dayStart(addDays(last, 1)) };
      }),
    dated: true,
    spanning: true,
    year: { measure: "trips" },
  },
  listedAs: "trip away",
};

/** The made-up street's kinds, in the order it declares them. */
export const STREET_KINDS: readonly CalendarKind[] = [WAVES, KNOCKS, PICNICS];

/** The made-up home's kinds, in the order it declares them; its page half's, with the chores' row over the week. */
export const HOME_KINDS: readonly CalendarKind[] = [CHORES, TRIPS];
export const HOME_VIEWS: readonly CalendarKindView[] = [CHORES_VIEW, TRIPS];

/**
 * The calendar's kinds with the made-up modules on (the home declared first, placed after the others by its order), each
 * reading its own module's day rows alone, as the page and the door hand them on.
 */
export const KINDS: readonly CalendarKind[] = calendarKinds([
  { module: HOME, kinds: HOME_KINDS },
  { module: STREET, kinds: STREET_KINDS },
  { module: POST_MODULE, kinds: [POST] },
]);

/** The kinds of `keys`, in the kinds' order. */
export const kindsOf = (...keys: string[]): CalendarKind[] => KINDS.filter((kind) => keys.includes(kind.kind));

/** Every kind's key, in the kinds' order. */
export const ALL_KEYS: readonly string[] = KINDS.map((kind) => kind.kind);

/** A day's waves, as the made-up street pushes them. */
export const waveRow = (waves: number): DayRow => ({ module: STREET, kind: WAVE_DAY, people: [], summary: { waves } });

/** A neighbour he waved to on a day, and how often, as the made-up street pushes them. */
export const wavedRow = (id: number, waves: number): DayRow => ({ module: STREET, kind: WAVED, people: [id], summary: { waves } });

/** A knock's row, as the made-up street's table answers one: when, by whom, how long the door was open (none: missed), at which door. */
export const knockRow = (id: string, when: number, seconds: number | null, ids: number[], others = 0, door: string | null = "Front door"): Row => ({
  id,
  at: when,
  cells: { when, by: { ids, others }, length: seconds, door, answered: seconds === null ? "No" : "Yes" },
});

/** A picnic's row: at a time, or on its date alone (its When cell the date as words, its `at` the date's midnight `at`). */
export const picnicRow = (id: string, at: number, timed: boolean, hours: number, ids: number[]): Row => ({
  id,
  at,
  cells: { when: timed ? at : "a date", with: { ids, others: 0 }, hours: hours * 3600 },
});

/** His letters on a day, both ways, as the made-up post pushes them. */
export const letterRow = (sent: number, received = 0): DayRow => ({ module: POST_MODULE, kind: LETTER_DAY, people: [], summary: { sent, received } });

/** A parcel's row, as the made-up post's table answers one: when, to whom, how long it took. */
export const parcelRow = (id: string, when: number, to: string, seconds: number | null = null): Row => ({ id, at: when, cells: { when, to, length: seconds } });

/** A day's chores, done of asked, as the made-up home pushes them. */
export const choreDayRow = (done: number, asked: number): DayRow => ({ module: HOME, kind: CHORE_DAY, people: [], summary: { done, asked } });

/** A chore done's row, as the made-up home's table answers one: at a time (`at`), or with none on its date (`at` its midnight), and how long it took. */
export const choreRow = (id: string, at: number, timed: boolean, chore: string, took: string | null = null): Row => ({
  id,
  at,
  cells: { when: timed ? at : null, chore, took },
});

/** A trip's row, as the made-up home's table answers one: its first day, its last when it ran over several, and where. */
export const tripRow = (id: string, day: string, until: string | null, where: string): Row => ({ id, at: dayStart(day), cells: { day, until, where } });
