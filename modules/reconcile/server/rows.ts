// What an event of the calendar is called and what kind it is, from its row alone: for what the reconcile shows of it
// (shown.ts) and for the events a detail of his holding list may be about (held.ts). Rows carry no content, so this
// reads none.

import type { CalendarRow } from "life-archive/sdk/server.ts";
import type { EventKind } from "../wire.ts";

/** The modules whose rows the reconcile knows the kinds of, beside the hangouts and calls, whose kind says it. */
const LOGBOOK = "logbook", EXERCISE = "exercise", PLANS = "plans";

/** The origin of the exercise module's rows for a workout logged in Rituals that no other source has. */
const LOGGED_WORKOUT = "rituals";

/** "ROAD_BIKING" → "Road biking": a sport in its source's word, or a kind in its module's, as people write it. */
const asWritten = (name: string): string => {
  const words = name.replace(/_/g, " ").trim().toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

const fact = (row: CalendarRow, name: string): string | null => (typeof row.facts[name] === "string" && row.facts[name] !== "" ? (row.facts[name] as string) : null);

/** A row's label: a logbook entry's `what`, a plan's or a film's title, a workout's sport, a habit's name, else its kind in words ("Hangout"). */
export function rowLabel(row: CalendarRow): string {
  const sport = fact(row, "sport");
  return fact(row, "what") ?? fact(row, "title") ?? (sport === null ? (fact(row, "name") ?? asWritten(row.kind)) : asWritten(sport));
}

/** Which of the kinds the reconcile files or joins photos to `row` is; `other` for any other, which may hold a detail he told. */
export function rowEventKind(row: CalendarRow | undefined): EventKind | "other" {
  if (row?.module === LOGBOOK) return row.subkind === "meal" ? "meal" : "other";
  if (row?.module === EXERCISE) return "exercise";
  if (row?.module === PLANS) return "plan";
  return row?.kind === "hangout" || row?.kind === "call" ? row.kind : "other";
}

/** `row`'s kind in words, as the AI is told it: a logbook entry's own (entry, coffee, meal), else its module's. */
export const rowKindWords = (row: CalendarRow): string => (row.module === LOGBOOK ? (row.subkind ?? "entry") : row.kind.replace(/_/g, " "));

/**
 * Whether `row` is on its day with no time of its own (it then sits at that date's midnight), by the mark its module puts
 * on it. A told row with no `timeBasis` says nothing of that: one logged before the archive kept how a time is known has
 * its time and no basis.
 */
export const rowUntimed = (row: CalendarRow): boolean =>
  row.facts.timed === false || // a logbook entry, a film or a book
  row.facts.untimed === true || // a logged call
  row.facts.allDay === true || // a plan
  (row.kind === "hangout" && row.facts.time === null) ||
  (row.kind === "ritual_habit" && row.subkind === "unknown") ||
  (row.module === EXERCISE && row.origin === LOGGED_WORKOUT && row.facts.timed !== true);
