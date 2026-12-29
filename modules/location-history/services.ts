// The services the location history asks for (docs/modules.md, "The seams"), each a tag made by its key with the SDK's
// serviceKey, so it is the same service as the offerer's tag of that key.
//
//   LocalMaps         the exercise module's (modules/exercise/services.ts), which the Location page's route asks for
//                     optionally (server/http.ts): the maps kept on this Mac, each region's box, its vector tiles and its
//                     labels' fonts, so the page draws its days on the archive's basemap with no map server asked. With
//                     exercise off, or no map of the area downloaded, the page draws a day on a plain ground and says why.
//   ExerciseSessions  the exercise module's, which the route and the agents' tool ask for optionally
//                     (server/workoutsOver.ts): his workouts start to end, each with its family of sport, so a recorder
//                     trip a workout covers takes its mode from it (a ride's is cycling); and which of them a device or
//                     Rituals logged, so none is written twice (server/walksAndRides.ts). With exercise off, a trip's
//                     mode comes from its speed and the phone's motion alone.
//   TripWorkouts      the exercise module's, which the walks and rides are written through (server/writer.ts): keeps
//                     each as a workout of his. With exercise off, there are none.
//   HealthWorkouts    the exercise module's, which the Apple Health workouts the recorder sends are handed to
//                     (server/healthWorkouts.ts): keeps each as a copy of origin apple-health. With exercise off, they wait
//                     here, stored as the phone sent them, until it is on.
//   PlacesAround      the places module's (modules/places/services.ts), which the walks' stops are named through
//                     (server/stopNames.ts): what the open places list kept on this Mac has about a point, no outside
//                     service asked. With places off, or no list kept, a stop is named Home, Work or by his word alone.
//
// Their shapes are copies of their offerers', since a module imports only the SDK and its own files; the shipped
// set's tests hold each the same as its original (shipped/modules/location-history/services.test.ts), TRIP_ORIGIN too.
//
// It offers two:
//
//   LocationNear      (server/near.ts) when he was near a place over a span, from both sources kept apart (range.ts's
//                     stretches), and where a place he named is (home, work, or a place Google named a visit): what the
//                     plans module reads to say whether a plan on his calendar happened where it said (modules/plans/),
//                     its own copy of the shape held to this one by the shipped set's tests
//                     (shipped/modules/plans/services.test.ts).
//   WalksAndRides     (server/walksService.ts) the walks his phone's motion shows over a span and how each stands, one
//                     he is asked of confirmed (the day reconcile, when his journal says he walked, modules/reconcile/),
//                     and his word on a walk or ride (the Workouts table's drawer, modules/exercise/), each module's own
//                     copy held to this one by the shipped set's tests (shipped/modules/reconcile/services.test.ts,
//                     shipped/modules/exercise/services.test.ts).

import type { Stream } from "effect";
import { serviceKey, type Effect } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";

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
  readonly family: "run" | "walk" | "ride" | "swim" | "other";
  /** When it began, ms: its copies' earliest start. */
  readonly start: number;
  /** When it ended, ms: its copies' latest end. */
  readonly end: number;
}

/** His workouts as sessions, start to end, which the exercise module offers. */
export class ExerciseSessions extends serviceKey<ExerciseSessions, {
  /**
   * The sessions that overlap `from` to `to` (ms), oldest first: every workout with both a start and an end (one logged
   * in Rituals with no time is none), as the index and its corrections hold it now.
   */
  readonly between: (from: number, to: number) => Effect.Effect<readonly ExerciseSession[]>;
  /** The calendar's keys of every copy of the workout of which `key` is one (`key` first); none when no workout has that key. */
  readonly copiesOf: (key: EntryKey) => Effect.Effect<readonly EntryKey[]>;
}>()("life-archive/ExerciseSessions") {}

/**
 * The origin of a walk or ride kept from here, as the exercise module keys it in the calendar and among its sessions,
 * beside its own id: how one is told from a workout a device or Rituals logged.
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

/** A place of the open places list near a point. */
export interface PlaceAround {
  readonly name: string;
  /** What it is, in the list's words ("bar", "recreational trail or path"); null when it says none. */
  readonly what: string | null;
  /** How far its pin is from the point, in metres. */
  readonly meters: number;
}

/**
 * What the open places list kept on this Mac has about a point, which the places module offers (its server/around.ts), no
 * outside service asked. The list's word and never his: a place it names fills no entry's Where, which is his to say.
 */
export class PlacesAround extends serviceKey<PlacesAround, {
  /**
   * The one place someone who stopped at a precise point (good to 20 m) was at: the only venue there, or the market or
   * mall whose stalls or shops are all about it; null where the list cannot tell, or none is kept.
   */
  readonly named: (lat: number, lng: number) => Effect.Effect<string | null>;
  /** The places about a point to choose from, at most a dozen: a market or mall it may be in first, then the nearest; none when no list is kept. */
  readonly around: (lat: number, lng: number) => Effect.Effect<readonly PlaceAround[]>;
}>()("life-archive/PlacesAround") {}

/** A place asked about by its coordinates, and how near counts, in metres. */
export interface NearSpot {
  readonly lat: number;
  readonly lng: number;
  readonly radiusM: number;
  /** A moment near it counts only when it is no farther from it than from this point: his time at home, not at a place a block away (modules/plans/server/homes.ts). */
  readonly nearerThan?: { readonly lat: number; readonly lng: number };
  /** The box the place fills, for an area rather than a spot: how near counts is then from the box's edge, 0 anywhere inside it. */
  readonly box?: { readonly south: number; readonly north: number; readonly west: number; readonly east: number };
}

/** A run of moments one source says he was near a place: its first and last, and the moments either side of it (null at the span's edge), ms. */
export interface NearStretch {
  readonly source: "google" | "recorder";
  readonly first: number;
  readonly last: number;
  readonly before: number | null;
  readonly after: number | null;
}

/** A span his location history covers, ms: a moment when its ends are one. */
export interface CoveredSpan {
  readonly first: number;
  readonly last: number;
}

/** When he was near a place over a span. */
export interface NearAnswer {
  /**
   * When either source has him somewhere, near or not, over the span, in time order, none touching the next (whole, so
   * past the span when a record is): a stay, a trip Google recorded, and the moment of each point. Time between two of
   * these is time nothing was recorded.
   */
  readonly covered: readonly CoveredSpan[];
  readonly stretches: readonly NearStretch[];
  /** How close the nearest moment came, in metres; null with none. */
  readonly closestM: number | null;
}

/** A place he named, where the location history finds it: home or work as Google marked them, or a place Google named a visit. */
export interface NamedSpot {
  readonly label: string;
  readonly lat: number;
  readonly lng: number;
  readonly from: "home" | "work" | "google-place";
}

/**
 * Where he stayed over a span, as one source of his location history says: a visit (from its start to its end), or where
 * a trip ended (at its end), with where, ms and degrees: what the plans module asks to find the place a plan named when no
 * name it knows says where that is (modules/plans/server/places.ts).
 */
export interface Stay {
  readonly source: "google" | "recorder";
  readonly what: "visit" | "trip end";
  readonly from: number;
  readonly to: number;
  readonly lat: number;
  readonly lng: number;
  /** The place's own name, where its source gave one (a place Google named a visit); null for none. */
  readonly name: string | null;
}

/** Where he was near a place, which the location history offers (server/near.ts). Facts alone: when, and how near. */
export class LocationNear extends serviceKey<LocationNear, {
  /** When he was near `spot` over [from, to), each source's stretches apart. */
  readonly near: (spot: NearSpot, from: number, to: number) => Effect.Effect<NearAnswer>;
  /** Where `name` is, as he visited it before `before`; null when the history knows no one such place. */
  readonly named: (name: string, before: number) => Effect.Effect<NamedSpot | null>;
  /** Where he stayed over [from, to): each source's visits and trips' ends that overlap it, by when each began. */
  readonly stays: (from: number, to: number) => Effect.Effect<readonly Stay[]>;
  /** Each time it gains something, from now on: the archive days (06:00 to 06:00) it is of, however old (an export imported, what a phone sent late). */
  readonly changes: Stream.Stream<readonly string[]>;
}>()("life-archive/LocationNear") {}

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

/** The captain's walks and rides, which the location history offers (server/walksService.ts). */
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
