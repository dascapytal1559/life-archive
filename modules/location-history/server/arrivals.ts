// Which days his location history gained something of, as it comes (LocationNear's `changes`): a Timeline export
// imported, which may reach years back, or what a phone that was away sent late. Looked for every LOOK_EVERY_MS by what
// was kept since the last look, so an import and the recorder's door need say nothing themselves. What the plans module
// (modules/plans/) looks at a plan's day again for, however old it is.

import type { DatabaseSync } from "node:sqlite";
import { Stream } from "effect";
import { addDays, calendarDayOf, Clock, Effect } from "life-archive/sdk/server.ts";
import { LOOK_EVERY_MS } from "./writer.ts";

/** Where a look has read to: when it looked, and the last export kept by then (an export's own time is when its import began). */
export interface LookedTo {
  readonly at: number;
  readonly snapshot: number;
}

const lastSnapshot = (db: DatabaseSync): number => (db.prepare("SELECT coalesce(max(id), 0) AS id FROM snapshot").get() as { id: number }).id;

/** The archive days from the one that holds `first` to the one that holds `last`. */
function* daysThrough(first: number, last: number): Generator<string> {
  for (let day = calendarDayOf(first); day <= calendarDayOf(last); day = addDays(day, 1)) yield day;
}

/**
 * The archive days of what was kept since `since`: those a later export covers that none before it did (each export
 * holds the whole history again), and those of each visit, fix and change of motion the phone sent.
 */
export function daysArrived(db: DatabaseSync, since: LookedTo): string[] {
  const days = new Set<string>();
  const exports = db.prepare("SELECT id, first_at AS first, last_at AS last FROM snapshot ORDER BY id").all() as Array<{ id: number; first: number; last: number }>;
  for (const kept of exports.filter((one) => one.id > since.snapshot)) {
    const before = exports.filter((one) => one.id < kept.id);
    for (const day of daysThrough(kept.first, kept.last)) if (!before.some((one) => day >= calendarDayOf(one.first) && day < calendarDayOf(one.last))) days.add(day);
  }
  const sent = db
    .prepare("SELECT coalesce(arrived_at, captured_at) AS first, coalesce(departed_at, captured_at) AS last FROM recorder_event WHERE updated_at >= ? UNION ALL SELECT captured_at, captured_at FROM recorder_activity WHERE received_at >= ?")
    .all(since.at, since.at) as Array<{ first: number; last: number }>;
  for (const { first, last } of sent) for (const day of daysThrough(first, Math.max(first, last))) days.add(day);
  return [...days].sort();
}

/** Each look that finds something kept since the last: the days it is of, the earliest first, from now on. */
export const arrivals = (db: DatabaseSync): Stream.Stream<readonly string[]> =>
  Stream.unwrap(
    Effect.gen(function* () {
      let since: LookedTo = { at: yield* Clock.currentTimeMillis, snapshot: lastSnapshot(db) };
      return Stream.tick(LOOK_EVERY_MS).pipe(
        Stream.mapEffect(() =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const days = daysArrived(db, since);
            since = { at: now, snapshot: lastSnapshot(db) };
            return days;
          }),
        ),
        Stream.filter((days) => days.length > 0),
      );
    }),
  );
