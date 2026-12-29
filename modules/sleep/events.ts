// The kinds of event the module's connectors write, its own (sdk/server.ts's ModuleConnectors `kinds`, which module.ts
// declares): `sleep_night`, one night a sleep tracker recorded (Eight Sleep's export, connectors/eight-sleep-export, or
// its ChatGPT connector, connectors/eight-sleep, whose nights hold less and name no file):
// when the session ran, when he went to bed, fell asleep, woke and got out of bed, how long he spent in each stage, what
// the night's vitals came to, and the measured signals themselves; and `sleep_night_held`, a session the tracker was
// still recording when its export was built, held back rather than kept cut off (its key, when it ran to and when the
// export was built), so the import takes out a cut-off copy of it an earlier import kept (server/nights.ts). A night is open (server/privacy.ts), so the event
// carries its values: the archive keeps the night whole, and the export can leave the Mac once it is in.
//
// The check is written with the core's field checkers, which the SDK hands on, and says what is wrong in words that
// name the field and never quote its value; those words reach the import's log. The connectors, the writer
// (server/nights.ts) and the tests take the kind's types and lists from here.

import { absolute, contentFree, count, optional, ordered, text, time } from "life-archive/sdk/server.ts";
import { SLEEP_STAGES, type SleepStage } from "./wire.ts";

/** The kinds' names. */
export const SLEEP_NIGHT = "sleep_night";
export const SLEEP_NIGHT_HELD = "sleep_night_held";

/** A measured signal: its readings, each an instant (ms) and a number, in time order. */
export type Series = Array<[number, number]>;

/** A night's time in each stage, in seconds, from when he went to bed to when he got out of it. */
export interface StageSeconds {
  light: number;
  deep: number;
  rem: number;
  /** Awake in bed. */
  awake: number;
  /** Out of bed in the night (up to the bathroom), between going to bed and getting up. */
  out: number;
}

/** What the night's signals came to; each left out when the night has no reading of it. */
export interface NightVitals {
  /** Heart rate, beats a minute: the mean, lowest and highest reading. */
  heartRate?: { average: number; lowest: number; highest: number };
  /** RMSSD, ms, the night's heart rate variability as it is usually given: the mean of its readings (the corrected ones when the night has them). */
  rmssd?: number;
  /** The median of the tracker's own `hrv` signal, ms: a measure of its own, several times RMSSD, which its export does not explain. */
  hrv?: number;
  /**
   * The tracker's own one figure for the night's heart rate (beats a minute) and HRV (ms), as its connector gives them,
   * which says nothing of how they are made: near the lowest reading and RMSSD but neither, so never averaged with those.
   */
  nightlyHeartRate?: number;
  nightlyHrv?: number;
  /** Breaths a minute: the tracker's nightly figure, else the mean of its readings. */
  breathingRate?: number;
  /** The room's and the bed's temperature, °C: the mean of the readings. */
  roomCelsius?: number;
  bedCelsius?: number;
  /** How many times he tossed and turned. */
  tossTurns?: number;
  /** Seconds of snoring the tracker heard (of any intensity but none). */
  snoringSeconds?: number;
}

/** A span the tracker marked in the night: snoring, by its intensity in the tracker's word. */
export interface Marked {
  at: number;
  endAt: number;
  intensity: string;
}

/** A change of the bed's base: its preset, why, and the angles it took, in the tracker's words. */
export interface Elevation {
  at: number;
  preset: string | null;
  reason: string | null;
  headAngle: number | null;
  feetAngle: number | null;
}

/**
 * One night a sleep tracker recorded: the session from its start to its end (`at`, `endAt`, ms), and in it when he got
 * into bed (`bedAt`: the first stage not out of bed), fell asleep (`asleepAt`: the first stage of sleep), woke
 * (`wokeAt`: the end of the last stage of sleep) and got out of bed (`upAt`: the end of the last stage in bed), each
 * left out when the night has none; its stages in order, the seconds of each, what its signals came to, and the
 * signals themselves.
 */
export interface SleepNightEvent {
  kind: typeof SLEEP_NIGHT;
  /** The tracker's own key for the session, the same every read (Eight Sleep's export: its start, in seconds; its connector: a key of its own, so the two never match). */
  id: string;
  at: number;
  endAt: number;
  bedAt?: number;
  asleepAt?: number;
  wokeAt?: number;
  upAt?: number;
  /** The tracker's sleep score, 1 to 100, when it gave one. */
  score?: number;
  /** The stages in order, each with its length in seconds, from the session's start. */
  stages: Array<{ stage: SleepStage; seconds: number }>;
  seconds: StageSeconds;
  vitals: NightVitals;
  /** Every measured signal, by the tracker's own name for it (heartRate, hrv, tempRoomC ...), an old name kept as written. */
  series: Record<string, Series>;
  snoring: Marked[];
  elevation: Elevation[];
  /** The export file it was read from, absolute; left out for a night read from the tracker's connector, which an export's copy replaces (server/nights.ts). */
  file?: string;
}

/**
 * A session its tracker was still recording when the export was built: its key (as a night's `id`), when it began and
 * when its recording ran to (`at`, `endAt`, ms), when the export was built (`builtAt`, ms), and the export file.
 */
export interface SleepNightHeldEvent {
  kind: typeof SLEEP_NIGHT_HELD;
  id: string;
  at: number;
  endAt: number;
  builtAt: number;
  file: string;
}

/** Every kind the module's connectors write. */
export type SleepEvent = SleepNightEvent | SleepNightHeldEvent;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Each time of the night, when it has one, within the session and in order: in bed, asleep, awake, up. */
function times(e: Record<string, unknown>): string | null {
  const keys = ["bedAt", "asleepAt", "wokeAt", "upAt"];
  for (const key of keys) {
    const problem = optional(e, key, time);
    if (problem) return problem;
    if (e[key] !== undefined && ((e[key] as number) < (e.at as number) || (e[key] as number) > (e.endAt as number))) return `${key} must be within the session`;
  }
  const given = keys.filter((key) => e[key] !== undefined);
  for (let i = 1; i < given.length; i++) if ((e[given[i - 1]] as number) > (e[given[i]] as number)) return `${given[i - 1]} must not be after ${given[i]}`;
  return null;
}

function stages(e: Record<string, unknown>): string | null {
  if (!Array.isArray(e.stages)) return "stages must be a list";
  for (const s of e.stages) if (!isObject(s) || !(SLEEP_STAGES as readonly string[]).includes(s.stage as string) || count(s, "seconds") !== null) return `stages each name a stage (${SLEEP_STAGES.join(", ")}) and its whole seconds`;
  return null;
}

function seconds(e: Record<string, unknown>): string | null {
  const value = e.seconds;
  if (!isObject(value)) return "seconds must be an object";
  for (const key of ["light", "deep", "rem", "awake", "out"]) if (count(value, key) !== null) return `seconds.${key} must be a whole number`;
  return Object.keys(value).length === 5 ? null : "seconds holds only light, deep, rem, awake and out";
}

const VITALS = ["heartRate", "hrv", "rmssd", "nightlyHeartRate", "nightlyHrv", "breathingRate", "roomCelsius", "bedCelsius", "tossTurns", "snoringSeconds"];

function vitals(e: Record<string, unknown>): string | null {
  const value = e.vitals;
  if (!isObject(value)) return "vitals must be an object";
  for (const [key, v] of Object.entries(value)) {
    if (!VITALS.includes(key)) return "vitals has an unknown figure";
    if (key === "heartRate") {
      if (!isObject(v) || !finite(v.average) || !finite(v.lowest) || !finite(v.highest)) return "vitals.heartRate must be its average, lowest and highest";
    } else if (key === "tossTurns" || key === "snoringSeconds") {
      if (count(value, key) !== null) return `vitals.${key} must be a whole number`;
    } else if (!finite(v)) return `vitals.${key} must be a number`;
  }
  return null;
}

function series(e: Record<string, unknown>): string | null {
  const value = e.series;
  if (!isObject(value)) return "series must be an object";
  for (const [name, readings] of Object.entries(value)) {
    if (!Array.isArray(readings) || readings.some((r) => !Array.isArray(r) || r.length !== 2 || !Number.isSafeInteger(r[0]) || !finite(r[1]))) return `series.${name.slice(0, 40)} must be a list of [ms, number]`;
  }
  return null;
}

function spans(e: Record<string, unknown>): string | null {
  if (!Array.isArray(e.snoring) || e.snoring.some((s) => !isObject(s) || time(s, "at") !== null || time(s, "endAt") !== null || ordered(s, "at", "endAt") !== null || text(s, "intensity") !== null)) {
    return "snoring must be a list of spans, each its start, end and intensity";
  }
  const word = (v: unknown) => v === null || typeof v === "string";
  const angle = (v: unknown) => v === null || finite(v);
  if (!Array.isArray(e.elevation) || e.elevation.some((s) => !isObject(s) || time(s, "at") !== null || !word(s.preset) || !word(s.reason) || !angle(s.headAngle) || !angle(s.feetAngle))) {
    return "elevation must be a list of changes, each its time, preset, reason and angles";
  }
  return null;
}

/** A night as its connector wrote it: what is wrong with it, or null. */
export const checkSleepNight = (e: Record<string, unknown>): string | null =>
  contentFree(e) ?? text(e, "id") ?? time(e, "at") ?? time(e, "endAt") ?? ordered(e, "at", "endAt") ?? times(e) ??
  optional(e, "score", (e, k) => (Number.isSafeInteger(e[k]) && (e[k] as number) >= 1 && (e[k] as number) <= 100 ? null : `${k} must be a whole number from 1 to 100`)) ??
  stages(e) ?? seconds(e) ?? vitals(e) ?? series(e) ?? spans(e) ?? optional(e, "file", absolute);

/** A held session as its connector wrote it: what is wrong with it, or null. */
export const checkSleepNightHeld = (e: Record<string, unknown>): string | null =>
  contentFree(e) ?? text(e, "id") ?? time(e, "at") ?? time(e, "endAt") ?? ordered(e, "at", "endAt") ?? time(e, "builtAt") ?? absolute(e, "file");

/** The module's kinds of event, each with its check: module.ts's `connectors.kinds`. */
export const SLEEP_KINDS = { [SLEEP_NIGHT]: checkSleepNight, [SLEEP_NIGHT_HELD]: checkSleepNightHeld } as const;
