// The kind of event the module's connectors write, its own (sdk/server.ts's ModuleConnectors `kinds`, which module.ts
// declares): `workout`, one source's copy of a workout, with the lists its check needs (the families of sport, the
// sample streams a copy can hold, where a heart-rate sample came from) and its check, which the core's host runs on
// every workout one of the module's connectors writes. Every source of workouts (Polar's connection and its account
// export, Garmin's) writes the same shape, so its copies are matched and chosen between alike (server/workouts.ts).
//
// The check is written with the core's field checkers, which the SDK hands on, and says what is wrong in words that
// name the field and never quote its value; those words reach the import's log. The module's connectors, its writer
// (server/apply.ts, server/workoutIndex.ts), its tabs and its tests take the kind's types and lists from here.
//
// The core's contract (server/connectors/contract.ts) still checks `workout` itself until its copy goes; events.test.ts
// holds this check to it word for word while both exist.

import { absolute, contentFree, count, oneOf, optional, ordered, text, time } from "life-archive/sdk/server.ts";

/** The kind's name. */
export const WORKOUT = "workout";

/** Families of sport that the same activity keeps in any source, so its copies can be matched (server/workouts.ts). */
export const SPORT_FAMILIES = ["run", "walk", "ride", "swim", "other"] as const;
export type SportFamily = (typeof SPORT_FAMILIES)[number];

/** The sample streams a workout's copy can hold. */
export const WORKOUT_STREAMS = ["heartRate", "rr", "gps", "speed", "distance", "cadence", "altitude", "power", "temperature"] as const;
export type WorkoutStream = (typeof WORKOUT_STREAMS)[number];

/**
 * Where a heart-rate sample came from, when a source says (Garmin's FIT, connectors/garmin/activity.ts): an external
 * sensor paired with the recorder (a chest strap), the recorder's own sensor on the wrist, or not known.
 */
export const HEART_RATE_SENSORS = ["external", "wrist", "unknown"] as const;
export type HeartRateSensor = (typeof HEART_RATE_SENSORS)[number];

/** One stream a copy holds: how many samples (a sensor's gaps not counted) and how often, in seconds (null when it has no fixed rate, as RR intervals). */
export interface StreamInfo {
  samples: number;
  everySeconds: number | null;
  /** Heart rate alone, when its source says where each sample came from: how many from each sensor. */
  sensors?: Partial<Record<HeartRateSensor, number>>;
}

/**
 * One source's copy of a workout (a run, a ride): when, what sport, how far, what recorded it, and which sample
 * streams its copy holds, never their values: a heart rate or a coordinate stays in the copy, which `file` names.
 */
export interface WorkoutEvent {
  kind: typeof WORKOUT;
  /** The source's own id for it, the same every import (Polar's exercise id). */
  id: string;
  /** The sport in the source's own word (Polar's RUNNING). */
  sport: string;
  /** Its family, which copies of one activity share in every source. */
  family: SportFamily;
  /** When it started and ended, in milliseconds since the epoch. */
  at: number;
  endAt: number;
  /** How far, in metres, when the source says. */
  distanceMeters?: number;
  /** What recorded it, in the source's word ("Polar Flow app", a watch's name), when the source says. */
  recorder?: string;
  /** The streams its copy holds; one it lacks is absent. */
  streams: Partial<Record<WorkoutStream, StreamInfo>>;
  /** The archive's copy of it, absolute: where its content is. */
  file: string;
  /** The source's own recording beside it (a FIT file), absolute, when kept. */
  rawFile?: string;
  /** The bytes of the copy. */
  bytes: number;
}

/** A workout as its connector wrote it: what is wrong with it, or null. */
export const checkWorkout = (e: Record<string, unknown>): string | null =>
  contentFree(e) ?? text(e, "id") ?? text(e, "sport") ?? oneOf(e, "family", SPORT_FAMILIES) ?? time(e, "at") ?? time(e, "endAt") ??
  ordered(e, "at", "endAt") ?? optional(e, "distanceMeters", (e, k) => (typeof e[k] === "number" && Number.isFinite(e[k]) && (e[k] as number) >= 0 ? null : `${k} must be a number of metres`)) ??
  optional(e, "recorder", text) ?? streams(e, "streams") ?? absolute(e, "file") ?? optional(e, "rawFile", absolute) ?? count(e, "bytes");

/** The module's kinds of event, each with its check: module.ts's `connectors.kinds`. */
export const EXERCISE_KINDS = { [WORKOUT]: checkWorkout } as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A workout's streams: each one known, with a count of samples and a rate in seconds (or none). */
function streams(e: Record<string, unknown>, key: string): string | null {
  const value = e[key];
  if (!isObject(value)) return `${key} must be an object`;
  for (const [name, info] of Object.entries(value)) {
    if (!(WORKOUT_STREAMS as readonly string[]).includes(name)) return `${key} has an unknown stream`;
    if (!isObject(info) || count(info, "samples") !== null) return `${key}.${name}.samples must be a whole number`;
    if (info.everySeconds !== null && !(typeof info.everySeconds === "number" && info.everySeconds > 0)) return `${key}.${name}.everySeconds must be seconds or null`;
    if (info.sensors !== undefined) {
      if (name !== "heartRate") return `${key}.${name} holds only samples and everySeconds`;
      const sensors = info.sensors;
      if (!isObject(sensors) || Object.entries(sensors).some(([k]) => !(HEART_RATE_SENSORS as readonly string[]).includes(k) || count(sensors, k) !== null)) {
        return `${key}.${name}.sensors counts samples by ${HEART_RATE_SENSORS.join(", ")}`;
      }
    }
    if (Object.keys(info).some((k) => k !== "samples" && k !== "everySeconds" && k !== "sensors")) return `${key}.${name} holds only samples and everySeconds`;
  }
  return null;
}
