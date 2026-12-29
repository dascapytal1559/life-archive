// A habit's time of day (TimeOfDay.tsx draws it), the captain's: "a time of day graph for any given habit when I click
// into it ... if it doesn't have time of day, we don't need to show it." Its arithmetic, plain: each time the habit was
// done at a known time, placed in its ritual day, which runs from 06:00 to 06:00 (so a magnesium taken at 01:18 is late
// in its evening's day, not early in the next) until a morning's sleep moves a close (src/dayCloses.ts: a day that closed
// at 07:31 keeps a doing at 07:04, one that opened at 05:48 a doing at 05:55), the days with no time left out; how many
// there are, their middle half and median, half-hour bins, and the minutes and days a habit's plot spans.
//
// Every known time counts the same, a time he stated and his message's arrival ("time told") alike: his pick of the
// treatments (take B with T2, 25 November 2026). How each is known stays in its words, as his rule for times keeps it.
//
// A time is read from rituals' own instant as its wall clock (rituals writes each with its zone's offset), so a day's
// minutes are the clock's, whatever zone the page is opened in.

import type { HabitBasis, RitualsDashboard } from "../wire.ts";

/** A day's minutes, from its 06:00: 0 is 06:00 that morning, 1080 midnight, 1439 05:59 the next morning; a day a sleep closed later runs past it (1504 is 07:04), one that opened earlier below 0. */
export const DAY_MINUTES = 1440;
/** Where a ritual day begins on the clock, in minutes after midnight. */
const DAY_START = 6 * 60;
/** Where midnight falls in a ritual day. */
export const MIDNIGHT = DAY_MINUTES - DAY_START;
/** How long a bin is, in minutes: half an hour. */
export const BIN_MINUTES = 30;
/**
 * The widest a ritual day can run, in its minutes: from the midnight its date begins to noon the next day, as no close is
 * at or before a date's midnight or later than its noon (src/dayCloses.ts), and rituals' store files no later while a
 * morning is still tentative.
 */
const EARLIEST = -DAY_START;
const LATEST = DAY_MINUTES + 12 * 60 - DAY_START;
/** A span of more days than this opens on its latest weeks, with all of them a switch away. */
export const RECENT_DAYS = 12 * 7;

/** One doing of a habit at a known time: its ritual date, its minute in that day, and how the time is known. */
export interface HabitTime {
  readonly date: string;
  readonly minute: number;
  readonly basis: Exclude<HabitBasis, "unknown">;
}

const utcDay = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

/** The days from `from` to `to` (YYYY-MM-DD), negative when `to` is earlier. */
export const daysBetween = (from: string, to: string): number => Math.round((utcDay(to) - utcDay(from)) / 86_400_000);

/**
 * Where an instant rituals gives (2026-11-24T01:31:00+11:00) falls in the ritual day `date`, in minutes from its 06:00;
 * null when no day `date` could hold it (a time rituals would never file there) or it cannot be read. Which close held
 * it is rituals' to say, as it filed it: the page reads no closes here.
 */
export function minuteOf(date: string, doneAt: string): number | null {
  const at = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(doneAt);
  if (!at) return null;
  const minute = daysBetween(date, at[1]!) * DAY_MINUTES + Number(at[2]) * 60 + Number(at[3]) - DAY_START;
  return minute >= EARLIEST && minute <= LATEST ? minute : null;
}

/**
 * The known times of one row of the Daily tab, oldest first: a habit's from the dashboard's `times`, a temporary
 * check's from its own ticked days (`key` is the row's, a habit's id or a check's).
 */
export function timesOf(dashboard: Pick<RitualsDashboard, "times" | "attachments">, key: string): HabitTime[] {
  const known: Array<{ date: string; done_at: string; basis: HabitBasis | null }> = [
    ...dashboard.times.filter((time) => time.habit === key),
    ...(dashboard.attachments.items.find((item) => item.id === key)?.days ?? []).flatMap((day) =>
      day.status === "done" && day.done_at !== null ? [{ date: day.date, done_at: day.done_at, basis: day.basis }] : [],
    ),
  ];
  const times: HabitTime[] = [];
  for (const time of known) {
    if (time.basis === null || time.basis === "unknown") continue;
    const minute = minuteOf(time.date, time.done_at);
    if (minute !== null) times.push({ date: time.date, minute, basis: time.basis });
  }
  return times.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.minute - b.minute));
}

/** The value a share `q` of the way through `sorted`, between its neighbours. */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const below = Math.floor(at);
  const above = Math.ceil(at);
  return sorted[below]! + (sorted[above]! - sorted[below]!) * (at - below);
}

/** Where a habit's times sit in its day: the middle half (from a quarter of the way to three quarters) and the median. */
export interface Spread {
  readonly count: number;
  readonly from: number;
  readonly median: number;
  readonly to: number;
  readonly earliest: number;
  readonly latest: number;
}

/** The spread of `times`, or null for none. */
export function spreadOf(times: readonly HabitTime[]): Spread | null {
  if (times.length === 0) return null;
  const sorted = times.map((time) => time.minute).sort((a, b) => a - b);
  return { count: sorted.length, from: quantile(sorted, 0.25), median: quantile(sorted, 0.5), to: quantile(sorted, 0.75), earliest: sorted[0]!, latest: sorted.at(-1)! };
}

/** A minute of the ritual day on the clock: 1110 is "00:30". */
export function clockText(minute: number): string {
  const clock = (Math.round(minute) + DAY_START) % DAY_MINUTES;
  return `${String(Math.floor(clock / 60)).padStart(2, "0")}:${String(clock % 60).padStart(2, "0")}`;
}

/** Whether a minute of the ritual day is after midnight (its day still the evening before's). */
export const afterMidnight = (minute: number): boolean => minute >= MIDNIGHT;

/** Whether a minute of the ritual day is past the next morning's 06:00, on a day that morning's sleep closed later. */
export const nextMorning = (minute: number): boolean => minute >= DAY_MINUTES;

/** To five minutes, a time before the 06:00 close kept before it, so it is never said as the next day's 06:00. */
const toFive = (minute: number) => (minute < DAY_MINUTES ? Math.min(DAY_MINUTES - 5, Math.round(minute / 5) * 5) : Math.round(minute / 5) * 5);

/** The spread in a line: "Usually 18:25–01:05", each end to five minutes; "At 23:50" when they meet. */
export function usuallyText(spread: Spread): string {
  const from = toFive(spread.from);
  const to = toFive(spread.to);
  return from === to ? `At ${clockText(from)}` : `Usually ${clockText(from)}–${clockText(to)}`;
}

/** How many days `times` fall on: a day done twice at known times is one. */
export const timedDays = (times: readonly HabitTime[]): number => new Set(times.map((time) => time.date)).size;

/** How many of the done days the graph is drawn from: "50 of 95 done days have a time". */
export function coverageText(times: readonly HabitTime[], doneDays: number): string {
  const timed = timedDays(times);
  const done = Math.max(timed, doneDays);
  return `${timed} of ${done} done ${done === 1 ? "day has" : "days have"} a time`;
}

/** The minutes a plot runs over, from `from` to before `to`. */
export interface PlotSpan {
  readonly from: number;
  readonly to: number;
}

/**
 * The minutes a plot of `times` runs over: the day's 06:00 to the next 06:00, widened to the whole hour that holds a time
 * kept before its 06:00 (a day that opened earlier) or from the next 06:00 on (a day that closed later).
 */
export function plotSpanOf(times: readonly HabitTime[]): PlotSpan {
  let from = 0;
  let to = DAY_MINUTES;
  for (const time of times) {
    from = Math.min(from, Math.floor(time.minute / 60) * 60);
    if (time.minute >= DAY_MINUTES) to = Math.max(to, (Math.floor(time.minute / 60) + 1) * 60);
  }
  return { from, to };
}

/** The times in half-hour bins over `span`: 48 counts over the day's 06:00 to 06:00, the first from `span.from`. */
export function binsOf(times: readonly HabitTime[], span: PlotSpan = { from: 0, to: DAY_MINUTES }): number[] {
  const bins = Array.from({ length: (span.to - span.from) / BIN_MINUTES }, () => 0);
  for (const time of times) bins[Math.floor((time.minute - span.from) / BIN_MINUTES)]! += 1;
  return bins;
}

/** A due-by time ("00:00") as a minute of the ritual day, or null for none: "06:00" is the day's close, its last minute. */
export function dueMinuteOf(dueBy: string | null): number | null {
  const at = dueBy === null ? null : /^(\d{2}):(\d{2})$/.exec(dueBy);
  if (!at) return null;
  return ((Number(at[1]) * 60 + Number(at[2]) - DAY_START + DAY_MINUTES - 1) % DAY_MINUTES) + 1;
}

/** The days a plot of `times` spans, newest first: from its latest day back to its oldest, or to `RECENT_DAYS` of them when `recent`. */
export function plotDays(times: readonly HabitTime[], recent: boolean): string[] {
  if (times.length === 0) return [];
  const last = times.at(-1)!.date;
  const span = daysBetween(times[0]!.date, last) + 1;
  const shown = recent ? Math.min(span, RECENT_DAYS) : span;
  const day = new Date(utcDay(last));
  const days: string[] = [];
  for (let i = 0; i < shown; i += 1) {
    days.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return days;
}

/** Whether a plot of `times` spans more days than it opens on, so offers its whole span as a switch. */
export const spansMore = (times: readonly HabitTime[]): boolean => times.length > 0 && daysBetween(times[0]!.date, times.at(-1)!.date) + 1 > RECENT_DAYS;

/** How a time is known, in his words for it. */
export const BASIS_WORDS: Record<HabitTime["basis"], string> = { user_stated: "as stated", message_received: "time told", data_recorded: "from recorded data" };
