// Friend map's kinds on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): whom the captain messaged (a day's total of its day rows, never a card and never
// a time: "show people's initials or icons that i messaged that day, dont show when exactly"), his calls (each a card,
// its chip's menu choosing which calls) and his hangouts (each a card; one he gave no time on its date alone). First,
// second and third among the kinds (`order`), where they stood while they were the core's. module.ts declares them
// (`calendar`, what the agents' door's calendar_day says a day's messages by and lists the Calls and Hangouts tables
// by, and the words the door says them in: each kind's `says` and `adds`), and viewer.tsx with what draws them
// (viewer/messagesView.tsx: the Messaged row over the week and the panel of everyone on the day; their look,
// viewer/calendar.css). The day rows it reads are the module's own
// (server/calendarRows.ts): `messages`, a day's messages, and `messaged`, one a person he messaged that day, each
// `{ messages }`.

import { cardOf, countText, isPeopleCell, lengthText, rowsOfKind, secondsCell, summaryNumber, textCell, type CalendarEvent, type CalendarKind, type DayRow, type Row } from "life-archive/sdk/calendar.ts";
import { HANGOUT } from "./eventWords.ts";

/** Friend map's day rows: a day's messages, and one a person he messaged that day. */
const MESSAGES_DAY = "messages";
const MESSAGED_DAY = "messaged";

/** Someone the captain messaged on a day: who, and how many messages between them that day. */
export interface Messaged {
  id: number;
  count: number;
}

/** Whom he messaged on a day, of its rows: the most messages first, then by id; each with the module that names them. */
export function messagedOf(rows: readonly DayRow[]): Array<Messaged & { module: string }> {
  return rowsOfKind(rows, MESSAGED_DAY)
    .filter((row) => row.people.length > 0)
    .map((row) => ({ id: row.people[0], count: summaryNumber(row, "messages"), module: row.module }))
    .toSorted((a, b) => b.count - a.count || a.id - b.id);
}

/** "Ada Sample, Bruno Example", "Ada Sample +2", "3 people": who a row names, for a card's title. */
export function whoText(ids: readonly number[], others: number, people: Readonly<Record<number, string>>): string {
  const names = ids.map((id) => people[id] ?? `Person ${id}`);
  if (names.length === 0) return others === 0 ? "Someone" : `${others} people`;
  return others > 0 ? `${names.join(", ")} +${others}` : names.join(", ");
}

/**
 * How a call went, as its card says it after its app: its length when it had one; one never answered "Missed" when
 * they called, "No answer" when he did, "Not answered" when the app does not say who; nothing when nobody knows.
 */
export function callOutcome(cells: Row["cells"], length: number): string | null {
  if (length > 0) return lengthText(length);
  if (cells.answered !== "No") return null;
  return cells.way === "They called" ? "Missed" : cells.way === "You called" ? "No answer" : "Not answered";
}

/** A row's people: its people cell's ids and others, none when it has none. */
const whoOf = (cell: unknown) => (isPeopleCell(cell) ? cell : { ids: [], others: 0 });

/** The longest call kept off the calendar's timeline, in minutes, unless the module's settings say (`calendar.hideCallsUpToMinutes`). */
const HIDE_CALLS_UP_TO_MINUTES = 10;

/**
 * Every call as a card: with whom, its app and how it went (its length, or missed), from when it began, a span only when it
 * was answered (as its calendar row has an end, server/calendarRows.ts); one logged with no time on its day alone. One
 * known to have lasted `hideUpToMinutes` or less is off the timeline (the captain: "stop calls from ten minutes or under
 * from showing on our calendar"), counted still; one of no known length is drawn, and so is a missed one, which only its
 * chip's tick asks for.
 */
export function callEvents(rows: readonly Row[], people: Readonly<Record<number, string>>, hideUpToMinutes = HIDE_CALLS_UP_TO_MINUTES): CalendarEvent[] {
  return rows.map((row) => {
    const timed = typeof row.cells.when === "number";
    const at = timed ? Number(row.cells.when) : (row.at ?? 0);
    const length = secondsCell(row.cells.length);
    const elapsed = secondsCell(row.cells.elapsed);
    const who = whoOf(row.cells.with);
    const answered = row.cells.answered === "Yes";
    const duration = answered ? elapsed || length : 0;
    const outcome = answered && elapsed > 0 ? `${lengthText(elapsed)} elapsed` : callOutcome(row.cells, length);
    // A voice channel's session names no one: its channel, as far as known, says what it was.
    const title = who.ids.length + who.others === 0 && row.cells.way === "You joined" ? textCell(row.cells.place) ?? "A voice channel" : whoText(who.ids, who.others, people);
    const lasted = row.cells.answered === "No" ? 0 : duration || length;
    const made = {
      ...cardOf(CALLS.kind, row, at, timed ? duration : 0, row.cells.with, title, [textCell(row.cells.app) ?? "Call", outcome]),
      ...(lasted > 0 && lasted <= hideUpToMinutes * 60 ? { offTimeline: true } : {}),
    };
    return timed ? made : { ...made, until: at, allDay: true };
  });
}

/**
 * Every hangout as a card: with whom, in person (as every one is: the archive keeps no title or place for one, and its
 * note is content) and how long; one with no time is on its day alone.
 */
export function hangoutEvents(rows: readonly Row[], people: Readonly<Record<number, string>>): CalendarEvent[] {
  return rows.map((row) => {
    const timed = typeof row.cells.when === "number";
    const at = timed ? Number(row.cells.when) : (row.at ?? 0);
    const length = secondsCell(row.cells.hours);
    const who = whoOf(row.cells.with);
    const made = cardOf(HANGOUTS.kind, row, at, length, row.cells.with, whoText(who.ids, who.others, people), ["Hangout", length > 0 ? lengthText(length) : null]);
    return timed ? made : { ...made, until: at, allDay: true };
  });
}

/**
 * The Calls tab's choices for the calendar's calls, by the Calls chip's menu's ticks: while unknown calls are not
 * ticked only those with someone the archive has a name for (the tab's Caller filter: a call whose people are only
 * numbers is unknown's), and while missed calls are not ticked only those not known to be unanswered (its Answered
 * filter: answered, or not known either way, as callLabel calls only a call answered = 0 missed or unanswered). By
 * default neither is, so the calendar shows known, answered calls alone (the captain: "Make this the default").
 */
export function callsChoices(ticked: ReadonlySet<string>): Record<string, string[]> {
  return { ...(ticked.has("unknown") ? {} : { caller: ["known"] }), ...(ticked.has("missed") ? {} : { answered: ["yes", "unknown"] }) };
}

/** Whom he messaged (the Messaged row over the week, the month's tint, his messages counted). */
export const MESSAGES: CalendarKind = {
  kind: "messages",
  label: "Messages",
  one: "person",
  many: "people",
  icon: "message",
  order: 1,
  total: {
    label: "Messages",
    one: "message",
    many: "messages",
    of: (rows) => rowsOfKind(rows, MESSAGES_DAY).reduce((sum, row) => sum + summaryNumber(row, "messages"), 0),
    // Whom he messaged over the days counted, each once.
    note: (days) => {
      const people = new Set(days.flatMap((rows) => messagedOf(rows).map((who) => who.id))).size;
      return people === 0 ? "With nobody" : `With ${countText(people)} ${people === 1 ? "person" : "people"}`;
    },
    shades: true,
  },
  say: (rows, names) => ({
    messages: MESSAGES.total!.of(rows),
    messaged: messagedOf(rows).map((who) => ({ name: names[who.module]?.[who.id] ?? `Person ${who.id}`, messages: who.count })),
  }),
  says: "how many messages and with whom",
  adds: "messages (how many, with whom)",
};

/**
 * His calls. Its chip's menu ticks the calls it shows beside known, answered ones, each off at first and each apart
 * from the other: unknown calls (nobody on them the archive has a name for) and missed calls (never answered: one that
 * came in and was missed, or went out and was never picked up; the captain: "Add another filter to calls alongside
 * unknown: Missed calls").
 */
export const CALLS: CalendarKind = {
  kind: "calls",
  label: "Calls",
  one: "call",
  many: "calls",
  icon: "call",
  order: 2,
  cards: { of: (rows, people) => callEvents(rows, people), dated: true, choices: callsChoices, year: { measure: "calls" } },
  options: {
    label: "Which calls",
    ticks: [
      { key: "unknown", label: "Unknown calls" },
      { key: "missed", label: "Missed calls" },
    ],
  },
  adds: "calls",
};

/** His hangouts; a month's day's title says who was at each. */
export const HANGOUTS: CalendarKind = {
  kind: "hangouts",
  label: HANGOUT.Many,
  one: HANGOUT.one,
  many: HANGOUT.many,
  icon: "hangout",
  order: 3,
  cards: { of: (rows, people) => hangoutEvents(rows, people), dated: true, who: (events) => events.map((event) => event.title).join(" · "), year: { measure: "hangouts" } },
  adds: HANGOUT.many,
};
