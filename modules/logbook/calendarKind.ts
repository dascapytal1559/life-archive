// The Logbook, Coffee and Meal kinds on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): one-off things the captain logged by hand or through his agent (an appointment,
// a flight, a weekend away), each a card in the day's list and the week's lanes like a workout: one with a time at its
// time with how long it ran, one with none on its date after the timeline, and one over several whole days after the
// timeline on each of its dates, read from a month before the days shown so one begun earlier is still there. Its cards are the Logbook
// table's rows (server/tab.ts). Seventh among the kinds (`order`), where it stood while it was the core's. Coffee is the
// same for the entries of kind coffee (server/logbook.ts's ENTRY_KINDS: a coffee he had, his last of the day as his
// agent logs it), their own kind with a cup for its icon so the day says when he had coffee at a glance, from the Coffee
// table, right after the Logbook: a routine moment (`line`), one quiet line on the day and in the week as a ritual done
// is, with no card behind it (the captain: "Make Coffee routine: it shows as one muted line like Rituals and Sleep's
// Woke and Out of bed, and keeps its brown cup"). Meals are the entries of kind meal (a breakfast, lunch, dinner or
// snack he had), their own kind with a plate, fork and knife for its icon, from the Meals table, right after Coffee:
// cards like the Logbook's, not a line, as a meal carries photos and his notes (the captain: "let's create an icon for
// meals"). Coffee and Meals are food and drink, one roast brown on the calendar (viewer/calendar.css's rules, which name
// each such kind; the captain: "let's make dinner a brown colour. Same color as coffee. And I guess all food and drinks
// should use that colour"). module.ts declares all three (`calendar`, what the agents' door's calendar_day lists a
// day's entries by), and viewer.tsx with their look (viewer/calendar.css); the logbook is the base's, so every archive's
// calendar has them unless it is switched off.

import { cardOf, lengthText, spanText, textCell, type CalendarEvent, type CalendarKind, type Row } from "life-archive/sdk/calendar.ts";
import { addDays, dayKey, dayStart } from "life-archive/sdk/wire.ts";
import { COFFEE_ICON, LOGBOOK_ICON, MEAL_ICON } from "./icons.ts";

/**
 * Every entry of the table of kind `kind` (the Logbook, Coffee or Meals tab, server/tab.ts) as a card: what it was, and how long when it has an end. One
 * with no time is on its day alone, after the timeline; one over several whole days (its last day, the row's `lastDay`, which
 * the table writes in its Until) is on each of its dates, with no time, its days in its words ("7 – 9 Nov").
 */
export function logbookEvents(kind: string, rows: readonly Row[]): CalendarEvent[] {
  return rows.map((row) => {
    const timed = typeof row.cells.when === "number";
    const what = textCell(row.cells.what) ?? "Logbook entry";
    if (timed) {
      const at = Number(row.cells.when);
      const length = typeof row.cells.ends === "number" ? Math.max(0, (row.cells.ends - at) / 1000) : 0;
      return cardOf(kind, row, at, length, null, what, [length > 0 ? lengthText(length) : null]);
    }
    const at = row.at ?? 0;
    const first = textCell(row.cells.day) ?? dayKey(at);
    const last = textCell(row.cells.lastDay);
    const made = cardOf(kind, row, at, 0, null, what, [last === null ? null : spanText([first, last])]);
    return { ...made, allDay: true, until: last === null ? at : dayStart(addDays(last, 1)) };
  });
}

export const LOGBOOK: CalendarKind = {
  kind: "logbook",
  label: "Logbook",
  one: "entry",
  many: "entries",
  icon: LOGBOOK_ICON,
  // After rituals' Rituals (6), before the media module's Films (8), as when it was the core's.
  order: 7,
  cards: { of: (rows) => logbookEvents("logbook", rows), dated: true, spanning: true, year: { measure: "entries" } },
  listedAs: "logbook entry (the one-off things he logged by hand)",
};

export const COFFEE: CalendarKind = {
  kind: "coffee",
  label: "Coffee",
  one: "coffee",
  many: "coffees",
  icon: COFFEE_ICON,
  // Right after the Logbook, whose entries they are, before the media module's Films (8).
  order: 7.5,
  // A routine moment: one quiet line, its title its words ("Last coffee").
  cards: { of: (rows) => logbookEvents("coffee", rows), dated: true, spanning: true, line: true, year: { measure: "entries" } },
  listedAs: "coffee he had",
};

export const MEAL: CalendarKind = {
  kind: "meal",
  label: "Meals",
  one: "meal",
  many: "meals",
  icon: MEAL_ICON,
  // Right after Coffee, before the media module's Films (8).
  order: 7.75,
  // A card, as a plain entry is: a meal carries photos and his notes.
  cards: { of: (rows) => logbookEvents("meal", rows), dated: true, spanning: true, year: { measure: "entries" } },
  listedAs: "meal he had",
};
