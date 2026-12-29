// The Apple Health workouts the recorder sent (recorder.ts's `recorder_workout`), handed to the exercise module
// (../services.ts's HealthWorkouts), which keeps each as a copy of origin apple-health: what puts a Bosch ride, or any
// app's workout in Health, on the Fitness page and the calendar, and gives the recorder trip it covers its mode
// (recorderTrips.ts reads it back through ExerciseSessions). Each is handed over once as it stands, and again whenever
// the phone sends it changed (`offered_revision` against `revision`: a count, not a time, as two sends may come in one
// millisecond); a deletion from Health takes its copy away (`withdrawn_at`). With the exercise module off nothing is
// handed over, and everything waits here until it is on.
//
// Handed over after each batch that brought a workout or a deletion (recorderRoute.ts), and by the module's work as the
// server starts and every LOOK_EVERY_MS after, so one that could not be handed over is tried again.

import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, Option } from "life-archive/sdk/server.ts";
import { HealthWorkouts, type HealthPause, type HealthWorkout } from "../services.ts";
import { LOOK_EVERY_MS } from "./writer.ts";

/** How many workouts are handed over at once, routes and all, so a first hand-over of years of them is never held whole. */
const AT_ONCE = 50;

interface WorkoutRow {
  uuid: string;
  revision: number;
  started_at: number;
  started_text: string;
  ended_at: number;
  ended_text: string;
  activity_type: string;
  source_name: string;
  source_bundle_id: string;
  distance_m: number | null;
  energy_kcal: number | null;
  events: string;
  route: string | null;
}

const workoutOf = (row: WorkoutRow): HealthWorkout => ({
  uuid: row.uuid, start: row.started_at, startText: row.started_text, end: row.ended_at, endText: row.ended_text, activityType: row.activity_type,
  sourceName: row.source_name, sourceBundleId: row.source_bundle_id, distanceM: row.distance_m, energyKcal: row.energy_kcal,
  events: JSON.parse(row.events) as HealthPause[], route: row.route === null ? null : (JSON.parse(row.route) as HealthWorkout["route"]),
});

/** What one hand-over did: the workouts the exercise module took as they stand now, and the deletions it took away. */
export interface Offered {
  kept: number;
  withdrawn: number;
}

/** Hands the exercise module every workout it has not taken as it stands, and every deletion it has not; nothing with the exercise module off. */
export const offerWorkouts = (db: DatabaseSync): Effect.Effect<Offered> =>
  Effect.gen(function* () {
    const offered: Offered = { kept: 0, withdrawn: 0 };
    const keeper = yield* Effect.serviceOption(HealthWorkouts);
    if (Option.isNone(keeper)) return offered;
    const waiting = db.prepare("SELECT uuid FROM recorder_workout WHERE offered_revision IS NOT revision ORDER BY started_at").all() as Array<{ uuid: string }>;
    const read = db.prepare("SELECT * FROM recorder_workout WHERE uuid IN (SELECT value FROM json_each(?))");
    const taken = db.prepare("UPDATE recorder_workout SET offered_revision = ? WHERE uuid = ? AND revision = ?");
    for (let from = 0; from < waiting.length; from += AT_ONCE) {
      const rows = read.all(JSON.stringify(waiting.slice(from, from + AT_ONCE).map((one) => one.uuid))) as unknown as WorkoutRow[];
      yield* keeper.value.keep(rows.map(workoutOf));
      // Marked by the version handed over: one the phone changed meanwhile stays waiting.
      for (const row of rows) taken.run(row.revision, row.uuid, row.revision);
      offered.kept += rows.length;
    }
    const gone = (db.prepare("SELECT DISTINCT workout FROM recorder_workout_deleted WHERE withdrawn_at IS NULL AND workout NOT IN (SELECT uuid FROM recorder_workout)").all() as Array<{ workout: string }>).map((one) => one.workout);
    if (gone.length > 0) {
      yield* keeper.value.withdraw(gone);
      const now = yield* Clock.currentTimeMillis;
      db.prepare("UPDATE recorder_workout_deleted SET withdrawn_at = ? WHERE withdrawn_at IS NULL AND workout IN (SELECT value FROM json_each(?))").run(now, JSON.stringify(gone));
      offered.withdrawn = gone.length;
    }
    return offered;
  });

/** The hand-over as the server runs it: as it starts, then every LOOK_EVERY_MS, until the fiber is interrupted. One that fails says so once, and the next tries again. */
export function workoutsWatch(db: DatabaseSync, log: (line: string) => void = (line) => console.log(`[location-history] ${line}`)): Effect.Effect<void> {
  let told: string | null = null;
  return Effect.gen(function* () {
    while (true) {
      yield* offerWorkouts(db).pipe(
        Effect.tap(() => Effect.sync(() => (told = null))),
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            const line = `the Apple Health workouts could not be handed to the exercise module: ${String(cause)}`;
            if (line !== told) log(line);
            told = line;
          }),
        ),
      );
      yield* Effect.sleep(LOOK_EVERY_MS);
    }
  });
}
