// The Rituals kind on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): a trial (the captain: "Let's also trial um adding ritual events"), each habit he
// did a moment of its day, labelled by habitWords.ts, one short line on the day's list ("Ritual items should be a lot
// shorter. One line even"), and in the week the same line at its time in its day's lane ("Let's make Life Archives
// calendar week view show the rituals event as events in the times timeline rather than hiding it. Just like Day
// view"; it had been a row of its own over the week, a summary a day, done over asked). One whose time is not known
// is on its day with no time, after the timeline. Its cards are the Rituals table's rows (server/habitsTab.ts); the module's
// day rows (`ritual_day`, a RitualsDaySummary each, wire.ts; server/calendar.ts) are what the agents' door's
// calendar_day says a day's rituals by (`say`, under `rituals`). Sixth among the kinds (`order`), where it stood while
// it was the core's. module.ts declares it (`calendar`), and viewer.tsx too, with its look (viewer/calendar.css).

import { cardDay, cardOf, countText, lineText, rangeText, textCell, timeText, type CalendarEvent, type CalendarKind, type DayRow, type Row } from "life-archive/sdk/calendar.ts";
import { RITUALS_ICON } from "./icons.ts";
import { RITUAL_DAY, type RitualsDaySummary } from "./wire.ts";

/**
 * Every habit the captain did (the Rituals table, server/habitsTab.ts) as a moment of its day:
 * "Water", "Wall sit" with how long it was held beside its name ("1:15") when its day says. One whose time is not
 * known (rituals began keeping doings on 2026-10-19) is on its day with no time, after the timeline.
 */
export function habitEvents(rows: readonly Row[]): CalendarEvent[] {
  return rows.map((row) => {
    const timed = typeof row.cells.when === "number";
    const at = timed ? Number(row.cells.when) : (row.at ?? 0);
    const made = cardOf(RITUALS.kind, row, at, 0, null, textCell(row.cells.habit) ?? "Ritual", [textCell(row.cells.held)]);
    return timed ? made : { ...made, allDay: true };
  });
}

/** "Wall sit 1:15 · 9:40 pm", "Diary": a ritual done, its label, how long a habit measured in seconds was held (its line on the day, sdk/calendar.ts's lineText), and its time when one is known. */
export function ritualText(event: CalendarEvent): string {
  return [lineText(event), event.allDay ? "" : timeText(event.at)].filter(Boolean).join(" · ");
}

/**
 * The line under the Rituals chip's count: rituals are moments, not lengths, so on a day from the first timed to the
 * last (those with no time not among them: "No time kept" when every one is so); over several days (`daysBegin`, where
 * the span's days begin) on how many days they were done.
 */
export function ritualsNote(events: readonly CalendarEvent[], daysBegin: string | null): string {
  if (events.length === 0) return "No rituals";
  if (daysBegin !== null) {
    const days = new Set(events.map((event) => cardDay(event, daysBegin))).size;
    return `On ${countText(days)} ${days === 1 ? "day" : "days"}`;
  }
  const at = events.filter((e) => !e.allDay).map((e) => e.at);
  return at.length === 0 ? "No time kept" : rangeText(Math.min(...at), Math.max(...at));
}

/** Rituals' summary of a day, of its rows, or null for a day it does not show (before it began, or to come). */
export function ritualDayOf(rows: readonly DayRow[]): RitualsDaySummary | null {
  return (rows.find((row) => row.kind === RITUAL_DAY)?.summary as RitualsDaySummary | undefined) ?? null;
}

export const RITUALS: CalendarKind = {
  kind: "habits",
  label: "Rituals",
  one: "ritual",
  many: "rituals",
  icon: RITUALS_ICON,
  // After the exercise module's Workouts (5), before the logbook's Logbook (7), as when it was the core's.
  order: 6,
  cards: { of: (rows) => habitEvents(rows), dated: true, line: true, note: ritualsNote, year: { measure: "rituals" } },
  say: (rows) => ({ rituals: ritualDayOf(rows) }),
  says: "how the day's rituals went (done, not done, not reported yet)",
  listedAs: "habit done",
  adds: "rituals",
};
