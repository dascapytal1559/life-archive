// The workouts as sessions, start to end, with their family of sport, for the other modules (../services.ts's
// ExerciseSessions): what the day reconcile joins the photos taken during a workout to, and what gives a
// recorder trip of the location history its mode. One session is one activity: its copies (Polar's
// API and its export, Garmin's...) matched as the Workouts table and the Fitness page match them (workouts.ts's
// sameActivities: one sport family, starts within two minutes, most of the shorter shared), so a run kept by two sources is
// one session, known by every copy's key in the calendar, whichever of them a card or a drawer shows. Each runs from its
// copies' earliest start to their latest end, as the index and the captain's corrections hold them now. A workout logged
// in Rituals that no other source has (loggedActivities.ts) is a session of its own when he gave it a start and an end;
// one on its day alone is none. A walk or ride of his location history's (tripWorkouts.ts) is a
// copy like a recorded one, matched to any other copy of the same activity, keyed under TRIP_ORIGIN.
//
// Facts alone, as the calendar's rows are: no heart rate, no route, nothing of a copy's file.

import type { DatabaseSync } from "node:sqlite";
import { Effect } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { TRIP_ORIGIN, type ExerciseSession, type ExerciseSessions } from "../services.ts";
import { EXERCISE } from "./db.ts";
import { keptLogged, LOGGED_ORIGIN } from "./loggedActivities.ts";
import { keptTrips } from "./tripWorkouts.ts";
import { WorkoutIndex } from "./workoutIndex.ts";
import { sameActivities } from "./workouts.ts";

const keyOf = (origin: string, nativeId: string): EntryKey => ({ module: EXERCISE, origin, nativeId });

/** Every session the module holds now, oldest first. */
export function sessionsOf(db: DatabaseSync): ExerciseSession[] {
  const kept = [
    ...new WorkoutIndex(db).all().map(({ subkind: family, at, atEnd: endAt, origin, nativeId }) => ({ family, at, endAt, key: keyOf(origin, nativeId) })),
    ...keptTrips(db).map(({ trip, family, at, atEnd: endAt }) => ({ family, at, endAt, key: keyOf(TRIP_ORIGIN, trip) })),
  ].sort((a, b) => a.at - b.at); // stable: the index's copies by start, then id, before a trip that starts with one
  const sessions: ExerciseSession[] = sameActivities(kept).map((members) => {
    const copies = members.map((one) => one.key);
    return { key: copies[0]!, copies, family: members[0]!.family, start: Math.min(...members.map((one) => one.at)), end: Math.max(...members.map((one) => one.endAt)) };
  });
  for (const logged of keptLogged(db)) {
    if (logged.at === null || logged.atEnd === null || logged.atEnd <= logged.at) continue;
    const key = keyOf(LOGGED_ORIGIN, logged.id);
    sessions.push({ key, copies: [key], family: logged.family, start: logged.at, end: logged.atEnd });
  }
  return sessions.sort((a, b) => a.start - b.start || a.key.nativeId.localeCompare(b.key.nativeId));
}

const same = (a: EntryKey, b: EntryKey): boolean => a.module === b.module && a.origin === b.origin && a.nativeId === b.nativeId;

/** The service over the module's database `db`, read afresh at each ask. */
export const exerciseSessions = (db: DatabaseSync): ExerciseSessions["Service"] => ({
  between: (from, to) => Effect.sync(() => sessionsOf(db).filter((session) => session.start < to && session.end > from)),
  copiesOf: (key) =>
    Effect.sync(() => {
      if (key.module !== EXERCISE) return [];
      const session = sessionsOf(db).find((one) => one.copies.some((copy) => same(copy, key)));
      return session ? [key, ...session.copies.filter((copy) => !same(copy, key))] : [];
    }),
});
