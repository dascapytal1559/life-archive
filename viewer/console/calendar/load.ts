// What the calendar (CalendarView.tsx) reads from the server: a day's, a week's or a month's cards and the calendar's
// day rows over them (loadSpan), and a year counted by the day (loadYear), of the kinds the calendar shows (kinds.ts),
// each read as its declaration says: a kind's table is read only when its cards are drawn (not one whose cards are never
// drawn, `shown: "none"`, whose day total is read from the day rows and whose drawer reads its own row). Each read stops
// when its signal aborts.

import { mergeDayCloses } from "../../../src/dayCloses.ts";
import { addDays } from "../../../src/time.ts";
import { fetchCalendarDays, fetchRows, fetchVolume } from "../../api.ts";
import type { DayRow, Row } from "../../wire.ts";
import { cardsForDays, kindFilters, onTheDay, readFrom, type CalendarEvent } from "./calendar.ts";
import { calendarDayStart, EVENTS_DAY_BEGINS } from "./dates.ts";
import type { CalendarKind, DayNames } from "./kind.ts";
import type { CalendarMode } from "./state.ts";
import { yearAsks, type YearCounts } from "./year.ts";

/** The most pages of a tab's rows one day, week or month reads; one with more says so in the bar. */
export const MOST_PAGES = 8;
export const PAGE = 500;

/** The ticks on in each kind's chip's menu, by its key (CalendarState's `ticked`). */
export type Ticked = Readonly<Record<string, readonly string[]>>;

/** A kind's ticks, of `ticked`. */
export const tickedFor = (ticked: Ticked) => (kind: string): ReadonlySet<string> => new Set(ticked[kind] ?? []);

/**
 * A day, a week or a month as read: its range, its cards, each day's rows in the calendar, the names of the people its
 * cards name (their tables' answers) and of those its rows name (by module), who each module hides of everyone on the
 * days, and the kinds whose tables were cut short.
 */
export interface Span {
  mode: CalendarMode;
  from: number;
  to: number;
  /** Which ticks it was read with (state.ticked), the same object while they are the same. */
  ticked: Ticked;
  events: CalendarEvent[];
  /** Each day's rows in the calendar, by day; a day with none has none. */
  rows: Record<string, DayRow[]>;
  /** The names of the people the cards name, by id. */
  people: Record<number, string>;
  /** The names of the people the day rows name, by module. */
  names: DayNames;
  /** Who each module hides of everyone on the days, whom the lists of people leave out unless shown (state.showHidden). */
  hidden: Readonly<Record<string, ReadonlySet<number>>>;
  /** The kinds whose tables had more rows than MOST_PAGES of PAGE, cut there (the bar says so): of those read alone. */
  cut: CalendarKind[];
}

/** The calendar's day rows over the days [from, to) (/life-archive/api/calendar/days), by day, with the names of everyone they name and who of everyone on them is hidden, by module. */
async function loadDays(from: string, to: string, signal: AbortSignal): Promise<{ days: Record<string, DayRow[]>; names: DayNames; hidden: Record<string, ReadonlySet<number>> }> {
  const answer = await fetchCalendarDays(from, to, signal);
  // Where the days part may have moved since the page opened (a night came in): the cards are placed by these.
  if (answer.closes) mergeDayCloses(addDays(from, -1), to, answer.closes);
  return {
    days: Object.fromEntries(answer.days.map((day) => [day.day, day.rows])),
    names: answer.people,
    hidden: Object.fromEntries(Object.entries(answer.hidden).map(([module, ids]) => [module, new Set(ids)])),
  };
}

/** A kind's table's rows over [from, to), page after page, oldest first. */
async function loadKind(kind: CalendarKind, from: number, to: number, ticked: ReadonlySet<string>, signal: AbortSignal): Promise<{ rows: Row[]; people: Record<number, string>; cut: boolean }> {
  const filters = kindFilters(kind, from, to, ticked);
  const rows: Row[] = [];
  const people: Record<number, string> = {};
  let after: string | null = null;
  let offset = 0;
  for (let page = 0; ; page++) {
    const answer = await fetchRows(kind.kind, filters, { offset, limit: PAGE, sort: "when", direction: "asc", after }, signal);
    rows.push(...answer.rows);
    Object.assign(people, answer.people);
    offset += answer.rows.length;
    if (answer.rows.length < PAGE || offset >= answer.total) return { rows, people, cut: false };
    if (page + 1 >= MOST_PAGES) return { rows, people, cut: true };
    after = answer.next;
  }
}

/**
 * The year `year` (YYYY) counted by the day, of `kinds` (those served): each kind a chart counts (yearAsks) one chart
 * each, filtered by its ticks (`ticked`), and each kind with a total from the calendar's day rows (a day with nothing
 * left out).
 */
export async function loadYear(year: string, ticked: Ticked, kinds: readonly CalendarKind[], signal: AbortSignal): Promise<YearCounts> {
  const first = `${year}-01-01`;
  const next = `${Number(year) + 1}-01-01`;
  const asks = yearAsks(kinds, calendarDayStart(first), calendarDayStart(next), tickedFor(ticked));
  const [answers, summaries] = await Promise.all([
    Promise.all(asks.map((ask) => fetchVolume(ask.tab, ask.filters, "day", ask.measure, null, signal, EVENTS_DAY_BEGINS))),
    loadDays(first, next, signal),
  ]);
  const counts: YearCounts = Object.fromEntries(asks.map((ask, i) => [ask.kind, Object.fromEntries(answers[i].buckets.map((bucket) => [bucket.day, bucket.value]))]));
  const days = Object.entries(summaries.days);
  for (const kind of kinds) if (kind.total) counts[kind.kind] = Object.fromEntries(days.map(([day, rows]) => [day, kind.total!.of(rows)]));
  return counts;
}

/**
 * The days' cards, of the kinds `kinds` whose cards are drawn (those the server has a tab for), each kind's table read
 * as its menu's ticks (`ticked`) choose; and the calendar's day rows over them, with the names of the people they name
 * and who of everyone on them is hidden. A kind whose cards are never drawn is not asked for its rows, which would be
 * read only to be dropped (up to MOST_PAGES of PAGE a span, for nothing), nor named among those cut: its drawer, opened
 * from an address's open=, reads its own row.
 */
export async function loadSpan(mode: CalendarMode, days: readonly string[], from: number, to: number, ticked: Ticked, kinds: readonly CalendarKind[], signal: AbortSignal): Promise<Span> {
  const last = addDays(days[days.length - 1], 1);
  const carded = kinds.filter(onTheDay);
  const [got, all] = await Promise.all([
    // A card with no time is kept at its date's midnight, before its day's 06:00: read from the first date's midnight;
    // one over several days from a month before (readFrom).
    Promise.all(carded.map((kind) => loadKind(kind, readFrom(kind, days[0], from), to, tickedFor(ticked)(kind.kind), signal))),
    loadDays(days[0], last, signal),
  ]);
  const people = Object.assign({}, ...got.map((answer) => answer.people)) as Record<number, string>;
  return {
    mode,
    from,
    to,
    ticked,
    people,
    names: all.names,
    hidden: all.hidden,
    // Only the events drawn on the days read (with each one's every card): not a hangout of the small hours before the
    // first, which is the day before's; an entry over several days begun before them that runs over them; a night's
    // sleep begun the evening before the first, at the top of its morning. Each card on its own: one that is part of
    // another is drawn inside it once the kinds on are chosen (calendar.ts's cardsOfKinds).
    events: cardsForDays(carded.flatMap((kind, i) => kind.cards!.of(got[i].rows, people)), days, EVENTS_DAY_BEGINS),
    rows: Object.fromEntries(days.map((day) => [day, all.days[day] ?? []])),
    cut: carded.filter((_, i) => got[i].cut),
  };
}
