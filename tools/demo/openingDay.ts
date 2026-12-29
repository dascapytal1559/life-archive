// The day the demo's calendar opens on (docs/demo.md's "The opening week"). The made-up data runs to the day the demo is
// built, so the week of that day is nearly empty on a Monday, and wholly so for a visitor who comes after it, before the
// next build. The demo opens on the newest week that had ended when it was built instead, its Sunday picked.

import { addDays, dayKey } from "../../src/time.ts";
import { weekdayOf } from "../../viewer/console/calendar/dates.ts";

/** The Sunday of the newest whole week (Monday to Sunday) before the date of `builtAt`, YYYY-MM-DD. */
export function openingDay(builtAt: number): string {
  const today = dayKey(builtAt);
  return addDays(today, -weekdayOf(today) - 1);
}
