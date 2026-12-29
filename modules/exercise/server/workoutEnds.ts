// Where his workouts ended, for the other modules (../services.ts's WorkoutEnds): each session (sessions.ts) that ended
// in a span, and the last point of the route its copies hold, read from the first copy, in the index's order, that holds
// one (copies.ts's readCopy: Polar's and Garmin's). What the plans module asks to find the place a plan named when no
// name it knows says where that is: he rode to the event, and his ride ended at its door.
//
// A coordinate is open (a place he went), and leaves here alone: no heart rate, nothing else of a copy's file.

import type { DatabaseSync } from "node:sqlite";
import { Effect } from "life-archive/sdk/server.ts";
import type { WorkoutEnd, WorkoutEnds } from "../services.ts";
import { readable, readCopy } from "./copies.ts";
import { EXERCISE } from "./db.ts";
import { sessionsOf } from "./sessions.ts";
import { WorkoutIndex } from "./workoutIndex.ts";

/** The last point of the route of the first of `copies` that holds one (as the index has them), or null. */
async function routeEnd(dataDir: string, copies: ReturnType<WorkoutIndex["all"]>): Promise<{ lat: number; lng: number } | null> {
  for (const copy of copies) {
    if (!readable(copy.origin)) continue;
    const read = await readCopy(dataDir, { origin: copy.origin, nativeId: copy.nativeId, file: copy.workout.file, rawFile: copy.workout.rawFile }).catch(() => null);
    const last = read?.track.route.at(-1);
    if (last) return { lat: last.lat, lng: last.lon };
  }
  return null;
}

/** Where the sessions that ended in [from, to) ended, of the archive kept at `dataDir` and the index on `db`. */
export async function workoutEndsIn(db: DatabaseSync, dataDir: string, from: number, to: number): Promise<WorkoutEnd[]> {
  const index = new WorkoutIndex(db).all();
  const ends: WorkoutEnd[] = [];
  for (const session of sessionsOf(db).filter((one) => one.end >= from && one.end < to)) {
    const copies = session.copies.flatMap((key) => (key.module === EXERCISE ? index.filter((row) => row.origin === key.origin && row.nativeId === key.nativeId) : []));
    const end = await routeEnd(dataDir, copies);
    if (end) ends.push({ key: session.key, family: session.family, start: session.start, end: session.end, ...end });
  }
  return ends;
}

/** The service over the module's database `db`, of the archive kept at `dataDir`, read afresh at each ask. */
export const workoutEnds = (db: DatabaseSync, dataDir: string): WorkoutEnds["Service"] => ({
  between: (from, to) => Effect.promise(() => workoutEndsIn(db, dataDir, from, to)),
});
