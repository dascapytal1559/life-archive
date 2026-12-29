// The Calendar view's arithmetic of cards and counts (CalendarView.tsx draws it; its days and their words are
// dates.ts's, its address state.ts's, the day's list day.ts's and the year's year.ts's). Everything here is pure, so
// calendar.test.ts holds it, and knows no kind by name: each kind is a declaration (kind.ts, listed by kinds.ts) saying
// how its table's rows become cards, whether they may have no time or run over days, where they are drawn, and what
// it counts of the calendar's day rows. Here: which kinds the server serves, what a kind's table is asked for and
// from when, the day a card is on (by the archive's clock, split where its days begin: on Events, as each day closes, at 06:00 until its night settles it), what a
// month's days hold (each kind on counted, by its total or its cards: "lets rename llm sessions to agent messages"),
// how a count is said, and a face's letters and tint.

import { dayKeyBy } from "../../../src/calendarDay.ts";
import { addDays, dayKey, dayStart, LOCALE } from "../../../src/time.ts";
import { NO_FILTERS, type DayRow, type Filters } from "../../wire.ts";
import { countText } from "../../format.ts";
import { lookClass, type CalendarEvent, type CalendarKind } from "./kind.ts";

export { CALENDAR_PATH } from "../eventsPaths.ts";
export type { CalendarEvent } from "./kind.ts";

/**
 * The kinds the calendar can show with the server's tabs `tabs` (/life-archive/api/kinds): a kind with no cards (a
 * day's total alone) always, and each kind of card whose tab the server has. A module's tab goes with the module
 * (Workouts is exercise's), so with it switched off its chip is not shown and its rows are not asked for; a module's
 * own kinds, a day's total alone among them (friend map's Messages), are declared only while it is on.
 */
export const kindsServed = <K extends CalendarKind>(kinds: readonly K[], tabs: readonly string[]): K[] => kinds.filter((kind) => !kind.cards || tabs.includes(kind.kind));

/** A count as the calendar says it: its name, its number, and the line under it ("Messages", "85", "With 6 people"). */
export interface Count {
  label: string;
  value: string;
  note: string;
}

/**
 * What the kind chips count on the day, the week, the month or the year (the captain: "we can just combine the count.
 * Into the filter chips"): a count for each kind on, by its key, in its chip, the line under it in the chip's title.
 */
export type Tally = Partial<Record<string, Count>>;

/** Whether the day's list draws a kind's cards (at their time, or with none at the top): every kind of card but one never drawn. */
export const onTheDay = (kind: CalendarKind): boolean => kind.cards !== undefined && kind.cards.shown !== "none";

/** Whether the week draws a kind's cards in its days' lanes: those drawn as moments, not those handed to a row of their own. */
export const inTheLanes = (kind: CalendarKind): boolean => kind.cards !== undefined && (kind.cards.shown ?? "moments") === "moments";

/** How far before the days shown a card over several days is looked for: one begun longer ago is not shown on them. */
export const SPAN_LOOKBACK_DAYS = 31;

/**
 * Where the calendar reads a kind's rows from for days beginning on `first` (whose calendar day begins at `from`): a
 * kind whose cards may have no time, kept at its date's midnight before that day's 06:00, from the first date's
 * midnight; one whose cards run over several whole days from SPAN_LOOKBACK_DAYS before, so one begun before the
 * first is still on the days it runs over; one whose cards run overnight from the date before's midnight, so one begun
 * the evening before the first is drawn at its top.
 */
export function readFrom(kind: CalendarKind, first: string, from: number): number {
  if (kind.cards?.spanning) return dayStart(addDays(first, -SPAN_LOOKBACK_DAYS));
  if (kind.cards?.overnight) return dayStart(addDays(first, -1));
  return kind.cards?.dated ? dayStart(first) : from;
}

/** What a kind's table is asked for over [from, to): its rows there, as its menu's ticks `ticked` choose (its `choices`). */
export function kindFilters(kind: CalendarKind, from: number, to: number, ticked: ReadonlySet<string>): Filters {
  return { ...NO_FILTERS, from, to, choices: kind.cards?.choices?.(ticked) ?? {} };
}

/** What the day and the week order: a card's key, when it begins and ends, whether it is on its day with no time, and what a later day's piece of it says (CalendarEvent's). */
export type Timed = Pick<CalendarEvent, "key" | "at" | "until" | "allDay" | "endTitle">;

/** What a card in the week's list shows: CalendarEvent's words, its kind a class (cal-card--<kind>) and its icon (WeekList.tsx's iconOf), the event it is of (eventOf), and the cards drawn inside it (foldParts). */
export type ListEvent = Timed & Pick<CalendarEvent, "title" | "detail" | "details" | "length" | "people" | "others" | "row" | "eventPart" | "cardLook" | "foldedIn"> & { kind: string };

/**
 * The row a card is of (`<kind>:<id>`): whose drawer it opens, which the address's open= names, and what a kind's count
 * counts, once however many cards and events it is drawn as.
 */
export const rowOf = (card: Pick<CalendarEvent, "row">): string => `${card.row.kind}:${card.row.id}`;

/**
 * The event a card is of: its row (rowOf), and the part of it when its kind draws several events of one row (a night's
 * In bed and Out of bed, `:<part>`, beside its sleep, the row's own). Every card of one event is one event, however
 * many places it is drawn in: the pieces of one over a day's end (a call over midnight, a night's sleep, on the evening
 * it began and the next morning). Pointing at one of them marks them all, and opening one lights them all
 * (WeekList.tsx, DayView.tsx); another event of the same row is neither marked nor lit (the captain: "I want to see in
 * bed as an event separate to sleep").
 */
export const eventOf = (card: Pick<CalendarEvent, "row" | "eventPart">): string => `${rowOf(card)}${card.eventPart ? `:${card.eventPart}` : ""}`;

/** How many rows `cards` are of (rowOf): what a kind's count counts, so a row drawn as several cards or events is one (a night, not its In bed, sleep and Out of bed). */
export const rowCount = (cards: readonly Pick<CalendarEvent, "row">[]): number => new Set(cards.map(rowOf)).size;

/** Each row's first card (rowOf; the earliest), of `cards`. */
function firstCards<E extends Pick<CalendarEvent, "row" | "at">>(cards: readonly E[]): Map<string, E> {
  const first = new Map<string, E>();
  for (const card of cards) {
    const key = rowOf(card);
    const had = first.get(key);
    if (!had || card.at < had.at) first.set(key, card);
  }
  return first;
}

/**
 * The day a card is on, days beginning at `begins` (HH:MM): the one it begins on, or for one with no time (kept at its
 * date's midnight) its date, whenever its days begin.
 */
export function cardDay(event: Pick<Timed, "at" | "allDay">, begins: string): string {
  return event.allDay ? dayKey(event.at) : dayKeyBy(event.at, begins);
}

/**
 * The dates a card with no time is on: its date, or for one over several whole days (until past its date's end) each
 * date from its first to its last.
 */
export function allDayDates(event: Pick<Timed, "at" | "until">): [first: string, last: string] {
  return [dayKey(event.at), dayKey(Math.max(event.at, event.until - 1))];
}

/**
 * Whether a card is on any of `days` (beginning at `begins`): the day it begins on, or for one with no time over several
 * dates, any of them.
 */
export function onAnyDay(event: Timed, days: readonly string[], begins: string): boolean {
  if (!event.allDay) return days.includes(cardDay(event, begins));
  const [first, last] = allDayDates(event);
  return days.some((day) => first <= day && day <= last);
}

/**
 * The cards counted on any of `days` (beginning at `begins`): every card of each row whose first card is on one of
 * them (onAnyDay), so a row drawn as several cards over a day's end (a night: its in bed and its sleep on the
 * evening, its out of bed the next morning) is counted on the day it began alone. What a chip counts (day.ts's
 * spanTally) and the agents' door lists on a day.
 */
export function countedOn<E extends CalendarEvent>(cards: readonly E[], days: readonly string[], begins: string): E[] {
  const first = firstCards(cards);
  return cards.filter((card) => onAnyDay(first.get(rowOf(card))!, days, begins));
}

/**
 * Whether a card is drawn on any of `days` (beginning at `begins`): one that begins on them, one at a time begun before
 * the first and still going as it begins (a night's sleep, at the top of the first morning), and one with no time on any
 * of its dates. What it counts is onAnyDay's.
 */
export function drawnOnAnyDay(event: Timed, days: readonly string[], begins: string): boolean {
  if (event.allDay) return onAnyDay(event, days, begins);
  const [first, last] = daysOf(event, begins);
  return days.some((day) => first <= day && day <= last);
}

/**
 * What a span read keeps of `cards` for `days` (load.ts): every card of each row (rowOf) one of whose cards is
 * drawn on them (drawnOnAnyDay), so the views draw those on the days and the counts know where each event began
 * (countedOn: a night whose out of bed alone falls on the first day is the evening before's).
 */
export function cardsForDays<E extends CalendarEvent>(cards: readonly E[], days: readonly string[], begins: string): E[] {
  const drawn = new Set(cards.filter((card) => drawnOnAnyDay(card, days, begins)).map(rowOf));
  return cards.filter((card) => drawn.has(rowOf(card)));
}

/**
 * The cards with each one that is part of another drawn inside it (the captain, 6 December 2026, of a carols plan on
 * his calendar and the hangout he logged that evening: "the hangout event is correct and the Google Calendar event
 * should be folded in to that"): a card whose `foldedInto` names the row of another card among them (by its row's id, its
 * row's own event: no eventPart) goes into that card's `foldedIn`, in the order they began, and is not drawn on its own,
 * the event's time and length standing; one whose event is not among them (its kind off, the event gone, or it a part
 * itself) stays an entry of its own. Done after the kinds are chosen (cardsOfKinds).
 */
export function foldParts<E extends CalendarEvent>(cards: readonly E[]): E[] {
  const hosts = new Map<string, E>();
  for (const card of cards) if (card.foldedInto === undefined && card.eventPart === undefined && !hosts.has(card.row.id)) hosts.set(card.row.id, card);
  const parts = new Map<string, E[]>();
  for (const card of cards) {
    const host = card.foldedInto === undefined ? undefined : hosts.get(card.foldedInto);
    if (host === undefined || host.row.id === card.row.id) continue;
    parts.set(host.key, [...(parts.get(host.key) ?? []), card]);
  }
  if (parts.size === 0) return [...cards];
  const folded = new Set([...parts.values()].flat());
  return cards.flatMap((card) => {
    if (folded.has(card)) return [];
    const its = parts.get(card.key);
    return its === undefined ? [card] : [{ ...card, foldedIn: its.toSorted((a, b) => a.at - b.at) }];
  });
}

/**
 * The cards of the kinds `kinds` (those whose chips are on), each that is part of another of them drawn inside it
 * (foldParts): the kinds chosen first, so a part whose event's kind is off stands on its own, and a part whose own kind
 * is off is not drawn inside its event; and none kept off the timeline (`offTimeline`), left out before the parts are
 * drawn inside their events, so a part of one stands on its own. What the day and the week draw; the counts read each
 * card of the kinds on on its own, a part counted as its own kind still, and those off the timeline too (CalendarView.tsx).
 */
export const cardsOfKinds = <E extends CalendarEvent>(cards: readonly E[], kinds: readonly Pick<CalendarKind, "kind">[]): E[] =>
  foldParts(cards.filter((card) => !card.offTimeline && kinds.some((kind) => kind.kind === card.kind)));

/**
 * The days a card touches, days beginning at `begins` (HH:MM), from the one it begins on to the one it ends on (a card
 * ending as a day begins ends the day before).
 */
export function daysOf(event: Timed, begins: string): [first: string, last: string] {
  return [dayKeyBy(event.at, begins), dayKeyBy(Math.max(event.at, event.until - 1), begins)];
}

/** The cards on `day` (beginning at `begins`): those that begin on it, and the all-day ones. */
export function onDay(events: readonly CalendarEvent[], day: string, begins: string): CalendarEvent[] {
  return events.filter((event) => cardDay(event, begins) === day).sort((a, b) => a.at - b.at);
}

/**
 * A day of the month at a glance: its events counted by kind (those that begin on it, each kind of card counted, none
 * at 0; a row drawn as several cards once: rowCount), the cards themselves by kind in the order they began (for who was at them), and its rows in the calendar (for
 * the kinds that count a total).
 */
export interface DayGlance {
  day: string;
  counts: Record<string, number>;
  cards: Record<string, CalendarEvent[]>;
  rows: readonly DayRow[];
}

/**
 * Each of `days` (beginning at `begins`) at a glance, of the kinds `kinds`: the cards that begin on it (one over a day's
 * end counted on its first day, as the day lists it), and one with no time over several dates on each of them, as the
 * day lists it too; and its rows (`rows`, by day).
 */
export function glancesOf(events: readonly CalendarEvent[], days: readonly string[], begins: string, rows: Readonly<Record<string, readonly DayRow[]>>, kinds: readonly CalendarKind[]): DayGlance[] {
  const carded = kinds.filter((kind) => kind.cards);
  const glances = days.map((day): DayGlance => ({
    day,
    counts: Object.fromEntries(carded.map((kind) => [kind.kind, 0])),
    cards: Object.fromEntries(carded.map((kind) => [kind.kind, []])),
    rows: rows[day] ?? [],
  }));
  for (const event of events.toSorted((a, b) => a.at - b.at)) {
    const [first, last] = event.allDay ? allDayDates(event) : [cardDay(event, begins), cardDay(event, begins)];
    for (const glance of glances.filter((g) => first <= g.day && g.day <= last)) (glance.cards[event.kind] ??= []).push(event);
  }
  // Each row counted on the day its first card is on (countedOn), its cards still each on their own day for who was at it.
  const first = firstCards(events);
  for (const glance of glances) {
    for (const [kind, cards] of Object.entries(glance.cards)) glance.counts[kind] = rowCount(cards.filter((card) => onAnyDay(first.get(rowOf(card))!, [glance.day], begins)));
  }
  return glances;
}

/** How strongly a day's total tints its cell: 0 for none, else 1 to 4 by its share of the busiest day, a quarter a step. */
export function shadeOf(messages: number, busiest: number): number {
  if (messages <= 0 || busiest <= 0) return 0;
  return Math.max(1, Math.ceil((4 * Math.min(messages, busiest)) / busiest));
}

/**
 * A count on a day's line: its kind (its key, for its colour) and its icon, the look its cards of the day all share (a
 * class, lookClass's: " is-unproven" for a day's plans none of which is confirmed; "" when they differ or have none), how
 * many, in words ("142 messages"), and its title, the words and the kind's who ("2 hangouts: Ada Sample, Bruno Example ·
 * Cleo Demo").
 */
export interface DayCount {
  kind: string;
  icon: CalendarKind["icon"];
  look: string;
  count: number;
  /** The count short enough for a month's day (its total's `format`, else lineCount's). */
  short: string;
  text: string;
  title: string;
}

/** "1 message", "12 messages": a count and its word. */
export const counted = (n: number, one: string, many: string) => `${n.toLocaleString(LOCALE)} ${n === 1 ? one : many}`;

/** "142 messages", "1 call", "37 sessions": a count of `kind` as a day's line and the year say it, its total's words or its own. */
export function countWords(kind: CalendarKind, n: number): string {
  const one = kind.total?.one ?? kind.one;
  const many = kind.total?.many ?? kind.many;
  return kind.total?.format ? `${kind.total.format(n)} ${n === 1 ? one : many}` : counted(n, one, many);
}

/** A kind's count as a figure for a chip or a year's month: its total's `format` when it has one, else the whole count. */
export const countValue = (kind: CalendarKind, n: number): string => kind.total?.format?.(n) ?? countText(n);

/** A kind's name over a count: its total's ("Agent messages"), or its own ("Calls"). */
export const countLabel = (kind: CalendarKind): string => kind.total?.label ?? kind.label;

/** How many of `kind` a day had: its total of the day's rows, or its cards. */
export const countOn = (glance: DayGlance, kind: CalendarKind): number => (kind.total ? kind.total.of(glance.rows) : (glance.counts[kind.kind] ?? 0));

/** How a day's count of `kind` is said, and its title with who it was with. */
function countOf(glance: DayGlance, kind: CalendarKind): DayCount {
  const count = countOn(glance, kind);
  const text = countWords(kind, count);
  const cards = glance.cards[kind.kind] ?? [];
  const who = kind.cards?.who?.(cards) ?? "";
  const look = cards[0]?.cardLook;
  return { kind: kind.kind, icon: kind.icon, look: look && cards.every((card) => card.cardLook === look) ? lookClass(cards[0]!) : "", count, short: kind.total?.format?.(count) ?? lineCount(count), text, title: who ? `${text}: ${who}` : text };
}

/**
 * A day's line: each of the kinds on, `kinds`, that it has, in their order (messages, calls, hangouts, agent messages,
 * workouts: "lets make hangouts into like a combined summary as well. just like the other events").
 */
export function dayCounts(glance: DayGlance, kinds: readonly CalendarKind[]): DayCount[] {
  return kinds.map((kind) => countOf(glance, kind)).filter((n) => n.count > 0);
}

const COMPACT = new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 });

/** A count on a day's line, short from a thousand on so they fit a cell's width: "193", "1.2K" (its title says it whole). */
export function lineCount(n: number): string {
  return n >= 1000 ? COMPACT.format(n) : String(n);
}

/** "142 messages · 2 calls · 1 hangout · 3 workouts": what a day holds, of the kinds on, for its cell's label. */
export function glanceText(glance: DayGlance, kinds: readonly CalendarKind[]): string {
  const parts = dayCounts(glance, kinds).map((n) => n.text);
  return parts.length === 0 ? "Nothing" : parts.join(" · ");
}

/** A face's letters: the first letter of the first two words ("AS" for Ada Sample), or the first character of a name in one word. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return [...words[0]][0].toUpperCase();
  return `${[...words[0]][0]}${[...words[1]][0]}`.toUpperCase();
}

/** A hue for a person's face, from their id, the same every time. */
export function hueOf(id: number): number {
  return (id * 137.508) % 360;
}
