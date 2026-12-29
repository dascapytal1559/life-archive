// The Calendar's day (DayView.tsx draws it): the calendar's building block ("it
// should almost feel like a time machine where I can go through moment by moment and I can see some summaries up
// top"). Pure, so day.test.ts holds it: the day event by event, in time order, with no hours drawn and no empty
// stretch ("on the days that I have a lot of spacing, I don't need to see that"): each card its kind draws on the day
// from its start, one begun the night before at the top, the day running from where its days begin (as the day before
// closes, 06:00 until its night settles it, so its small hours come last), then what is on the day with no time, a section of its own under the day's line;
// where the present falls among them on today; stepping from one to the next; and the counts in the kind chips over
// it, a day's, a week's or a month's (a count a kind on, by its total of the day rows or by its cards). A kind with no
// cards is never a moment (by the captain's word the calendar never says when he messaged: "dont document messages in
// calendar", "dont show when exactly"), nor one whose cards are never drawn: the day counts them.

import type { CSSProperties } from "react";
import { dayStartBy } from "../../../src/calendarDay.ts";
import { countText, lengthText, timeText } from "../../format.ts";
import type { DayRow } from "../../wire.ts";
import { allDayDates, cardsOfKinds, countValue, daysOf, rowCount, inTheLanes, onTheDay, type CalendarEvent, type Tally, type Timed } from "./calendar.ts";
import { detailParts, type CalendarKind } from "./kind.ts";

/** An event's kind or title, when it has one, for ordering those with no time. */
const wordOf = (event: Timed, key: "kind" | "title") => {
  const word = (event as Partial<Record<typeof key, unknown>>)[key];
  return typeof word === "string" ? word : "";
};

/** A row of the day's list: its event, and whether it began on an earlier day (a call over midnight). */
export interface DayItem<E extends Timed = CalendarEvent> {
  event: E;
  before: boolean;
}

/**
 * When a row of a day's list is drawn: when its event began, or for one begun the day before that says what it is
 * there in words of its own (its `endTitle`: a night's sleep, "Wake after 9.5hrs"), when it ended. The time beside it
 * (DayList.tsx, WeekList.tsx), its place in the list, and the quiet before and after it are this time's.
 */
export const drawnAt = ({ event, before }: DayItem<Timed>): number => (before && !event.allDay && event.endTitle ? event.until : event.at);

/**
 * What a row of the day's or the week's list says (DayList.tsx and DayView.tsx, WeekList.tsx), one rule for every kind
 * (the captain, 2 Dec 2026: "timestamp in his own line, the activity in its own line, and then if the note has two
 * sections, then it needs its own line in the third line such as running five point eight kilometers and fifty six
 * minutes or phone calls with platform and duration ... But if it's like plank Plank with a duration. That duration is
 * like a note, and that can technically be in the second line"):
 * - `when`, its time alone: when it began; begun the day before, until when ("Until 7:12 am"), or when it ended for
 *   one with words of its own there (drawnAt); none for one with no time. Never how long it ran, never a range: the
 *   week draws it as its first line, and the day in its column of times.
 * - `title`, what happened (begun the day before, the words it has there in its place: "Wake after 9.5hrs"), with
 *   `aside` beside it when its details are one part ("Plank" "1:14", "Gym push" "49 min").
 * - `under`, its details of two parts or more on a line of their own ("5.8 km · 56 min", "WhatsApp · 5 min").
 * - `foldedIn`, the cards drawn inside it (calendar.ts's foldParts: a plan he went to that was this hangout), each its
 *   title on a line of its own under the rest, with its kind's icon.
 * - `words`, all of it in one line, for its label and its tooltip: in the order the week's card shows it, its time
 *   first, so its name holds the words a card shows in their order (WCAG 2.5.3, label in name: what a speech user
 *   reads on it reaches it; axe's label-content-name-mismatch holds it).
 */
export interface RowWords {
  when: string | null;
  title: string;
  aside: string | null;
  under: string | null;
  foldedIn: ReadonlyArray<{ key: string; kind: string; title: string }>;
  words: string;
}

export function rowWords(item: DayItem<Timed & Pick<CalendarEvent, "title" | "detail" | "details" | "foldedIn">>): RowWords {
  const { event, before } = item;
  const ending = before && !event.allDay && event.endTitle ? event.endTitle : null;
  const when = event.allDay ? null : before && ending === null ? `Until ${timeText(event.until)}` : timeText(drawnAt(item));
  const details = ending === null ? detailParts(event) : [];
  const title = ending ?? event.title;
  const told = before && ending === null && !event.allDay ? `From the day before, until ${timeText(event.until)}` : when;
  const foldedIn = ending === null ? (event.foldedIn ?? []).map((part) => ({ key: part.key, kind: part.kind, title: part.title })) : [];
  return {
    when,
    title,
    aside: details.length === 1 ? details[0] : null,
    under: details.length > 1 ? details.join(" · ") : null,
    foldedIn,
    words: [told, title, ...details, ...foldedIn.map((part) => part.title)].filter(Boolean).join(" · "),
  };
}

/**
 * The day event by event, the day beginning at `begins` (HH:MM): every event at a time that is on the day (begun on it,
 * or begun earlier and still going at its start), by when it is drawn (drawnAt: when it began, or when it ended for one
 * begun the day before that says so), then when it ended; then those with no time on it (by kind, then title), after
 * the day's line and apart from it (untimedFrom), never read as having come later (the captain, 5 Dec 2026: "render
 * our calendar's untimed events of the day ... after the timeline instead of before ... it should be clear that it's
 * like 2 sections").
 */
export function dayListOf<E extends Timed>(events: readonly E[], day: string, begins: string): DayItem<E>[] {
  const start = dayStartBy(day, begins);
  const allDay = events
    .filter((event) => {
      if (!event.allDay) return false;
      const [first, last] = allDayDates(event);
      return first <= day && day <= last;
    })
    .toSorted((a, b) => wordOf(a, "kind").localeCompare(wordOf(b, "kind")) || wordOf(a, "title").localeCompare(wordOf(b, "title")) || a.key.localeCompare(b.key));
  const timed = events
    .filter((event) => {
      if (event.allDay) return false;
      const [first, last] = daysOf(event, begins);
      return first <= day && day <= last;
    })
    .map((event) => ({ event, before: event.at < start }))
    .toSorted((a, b) => drawnAt(a) - drawnAt(b) || a.event.until - b.event.until || a.event.key.localeCompare(b.event.key));
  return [...timed, ...allDay.map((event) => ({ event, before: allDayDates(event)[0] < day }))];
}

/**
 * Where a day's list (dayListOf) parts its rows at a time from those with no time, which the lists draw as a section
 * of their own under the day's line, a dotted rule between (DayList.tsx, WeekList.tsx): the index of its first row with
 * no time, or null when it has rows of only one sort and so nothing to part.
 */
export function untimedFrom(items: readonly DayItem<Timed>[]): number | null {
  const at = items.findIndex((item) => item.event.allDay);
  return at > 0 ? at : null;
}

/** A day of the week's list: the day, and its events one by one (dayListOf). */
export interface WeekDay<E extends Timed = CalendarEvent> {
  day: string;
  items: DayItem<E>[];
}

/**
 * The week event by event (WeekList.tsx draws it): each of `days` its own list, as the day's is ordered (dayListOf), so
 * an event over midnight is on each day it touches, begun the day before at the top of the next.
 */
export function weekListOf<E extends Timed>(events: readonly E[], days: readonly string[], begins: string): WeekDay<E>[] {
  return days.map((day) => ({ day, items: dayListOf(events, day, begins) }));
}

/** Each kind's of `kinds`, by its key. */
const byKey = (kinds: readonly CalendarKind[]) => new Map(kinds.map((kind) => [kind.kind, kind]));

/**
 * The Events week split, of the cards shown and the kinds `kinds`: its lanes (each day's cards drawn as moments, one by
 * one) and, for each kind whose cards go to a row of its own over the lanes (`shown: "row"`), each day's cards of it in
 * the same order (by their time, then those with no time), by its key, then by day; the day keeps them among its
 * moments.
 */
export function weekOf(events: readonly CalendarEvent[], days: readonly string[], begins: string, kinds: readonly CalendarKind[]): { lanes: WeekDay[]; rows: Record<string, Record<string, DayItem[]>> } {
  const of = byKey(kinds);
  const rows = kinds
    .filter((kind) => kind.cards?.shown === "row")
    .map((kind) => [kind.kind, Object.fromEntries(weekListOf(events.filter((event) => event.kind === kind.kind), days, begins).map((d) => [d.day, d.items]))] as const);
  const lanes = events.filter((event) => {
    const kind = of.get(event.kind);
    return kind !== undefined && inTheLanes(kind);
  });
  return { lanes: weekListOf(lanes, days, begins), rows: Object.fromEntries(rows) };
}

/** "Wall sit 1:15", "Diary": a card drawn as one line (its kind's `line`), its title and its words together. */
export function lineText(event: CalendarEvent): string {
  return [event.title, ...detailParts(event)].join(" ");
}

/**
 * Whether the day draws a row as one short line (DayList's is-line rows): a card of a kind drawn so (its `line`: a
 * ritual, a moment and not a span; the captain: "Ritual items should be a lot shorter. One line even"). Every other
 * card is its whole card, as tall as its words, however short it ran.
 */
export function isLineRow(event: CalendarEvent, kinds: readonly CalendarKind[]): boolean {
  return byKey(kinds).get(event.kind)?.cards?.line === true;
}

/** The archive's day as its list, of the kinds `kinds`: the cards their kinds draw on the day (dayListOf), never a kind's whose cards are never drawn. */
export function momentsOf(events: readonly CalendarEvent[], day: string, begins: string, kinds: readonly CalendarKind[]): DayItem[] {
  return dayListOf(cardsOfKinds(events, kinds.filter(onTheDay)), day, begins);
}

/**
 * Where the present goes in the day's list (`now`, on today alone): before the first event at a time that begins after
 * it, or after the last when none does, still on the day's line, above those with no time (dayListOf puts them last);
 * null on another day or with nothing at a time.
 */
export function nowIndex(items: readonly DayItem<Timed>[], now: number | null): number | null {
  const timed = items.filter((item) => !item.event.allDay).length;
  if (now === null || timed === 0) return null;
  const next = items.findIndex((item) => !item.event.allDay && drawnAt(item) > now);
  return next === -1 ? timed : next;
}

/** The moment `by` along from `at` (an index among `count`, or null for none yet): down from none is the first, up the last; it stops at either end. */
export function stepMoment(at: number | null, by: number, count: number): number | null {
  if (count === 0) return null;
  if (at === null) return by > 0 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, at + by));
}

/** What a day, a week or a month is read as: its cards, and each day's rows in the calendar (the days counted). */
export interface DayRead {
  events: readonly CalendarEvent[];
  days: ReadonlyArray<readonly DayRow[]>;
}

/** The time `events` took in all, seconds; a moment counted once however many it overlaps. */
const lengthOf = (events: readonly CalendarEvent[]) => events.reduce((sum, event) => sum + event.length, 0);

/** The line under a count of cards whose kind says none of its own: how long they took in all ("25 min in all", "No calls"). */
const timeNote = (events: readonly CalendarEvent[], what: string) => (events.length === 0 ? `No ${what}` : lengthOf(events) > 0 ? `${lengthText(lengthOf(events))} in all` : "No length kept");

/**
 * What the kind chips count on a day, a week or a month (the year's are year.ts's yearTally): a count for each kind on,
 * `kinds`, of `read`, with the line under it in the chip's title: a kind's total of the days' rows (its line its own,
 * or none: a space, which the chip's title leaves out), else its rows (rowCount: a row drawn as several cards or
 * events once; its line its own, over its cards, given where the span's days
 * begin when it is of several, `daysBegin`; or how long they took in all).
 */
export function spanTally(read: DayRead, kinds: readonly CalendarKind[], daysBegin: string | null = null): Tally {
  const out: Tally = {};
  for (const kind of kinds) {
    if (kind.total) {
      const total = read.days.reduce((sum, rows) => sum + kind.total!.of(rows), 0);
      out[kind.kind] = { label: kind.total.label, value: countValue(kind, total), note: kind.total.note?.(read.days) ?? " " };
    } else if (kind.cards) {
      const events = read.events.filter((event) => event.kind === kind.kind);
      out[kind.kind] = { label: kind.label, value: countText(rowCount(events)), note: kind.cards.note?.(events, daysBegin) ?? timeNote(events, kind.many) };
    }
  }
  return out;
}

/**
 * What a day with no moment says, once, in one plain line ("Nothing on this day."): every kind drawn on the day on,
 * nothing happened; some off (`hiding`, the chips), nothing is shown, which says no more than it knows.
 */
export function noMomentsText(hiding: boolean): string {
  return hiding ? "Nothing shown on this day." : "Nothing on this day.";
}

/** Whether a kind drawn on the day, of every kind `all`, is off (not among `on`): a day's moments of it are not shown. */
export function hidesMoments(all: readonly CalendarKind[], on: readonly CalendarKind[]): boolean {
  return all.some((kind) => onTheDay(kind) && !on.some((shown) => shown.kind === kind.kind));
}

/**
 * Whether `day` is still to come against `today` (the calendar's own, its days running 06:00 to 06:00 until a night settles them): such a day
 * shows no "Nothing", only what has not happened yet ("if a day is in the future, don't show nothing").
 */
export function isFutureDay(day: string, today: string): boolean {
  return day > today;
}

/**
 * The extra space, px, after a quiet of `ms`: 4 px at an hour and 4 px more for each doubling, smoothly in between
 * (1 h 4, 2 h 8, 4 h 12, 8 h 16, 16 h 20; the captain: "gap: 1hr=4px 2=8 4=12 8=16 16=20", then "smoothly is good. I
 * just wanted the exponential scale"). None under an hour: the list's own spacing.
 */
export function idleGap(ms: number): number {
  const hours = ms / 3_600_000;
  return hours < 1 ? 0 : 4 + 4 * Math.log2(hours);
}

/**
 * The quiet before each row of a day's list and before the present among them (`now`, on today alone, null elsewhere),
 * the one walk idleRows and idleNow read: a row's is idleGap of the time from the end of every earlier row at a time
 * (its start plus how long it ran; its start when it has no length) to when it is drawn (drawnAt), the present's the
 * same to `now`, and the row after the present counts its quiet from the present if that is later than the rows
 * before ended. An overlapping row, the first at a time and those with no time get 0.
 */
function quiet(items: readonly DayItem<Timed>[], now: number | null): { rows: number[]; now: number } {
  const present = now === null ? null : nowIndex(items, now);
  let ended: number | null = null;
  let atNow = 0;
  const rows = items.map((item, i) => {
    if (present === i) {
      atNow = ended === null ? 0 : idleGap(now! - ended);
      ended = Math.max(ended ?? now!, now!);
    }
    const { event } = item;
    if (event.allDay) return 0;
    const at = drawnAt(item);
    const gap = ended === null ? 0 : idleGap(at - ended);
    ended = Math.max(ended ?? event.until, event.until, at);
    return gap;
  });
  if (present === items.length && now !== null) atNow = ended === null ? 0 : idleGap(now - ended);
  return { rows, now: atNow };
}

/**
 * How far each row of a day's list sits apart from the one before, px (the day's and the week's lists draw the space
 * as --idle-gap): by idleGap of the quiet between when it is drawn (drawnAt) and the end of every earlier row at a
 * time (its start plus how long it ran; its start when it has no length), the present (`now`, on today) counted as a
 * point on the same scale: the row after it is apart from it by the quiet since it, not from the row before. An
 * overlapping row, the first at a time and those with no time get 0.
 */
export function idleRows(items: readonly DayItem<Timed>[], now: number | null = null): number[] {
  return quiet(items, now).rows;
}

/** How far the present, `now`, sits apart from the row above it, px: by idleGap of the quiet since the last row at a time ended (idleRows); 0 with none above it or under an hour. */
export function idleNow(items: readonly DayItem<Timed>[], now: number): number {
  return quiet(items, now).now;
}

/** A row's, or the present's, extra room above it as the stylesheets' --idle-gap (the day's and the week's lists style it so); none for 0. */
export const idleStyle = (px: number): CSSProperties | undefined => (px ? ({ "--idle-gap": `${px}px` } as CSSProperties) : undefined);
