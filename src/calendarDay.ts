// The Events calendar's day: when it begins by the archive's clock, and which day an instant is in. One rule for the
// page (viewer/console/calendar/) and the server (server/calendar/, whose day summaries are keyed by it), so a day's
// messages, faces and rituals are the same day everywhere. A day opens as the day before closes, and closes at 06:00
// the next morning until that morning's night settles it (src/dayCloses.ts).

import { dayCloseOf, TENTATIVE_CLOSE } from "./dayCloses.ts";
import { addDays, dayKeyAt, dayStartAt, wallClock } from "./time.ts";

/**
 * When the Events calendar's days begin by the archive's clock while no night has settled them: 06:00, so a late
 * evening and the small hours after it stay one day rather than splitting at midnight, as the rituals' days already
 * run. From midnight to 05:59 is still the day before, in every view, its summaries, totals and people, its week (Monday
 * to the next) and month, and Today itself; the small hours come last in a day's list, after its evening, at their own
 * clock times. Once a morning's night is in, the day before closes when that night says (src/dayCloses.ts): when he
 * fell asleep, on a night he was still up at 06:00. A calendar helper handed this time as where its days begin
 * (dayKeyBy, dayStartBy) follows the settled closes.
 */
export const EVENTS_DAY_BEGINS = TENTATIVE_CLOSE;

/** Where the Events calendar's days part, in the words an agent is told (the MCP door's start_here and calendar_day). */
export const DAY_RUNS = "06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier";

/** When an Events calendar day begins: as the day before closes, at EVENTS_DAY_BEGINS on its date unless a night settled it. */
export const calendarDayStart = (day: string): number => dayCloseOf(addDays(day, -1)).at;

/**
 * The Events calendar's day an instant is in, Today too: the day EVENTS_DAY_BEGINS puts it in, or the one before when
 * that day had not opened yet (he was still up at 06:00), or the one after when that day had closed (he woke before 06:00).
 */
export const calendarDayOf = (ms: number): string => {
  const day = dayKeyAt(ms, EVENTS_DAY_BEGINS);
  if (ms < calendarDayStart(day)) return addDays(day, -1);
  return ms < dayCloseOf(day).at ? day : addDays(day, 1);
};

/**
 * The Events calendar's day of a moment kept as its date and clock time, as the stores keep what is logged (the SDK's
 * placeEntry answers its `day` as the date of its moment): that date for one with no time, else the day its time is in,
 * the small hours the day before's ("2026-12-10" at "00:20" is the day 2026-12-09's). What an agent is told a day is, as
 * it gives one (calendarDateOf is the way back).
 */
export const calendarDayAt = (date: string, time: string | null): string => (time === null ? date : calendarDayOf(wallClock(date, time)));

/**
 * The date `time` (H:MM or HH:MM) falls on in the Events calendar's day `day`: the next date for the small hours that
 * end it, those before its close by the clock (before 06:00 while it is tentative: "00:20" of the day 2026-12-09 is on
 * 2026-12-10), else `day` itself. How a day and time an agent gives is kept (calendarDayAt is the way back). A day that
 * closes later than it opened by the clock (he was up past 06:00, the morning before asleep across it) holds those clock
 * times on both its dates; they are read as its small hours, the ones he was awake for.
 */
export const calendarDateOf = (day: string, time: string): string => {
  const next = addDays(day, 1);
  return wallClock(next, time) < dayCloseOf(day).at ? next : day;
};

/**
 * The day an instant is in when days begin at `begins` (HH:MM), for the calendar's helpers that take where their days
 * begin: the Events calendar's own (calendarDayOf) for EVENTS_DAY_BEGINS, which every one of them is handed, else the
 * day that clock time alone begins (time.ts's dayKeyAt).
 */
export const dayKeyBy = (ms: number, begins: string): string => (begins === EVENTS_DAY_BEGINS ? calendarDayOf(ms) : dayKeyAt(ms, begins));

/** When `day` begins when days begin at `begins` (HH:MM): calendarDayStart for EVENTS_DAY_BEGINS, as dayKeyBy reads it, else that time on its date. */
export const dayStartBy = (day: string, begins: string): number => (begins === EVENTS_DAY_BEGINS ? calendarDayStart(day) : dayStartAt(day, begins));

/**
 * Where the Events calendar places a row of it: a day's summary on its day; a moment kept at its date's midnight (one
 * with no time of its own) on that date, untimed; any other moment on the calendar day its time falls in (the small
 * hours before its day began the day before's), timed. For a module that keeps something of another's rows by their
 * keys (sdk/server.ts's ModuleCalendar.rowsAt; handed on by sdk/calendar.ts) and shows it under the day the row is on now: the photos and the links
 * attached to an entry.
 */
export function calendarPlace(row: { readonly shape: "day" | "moment"; readonly at: number; readonly day: string }): { day: string; timed: boolean } {
  const timed = row.shape === "moment" && row.at !== wallClock(row.day, "00:00");
  return { day: row.shape === "day" || !timed ? row.day : calendarDayOf(row.at), timed };
}
