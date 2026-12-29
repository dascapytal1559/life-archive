// The Walked? kind on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): each walk he is asked of, since his phone's motion says he walked and it kept too
// few locations to say it took him anywhere (server/walksAndRides.ts), a card at its time in the day's list and the
// week's lanes, drawn as a question, not an entry (viewer/calendar.css: hollow, its edge dashed, its words muted, its
// title "Walk?"). A walk his phone is sure of is never here: it is a workout already (the exercise module's Workouts
// kind), and so is this one once he says so. Its cards are the Walks and rides table's rows still asked of
// (server/walksTab.ts, its `choices`). Just after the Workouts (5), the kind it becomes. module.ts declares it
// (`calendar`, what the agents' door's calendar_day lists a day's by), and viewer.tsx with its look.

import { cardOf, lengthText, secondsCell, textCell, type CalendarEvent, type CalendarKind, type Row } from "life-archive/sdk/calendar.ts";

/** Its kind's key: the Walks and rides table's (server/walksTab.ts's WALKS_AND_RIDES). */
const KIND = "walks-and-rides";

/** Where a walk went, when an end of it is home or work: "Home → Work", "from Home", "to Work"; else null. */
export function endsText(from: string | null, to: string | null): string | null {
  if (from && to) return `${from} → ${to}`;
  if (from) return `from ${from}`;
  return to ? `to ${to}` : null;
}

/** Every walk still asked of as a card: "Walk?", its length and where it went; its distance is what is not known. */
export function askedEvents(rows: readonly Row[]): CalendarEvent[] {
  return rows.map((row) => {
    const length = secondsCell(row.cells.length);
    const made = cardOf(KIND, row, Number(row.cells.when), length, null, "Walk?", [length > 0 ? lengthText(length) : null, endsText(textCell(row.cells.from), textCell(row.cells.to))]);
    return { ...made, dotIcon: "walk" };
  });
}

export const ASKED: CalendarKind = {
  kind: KIND,
  label: "Walked?",
  one: "walk to confirm",
  many: "walks to confirm",
  icon: "walk",
  // Just after the Workouts (5), before sleep's Sleep (5.5).
  order: 5.2,
  cards: { of: (rows) => askedEvents(rows), choices: () => ({ standing: ["asked"] }), year: { measure: "walks" } },
  listedAs: "walk his phone is not sure of (not confirmed yet)",
  adds: "walks his phone is not sure of (for him to confirm)",
};
