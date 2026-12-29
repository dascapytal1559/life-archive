// The Events calendar's days and their words: when its days begin (as the day before closes: 06:00 until
// its night settles it, src/calendarDay.ts), its weeks (Monday
// first, ISO 8601's numbers), months and the month's grid of whole weeks, stepping a month, and how the page says a
// month, a span of days, a date, a weekday, a time range and the zone. Pure, so calendar.test.ts holds it; nothing here
// knows what happened on a day.

import { addDays, dayStart, TIME_ZONE, LOCALE } from "../../../src/time.ts";
import { timeText } from "../../format.ts";

/**
 * When the Events calendar's days begin (06:00 until a night settles it, so the small hours stay with the evening before), and which day an instant is in: one rule for the
 * page and the server (src/calendarDay.ts), whose day summaries are keyed by it.
 */
export { calendarDayOf, calendarDayStart, EVENTS_DAY_BEGINS } from "../../../src/calendarDay.ts";

/** The day of the week of a date (YYYY-MM-DD): 0 for Monday to 6 for Sunday. */
export function weekdayOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return (new Date(Date.UTC(year, month - 1, date)).getUTCDay() + 6) % 7;
}

/** The week `day` is in, Monday to Sunday, as the archive's weeks go. */
export function weekOf(day: string): string[] {
  const monday = addDays(day, -weekdayOf(day));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** The days a week's columns show: the week, Monday to Sunday (a phone shows three at a time and scrolls along it). */
export function shownDays(day: string): string[] {
  return weekOf(day);
}

/** The week's number in its year by ISO 8601 (Monday first, week 1 the one with the year's first Thursday), for the month's week selectors. */
export function weekNumber(day: string): number {
  const thursday = addDays(weekOf(day)[0], 3);
  const [year, month, date] = thursday.split("-").map(Number);
  const ordinal = (Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 1)) / 86_400_000;
  return Math.floor(ordinal / 7) + 1;
}

/** The first day of the month `day` is in. */
export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;

/** The days of the month `day` is in, its 1st to its last. */
export function monthOf(day: string): string[] {
  const [year, month] = day.split("-").map(Number);
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length }, (_, i) => addDays(monthStart(day), i));
}

/** The days a month's grid shows: whole weeks, Monday to Sunday, from the week of its 1st to the week of its last (four to six rows). */
export function monthGrid(day: string): string[] {
  const days = monthOf(day);
  const first = weekOf(days[0])[0];
  const last = weekOf(days[days.length - 1])[6];
  const grid: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) grid.push(d);
  return grid;
}

/** The day picked on the month `months` from `day`'s: today when that month is today's, else its 1st. */
export function stepMonth(day: string, months: number, today: string): string {
  const [year, month] = day.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
  return today.slice(0, 7) === first.slice(0, 7) ? today : first;
}

const MONTH_YEAR = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, month: "long", year: "numeric" });
const MONTH_SHORT_YEAR = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, month: "short", year: "numeric" });
const DAY_MONTH = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, day: "numeric", month: "short" });
const WEEKDAY_SHORT = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, weekday: "short" });
const WEEKDAY_LONG = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, weekday: "long" });
const LONG_DATE = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** "October 2026" for days in one month; "Sep – Oct 2026" or "Dec 2026 – Jan 2027" across two. */
export function monthText(days: readonly string[]): string {
  const first = dayStart(days[0]);
  const last = dayStart(days[days.length - 1]);
  if (days[0].slice(0, 7) === days[days.length - 1].slice(0, 7)) return MONTH_YEAR.format(first);
  if (days[0].slice(0, 4) === days[days.length - 1].slice(0, 4)) return `${MONTH_SHORT_YEAR.format(first).split(" ")[0]} – ${MONTH_SHORT_YEAR.format(last)}`;
  return `${MONTH_SHORT_YEAR.format(first)} – ${MONTH_SHORT_YEAR.format(last)}`;
}

/** "20 – 26 Oct" within a month, "29 Sep – 5 Oct" across two. */
export function spanText(days: readonly string[]): string {
  const first = dayStart(days[0]);
  const last = dayStart(days[days.length - 1]);
  if (days[0].slice(0, 7) === days[days.length - 1].slice(0, 7)) return `${Number(days[0].slice(8))} – ${DAY_MONTH.format(last)}`;
  return `${DAY_MONTH.format(first)} – ${DAY_MONTH.format(last)}`;
}

/** The day of the month, 1 to 31. */
export const dayNumber = (day: string): number => Number(day.slice(8));

/** "Mon", or "Monday". */
export function weekdayText(day: string, long = false): string {
  return (long ? WEEKDAY_LONG : WEEKDAY_SHORT).format(dayStart(day));
}

/** "Monday 26 October 2026". */
export function longDateText(day: string): string {
  return LONG_DATE.format(dayStart(day)).replace(",", "");
}

/** "2:50 – 3:10 pm", "11:50 am – 12:10 pm", or "2:50 pm" alone for a point in time. */
export function rangeText(at: number, until: number): string {
  const from = timeText(at);
  if (until <= at) return from;
  const to = timeText(until);
  const half = (time: string) => time.slice(-2);
  return half(from) === half(to) ? `${from.slice(0, -3)} – ${to}` : `${from} – ${to}`;
}

const ZONE = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, timeZoneName: "short" });

/** The archive's zone at an instant, as the chip at the corner says it: "AEDT" in summer, "AEST" in winter. */
export function zoneText(ms: number): string {
  return ZONE.formatToParts(ms).find((part) => part.type === "timeZoneName")?.value ?? TIME_ZONE;
}
