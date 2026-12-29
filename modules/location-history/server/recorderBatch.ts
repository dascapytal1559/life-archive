// A batch the iPhone recorder sends, checked against the contract (docs/recorder-contract.md): its envelope whole, and
// each of its events on its own, so one bad event refuses only itself. Pure; recorder.ts stores what passes.
//
// Nothing here says a coordinate: a refusal names the field (`events[3].lat`), never its value.

import { InvalidInputError } from "life-archive/sdk/server.ts";
import { MOTION_ACTIVITIES, MOTION_CONFIDENCES, type MotionActivity, type MotionConfidence, type RecorderVersion } from "../wire.ts";

/** The most events one batch may carry, and the most bytes its body may be: the phone splits a longer queue into batches. */
export const RECORDER_MAX_EVENTS = 500;
export const RECORDER_MAX_BYTES = 256 * 1024;

/** The furthest an event's time may lie ahead of the archive's clock (a phone's clock a little fast), and the earliest it may be. */
const AHEAD_MS = 24 * 60 * 60 * 1000;
const EARLIEST = Date.parse("2007-01-01T00:00:00Z");

/** The largest accuracy kept, in metres: a fix vaguer than this is a fault, not a place. */
export const RECORDER_MAX_ACCURACY_M = 100_000;

/** The longest interval of steps: as long as iOS keeps its step counter's history. */
const STEPS_MAX_MS = 7 * 24 * 60 * 60 * 1000;
/** The longest workout taken: a week, as a few days' hike might run. */
const WORKOUT_MAX_MS = 7 * 24 * 60 * 60 * 1000;
/** The most pauses and resumes one workout carries, and the most points its route: a longer route is thinned by the phone, evenly in time, so one workout always fits a batch's bytes alone. */
export const WORKOUT_MAX_PAUSES = 1000;
export const ROUTE_MAX_POINTS = 4000;
/** How far before its start or after its end a route's point may lie, in seconds: Health's route can begin as the phone found its first fix. */
const ROUTE_SLACK_S = 3600;

/** How closely the phone followed him, as its diary says it: off, resting, about 100 m, or the best there is. */
export const TRACKING_ACCURACIES = ["off", "low", "medium", "high"] as const;
export type TrackingAccuracy = (typeof TRACKING_ACCURACIES)[number];
/** How a batch left the phone: by the app itself, or left with iOS's background upload. */
export const SEND_ROUTES = ["direct", "ios"] as const;
/** A workout's events that say when it stopped and started again: his own pause and resume, and the ones a device made when he stopped moving (HKWorkoutEventType's pause, resume, motionPaused, motionResumed). */
export const WORKOUT_PAUSES = ["pause", "resume", "motion-paused", "motion-resumed"] as const;
export type WorkoutPauseType = (typeof WORKOUT_PAUSES)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** ISO 8601 with its offset: a date, a time to the second, a fraction if any, and Z or ±HH:MM. */
const STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
/** The diary's words: lower-case, joined by hyphens, and no digit, so none can carry a coordinate. */
const WORDS = /^[a-z]+(?:-[a-z]+)*$/;
const WORDS_MAX = 40;
/** HKWorkoutActivityType's case name as Swift spells it (cycling, traditionalStrengthTraining). */
const ACTIVITY_TYPE = /^[a-z][A-Za-z0-9]{0,59}$/;
/** A source app's bundle id as HealthKit gives it (com.apple.health, and a device's own with a UUID in it). */
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;
const SOURCE_NAME_MAX = 200;

const BATCH_KEYS = new Set(["version", "installation", "events"]);
/** What each kind carries beside its id, kind and capturedAt: all of it and nothing else, so both sides build to exactly this contract. */
const KEYS = {
  point: ["lat", "lng", "accuracyM", "speedMps", "speedAccuracyMps", "courseDeg", "courseAccuracyDeg", "altitudeM", "altitudeAccuracyM"],
  visit: ["lat", "lng", "accuracyM", "arrivedAt", "departedAt"],
  activity: ["activities", "confidence"],
  steps: ["endedAt", "steps", "distanceM", "paceSPerM", "floorsUp", "floorsDown"],
  tracking: ["accuracy", "cause"],
  launch: ["cause", "onScreen"],
  asleep: ["endedAt"],
  send: ["endedAt", "route", "events", "status", "failure"],
  workout: ["endedAt", "activityType", "sourceName", "sourceBundleId", "distanceM", "energyKcal", "events", "route"],
  "workout-deleted": ["workout"],
} as const;
type Kind = keyof typeof KEYS;
const KINDS = Object.keys(KEYS) as Kind[];
/** The kinds version 4 added: a batch of version 3 carries none of them. */
const WORKOUT_KINDS: readonly Kind[] = ["workout", "workout-deleted"];
/** The kinds each version takes. */
const KINDS_OF: Record<RecorderVersion, readonly Kind[]> = { 3: KINDS.filter((kind) => !WORKOUT_KINDS.includes(kind)), 4: KINDS };

/** A time as the phone wrote it, and its instant. */
export interface Stamp {
  text: string;
  at: number;
}

/** What every event carries: its id as sent, which the answer gives back, and when it happened or began. */
interface EventBase {
  id: string;
  capturedAt: Stamp;
}

/** What iOS said of a fix beside its place, each with how far off it may be; each pair null when not known. */
export interface FixSignals {
  speedMps: number | null;
  speedAccuracyMps: number | null;
  courseDeg: number | null;
  courseAccuracyDeg: number | null;
  altitudeM: number | null;
  altitudeAccuracyM: number | null;
}

/** A point or a visit: where the phone was. */
export interface PlaceEvent extends EventBase {
  kind: "point" | "visit";
  lat: number;
  lng: number;
  accuracyM: number;
  /** A visit's; null while the phone did not know it (and always for a point). */
  arrivedAt: Stamp | null;
  departedAt: Stamp | null;
  /** A point's; null for a visit. */
  signals: FixSignals | null;
}

/** A change of the phone's motion activity (CMMotionActivity): every activity raised together, in MOTION_ACTIVITIES' order; it holds until the next. */
export interface ActivityEvent extends EventBase {
  kind: "activity";
  activities: MotionActivity[];
  confidence: MotionConfidence;
}

/** The step counter (CMPedometer) over an interval from `capturedAt`. */
export interface StepsEvent extends EventBase {
  kind: "steps";
  endedAt: Stamp;
  steps: number;
  distanceM: number | null;
  paceSPerM: number | null;
  floorsUp: number | null;
  floorsDown: number | null;
}

/** An entry of the phone's diary: each field its kind does not carry is null. */
export interface DiaryEvent extends EventBase {
  kind: "tracking" | "launch" | "asleep" | "send";
  endedAt: Stamp | null;
  accuracy: TrackingAccuracy | null;
  cause: string | null;
  onScreen: boolean | null;
  route: (typeof SEND_ROUTES)[number] | null;
  events: number | null;
  status: number | null;
  failure: string | null;
}

/** A pause or a resume in a workout, and when. */
export interface WorkoutPause {
  type: WorkoutPauseType;
  at: Stamp;
}

/** A point of a workout's route: seconds after the workout's capturedAt (negative before it), latitude, longitude and accuracy in metres. */
export type RoutePoint = [offsetS: number, lat: number, lng: number, accuracyM: number];

/** A workout Apple Health holds (HKWorkout), from `capturedAt`, its start, to `endedAt`: its id is HealthKit's UUID for it. */
export interface WorkoutEvent extends EventBase {
  kind: "workout";
  endedAt: Stamp;
  activityType: string;
  sourceName: string;
  sourceBundleId: string;
  distanceM: number | null;
  energyKcal: number | null;
  /** Its pauses and resumes, by time. */
  events: WorkoutPause[];
  /** Its route (HKWorkoutRoute), its points by time; null where Health holds none. */
  route: RoutePoint[] | null;
}

/** A workout deleted from Apple Health: `workout`, its UUID, lower-case. */
export interface WorkoutDeletedEvent extends EventBase {
  kind: "workout-deleted";
  workout: string;
}

/** One event of a batch, checked. */
export type RecorderEvent = PlaceEvent | ActivityEvent | StepsEvent | DiaryEvent | WorkoutEvent | WorkoutDeletedEvent;

/** A batch, its envelope checked; each event checked on its own. */
export interface RecorderBatch {
  installation: string;
  events: Array<{ index: number; event: RecorderEvent } | { index: number; id: string | null; reason: string }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A time with its offset, read to the millisecond; null for anything else. */
export function readStamp(value: unknown): Stamp | null {
  if (typeof value !== "string") return null;
  const parts = STAMP.exec(value);
  if (!parts) return null;
  const at = Date.parse(`${parts[1]}.${(parts[2] ?? "").padEnd(3, "0").slice(0, 3)}${parts[3]}`);
  return Number.isFinite(at) ? { text: value, at } : null;
}

/** The one activity a change is called where one word is wanted: the first raised of these, else unknown. */
const MAIN_FIRST: readonly MotionActivity[] = ["cycling", "running", "walking", "automotive", "stationary"];
export const mainActivity = (activities: readonly MotionActivity[]): MotionActivity => MAIN_FIRST.find((activity) => activities.includes(activity)) ?? "unknown";

/** "a", "a or b", "a, b or c". */
const orList = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`);

/** "a point", "an activity". */
export const aKind = (kind: string): string => `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;

/** Why an event is refused: the field named, never its value. */
class Refused extends Error {}

/** One event checked against the contract's version `version` at `now`; throws Refused when it is not the contract's. */
function readEvent(raw: unknown, where: string, now: number, version: RecorderVersion): RecorderEvent {
  const refuse: (reason: string) => never = (reason) => {
    throw new Refused(`${where}${reason}`);
  };
  if (!isRecord(raw)) return refuse(" is not an object");
  if (typeof raw.id !== "string" || !UUID.test(raw.id)) return refuse(".id is not a UUID");
  const kind = raw.kind as Kind;
  if (!KINDS_OF[version].includes(kind)) return refuse(`.kind is not ${orList(KINDS_OF[version])}${version === 3 && KINDS.includes(kind) ? " (a workout is version 4's)" : ""}`);
  const allowed: readonly string[] = ["id", "kind", "capturedAt", ...KEYS[kind]];
  const stray = Object.keys(raw).find((key) => !allowed.includes(key));
  if (stray !== undefined) return refuse(` has a field ${aKind(kind)} does not carry (${JSON.stringify(stray.slice(0, 40))})`);

  const time = (key: string): Stamp => {
    const stamp = readStamp(raw[key]);
    if (!stamp) return refuse(`.${key} is not an ISO 8601 time with its offset`);
    if (stamp.at < EARLIEST || stamp.at > now + AHEAD_MS) return refuse(`.${key} is outside the times the archive takes`);
    return stamp;
  };
  const number = (key: string, low: number, high: number, what: string): number => {
    const value = raw[key];
    return typeof value === "number" && value >= low && value <= high ? value : refuse(`.${key} is not ${what}`);
  };
  const whole = (key: string, high: number, low = 0): number => (Number.isInteger(raw[key]) ? number(key, low, high, `a whole number from ${low} to ${high}`) : refuse(`.${key} is not a whole number from ${low} to ${high}`));
  const from = (low: number, high: number, unit: string) => `${unit} from ${low} to ${high}`;
  /** What `read` reads of `key`, or null where the phone says null; a field left out is refused. */
  const known = <T>(key: string, read: () => T): T | null => (!(key in raw) ? refuse(`.${key} is missing (null when not known)`) : raw[key] === null ? null : read());
  const word = <T extends string>(key: string, of: readonly T[]): T => (of.includes(raw[key] as T) ? (raw[key] as T) : refuse(`.${key} is not ${orList(of)}`));
  const words = (key: string): string => {
    const value = raw[key];
    return typeof value === "string" && value.length <= WORDS_MAX && WORDS.test(value) ? value : refuse(`.${key} is not lower-case words joined by hyphens, at most ${WORDS_MAX} characters`);
  };
  /** A reading and how far off it may be: both known, or neither. */
  const reading = (key: string, accuracyKey: string, read: () => number, readAccuracy: () => number): [number | null, number | null] => {
    const pair: [number | null, number | null] = [known(key, read), known(accuracyKey, readAccuracy)];
    return (pair[0] === null) === (pair[1] === null) ? pair : refuse(`.${key} and ${accuracyKey} are not both known or both null`);
  };

  const base = { id: raw.id, capturedAt: time("capturedAt") };
  /** When an interval begun at capturedAt ended, after it (or, with `instant`, no earlier), at most `most` ms on. */
  const ended = (instant = false, most = Infinity): Stamp => {
    const endedAt = time("endedAt");
    const length = endedAt.at - base.capturedAt.at;
    if (length < 0 || (length === 0 && !instant)) return refuse(`.endedAt is ${instant ? "before" : "not after"} its capturedAt`);
    return length > most ? refuse(`.endedAt is over ${most / (24 * 60 * 60 * 1000)} days after its capturedAt`) : endedAt;
  };

  switch (kind) {
    case "point":
    case "visit": {
      const place = {
        lat: number("lat", -90, 90, "a latitude"),
        lng: number("lng", -180, 180, "a longitude"),
        accuracyM: number("accuracyM", 0, RECORDER_MAX_ACCURACY_M, from(0, RECORDER_MAX_ACCURACY_M, "metres")),
      };
      if (kind === "visit") {
        const arrivedAt = known("arrivedAt", () => time("arrivedAt"));
        const departedAt = known("departedAt", () => time("departedAt"));
        if (arrivedAt && departedAt && departedAt.at < arrivedAt.at) return refuse(".departedAt is before its arrivedAt");
        return { ...base, kind, ...place, arrivedAt, departedAt, signals: null };
      }
      const bounded = (key: string, low: number, high: number, unit: string) => () => number(key, low, high, from(low, high, unit));
      const [speedMps, speedAccuracyMps] = reading("speedMps", "speedAccuracyMps", bounded("speedMps", 0, 1000, "metres a second"), bounded("speedAccuracyMps", 0, 1000, "metres a second"));
      const [courseDeg, courseAccuracyDeg] = reading("courseDeg", "courseAccuracyDeg", bounded("courseDeg", 0, 360, "degrees"), bounded("courseAccuracyDeg", 0, 360, "degrees"));
      const [altitudeM, altitudeAccuracyM] = reading("altitudeM", "altitudeAccuracyM", bounded("altitudeM", -1000, 100_000, "metres"), bounded("altitudeAccuracyM", 0, 100_000, "metres"));
      return { ...base, kind, ...place, arrivedAt: null, departedAt: null, signals: { speedMps, speedAccuracyMps, courseDeg, courseAccuracyDeg, altitudeM, altitudeAccuracyM } };
    }
    case "activity": {
      const raised: unknown = raw.activities;
      if (!Array.isArray(raised) || raised.some((one) => !MOTION_ACTIVITIES.includes(one)) || new Set(raised).size !== raised.length) {
        return refuse(`.activities is not a list, each once, of ${orList(MOTION_ACTIVITIES)}`);
      }
      return { ...base, kind, activities: MOTION_ACTIVITIES.filter((activity) => raised.includes(activity)), confidence: word("confidence", MOTION_CONFIDENCES) };
    }
    case "workout":
      return { ...base, kind, ...workoutOf(raw, base.capturedAt, ended(false, WORKOUT_MAX_MS), { refuse, known, number }) };
    case "workout-deleted":
      return typeof raw.workout === "string" && UUID.test(raw.workout) ? { ...base, kind, workout: raw.workout.toLowerCase() } : refuse(".workout is not a UUID");
    case "steps":
      return {
        ...base,
        kind,
        endedAt: ended(false, STEPS_MAX_MS),
        steps: whole("steps", 1_000_000),
        distanceM: known("distanceM", () => number("distanceM", 0, 1_000_000, from(0, 1_000_000, "metres"))),
        paceSPerM: known("paceSPerM", () => number("paceSPerM", 0, 100_000, from(0, 100_000, "seconds a metre"))),
        floorsUp: known("floorsUp", () => whole("floorsUp", 10_000)),
        floorsDown: known("floorsDown", () => whole("floorsDown", 10_000)),
      };
  }
  const entry = { ...base, endedAt: null, accuracy: null, cause: null, onScreen: null, route: null, events: null, status: null, failure: null };
  switch (kind) {
    case "tracking":
      return { ...entry, kind, accuracy: word("accuracy", TRACKING_ACCURACIES), cause: words("cause") };
    case "launch":
      return { ...entry, kind, cause: words("cause"), onScreen: typeof raw.onScreen === "boolean" ? raw.onScreen : refuse(".onScreen is not true or false") };
    case "asleep":
      return { ...entry, kind, endedAt: ended() };
    case "send": {
      const status = known("status", () => whole("status", 599, 100));
      const failure = known("failure", () => words("failure"));
      if ((status === null) === (failure === null)) return refuse(" says neither or both of status and failure: exactly one is null");
      return { ...entry, kind, endedAt: ended(true), route: word("route", SEND_ROUTES), events: whole("events", RECORDER_MAX_EVENTS), status, failure };
    }
  }
}

/** What a workout's fields are read with: readEvent's own readers. */
interface Readers {
  refuse: (reason: string) => never;
  known: <T>(key: string, read: () => T) => T | null;
  number: (key: string, low: number, high: number, what: string) => number;
}

/** A workout's own fields, from `start` to `end`, read from `raw` with readEvent's readers. */
function workoutOf(raw: Record<string, unknown>, start: Stamp, end: Stamp, { refuse, known, number }: Readers): Omit<WorkoutEvent, keyof EventBase | "kind"> {
  const text = (key: string, test: (value: string) => boolean, what: string): string => {
    const value = raw[key];
    return typeof value === "string" && test(value) ? value : refuse(`.${key} is not ${what}`);
  };
  const activityType = text("activityType", (value) => ACTIVITY_TYPE.test(value), "HKWorkoutActivityType's case name");
  const sourceName = text("sourceName", (value) => value.trim() !== "" && value.length <= SOURCE_NAME_MAX && !/[\u0000-\u001f\u007f]/.test(value), `a name of 1 to ${SOURCE_NAME_MAX} characters`);
  const sourceBundleId = text("sourceBundleId", (value) => BUNDLE_ID.test(value), "a bundle id");
  const distanceM = known("distanceM", () => number("distanceM", 0, 10_000_000, "metres from 0 to 10000000"));
  const energyKcal = known("energyKcal", () => number("energyKcal", 0, 100_000, "kilocalories from 0 to 100000"));

  const listed = raw.events;
  if (!Array.isArray(listed) || listed.length > WORKOUT_MAX_PAUSES) return refuse(`.events is not a list of at most ${WORKOUT_MAX_PAUSES}`);
  const events = listed.map((one: unknown, i): WorkoutPause => {
    if (!isRecord(one) || Object.keys(one).some((key) => key !== "type" && key !== "at")) return refuse(`.events[${i}] is not {type, at}`);
    if (!WORKOUT_PAUSES.includes(one.type as WorkoutPauseType)) return refuse(`.events[${i}].type is not ${orList(WORKOUT_PAUSES)}`);
    const at = readStamp(one.at);
    if (!at) return refuse(`.events[${i}].at is not an ISO 8601 time with its offset`);
    if (at.at < start.at || at.at > end.at) return refuse(`.events[${i}].at is outside the workout`);
    return { type: one.type as WorkoutPauseType, at };
  });
  events.sort((a, b) => a.at.at - b.at.at);

  const lengthS = (end.at - start.at) / 1000;
  const route = known("route", () => {
    const points = raw.route;
    if (!Array.isArray(points) || points.length === 0 || points.length > ROUTE_MAX_POINTS) return refuse(`.route is not a list of 1 to ${ROUTE_MAX_POINTS} points (null when Health holds none)`);
    let last = -Infinity;
    return points.map((point: unknown, i): RoutePoint => {
      const where = `.route[${i}]`;
      if (!Array.isArray(point) || point.length !== 4 || point.some((value) => typeof value !== "number" || !Number.isFinite(value))) return refuse(`${where} is not [seconds, latitude, longitude, accuracy]`);
      const [offsetS, lat, lng, accuracyM] = point as RoutePoint;
      if (offsetS < -ROUTE_SLACK_S || offsetS > lengthS + ROUTE_SLACK_S) return refuse(`${where}'s seconds are outside the workout by over ${ROUTE_SLACK_S}`);
      if (offsetS < last) return refuse(`${where} is before the point ahead of it`);
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return refuse(`${where} is not a latitude and longitude`);
      if (accuracyM < 0 || accuracyM > RECORDER_MAX_ACCURACY_M) return refuse(`${where}'s accuracy is not metres from 0 to ${RECORDER_MAX_ACCURACY_M}`);
      last = offsetS;
      return [offsetS, lat, lng, accuracyM];
    });
  });
  return { endedAt: end, activityType, sourceName, sourceBundleId, distanceM, energyKcal, events, route };
}

/** A batch's body sent to the address of `version`, checked at `now` against the contract: its envelope whole (else InvalidInputError), each of its events on its own. */
export function readBatch(body: unknown, now: number, version: RecorderVersion): RecorderBatch {
  if (!isRecord(body)) throw new InvalidInputError("a batch is a JSON object");
  const stray = Object.keys(body).find((key) => !BATCH_KEYS.has(key));
  if (stray !== undefined) throw new InvalidInputError(`a batch carries version, installation and events alone, not ${JSON.stringify(stray.slice(0, 40))}`);
  if (body.version !== version) throw new InvalidInputError(`this address takes the recorder contract's version ${version}`);
  if (typeof body.installation !== "string" || !UUID.test(body.installation)) throw new InvalidInputError("installation is not a UUID");
  if (!Array.isArray(body.events)) throw new InvalidInputError("events is not a list");
  if (body.events.length > RECORDER_MAX_EVENTS) throw new InvalidInputError(`a batch carries at most ${RECORDER_MAX_EVENTS} events`);
  return {
    installation: body.installation.toLowerCase(),
    events: body.events.map((raw: unknown, index) => {
      try {
        return { index, event: readEvent(raw, `events[${index}]`, now, version) };
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        return { index, id: isRecord(raw) && typeof raw.id === "string" && UUID.test(raw.id) ? raw.id : null, reason: error.message };
      }
    }),
  };
}
