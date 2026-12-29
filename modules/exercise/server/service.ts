// The module's services (module.ts's `services`, sdk/server.ts): what it offers the other modules, and what its own
// route yields.
//
//   Exercise        its own, as ../services.ts declares it: the highest heart rate a trusted recording holds, which the
//                   health module asks for optionally, for its physical assessment
//   LocalMaps       its own, as ../services.ts declares it: the maps kept on this Mac (maps/offered.ts), which the
//                   location-history module asks for optionally, to draw its days on the same basemap
//   ExerciseSessions its own, as ../services.ts declares it: each workout start to end, by its copies' keys in the
//                   calendar (sessions.ts), which the day reconcile asks for optionally
//   WorkoutEnds     its own, as ../services.ts declares it: where each workout's route ended (workoutEnds.ts), which
//                   the plans module asks for optionally
//   TripWorkouts    its own, as ../services.ts declares it: the walks and rides of the location history's
//                   (tripWorkouts.ts, given: it lays what it keeps on the calendar), which its writer asks
//                   for optionally
//   ExerciseReads   the module's own: every activity, worked out afresh each time from its index (workoutIndex.ts), its
//                   zones counted by the zones exercise.json sets (settings.ts, read each time), the
//                   runs transcribed by hand (RunsByHand, which the health module offers; asked for at each read, so
//                   with health off there are none) and the workouts logged in Rituals (RitualWorkouts, which the rituals
//                   module offers; none without it), each copy's file read once (activities.ts's
//                   copyReader), laid on the maps kept on this Mac (maps/tiles.ts: their files opened at the first
//                   request and closed as the server stops), and the maps themselves for the map route
//
// Its services ask for what they need of the other modules at request time, never as the Layer is built, so the
// modules' Layers need no order among themselves.

import type { DatabaseSync } from "node:sqlite";
import { Context, Effect, Layer, Option, type ModuleLive } from "life-archive/sdk/server.ts";
import { Exercise, ExerciseSessions, LocalMaps, RitualWorkouts, RunsByHand, TripWorkouts, WorkoutEnds, type LoggedWorkout, type Run } from "../services.ts";
import { exerciseActivities, copyReader, peakOf, type Built } from "./activities.ts";
import { cannabisTimes } from "./cannabis.ts";
import { localMaps } from "./maps/offered.ts";
import { exerciseSessions } from "./sessions.ts";
import { keptTrips } from "./tripWorkouts.ts";
import { Maps, mapStore, type MapRegion, type MapStore } from "./maps/tiles.ts";
import { heartRateZones } from "./settings.ts";
import { workoutEnds } from "./workoutEnds.ts";
import { WorkoutIndex } from "./workoutIndex.ts";
import { trustRules } from "./workouts.ts";
import { readSettings } from "../connectors/polar/settings.ts";
import { join } from "node:path";

/**
 * Every activity, its workouts read on `db`, each route laid on the one of `maps` that holds it, with the workouts logged
 * in Rituals `unread` gives when they cannot be read (none unless given).
 */
export type ExerciseLoader = <E = never>(db: DatabaseSync, maps?: readonly MapRegion[], unread?: (error: Error) => Effect.Effect<readonly LoggedWorkout[], E>) => Effect.Effect<Built[], E>;

/** The module's own reads, for its route (http.ts). */
export class ExerciseReads extends Context.Service<ExerciseReads, {
  /** Every activity, newest first, read afresh each time (each copy's file once, for as long as the server runs); none logged in Rituals while those cannot be read. */
  readonly activities: Effect.Effect<readonly Built[]>;
  /** The same, but failing while the workouts logged in Rituals cannot be read, so a reader never takes them for none. */
  readonly activitiesWithLogs: Effect.Effect<readonly Built[], Error>;
  /** The maps kept on this Mac. */
  readonly maps: MapStore;
}>()("life-archive/exercise/ExerciseReads") {}

/**
 * The loader of every activity of the archive kept at `dataDir`, the runs transcribed by hand from `byHand` and the
 * workouts logged in Rituals from `logged`, each copy read once by one reader for as long as the loader is kept. While
 * `byHand` fails, the activities are the other sources', and none can be deleted: a copy of one may be among those
 * runs, and a delete is whole or refused (delete.ts). The walks with cannabis logged on them are marked by `calendar`'s
 * rows; with none given, or while it cannot be read, none is.
 */
export function exerciseLoader(dataDir: string, byHand: Effect.Effect<readonly Run[], Error>, logged: Effect.Effect<readonly LoggedWorkout[], Error> = Effect.succeed([]), calendar?: ModuleLive["calendar"]): ExerciseLoader {
  const read = copyReader(dataDir);
  return <E = never>(db: DatabaseSync, maps: readonly MapRegion[] = [], unread: (error: Error) => Effect.Effect<readonly LoggedWorkout[], E> = () => Effect.succeed([])) =>
    Effect.gen(function* () {
      const workouts = new WorkoutIndex(db).all();
      const rules = yield* Effect.promise(() => trustRulesOf(dataDir, [...new Set(workouts.map((w) => w.origin))]));
      const runs = yield* Effect.result(byHand);
      const loggedRead = yield* Effect.result(logged);
      const logs = loggedRead._tag === "Success" ? loggedRead.success : yield* unread(loggedRead.failure);
      const zones = yield* Effect.promise(() => heartRateZones(dataDir));
      const built = yield* Effect.promise(() => exerciseActivities({ byHand: runs._tag === "Success" ? runs.success : [], workouts, rules, read, maps, logged: logs, trips: keptTrips(db), zones, cannabis: calendar ? cannabisLogged(calendar) : [] }));
      if (runs._tag === "Failure") for (const b of built) b.detail.cannotDelete ??= `It cannot be deleted now, as not every copy of it can be known: ${runs.failure.message}.`;
      return built;
    });
}

/** When cannabis was logged, by `calendar`; none, said in the log, while the calendar cannot be read (it throws then), as the activities need nothing else of it. */
function cannabisLogged(calendar: ModuleLive["calendar"]): number[] {
  try {
    return cannabisTimes(calendar);
  } catch (error) {
    console.error(`[exercise] no walk is marked for cannabis logged on it while the calendar cannot be read: ${(error as Error).message}`);
    return [];
  }
}

/** Each origin's trust rules, from its connector's settings (data/connectors/<origin>.json); none where they are wrong. */
export async function trustRulesOf(dataDir: string, origins: string[]): Promise<Record<string, import("./workouts.ts").TrustRule[]>> {
  const rules: Record<string, import("./workouts.ts").TrustRule[]> = {};
  for (const origin of origins) {
    const found = trustRules(await readSettings(join(dataDir, "connectors", `${origin}.json`)).catch(() => ({})));
    if (found instanceof Error) console.error(`data/connectors/${origin}.json: ${found.message}; none of its heart rate is trusted until it is fixed`);
    rules[origin] = found instanceof Error ? [] : found;
  }
  return rules;
}

/** The runs transcribed by hand, from the health module when it is on; the error the page shows otherwise. */
const runsByHand: Effect.Effect<readonly Run[], Error> = Effect.serviceOption(RunsByHand).pipe(
  Effect.flatMap((offered) => (Option.isSome(offered) ? offered.value.runs : Effect.fail(new Error("the health module is off")))),
);

/** The workouts logged in Rituals, from the rituals module while it offers them (failing while they cannot be read); none otherwise. */
const ritualWorkouts: Effect.Effect<readonly LoggedWorkout[], Error> = Effect.serviceOption(RitualWorkouts).pipe(
  Effect.flatMap((offered) => (Option.isSome(offered) ? offered.value.logged : Effect.succeed([]))),
);

/** The reads over `load`, the index on `db`, each route laid on `maps`' regions. */
export function exerciseReads(load: ExerciseLoader, db: DatabaseSync, maps: MapStore): ExerciseReads["Service"] {
  const regions = Effect.promise(() => maps.regions());
  const activities = Effect.flatMap(regions, (at) => load(db, at));
  const activitiesWithLogs = Effect.flatMap(regions, (at) => load(db, at, (error) => Effect.fail(error)));
  return { activities, activitiesWithLogs, maps };
}

/** The Exercise service the module offers (../services.ts), over `reads`: the peak. */
export function exerciseService(reads: ExerciseReads["Service"]): Exercise["Service"] {
  return { peak: Effect.map(reads.activities, peakOf) };
}

/**
 * The module's services as one Layer: its own reads over the archive kept at `folder` and the index on `db`, the maps
 * in the folder opened as asked and closed as the server stops (Maps too, for the map route), its Exercise, its
 * ExerciseSessions, its WorkoutEnds, and `trips` as its TripWorkouts (tripWorkouts.ts's, over `db` and the calendar);
 * `calendar` says when cannabis was logged (cannabis.ts).
 */
export function exerciseLayer(folder: string, db: DatabaseSync, trips: TripWorkouts["Service"], calendar?: ModuleLive["calendar"]): Layer.Layer<ExerciseReads | Exercise | LocalMaps | Maps | ExerciseSessions | WorkoutEnds | TripWorkouts> {
  return Layer.effectContext(
    Effect.gen(function* () {
      const maps = yield* Effect.acquireRelease(Effect.sync(() => mapStore(folder)), (store) => Effect.promise(() => store.close()));
      const reads = exerciseReads(exerciseLoader(folder, runsByHand, ritualWorkouts, calendar), db, maps);
      return Context.make(ExerciseReads, reads).pipe(Context.add(Exercise, exerciseService(reads)), Context.add(LocalMaps, localMaps(folder, maps)), Context.add(Maps, maps), Context.add(ExerciseSessions, exerciseSessions(db)), Context.add(WorkoutEnds, workoutEnds(db, folder)), Context.add(TripWorkouts, trips));
    }),
  );
}
