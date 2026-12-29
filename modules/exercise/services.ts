// The services the exercise module shares with the other modules (docs/modules.md, "The seams"), each a tag made by
// its key with the SDK's serviceKey, so it is the same service as the other side's tag of that key.
//
//   Exercise        its own, which it offers (server/service.ts's exerciseLayer): the highest heart rate a trusted
//                   recording holds, which the health module asks for optionally, for its physical assessment
//   LocalMaps       its own, which it offers (server/service.ts's exerciseLayer; server/maps/offered.ts): the maps kept
//                   on this Mac (npm run module -- exercise map download <region>), each region's box, its vector tiles
//                   and its labels' fonts, which the location-history module asks for optionally, so its Location page
//                   draws its days on the same basemap with no map server asked
//   ExerciseSessions its own, which it offers (server/sessions.ts): each workout with a start and an end, its copies'
//                   keys in the calendar and its family of sport, which the day reconcile asks for
//                   optionally, to join the photos taken during a workout to it (modules/reconcile/server/exercise.ts),
//                   and the location history, to give a recorder trip a workout covers its mode,
//                   and to write no walk or ride a device logged (modules/location-history/server/workoutsOver.ts,
//                   walksAndRides.ts)
//   WorkoutEnds     its own, which it offers (server/workoutEnds.ts): where each workout's route ended, which the plans
//                   module asks for optionally, to find the place a plan named from where he rode or ran to
//                   (modules/plans/server/spots.ts)
//   TripWorkouts    its own, which it offers (server/tripWorkouts.ts): keeps the captain's walks and rides as his
//                   location history has them, each a workout of his, which the
//                   location history asks for optionally (modules/location-history/server/writer.ts)
//   HealthWorkouts  its own, which it offers (server/healthWorkouts.ts): keeps each Apple Health workout the iPhone
//                   recorder sent as a copy of source apple-health in its index, which the location history asks for
//                   optionally (modules/location-history/server/healthWorkouts.ts)
//   RunsByHand     the health module's, which the Fitness page asks for optionally (server/service.ts): the runs
//                   transcribed by hand, kept in health's by-hand.json; with health off there are none, and no
//                   activity can be deleted (delete.ts)
//   RitualWorkouts  the rituals module's, asked for optionally (server/service.ts): the workouts the captain logged in
//                   Rituals, which the Fitness page lays on the activity each is (server/rituals.ts)
//   RitualHabits    the rituals module's, asked for optionally (server/http.ts): how each day's habits stood, statuses
//                   alone, of which the Bryan Johnson tab counts the one exercise.json names as mobility
//   WalksAndRides   the location history's, asked for optionally (server/workoutEdits.ts): his word on a walk or ride
//                   of its, said from the Workouts table's drawer (that it was neither takes it away)
//
// The last four are copies of their offerers' declarations (modules/health/services.ts, modules/rituals/services.ts,
// modules/location-history/services.ts),
// since a module imports only the SDK and its own files; the shipped set's tests hold each the same as its original
// (shipped/modules/exercise/services.test.ts).

import { serviceKey, type Effect } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { SportFamily } from "./events.ts";
import type { HabitStatus } from "./wire.ts";

/**
 * The highest heart rate a trusted recording holds: when, on what, from which source, and the Fitness page's activity it
 * was recorded in (the page that links it builds its address, as the console is mounted).
 */
export interface Peak {
  bpm: number;
  /** The day, YYYY-MM-DD. */
  date: string;
  sensor: string | null;
  recorder: string | null;
  source: string;
  activity: string;
}

/** What the Fitness page knows that another part may ask for: the exercise module offers it. */
export class Exercise extends serviceKey<Exercise, {
  /** The highest heart rate a trusted recording holds, or null without one; read afresh each time. */
  readonly peak: Effect.Effect<Peak | null>;
}>()("life-archive/Exercise") {}

/** A region's map kept on this Mac: its region's id, the box it covers ([west, south, east, north], in degrees) and its highest zoom. */
export interface LocalMapRegion {
  region: string;
  bbox: [number, number, number, number];
  maxZoom: number;
}

/**
 * The maps kept on this Mac, which the exercise module offers (its downloads, server/maps/): what another module's page
 * draws the archive's basemap from (sdk/viewer.ts's basemapStyle), through a route of its own, so no map server is asked.
 */
export class LocalMaps extends serviceKey<LocalMaps, {
  /** Every region's map that is here, read afresh each time. */
  readonly regions: Effect.Effect<readonly LocalMapRegion[]>;
  /** A vector tile of `region`'s map, its bytes uncompressed; null where the map has none there or is not here. */
  readonly tile: (region: string, z: number, x: number, y: number) => Effect.Effect<Uint8Array | null>;
  /** The glyphs of `font`, one of the basemap's fonts, for the code points `range` ("0-255"); null where there are none. */
  readonly glyphs: (font: string, range: string) => Effect.Effect<Uint8Array | null>;
}>()("life-archive/LocalMaps") {}

/**
 * A workout as another module is told of it: one activity (its copies, one from each source that kept it, are one
 * session), by the calendar's keys of its copies, its family of sport, and when it began and ended.
 */
export interface ExerciseSession {
  /** The calendar's key of its first copy, the earliest begun. */
  readonly key: EntryKey;
  /** The calendar's keys of every copy of it, `key` first. */
  readonly copies: readonly EntryKey[];
  /** Its family of sport, which every copy of it shares. */
  readonly family: SportFamily;
  /** When it began, ms: its copies' earliest start. */
  readonly start: number;
  /** When it ended, ms: its copies' latest end. */
  readonly end: number;
}

/** The workouts as sessions, start to end, which the exercise module offers: what the day reconcile joins the photos taken during one to. */
export class ExerciseSessions extends serviceKey<ExerciseSessions, {
  /**
   * The sessions that overlap `from` to `to` (ms), oldest first: every workout with both a start and an end (one logged
   * in Rituals with no time is none), as the index and its corrections hold it now.
   */
  readonly between: (from: number, to: number) => Effect.Effect<readonly ExerciseSession[]>;
  /** The calendar's keys of every copy of the workout of which `key` is one (`key` first); none when no workout has that key. */
  readonly copiesOf: (key: EntryKey) => Effect.Effect<readonly EntryKey[]>;
}>()("life-archive/ExerciseSessions") {}

/** Where a workout ended, which its route says: its session's key, its family, when it began and ended, and its route's last point. */
export interface WorkoutEnd {
  readonly key: EntryKey;
  readonly family: SportFamily;
  readonly start: number;
  readonly end: number;
  readonly lat: number;
  readonly lng: number;
}

/**
 * Where his workouts ended, which the exercise module offers (server/workoutEnds.ts): what the plans module asks to find
 * the place a plan named when no name it knows says where that is (he rode there).
 */
export class WorkoutEnds extends serviceKey<WorkoutEnds, {
  /** The sessions that ended in [from, to) whose copies hold a route (the first copy that does), oldest first. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly WorkoutEnd[]>;
}>()("life-archive/WorkoutEnds") {}

/**
 * The origin of a walk or ride kept from the location history: its key's in the calendar and among the
 * sessions, beside the location history's own id for it. The location history keeps a copy, held to this by the shipped set's tests.
 */
export const TRIP_ORIGIN = "location-history";

/** What a walk or ride of the location history's is kept as: the two kinds of exercise the captain does not log with a device. */
export type TripFamily = "walk" | "ride";

/** A stop on a walk: from when to when (ms), and the name of where it was (Home, Work, or a place's); null when that is not known. */
export interface TripStop {
  readonly from: number;
  readonly to: number;
  readonly named: string | null;
}

/** A walk or ride of the location history's, to be kept as a workout. */
export interface TripToKeep {
  /** The location history's id for it ("walk-from-<activity id>", a walk of the phone's motion; "trip-from-<visit id>", a recorder trip): the workout's own id. */
  readonly trip: string;
  readonly family: TripFamily;
  /** When it began and ended, ms. */
  readonly start: number;
  readonly end: number;
  /** How far along the recorder's fixes, in metres (a lower bound on the way taken); null where too few are kept to say. */
  readonly meters: number | null;
  readonly stops: readonly TripStop[];
  /** When he said it was one (every ride, and a walk he was asked of), ms: its told-at; null for one his phone's motion and fixes alone tell. */
  readonly saidAt: number | null;
  /** Where its times were read, as a time read from his recorded data names its source ("location history: the phone's walking motion walk-from-…, 19:12 to 20:36"). */
  readonly timeSource: string;
}

/**
 * The captain's walks and rides as his location history has them, which the exercise module offers to keep: each a
 * workout of his, on the calendar and the Fitness page like any other, its time read from his recorded data.
 */
export class TripWorkouts extends serviceKey<TripWorkouts, {
  /**
   * Makes `trips` the walks and rides kept that began in [from, to) (ms), whole: each new or changed one laid on the
   * calendar, and one kept that is not among them taken away. How many of each.
   */
  readonly keep: (span: { readonly from: number; readonly to: number }, trips: readonly TripToKeep[]) => Effect.Effect<{ readonly written: number; readonly withdrawn: number }>;
}>()("life-archive/TripWorkouts") {}

/** The origin of a workout Apple Health holds, as the iPhone recorder sent it: its copies' in the index and the calendar. */
export const HEALTH_ORIGIN = "apple-health";

/** A pause or resume in an Apple Health workout: HKWorkoutEventType's pause, resume, motionPaused or motionResumed. */
export interface HealthPause {
  readonly type: "pause" | "resume" | "motion-paused" | "motion-resumed";
  /** When, ms, and as the phone wrote it. */
  readonly at: number;
  readonly text: string;
}

/** A workout Apple Health holds (HKWorkout), as the iPhone recorder sent it (modules/location-history/docs/recorder-contract.md). */
export interface HealthWorkout {
  /** HealthKit's UUID for it, lower-case: its copy's own id. */
  readonly uuid: string;
  /** When it started and ended, ms, and as the phone wrote them. */
  readonly start: number;
  readonly startText: string;
  readonly end: number;
  readonly endText: string;
  /** HKWorkoutActivityType's case name (cycling, walking, traditionalStrengthTraining). */
  readonly activityType: string;
  /** The app that saved it to Health, by name and bundle id as HealthKit gives them (HKSource). */
  readonly sourceName: string;
  readonly sourceBundleId: string;
  readonly distanceM: number | null;
  readonly energyKcal: number | null;
  /** Its pauses and resumes, by time. */
  readonly events: readonly HealthPause[];
  /** Its route where Health holds one: each point's seconds after `start`, latitude, longitude and accuracy in metres. */
  readonly route: ReadonlyArray<readonly [number, number, number, number]> | null;
}

/**
 * The Apple Health workouts the iPhone recorder sent, which the exercise module offers to keep: each a copy of origin
 * apple-health in its index, from its start to the moment it stopped moving for good, joining another source's copies
 * of the same activity as any copy does.
 */
export class HealthWorkouts extends serviceKey<HealthWorkouts, {
  /** Adds each of `workouts` as a copy, or brings it up to date (one the captain deleted is left out): how many were written, unchanged and left out. */
  readonly keep: (workouts: readonly HealthWorkout[]) => Effect.Effect<{ readonly written: number; readonly unchanged: number; readonly deleted: number }>;
  /** Takes away the copies of the workouts `uuids`, deleted from Health: how many there were. */
  readonly withdraw: (uuids: readonly string[]) => Effect.Effect<{ readonly withdrawn: number }>;
}>()("life-archive/HealthWorkouts") {}

// What it asks for: copies of the health module's and the rituals module's declarations, held to them by the shipped set's tests.

/** A run recorded with a chest strap and transcribed by hand from its sharing page, as health's by-hand.json keeps it. */
export interface Run {
  /** When it started, local time, YYYY-MM-DDTHH:MM. */
  start: string;
  sport: string;
  /** The device whose heart rate it is ("Polar H10"); a Polar watch's is never trusted (docs/features.md's "Health"). */
  device: string;
  trusted: boolean;
  duration: string;
  distanceMi: number | null;
  avgHr: number;
  maxHr: number;
  minHr: number;
  /** The recording app's own max heart rate setting, which its zones are worked out from. */
  hrMaxSetting?: number;
  /** Each zone's share of the run, with its time and lower bound where the page gives them. */
  zones?: Array<{ zone: number; share: number; time?: string; from?: number }>;
  source: string;
}

/** The runs transcribed by hand, which the health module offers (its by-hand.json) and the Fitness page shows as copies. */
export class RunsByHand extends serviceKey<RunsByHand, {
  /** Every run transcribed by hand, read afresh; the error, its message shown on the page, when they cannot be read. */
  readonly runs: Effect.Effect<readonly Run[], Error>;
}>()("life-archive/RunsByHand") {}

/** A workout as the captain logged it in Rituals: its category, Rituals' title, what he said of it and what that states. */
export interface RitualsLog {
  /** Rituals' category ("gym push", "bike"). */
  type: string;
  /** Rituals' title for it ("Gym Push", "Bike 44 min"), else its category. */
  title: string;
  /** His words about it (sets, a duration, the zone): content, shown to him alone. */
  details: string;
  /** When it started, as he said it: an instant with its offset ("2026-11-11T23:15:00+11:00"), or null when not known. */
  startedAt: string | null;
  /** When it ended, the same way, or null when not known. */
  endedAt: string | null;
  /** When he told Rituals of it, the same way; null (or left out) for one from before Rituals kept it. */
  toldAt?: string | null;
  /** How its time is known when it has one: said (user_stated), when he told it (message_received), or read from his recorded data (data_recorded); null (or left out) otherwise. */
  timeBasis?: "user_stated" | "message_received" | "data_recorded" | null;
  /** Where a data_recorded time was read (which data, which record); null (or left out) otherwise. */
  timeSource?: string | null;
  /** The minutes it states, when it states one; null otherwise. */
  minutes: number | null;
  /** The share of it in zone 2 it states, 0 to 1 ("80% zone 2" is 0.8, "zone 2" alone 1); null when it says none. */
  zone2Share: number | null;
  /** Its whole split into zones as stated, adding up to 100% ("10% zone 1, 80% zone 2, 10% zone 3"; "zone 2" alone is all of it), in zone order; null when it states none whole. */
  zoneSplit: LoggedZoneShare[] | null;
}

/** One zone of a logged workout's stated split: the zone and the percent of the workout he said was in it. */
export interface LoggedZoneShare {
  zone: number;
  percent: number;
}

/** A workout logged in Rituals, as the Fitness page reads it. */
export interface LoggedWorkout {
  /** Its address, rituals-<day>-<place in the day, from 1>. */
  id: string;
  day: string;
  family: SportFamily;
  log: RitualsLog;
}

/** The workouts the captain logged in Rituals, oldest first, which the rituals module offers. */
export class RitualWorkouts extends serviceKey<RitualWorkouts, {
  /** Every workout logged there, each read from rituals' store; read afresh each time. None while there is no store; fails when it cannot be read. */
  readonly logged: Effect.Effect<readonly LoggedWorkout[], Error>;
}>()("life-archive/RitualWorkouts") {}

/** One ritual day's habits: its date (an evening's, YYYY-MM-DD) and each habit's status (wire.ts's HabitStatus), by the habit's id on the owner's list. */
export interface HabitDay {
  day: string;
  habits: Readonly<Record<string, HabitStatus>>;
}

/** How each day's habits stood in Rituals, oldest first, which the rituals module offers: statuses alone, never a time, a time held or a note. */
export class RitualHabits extends serviceKey<RitualHabits, {
  /** Every day Rituals' view shows, read afresh each time; none while there is no store, or it cannot be read. */
  readonly days: Effect.Effect<readonly HabitDay[]>;
}>()("life-archive/RitualHabits") {}

// The location history's (modules/location-history/services.ts): his word on a walk or ride of its, from the Workouts
// table's drawer (server/workoutEdits.ts). With it off, such a workout is only read.

/** What he may say of a walk or ride: that it was a walk, a ride, or neither. */
export type Word = "walk" | "ride" | "neither";

/** A walk his phone's motion shows, as another module is told of it. */
export interface ToldWalk {
  /** Its record, `walk-from-…`. */
  readonly id: string;
  /** When it began and ended, ms. */
  readonly start: number;
  readonly end: number;
  /** How far along the recorder's fixes, in metres (a lower bound on the way taken); null where too few are kept to say. */
  readonly meters: number | null;
  /** How it stands: written as a workout of his, waiting for his yes or no (too few fixes to say it took him anywhere), or said by him to be neither walk nor ride. */
  readonly standing: "written" | "asked" | "neither";
}

/** The captain's walks and rides, which the location history offers. */
export class WalksAndRides extends serviceKey<WalksAndRides, {
  /** The walks of his phone's motion that began in [from, to) (ms), by start, a ride by his word left out; none while the exercise module is off. */
  readonly walks: (from: number, to: number) => Effect.Effect<readonly ToldWalk[]>;
  /** Says the walk `id` was one, while he is still asked of it, and writes it: whether it did. One that stands otherwise is left as it is. */
  readonly confirm: (id: string) => Effect.Effect<boolean>;
  /**
   * Keeps `word` as his word on the walk or ride `id` (null takes his word back) and writes it, or takes it away, at
   * once: his word before and after, or why it cannot be said. Given `unless`, what an undo takes back, it is refused
   * where he has said another since.
   */
  readonly say: (id: string, word: Word | null, unless?: { readonly saidSince: Word | null }) => Effect.Effect<{ readonly before: Word | null; readonly after: Word | null } | { readonly refused: string }>;
}>()("life-archive/WalksAndRides") {}
