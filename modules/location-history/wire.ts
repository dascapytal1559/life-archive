// What both of the location history's halves share: its id, its page's key, the addresses of its route and the shapes
// they answer. Neither half imports the other's files: the server half's are no page's to load.
//
//   GET /life-archive/api/m/location-history/timeline          -> TimelineAnswer: every archive day the kept exports or the recorder
//                                                                 reach, with its counts, the gaps over a day, the exports and the maps
//   GET /life-archive/api/m/location-history/timeline/<day>    -> DayAnswer: one archive day's visits, trips and path points, and the recorder's
//   GET /life-archive/api/m/location-history/map/<region>/<z>/<x>/<y>.mvt   -> a vector tile of a map kept on this Mac
//   GET /life-archive/api/m/location-history/map/fonts/<font>/<from>-<to>.pbf -> a font's glyphs, for the map's labels
//   POST /life-archive/api/m/location-history/recorder/v4/events -> the iPhone recorder's batches (docs/recorder-contract.md),
//                                                                 each device with its own token; never the page's (v3 too,
//                                                                 for a build that sends no workouts)
//   GET /life-archive/api/m/location-history/stops?walk=<walk>  -> StopsAnswer: a walk's stops, each with its name and the places it could be named for
//   POST /life-archive/api/m/location-history/stops { walk, from, name } -> StopsAnswer: his word on one, the page's hand alone (null: no place with a name)
//   POST /life-archive/api/m/location-history/stops/clear { walk, from } -> StopsAnswer: his word on one taken back
//
// A day is the archive's (06:00 to 06:00 in its time zone, as the Events calendar's). The map's tiles and fonts are the
// maps the exercise module keeps on this Mac, asked for through its LocalMaps service (services.ts): with that module
// off, or no map of the day's area downloaded, the page draws the day on a plain ground and says so.

import { moduleApi } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/. */
export const LOCATION_HISTORY = "location-history";

/** Its page's key in the rail and the console's address (/life-archive/location). */
export const LOCATION_ASPECT = "location";

/** Its route, under the modules' API. */
export const LOCATION_API = moduleApi(LOCATION_HISTORY);

/** Every day the exports or the recorder reach (TimelineAnswer). */
export const TIMELINE_API = `${LOCATION_API}/timeline`;

/** One archive day (DayAnswer). */
export const dayUrl = (day: string): string => `${TIMELINE_API}/${encodeURIComponent(day)}`;

/** The maps' routes, under it. */
export const MAP_API = `${LOCATION_API}/map`;

/** A region's tiles, as a MapLibre source names them. */
export const tilesUrl = (region: string): string => `${MAP_API}/${encodeURIComponent(region)}/{z}/{x}/{y}.mvt`;

/** The fonts' glyphs, as a MapLibre style names them. */
export const GLYPHS_URL = `${MAP_API}/fonts/{fontstack}/{range}.pbf`;

/** A walk's stops, and his word on one. */
export const STOPS_API = `${LOCATION_API}/stops`;

/** The stops of the walk `walk`. */
export const stopsUrl = (walk: string): string => `${STOPS_API}?${new URLSearchParams({ walk }).toString()}`;

/** The longest name a stop takes. */
export const STOP_NAME_MAX = 200;

/** What named a stop: his word on it, his word on another stop there, or the open places list. */
export type StopNamedBy = "him" | "before" | "places";

/** A stop on a walk, as its drawer shows it. */
export interface StopFacts {
  from: number;
  to: number;
  /** Where it was: Home, Work or a place's name; null when that is not known, or he said it was at none with a name. */
  named: string | null;
  /** What named it; null for Home, Work and a stop nothing names. */
  by: StopNamedBy | null;
  /** The places about it, from the open places list, to choose from. */
  around: Array<{ name: string; what: string | null; meters: number }>;
}

export interface StopsAnswer {
  stops: StopFacts[];
}

/** The recorder contract's version (docs/recorder-contract.md), which its address and every batch name. */
export const RECORDER_VERSION = 4;

/** Every version the archive takes: the one before stays for a build that sends no workouts, its kinds all version 4's but those. */
export const RECORDER_VERSIONS = [3, RECORDER_VERSION] as const;
export type RecorderVersion = (typeof RECORDER_VERSIONS)[number];

/** Where the iPhone recorder sends a batch of `version`: the address names the version, so a phone sending one the archive does not take is answered 404 and keeps its queue. */
export const recorderEventsApi = (version: RecorderVersion): string => `${LOCATION_API}/recorder/v${version}/events`;
export const RECORDER_EVENTS_API = recorderEventsApi(RECORDER_VERSION);

/** A place in degrees: [latitude, longitude]. */
export type LatLng = [number, number];

/** A path point: when (ms) and where. */
export type PathPoint = [at: number, lat: number, lng: number];

/** One archive day the exports or the recorder reach: its bounds, what the export chosen for it holds then, and which export that is. */
export interface TimelineDay {
  /** YYYY-MM-DD: the archive's day, from 06:00 on that date to 06:00 the next. */
  day: string;
  start: number;
  end: number;
  visits: number;
  trips: number;
  points: number;
  /** The export the day is read from (SnapshotInfo's id), by the precedence rule (README.md's "Exports and precedence"); null when none covers it. */
  snapshot: number | null;
  /** What the iPhone recorder holds on the day, apart from Google's: its points (rough fixes left out), and its visits that overlap the day. */
  recorder: { points: number; visits: number };
}

/** A stretch with no path point: from the last point before it to the first after, in ms. */
export interface Gap {
  from: number;
  to: number;
}

/** One export kept: when it was imported, what it covers and holds, and on how many days it is the one read. */
export interface SnapshotInfo {
  id: number;
  importedAt: number;
  /** Its earliest record's start and its latest record's end. */
  firstAt: number;
  lastAt: number;
  visits: number;
  trips: number;
  points: number;
  /** The days it is read for. */
  days: number;
}

/** A map kept on this Mac: its region, its box ([west, south, east, north]) and its highest zoom. */
export interface MapRegionInfo {
  region: string;
  bbox: [number, number, number, number];
  maxZoom: number;
}

/** Every day the kept exports or the recorder reach, oldest first, and what goes with them. */
export interface TimelineAnswer {
  days: TimelineDay[];
  /** The gaps between path points over a day, longest first. */
  gaps: Gap[];
  /** The days, the recorder's own among them; and Google's visits, trips and points across them, each day read from its chosen export. */
  totals: { days: number; visits: number; trips: number; points: number };
  /** The exports kept, newest first. */
  snapshots: SnapshotInfo[];
  /** The maps kept on this Mac, or null while the exercise module, which keeps them, is off. */
  maps: MapRegionInfo[] | null;
  /** The iPhone recorder's events, every installation's, apart from Google's exports. */
  recorder: RecorderInfo;
}

/**
 * What the iPhone recorder has sent, in all: its points (rough fixes apart) and visits, when the first and the last of
 * them are, and from how many installations.
 */
export interface RecorderInfo {
  points: number;
  /** Its rough fixes (isRoughFix), kept but no point of the counts, the lines or the visits. */
  rough: number;
  visits: number;
  /** The earliest and latest time any of its events reaches (a visit's arrival and departure among them); null with none. */
  firstAt: number | null;
  lastAt: number | null;
  installations: number;
}

/** A point the iPhone recorder sent: when its fix was taken, where, and how far off it may be, in metres. */
export interface RecorderPoint {
  /** The event's id, as the phone made it (lower case). */
  id: string;
  at: number;
  place: LatLng;
  accuracyM: number;
}

/**
 * The least precise a recorder point may be, in metres (its accuracyM, iOS's own estimate), and still be a place the
 * phone was: a fix vaguer than this is a rough one (a phone tower's, iOS's 1,414 m among them), which may sit kilometres
 * from where the phone really was. A rough fix is kept as it came, but the page draws it only as a faded circle of its
 * accuracy, never as a point or a line's end, and it is left out of every count, line and visit the recorder's points make.
 */
export const ROUGH_FIX_M = 100;

/** Whether a recorder point is a rough fix: less precise than ROUGH_FIX_M. */
export const isRoughFix = (point: { accuracyM: number }): boolean => point.accuracyM > ROUGH_FIX_M;

/**
 * How far from a recorder visit's place, in metres, a later point may sit and still say the phone is there, before the
 * accuracies: a point stays within a visit whose departure is not known while it is no further from the visit's place
 * than the larger of this and the visit's own accuracy, plus the point's accuracy (staysWithin). Room for a building, a
 * garden or a park, and for the visit's centre, which iOS places by its own fixes, not where the phone lies. Measured on
 * his recorder's first days (30 Nov to 3 Dec 2026): every point taken while he stayed sat within 35 m, its visit's
 * accuracy running 13 to 120 m and the point's 5 to 40; the first point after he left sat 500 m or more away, the
 * recorder taking one every five minutes while he moves.
 */
export const STAY_RADIUS_M = 100;

/** Whether `point` (no rough fix) says the phone is still within `visit`'s place: STAY_RADIUS_M's rule. */
export const staysWithin = (visit: { place: LatLng; accuracyM: number }, point: { place: LatLng; accuracyM: number }): boolean =>
  metresBetween(visit.place, point.place) <= Math.max(STAY_RADIUS_M, visit.accuracyM) + point.accuracyM;

/**
 * A visit the iPhone recorder sent (iOS's visit monitoring): when it arrived and departed, each null while the phone
 * did not know it yet (a later event of the same id fills it in), where, how far off it may be, and the span the page
 * draws it over.
 */
export interface RecorderVisit {
  id: string;
  /** When the phone made the event (its latest, for a visit sent again). */
  capturedAt: number;
  arrivedAt: number | null;
  departedAt: number | null;
  place: LatLng;
  accuracyM: number;
  /**
   * The span it covers: from its arrival (else when the phone made it, or its departure when that is earlier) to its
   * departure; while that is not known, to the next event after the phone made it that says the phone left, of its
   * installation or of another under the same device name (a reinstall): a visit, or a point outside its place
   * (staysWithin: a point within it says the phone is still there); else to now (it is still there). So a stay begun
   * yesterday evening is on today's page before the phone leaves.
   */
  from: number;
  to: number;
  /** What its span ends at: its departure, the device's next event that says it left (its installation's or a reinstall's: a visit, or a point outside its place), or the archive's clock when the day was read. */
  ends: "departure" | "next-event" | "now";
}

/**
 * How a recorder trip went: the mode, from a workout of his over it, its speed or the phone's motion, in the order
 * TripModeFrom gives. "Unknown" where nothing it holds tells.
 */
export const TRIP_MODES = ["cycling", "running", "walking", "swimming", "in a vehicle", "unknown"] as const;
export type TripMode = (typeof TRIP_MODES)[number];

/**
 * What the phone's motion coprocessor said it was doing (iOS's CMMotionActivity), as the recorder sends it in an
 * activity event (docs/recorder-contract.md): the words it raised together, and how sure iOS was. The phone says it only
 * when it changes, so each holds until the next. Where one is wanted, it is the main one (recorderBatch.ts's mainActivity).
 */
export const MOTION_ACTIVITIES = ["walking", "running", "cycling", "automotive", "stationary", "unknown"] as const;
export type MotionActivity = (typeof MOTION_ACTIVITIES)[number];
export const MOTION_CONFIDENCES = ["low", "medium", "high"] as const;
export type MotionConfidence = (typeof MOTION_CONFIDENCES)[number];

/** The mode each activity that moves gives a trip; stationary and unknown give none. Cycling gives a vehicle: the phone names trams and cars so too, and he says which were rides. */
export const ACTIVITY_MODE = { walking: "walking", running: "running", cycling: "in a vehicle", automotive: "in a vehicle" } as const satisfies Partial<Record<MotionActivity, TripMode>>;
export type MovingActivity = keyof typeof ACTIVITY_MODE;

/** What the phone's motion said over a trip: how long it said each activity with medium or high confidence (s), and the one that moves him it said for longest; null when none covers ACTIVITY_MIN_SHARE of it. */
export interface PhoneSaid {
  activity: MovingActivity | null;
  seconds: Partial<Record<MotionActivity, number>>;
}
/**
 * How a recorder trip's mode is known, never presented as recorded, in this order: a workout of his that covers at
 * least half of it (the trip's `workout`: a device's, one logged in Rituals, a walk written from his phone's motion, or
 * a ride by his word), of a sport that says a mode; else its speed, when it was too fast to be a walk, whatever the
 * phone called it: a vehicle, since only he can say it was a bike (the captain, 13 December 2026: "So I'm gonna tell
 * you about the bikes. Otherwise, just assume as a vehicle"); else what the phone's motion said (its cycling a vehicle
 * too); else its speed, when that is a walk's; else nothing, with why. `kmh` is the speed it was set by, along the
 * recorder's fixes, a lower bound: its whole length's with what its two visits may be off by taken off, or, a vehicle
 * by its stretches too fast for a walk over at least half of it, theirs.
 */
export type TripModeFrom = { by: "workout" } | { by: "speed"; kmh: number } | { by: "activity" } | { by: "none"; why: string };
/** A workout of his over a recorder trip: the exercise module's, by the calendar's key of its first copy, its family of sport and its span (ms). */
export interface TripWorkoutRef {
  module: string;
  origin: string;
  nativeId: string;
  family: string;
  start: number;
  end: number;
}

/**
 * The least share of a trip the phone's motion activity must name moving (walking, running, cycling or automotive,
 * said with medium or high confidence; `stationary` moves nothing, so a train it named stationary at the platform and
 * walking down it has no mode from it) for it to give the trip's mode: a quarter. Its `unknown` is not an activity but none named: the recorder sends it when
 * iOS raises none of its classes, which it does for minutes at a time between short spells of the one it does name, on
 * a bike and on foot alike (a ride of 28 minutes on 3 December 2026 named cycling for 8 of them, and nothing
 * else moving for more than 80 seconds). So the share is of what it named, and `unknown` is neither counted against it
 * nor taken to go on with the activity before it (mostly `stationary`, which would then claim minutes he was moving).
 */
export const ACTIVITY_MIN_SHARE = 0.25;

/** Faster than this is too fast to be a walk, and at most this fast, a trip nothing else tells of is taken to be one: walking pace and a little more. */
export const WALKING_MAX_KMH = 7;
/** Shorter than this along its fixes, a trip's speed says nothing of its mode: the ends' own accuracy is that much. */
export const SPEED_MIN_M = 250;

/**
 * The movement between two of the recorder's visits, worked out as the location history is read (never stored, so it
 * is always what its visits and points say now): from the visit it leaves to the next visit the same device sent, or,
 * while there is none yet, still open. Its id names the visit it leaves (`trip-from-<visit id>`), so it is the same trip
 * however its end is learned later, and a time's time_source can name it.
 */
export interface RecorderTrip {
  /** `trip-from-` and the id of the visit it leaves. */
  id: string;
  /** The ids of the visit it leaves, and of the visit it reaches (null while open). */
  fromVisit: string;
  toVisit: string | null;
  /**
   * When it began: the visit's departure, or, where the phone never sent one, its next event after the visit that says
   * it left, a visit or a point outside the visit's place (`begins` says which); and when it ended: the next visit's arrival, else when the phone first saw that visit (`ends`), or,
   * while open, now.
   */
  start: number;
  end: number;
  begins: "departure" | "next-event";
  ends: "arrival" | "visit-first-seen" | "now";
  /** The two visits' places; `to` null while open. */
  from: LatLng;
  to: LatLng | null;
  /** Its length along the recorder's fixes, in metres: from its start's place through its points (rough fixes left out, and those that jump away and back, server/fixes.ts) to its end's, or to its last point while open. A lower bound on the way taken. */
  meters: number;
  /** The recorder's points in it (rough fixes left out), however many days it runs over. */
  points: number;
  /** The last of them, ms; null with none. */
  lastPointAt: number | null;
  mode: TripMode;
  modeFrom: TripModeFrom;
  /** What the phone's motion called it, whatever set its mode; null when it said nothing over it. */
  phone: PhoneSaid | null;
  /**
   * The workout of his covering at least half of what is known of it, whatever set its mode (one of a sport that says
   * a mode first, else of any; of several, the one covering most): so a trip a device already logged is told from one
   * nothing logged. Null with none.
   */
  workout: TripWorkoutRef | null;
}

/** What the page and the agents call a recorder trip's mode: "Cycling", "In a vehicle"; "Travel" when unknown. */
export const tripModeLabel = (mode: TripMode): string => (mode === "unknown" ? "Travel" : mode.charAt(0).toUpperCase() + mode.slice(1));

/** A visit Google inferred: when, which place it guessed and how sure it was. */
export interface VisitEntry {
  kind: "visit";
  /** Its key in the day's list ("visit-12"). */
  id: string;
  start: number;
  end: number;
  /** What the page calls it: "Home", "Work", the place's name when the export gives one, else "Unknown place". */
  label: string;
  /** Google's semantic type as written ("Home", "Unknown", "Searched Address"), when given. */
  semantic: string | null;
  /** Whether it is the owner's home or work, whose place the page names by its label and never by its coordinates. */
  labelled: boolean;
  placeId: string | null;
  address: string | null;
  /** Google's visit hierarchy level (0 for a visit, 1 for one inside another), when given. */
  level: number | null;
  /** Google's confidence in the visit, and in the place it picked, 0 to 1; null when not given. */
  probability: number | null;
  placeProbability: number | null;
  place: LatLng;
  /** The path points in its interval (from the export it was read from). */
  points: number;
}

/** A trip Google inferred: when, its two ends, the mode it guessed and how sure it was, and the path points in its interval. */
export interface TripEntry {
  kind: "trip";
  /** Its key in the day's list ("trip-7"). */
  id: string;
  start: number;
  end: number;
  /** Google's mode as written ("in passenger vehicle", "walking"), or null when none. */
  mode: string | null;
  /** What the page calls it: "Passenger vehicle", "Walking"; "Travel" with no mode. */
  label: string;
  /** Google gave no mode, or under even odds for the one it gave (MODE_UNSURE): the page says the mode is uncertain. */
  modeUncertain: boolean;
  /** Longer than one trip plausibly is (LONG_TRIP_MS): the page asks for it to be checked. */
  long: boolean;
  meters: number | null;
  probability: number | null;
  modeProbability: number | null;
  from: LatLng;
  to: LatLng;
  /** The path points in its interval, oldest first (from the export it was read from); none when Google kept none. */
  path: PathPoint[];
}

export type TimelineEntry = VisitEntry | TripEntry;

/** A place the page names by its label and never by its coordinates: the owner's home or work, where Google's visits say. */
export interface NamedPlace {
  label: "Home" | "Work";
  place: LatLng;
}

/** How near a place a trip's end or a path point must be to be named by it, in metres. */
export const NAMED_RADIUS_M = 150;

/** The earth's mean radius, in metres. */
export const EARTH_M = 6_371_000;

/** Metres between two places on the earth (the haversine). */
export function metresBetween([lat1, lng1]: LatLng, [lat2, lng2]: LatLng): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(a));
}

/** The label of the home or work place `place` is within NAMED_RADIUS_M of (the nearest), or null. */
export function namedNear(place: LatLng, named: readonly NamedPlace[]): NamedPlace["label"] | null {
  let best: { label: NamedPlace["label"]; metres: number } | null = null;
  for (const one of named) {
    const metres = metresBetween(place, one.place);
    if (metres <= NAMED_RADIUS_M && (!best || metres < best.metres)) best = { label: one.label, metres };
  }
  return best?.label ?? null;
}

/**
 * One archive day: its bounds, the export it is read from, its visits and trips by start, its path points, and the
 * export's home and work places (every visit Google marked so), by which the page names a trip's end or a path point
 * near one rather than giving its coordinates.
 */
export interface DayAnswer {
  day: string;
  start: number;
  end: number;
  snapshot: number | null;
  entries: TimelineEntry[];
  points: PathPoint[];
  named: NamedPlace[];
  /**
   * The iPhone recorder's day, apart from Google's: its points on the day, oldest first, its rough fixes (isRoughFix)
   * apart from them, oldest first, its visits that overlap it, by arrival, and the trips between its visits that
   * overlap it, by start.
   */
  recorder: { points: RecorderPoint[]; rough: RecorderPoint[]; visits: RecorderVisit[]; trips: RecorderTrip[] };
}

/** Under this confidence in its mode a trip's mode is said to be uncertain. */
export const MODE_UNSURE = 0.5;

/** Longer than this a single trip is flagged to be checked: six hours. */
export const LONG_TRIP_MS = 6 * 60 * 60 * 1000;

/** The gaps the page lists: over one day. */
export const LONG_GAP_MS = 24 * 60 * 60 * 1000;

/** Two path points further apart than this are not joined by a line: ten minutes. */
export const JOIN_MS = 10 * 60 * 1000;
