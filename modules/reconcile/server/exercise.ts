// The photos taken during a workout, for the day reconcile (run.ts): by the captain's word of 1 December 2026, "Any of
// the photos we take while exercising gets added to that exercise event." His workouts are the exercise module's
// sessions (services.ts's ExerciseSessions: each activity once, however many sources kept a copy, from its start to its
// end); a photo taken from a session's start to its end, both included, joins it by reference, as a meal's photos join
// their meal. By his word of 2 December 2026 the times are the spine: "If its in the workout time attach photos. If
// workout has no span, dont attach any. This way we're still 100% respecting timestamps, which is a spine that
// coordinates everything", so a session that ends as it begins (0 minutes) holds none, however near a photo is. A photo
// this machine's models took for a meal is a meal's, never a workout's: the protein shake after the gym joins its meal (the run
// gives this none of them). A photo two sessions hold (one begun inside another) joins the one begun last. Plain rules
// over the calendar's facts; nothing here sees a picture.
//
// A workout he logged in Rituals is known by its place in that day's list, and leaves the calendar once his watch's copy
// of it arrives, so the photos joined to it would stay on an event no page shows. Before each run and at each load of
// his library (here.ts), whatever their day, the photos of a workout that is gone move to the workout covering the time
// each was taken (followWorkouts); one no workout covers stays as it was, the times being the spine.

import { Effect, Option } from "effect";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { ExerciseSessions, type ExerciseSession } from "../services.ts";
import type { ReconcileStore } from "./store.ts";

/** A photo of the day by its id in Photos and when it was taken. */
export interface Timed {
  readonly uuid: string;
  readonly taken: number;
}

/** A photo joining the workout it was taken during. */
export interface During extends Timed {
  readonly entry: EntryKey;
}

/** Which of `photos` were taken during one of `sessions` (from its start to its end, both included; one with no span holds none), each with the session it joins. */
export function duringWorkouts(photos: readonly Timed[], sessions: readonly ExerciseSession[]): During[] {
  return photos.flatMap((photo) => {
    let holder: ExerciseSession | null = null;
    for (const session of sessions) {
      if (session.end <= session.start) continue;
      if (photo.taken >= session.start && photo.taken <= session.end && (!holder || session.start > holder.start)) holder = session;
    }
    return holder ? [{ uuid: photo.uuid, taken: photo.taken, entry: holder.key }] : [];
  });
}

/** Moves each photo of a workout no longer on the calendar (`there` says which are) to the workout covering the time it was taken; how many moved. */
export const followWorkouts = (store: Pick<ReconcileStore, "linksOfKind" | "moveLink">, there: (entry: EntryKey) => boolean): Effect.Effect<number> =>
  Effect.gen(function* () {
    const workouts = yield* Effect.serviceOption(ExerciseSessions);
    if (Option.isNone(workouts)) return 0;
    let moved = 0;
    for (const link of store.linksOfKind("exercise")) {
      if (there(link.entry)) continue;
      // A workout that ends as the photo was taken holds it, so the span asked for reaches past that instant.
      const [holder] = duringWorkouts([link], yield* workouts.value.between(link.taken - 1, link.taken + 1));
      if (!holder) continue;
      store.moveLink(link.id, holder.entry);
      moved++;
    }
    return moved;
  });
