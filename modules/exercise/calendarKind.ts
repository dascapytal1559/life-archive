// The Workouts kind on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): his workouts, each a card at its time in the day's list and the week's lanes ("we
// do want to retain exercise in the main time lanes"), one logged in Rituals with no time on its date alone. Its cards
// are the Workouts table's rows (server/workoutsTab.ts). Fifth among the kinds (`order`), where it stood while it was
// the core's. module.ts declares it (`calendar`, what the agents' door's calendar_day lists a day's workouts by), and
// viewer.tsx with its look (viewer/calendar.css).

import { cardOf, lengthText, secondsCell, textCell, type CalendarEvent, type CalendarKind, type Row } from "life-archive/sdk/calendar.ts";

/** How many stops a walk had, in words; null with none. */
const stopsText = (stops: number): string | null => (stops === 0 ? null : stops === 1 ? "1 stop" : `${stops} stops`);

/**
 * Every workout as a card: its sport, its distance, its length and, of a walk of the location history's, its stops. One logged in Rituals with no time (no other source
 * has it) is on its day alone, its stated length in its words and in the day's time in all.
 */
export function workoutEvents(rows: readonly Row[]): CalendarEvent[] {
  return rows.map((row) => {
    const timed = typeof row.cells.when === "number";
    const at = timed ? Number(row.cells.when) : (row.at ?? 0);
    const length = secondsCell(row.cells.length);
    const made = cardOf(WORKOUTS.kind, row, at, length, null, textCell(row.cells.sport) ?? "Workout", [textCell(row.cells.distance), length > 0 ? lengthText(length) : null, stopsText(secondsCell(row.cells.stops ?? null))]);
    return timed ? made : { ...made, allDay: true, until: at };
  });
}

export const WORKOUTS: CalendarKind = {
  kind: "workouts",
  label: "Workouts",
  one: "workout",
  many: "workouts",
  icon: "workout",
  // After the AI usage module's Agents (4), before rituals' Rituals (6), as when it was the core's.
  order: 5,
  cards: { of: (rows) => workoutEvents(rows), dated: true, year: { measure: "workouts" } },
  adds: "workouts",
};
