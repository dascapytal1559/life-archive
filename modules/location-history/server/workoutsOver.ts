// The workouts a recorder trip's mode is read from (recorderTrips.ts's modeOf), asked of the exercise module's
// ExerciseSessions service (../services.ts) by the route and the agents' tool, at their Effect edge, before the reads
// they hand them to: the sessions over every trip a read reaches. With the exercise module off there are none, and a
// trip's mode comes from its speed or the phone's motion activity alone, or not at all.

import type { DatabaseSync } from "node:sqlite";
import { Effect, Option } from "life-archive/sdk/server.ts";
import { ExerciseSessions } from "../services.ts";
import { tripSpans, type TripWorkout } from "./recorderTrips.ts";

/** The workouts over the trips at `now` that overlap [start, end); none with no trip there or the exercise module off. */
export const tripWorkouts = (db: DatabaseSync, now: number, start: number, end: number): Effect.Effect<readonly TripWorkout[]> =>
  Effect.gen(function* () {
    const spans = tripSpans(db, now, start, end);
    if (spans.length === 0) return [];
    const sessions = yield* Effect.serviceOption(ExerciseSessions);
    if (Option.isNone(sessions)) return [];
    return yield* sessions.value.between(Math.min(...spans.map((trip) => trip.start)), Math.max(...spans.map((trip) => trip.end)));
  });
