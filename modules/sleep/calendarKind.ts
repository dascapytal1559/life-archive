// The Sleep kind on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): each night a sleep tracker recorded as three events, when he got into bed, his
// sleep, and when he got out of bed (the captain: "I want to see in bed as an event separate to sleep, and then I want
// to see out of bed as a separate event to sleep as well"). In bed is a moment at its time, saying how long he had been
// awake ("In bed after 14hr day"); Out of bed a moment at its own. The sleep runs from when he fell asleep to when he
// woke (the captain: "I am imagining sleep is an event that occurs both on the day before as a sleep and on the next
// day just before waking up and both of these should link to the same event"), its words how long he slept ("Sleep
// 8.4hr"). The calendar's day closes at its morning's night (when he fell asleep, if he was still up at 06:00; when he
// woke, if before 06:00; else 06:00: src/dayCloses.ts), so a night's sleep is drawn twice: on the evening it began, at
// its start (after midnight, at the foot of that day), and at the top of the next morning at when he woke, there saying
// "Wake after 8.4hrs" (the captain: "next day's sleep event as "Wake after 9.5hrs""); a night that ended before 06:00
// (its day closes as he woke) and a nap are on one day alone. A nap (under three hours asleep, ../wire.ts's isNap) says "Nap" where a night says
// "Sleep". All three are cards of the night's one row (the Sleep table's, server/table.ts, pushed with the night's
// import, server/calendar.ts), each opening the night's drawer, which says the rest (the stages and vitals), and the
// night is counted once; but each is its own event (its `eventPart`, the calendar's eventOf): pointing at the sleep
// marks its two pieces alone, and pointing at In bed or Out of bed marks only itself. A night he was up in for half an
// hour or more (server/sleeps.ts's brokenNight) has a gap there: an Out of bed when he got up and a Back in bed when he
// lay down again, two more events of its row, so a night's lines say each time he was up. One short line each on the day's
// list and in the week's lanes, as a ritual done is. After the exercise module's Workouts (5), before rituals' Rituals
// (6): the body's, beside the workouts. No measure for the year: a night every night would shade every day alike.
// module.ts declares it (`calendar`, what the agents' door's calendar_day lists a day's nights by), and viewer.tsx with
// its look (viewer/calendar.css).

import { cardDay, cardOf, cardPart, lineText, rangeText, type CalendarEvent, type CalendarKind, type IconDrawing, type Row } from "life-archive/sdk/calendar.ts";
import { isNap } from "./wire.ts";

/** The four times of a night, in the order they come. */
export const SLEEP_TIMES = ["bed", "asleep", "woke", "up"] as const;
export type SleepTime = (typeof SLEEP_TIMES)[number];

/** Each time as the calendar, the table and the drawer say it. */
export const SLEEP_TIME_WORDS: Record<SleepTime, string> = { bed: "In bed", asleep: "Asleep", woke: "Woke", up: "Out of bed" };

/** A night's four times, ms; each null when the tracker has none. */
export type NightClock = Record<SleepTime, number | null>;

/**
 * Seconds as the hours these titles say: one decimal, and none when it rounds to a whole number ("9hr", "9.5hr",
 * "10hr", never "9.0hr"; the captain: "Time format change to 9[.5]hr, so dont show decimal if rounds to whole
 * number"). Null for a span too short to say in hours (under three minutes).
 */
export function hoursText(seconds: number): string | null {
  const tenths = Math.round(seconds / 360);
  return tenths > 0 ? `${tenths / 10}hr` : null;
}

/**
 * How long he had been awake when he lay down, as the Sleep table's Awake before says it: its hours and the word day
 * ("14hr day"; the captain: "In bed after 14hr day"), without the word when a nap's or a broken night's waking began
 * the count ("5hr"; the captain: "Nap resets day. Also remove the wording of “day” if naps."). Null with no count.
 */
export function awakeText(seconds: number | null, nap: boolean): string | null {
  const hours = seconds === null ? null : hoursText(seconds);
  return hours === null ? null : `${hours}${nap ? "" : " day"}`;
}

/** The sleep's title, and its words: how long he slept ("8.4hr"), none for a night with no time asleep. */
export const SLEEP_TITLE = "Sleep";

/** A nap's title in its place (../wire.ts's isNap: under three hours asleep), its words the same ("Nap 1.5hr"). */
export const NAP_TITLE = "Nap";

/**
 * What the sleep says at the top of the morning he woke (CalendarEvent's endTitle): how long he slept, in the hours its
 * title says with an s ("Wake after 9.5hrs", the captain: "next day's sleep event as "Wake after 9.5hrs""), plain
 * "Wake" for a night with no time asleep.
 */
export function wakeText(slept: string | null): string {
  return slept === null ? "Wake" : `Wake after ${slept}s`;
}

/**
 * A night's sleep, ms: from when he fell asleep to when he woke, the night's event. A night missing either end takes
 * the time beside it (in bed for asleep, out of bed for woke), and one with a single time is a moment at it; null for a
 * night with no time at all.
 */
export function sleepSpan(clock: NightClock): { from: number; to: number } | null {
  const from = clock.asleep ?? clock.bed ?? clock.woke ?? clock.up;
  if (from === null) return null;
  const to = clock.woke ?? clock.up ?? from;
  return { from, to: Math.max(from, to) };
}

/**
 * A night's row, ms: from its first card (nightCards: In bed, when it has one, else its sleep) to when he woke, so the
 * row and that card are on one day, and the row is read with it. Null for a night with no time at all.
 */
export function nightSpan(clock: NightClock): { from: number; to: number } | null {
  const sleep = sleepSpan(clock);
  return sleep === null ? null : { ...sleep, from: Math.min(clock.bed ?? sleep.from, sleep.from) };
}

/** A cell's time, ms, else null. */
const timeCell = (cell: unknown): number | null => (typeof cell === "number" ? cell : null);

/** A night's times, from its row in the Sleep table. */
export const clockOf = (row: Row): NightClock => ({ bed: timeCell(row.cells.bed), asleep: timeCell(row.cells.asleep), woke: timeCell(row.cells.woke), up: timeCell(row.cells.up) });

/**
 * The icons a night's events are drawn with on the calendar's timeline, in place of the Sleep kind's moon, so getting
 * into and out of bed look apart from the sleep (the captain: "in bed and out of bed get a bed icon or maybe sleeping
 * can get like a Z icon ... we just want these two to have different icons"): a bed, its headboard, pillow and covers,
 * for In bed and Out of bed; a large and a small Z for the sleep, on both of the days it is drawn.
 */
export const BED_ICON: IconDrawing = { path: "M3 6v13M3 14h18M21 14v5M3 17h18M11 14v-4h7a3 3 0 0 1 3 3v1M7 9.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" };
export const SLEEP_ICON: IconDrawing = { path: "M3 12h8l-8 9h8M14 4h6l-6 7h6" };

/** The parts of a night beside its sleep (CalendarEvent's `eventPart`), each its own event: In bed and Out of bed. */
export const BED_PART = "bed";
export const UP_PART = "up";

/** What a gap's end says, when he lay down again after being up in the night. */
export const BACK_TITLE = "Back in bed";

/** The parts a night's gap `n` (from 1) is drawn as, each its own event: when he got up, and when he lay down again. */
export const gapParts = (n: number): { up: string; back: string } => ({ up: `gap-${n}-up`, back: `gap-${n}-back` });

/** A night's gaps from its row's cell, JSON text of [from, to] pairs in ms (server/calendar.ts's facts, which write it); none when the row has none. */
export const gapsCell = (cell: unknown): Array<[number, number]> => (typeof cell === "string" ? (JSON.parse(cell) as Array<[number, number]>) : []);

/**
 * A night's cards (one row of the Sleep table), in the order they come: In bed, a moment at when he lay down, saying
 * how long he had been awake ("In bed after 14hr day", "In bed after 5hr" after a nap; the table's Awake before); his
 * sleep, from asleep to woke, saying how long he slept ("Sleep 8.4hr", "Nap 1.5hr" for a nap), and on the morning after
 * "Wake after 8.4hrs", which the calendar draws on each day it touches; and Out of bed, a moment at when he got up. In
 * bed and Out of bed only when the sleep neither begins nor ends at them (a night with no asleep begins its sleep at in
 * bed, one with no woke ends it at out of bed: the time is the sleep's). Each gap in the night adds an Out of bed at
 * its start and a Back in bed at its end, wherever it falls (before he fell asleep, in his sleep or after he woke).
 * None for a night with no time at all.
 */
export function nightCards(row: Row): CalendarEvent[] {
  const clock = clockOf(row);
  const span = sleepSpan(clock);
  if (span === null) return [];
  const kind = SLEEP_CALENDAR.kind;
  const seconds = typeof row.cells.slept === "number" ? row.cells.slept : 0;
  const slept = hoursText(seconds);
  const awake = typeof row.cells.awake === "string" && row.cells.awake !== "" ? `after ${row.cells.awake}` : null;
  const sleep: CalendarEvent = { ...cardOf(kind, row, span.from, (span.to - span.from) / 1000, null, isNap(seconds) ? NAP_TITLE : SLEEP_TITLE, [slept]), endTitle: wakeText(slept), dotIcon: SLEEP_ICON };
  const bed = clock.bed !== null && clock.asleep !== null ? [{ ...cardPart(cardOf(kind, row, clock.bed, 0, null, SLEEP_TIME_WORDS.bed, [awake]), BED_PART), dotIcon: BED_ICON }] : [];
  const up = clock.up !== null && clock.woke !== null ? [{ ...cardPart(cardOf(kind, row, clock.up, 0, null, SLEEP_TIME_WORDS.up, []), UP_PART), dotIcon: BED_ICON }] : [];
  const gaps = gapsCell(row.cells.gaps).flatMap(([from, to], i) => {
    const parts = gapParts(i + 1);
    return [
      { ...cardPart(cardOf(kind, row, from, 0, null, SLEEP_TIME_WORDS.up, []), parts.up), dotIcon: BED_ICON },
      { ...cardPart(cardOf(kind, row, to, 0, null, BACK_TITLE, []), parts.back), dotIcon: BED_ICON },
    ];
  });
  return [...bed, sleep, ...gaps, ...up].toSorted((a, b) => a.at - b.at);
}

/** Every night's cards (the Sleep table's rows), in the order they come. */
export function sleepEvents(rows: readonly Row[]): CalendarEvent[] {
  return rows.flatMap(nightCards);
}

/**
 * The line under the Sleep chip's count: on a day, the sleep of each night begun on it, how long and from when to when
 * ("Sleep 8.4hr 11:40 pm – 7:05 am"); over several days (`daysBegin`, where the span's days begin), on how many. Its
 * In bed and Out of bed cards are the same nights: the sleeps alone say them.
 */
export function sleepNote(events: readonly CalendarEvent[], daysBegin: string | null): string {
  const sleeps = events.filter((event) => event.eventPart === undefined).toSorted((a, b) => a.at - b.at);
  if (sleeps.length === 0) return "No nights";
  if (daysBegin !== null) {
    const days = new Set(sleeps.map((sleep) => cardDay(sleep, daysBegin))).size;
    return `On ${days} ${days === 1 ? "day" : "days"}`;
  }
  return sleeps.map((sleep) => `${lineText(sleep)} ${rangeText(sleep.at, sleep.until)}`).join(" · ");
}

export const SLEEP_CALENDAR: CalendarKind = {
  kind: "sleep",
  label: "Sleep",
  one: "night",
  many: "nights",
  icon: "moon",
  // After the exercise module's Workouts (5), before rituals' Rituals (6).
  order: 5.5,
  cards: { of: (rows) => sleepEvents(rows), overnight: true, line: true, note: sleepNote },
  listedAs: "night's sleep or nap (when he got into bed, fell asleep, woke and got out of bed, and how long he slept)",
  adds: "each night's sleep and each nap (in bed, asleep, woke, out of bed)",
};
