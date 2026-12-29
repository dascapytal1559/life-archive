// Sample's made-up entries, for its test and `npm run testing-data`: a few over the last days, timed and not, with an
// amount and without. Made up, as everything in a fixture must be: never a real person, place or number.

import type { DatabaseSync } from "node:sqlite";
import { addDays, dayKey } from "life-archive/sdk/server.ts";
import { addEntry } from "../server/entries.ts";

/** Writes the made-up entries into the module's database, on the days before `now`. */
export function writeMadeUpSample(db: DatabaseSync, now = Date.now()): void {
  const today = dayKey(now);
  addEntry(db, { what: "A made-up entry", day: addDays(today, -1), time: "08:00", amount: 2 });
  addEntry(db, { what: "One with no time", day: addDays(today, -2), time: null, amount: 1 });
  addEntry(db, { what: "One with no amount", day: addDays(today, -3), time: "18:30", amount: null });
}
