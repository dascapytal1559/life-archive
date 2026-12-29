// The logbook's made-up entries, for the tests and `npm run testing-data`: a few one-off things over the last weeks,
// timed and not, one over several days, a coffee, and yesterday's dinner, a meal, with made-up notes. Never anyone's. The
// dinner (on the rituals day before today's) is the meal the day reconcile's testing data matches the photos module's
// painted dinner photos to (modules/reconcile/fixtures/madeUpDay.ts).

import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, dayKey } from "life-archive/sdk/server.ts";
import { Logbook } from "../server/logbook.ts";

/** Writes the made-up entries into the logbook's database `db`, relative to `now`. */
export function writeMadeUpLogbook(db: DatabaseSync, now = Date.now()): void {
  const logbook = new Logbook(db);
  const today = dayKey(now);
  const entries = [
    { what: "Dentist", day: addDays(today, -2), time: "15:30", endDay: addDays(today, -2), endTime: "16:15", note: "A made-up note: nothing to fill." },
    { what: "Haircut", day: addDays(today, -5), time: null, endDay: null, endTime: null, note: "" },
    { what: "Weekend away alone", day: addDays(today, -12), time: null, endDay: addDays(today, -10), endTime: null, note: "A made-up note on a made-up trip." },
    { what: "Fixed the bike", day: addDays(today, -1), time: "10:00", endDay: null, endTime: null, note: "" },
    { kind: "coffee" as const, what: "Last coffee", day: addDays(today, -1), time: "13:30", endDay: null, endTime: null, note: "A made-up flat white." },
    { kind: "meal" as const, what: "Dinner", day: addDays(calendarDayOf(now), -1), time: "19:00", endDay: null, endTime: null, note: "A made-up note: miso salmon with a green salad." },
  ];
  for (const entry of entries) logbook.add({ ...entry, loggedBy: "testing-data", why: null, now });
}
