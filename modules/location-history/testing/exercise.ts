// A stand-in for the exercise module in the location history's tests: the two services the location history asks of it
// (services.ts's ExerciseSessions and TripWorkouts), over the workouts a device logged (made up, the test's) and the
// walks and rides handed to it, kept as the exercise module keeps them, and each a workout's row in the calendar of the
// life archive a test opened (sdk/testing.ts's testingLifeArchive), as the exercise module pushes them (its
// server/tripWorkouts.ts's tripRow), so the Walks and rides table and its editor read them as they read the real one's.
// Never the real archive: shipped/modules/location-history/walksAndRides.test.ts holds the two real modules together.

import { dayKey, Effect, type CalendarRow } from "life-archive/sdk/server.ts";
import { CalendarPush, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { ExerciseSessions, TRIP_ORIGIN, TripWorkouts, type ExerciseSession, type TripToKeep } from "../services.ts";

/** The exercise module, its id: whose rows the stand-in pushes. */
const EXERCISE = "exercise";

/** The stand-in: what it keeps, and an Effect run with its services offered. */
export interface ExerciseStandIn {
  /** The workouts a device or Rituals logged: a test adds one as an import would. */
  readonly logged: ExerciseSession[];
  /** The walks and rides kept, by id. */
  readonly kept: Map<string, TripToKeep>;
  /** Runs `effect` with ExerciseSessions and TripWorkouts offered. */
  offered<A, E>(effect: Effect.Effect<A, E, ExerciseSessions | TripWorkouts>): Promise<A>;
}

/** A session of a walk or ride kept, as the exercise module's sessions give it. */
const asSession = (trip: TripToKeep): ExerciseSession => {
  const key = { module: EXERCISE, origin: TRIP_ORIGIN, nativeId: trip.trip };
  return { key, copies: [key], family: trip.family, start: trip.start, end: trip.end };
};

/** A workout's row in the calendar, as the exercise module pushes it. */
const workoutRow = (origin: string, nativeId: string, family: string, at: number, atEnd: number): CalendarRow => ({
  module: EXERCISE, origin, nativeId, shape: "moment", kind: "workout", subkind: family, at, atEnd, day: dayKey(at),
  self: true, direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
});

/** A stand-in over the workouts a device logged, its rows pushed to `life`'s calendar when given. */
export function exerciseStandIn(devices: readonly ExerciseSession[] = [], life?: TestingLifeArchive): ExerciseStandIn {
  const logged = [...devices];
  const kept = new Map<string, TripToKeep>();
  const rows = (): CalendarRow[] => [
    ...logged.map((one) => workoutRow(one.key.origin, one.key.nativeId, one.family, one.start, one.end)),
    ...[...kept.values()].map((trip) => workoutRow(TRIP_ORIGIN, trip.trip, trip.family, trip.start, trip.end)),
  ];
  const calendar = life ? new CalendarPush(life.archive.calendarDb, new Map([[EXERCISE, rows]])) : null;
  const pushed = () => void calendar?.rebuild({ modules: [EXERCISE] });
  pushed();
  const sessions: ExerciseSessions["Service"] = {
    between: (from, to) => Effect.sync(() => [...logged, ...[...kept.values()].map(asSession)].filter((one) => one.start < to && one.end > from)),
    copiesOf: () => Effect.succeed([]),
  };
  const trips: TripWorkouts["Service"] = {
    keep: ({ from, to }, given) =>
      Effect.sync(() => {
        const gone = [...kept.values()].filter((trip) => trip.start >= from && trip.start < to && !given.some((one) => one.trip === trip.trip));
        for (const trip of gone) kept.delete(trip.trip);
        for (const trip of given) kept.set(trip.trip, trip);
        pushed();
        return { written: given.length, withdrawn: gone.length };
      }),
  };
  return { logged, kept, offered: (effect) => Effect.runPromise(effect.pipe(Effect.provideService(ExerciseSessions, sessions), Effect.provideService(TripWorkouts, trips))) };
}
