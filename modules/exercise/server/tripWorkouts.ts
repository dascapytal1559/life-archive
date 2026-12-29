// The captain's walks and rides as his location history has them (../services.ts's TripWorkouts): a walk his phone's
// motion and fixes agree on, with no question asked, and a ride (or a walk) he said of one of his trips. Which they are
// is the location history's to say (modules/location-history/server/walksAndRides.ts), afresh each time it looks; each
// is kept here (db.ts's trip_workout) as a workout of his like any other: a row in the calendar (kind workout, its
// family its subkind, keyed on the location history's id for it under TRIP_ORIGIN), a session (sessions.ts) and an
// activity on the Fitness page (activities.ts). Its time is read from his recorded data (time basis data_recorded, its
// source naming the record), and one he said himself has when he said it as its told-at.
//
// The location history hands over a span's whole, so what it no longer has (a device's workout came over it, he said it
// was neither) is taken away here by its absence, never from the Fitness page. He takes one back in the Workouts
// table's drawer, which says so to the location history (workoutEdits.ts).

import type { DatabaseSync } from "node:sqlite";
import { dayKey, Effect, timeText, transaction, type CalendarRow, type ModuleLive } from "life-archive/sdk/server.ts";
import { TRIP_ORIGIN, type TripFamily, type TripStop, type TripToKeep, type TripWorkouts } from "../services.ts";
import { EXERCISE } from "./db.ts";

/** A walk or ride as the module keeps it. */
export interface TripWorkout {
  trip: string;
  family: TripFamily;
  at: number;
  atEnd: number;
  distanceM: number | null;
  stops: readonly TripStop[];
  /** When he said it was one; null for one his phone alone tells. */
  saidAt: number | null;
  timeSource: string;
  keptAt: number;
}

/** The sport each family is kept as, in Polar's words, as the Workouts table names a recorded one's. */
export const TRIP_SPORTS: Record<TripFamily, string> = { walk: "WALKING", ride: "CYCLING" };

/** What recorded a walk or ride, as the Workouts table's "Recorded by" says it. */
export const TRIP_RECORDER = "iPhone recorder";

/** Every walk and ride kept, by start. */
export function keptTrips(db: DatabaseSync): TripWorkout[] {
  const rows = db
    .prepare("SELECT trip, family, at, at_end AS atEnd, distance_m AS distanceM, stops, said_at AS saidAt, time_source AS timeSource, kept_at AS keptAt FROM trip_workout ORDER BY at, trip")
    .all() as unknown as Array<Omit<TripWorkout, "stops"> & { stops: string }>;
  return rows.map((row) => ({ ...row, stops: JSON.parse(row.stops) as TripStop[] }));
}

/** An instant to the nearest minute, so a stop's times and its length agree. */
const toMinute = (at: number): number => Math.round(at / 60_000) * 60_000;

/** A stop in words: "9:58 pm to 10:02 pm, 4 min", with where it was when that is known ("at Home"). */
export const stopText = ({ from, to, named }: TripStop): string =>
  `${timeText(toMinute(from))} to ${timeText(toMinute(to))}, ${(toMinute(to) - toMinute(from)) / 60_000} min${named === null ? "" : ` at ${named}`}`;

/** A walk or ride as a row of the calendar: a workout at its time, read from his recorded data. */
export function tripRow({ trip, family, at, atEnd, distanceM, stops, saidAt, timeSource }: TripWorkout): CalendarRow {
  return {
    module: EXERCISE, origin: TRIP_ORIGIN, nativeId: trip, shape: "moment", kind: "workout", subkind: family, at, atEnd, day: dayKey(at),
    self: true, direction: null, size: null, hasContent: false, people: [],
    facts: { sport: TRIP_SPORTS[family], distance_m: distanceM, recorder: TRIP_RECORDER, timed: true, ...(stops.length > 0 ? { stops: stops.length } : {}) },
    summary: null, ...(saidAt === null ? {} : { toldAt: saidAt }), timeBasis: "data_recorded", timeSource,
  };
}

/** Whether `kept` says what `trip` does, so it is left as it is. */
const sameAs = (kept: TripWorkout, trip: TripToKeep, distanceM: number | null): boolean =>
  kept.family === trip.family && kept.at === trip.start && kept.atEnd === trip.end && kept.distanceM === distanceM && kept.saidAt === trip.saidAt && kept.timeSource === trip.timeSource && JSON.stringify(kept.stops) === JSON.stringify(trip.stops);

/** Makes `trips` the walks and rides kept that began in `span`, at `now`, in one transaction: how many were written (new or changed) and withdrawn. */
export function keepTrips(db: DatabaseSync, span: { from: number; to: number }, trips: readonly TripToKeep[], now: number): { written: number; withdrawn: number } {
  return transaction(db, () => {
    const before = new Map(keptTrips(db).map((kept) => [kept.trip, kept]));
    const given = new Set(trips.map((trip) => trip.trip));
    const gone = [...before.values()].filter((kept) => kept.at >= span.from && kept.at < span.to && !given.has(kept.trip));
    for (const { trip } of gone) db.prepare("DELETE FROM trip_workout WHERE trip = ?").run(trip);
    let written = 0;
    const write = db.prepare(
      `INSERT INTO trip_workout (trip, family, at, at_end, distance_m, stops, said_at, time_source, kept_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (trip) DO UPDATE SET family = excluded.family, at = excluded.at, at_end = excluded.at_end, distance_m = excluded.distance_m,
         stops = excluded.stops, said_at = excluded.said_at, time_source = excluded.time_source, kept_at = excluded.kept_at`,
    );
    for (const trip of trips) {
      const distanceM = trip.meters === null ? null : Math.round(trip.meters);
      const kept = before.get(trip.trip);
      if (kept && sameAs(kept, trip, distanceM)) continue;
      write.run(trip.trip, trip.family, trip.start, trip.end, distanceM, JSON.stringify(trip.stops), trip.saidAt, trip.timeSource, now);
      written++;
    }
    return { written, withdrawn: gone.length };
  });
}

/** The service over the module's database `db`, its calendar rows made whole again (`rows`, calendar.ts's exerciseRows) when anything changed. */
export function tripWorkouts(db: DatabaseSync, { calendar }: Pick<ModuleLive, "calendar">, rows: () => CalendarRow[], now: () => number = Date.now): TripWorkouts["Service"] {
  return {
    keep: (span, trips) =>
      Effect.sync(() => {
        const changed = keepTrips(db, span, trips, now());
        if (changed.written + changed.withdrawn > 0) calendar.replace(rows());
        return changed;
      }),
  };
}
