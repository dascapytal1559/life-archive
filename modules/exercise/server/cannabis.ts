// Which walks had cannabis logged on them. It raises heart rate by itself for some hours, so such a walk's zone 2 comes
// partly from it, not from the pace. The rule: its minutes count toward the weekly target as recorded, the same as any
// other's, and the walk is marked (ActivitySummary's cannabisAt), so that anything learning what heart rate a pace gives
// leaves it out. A walk alone is marked: a run or a ride reaches zone 2 by its effort.
//
// Read from the calendar's rows of the logbook's entries, which carry an entry's label and time and never its note, so
// no read of his words is made or owed to the trail. With the logbook off its rows stay in the calendar as they were.

import type { CalendarRow, ModuleLive } from "life-archive/sdk/server.ts";

/** How long before a walk's start an entry still marks it: the raised heart rate fades over about 2 to 4 hours. */
export const CANNABIS_LASTS_MS = 4 * 3_600_000;

/** A label that names it, as a whole word ("Weed", "THC gummy"); "joint" is left out, as a sore one is logged too. */
const NAMES_IT = /\b(weed|cannabis|marijuana|thc)\b/i;

/** When each entry of the logbook's that names cannabis began (ms), oldest first; one with no time is none, as nothing says which walk it was near. */
export function cannabisTimes(calendar: Pick<ModuleLive["calendar"], "rowsBetween">): number[] {
  const named = (row: CalendarRow) => row.facts.timed === true && typeof row.facts.what === "string" && NAMES_IT.test(row.facts.what);
  return calendar.rowsBetween(0, Number.MAX_SAFE_INTEGER, ["logbook_entry"]).filter(named).map((row) => row.at);
}

/** The first of `times` that marks a walk from `at` to `atEnd` (ms): up to CANNABIS_LASTS_MS before its start, or during it; null for none. */
export function cannabisOn(times: readonly number[], at: number, atEnd: number): number | null {
  return times.find((time) => time >= at - CANNABIS_LASTS_MS && time <= atEnd) ?? null;
}
