// The span the location history's tools are asked for, as an agent writes its ends (agents.ts's location_history_range,
// walksTools.ts's location_history_walks): a day, a time in the archive's zone, or an instant with its offset.

import { addDays, calendarDayStart, dayKey, Schema, timeOfDay, wallClock } from "life-archive/sdk/server.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/;
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The instant `text` names, as the span's `edge`: a day's 06:00 for its start, the next day's for its end. Null when it is none. */
export function whenOf(text: string, edge: "from" | "to"): number | null {
  const trimmed = text.trim();
  if (DAY.test(trimmed)) return calendarDayStart(edge === "from" ? trimmed : addDays(trimmed, 1));
  const local = LOCAL.exec(trimmed);
  if (local) return wallClock(local[1], local[2]) + Number(local[3] ?? 0) * 1000;
  if (ZONED.test(trimmed)) {
    const at = Date.parse(trimmed);
    return Number.isNaN(at) ? null : at;
  }
  return null;
}

/**
 * Whether the span [from, to) is at most `days` archive days long: `to` no later than `from`'s time of day by the
 * clock, `days` dates on, so a week across a change of the clocks (a day of 23 or 25 hours) is still seven of the
 * archive's days, wherever in its day `from` falls.
 */
export function withinDays(from: number, to: number, days: number): boolean {
  const date = dayKey(from), time = timeOfDay(from);
  return to <= wallClock(addDays(date, days), time) + (from - wallClock(date, time));
}

/** An end of the span as a tool's input takes it, described for the agent. */
export const When = (what: string) =>
  Schema.String.annotate({
    description: `${what}: a day (YYYY-MM-DD, the archive's day, 06:00 to 06:00), a time in the archive's zone (YYYY-MM-DDTHH:MM), or an instant with its offset (2026-12-03T17:20:00+11:00).`,
  });
