// A Garmin activity, read from its original FIT file (fit.ts's messages) beside the summary Garmin's activity search
// gave of it (the copy's JSON, api.ts), two ways:
//   - workoutEvent: what the module's index keeps of it (server/workoutIndex.ts), never a heart rate or a coordinate:
//     when, the sport and its family, how far, what recorded it (the watch, "Forerunner 965"), and which sample streams
//     it holds, with how many samples and how often, its heart rate's samples counted by where each came from;
//   - readActivity: the activity whole, sample by sample (content: its route and heart rate), for its track
//     (server/track.ts's garminTrack), the Fitness page and the comparison of its copies (server/compare.ts), with
//     when its timer ran (timerRunning): the watch keeps no record while it is paused, but the record before a pause
//     and the one after it are only seconds apart in a short one, so the time between is told by the timer alone.
//
// Where each heart-rate sample came from (its sensor): FIT does not say per sample, so it is worked out from what the
// file does say, and kept as what the copy holds (the index's counts, the comparison's labels, the page's word for it),
// never to decide whether its heart rate is shown (server/workouts.ts's trustRule trusts the watch's samples alike):
//   - the sensors the watch lists (device_info): an external heart-rate sensor paired over ANT+ or Bluetooth (a chest
//     strap such as the Polar H10, or an armband), and the watch's own optical sensor on the wrist ("whr");
//   - RR intervals (hrv messages), which a chest strap sends and the wrist sensor does not, logged beside the samples
//     when the watch records them (System, Data Recording, Log HRV).
// A sample is "external" when the file lists an external heart-rate sensor and no wrist sensor, or when RR intervals
// were logged within RR_REACH_S of it; "wrist" when the file lists the wrist sensor and no external one; and "unknown"
// otherwise (both listed, no RR beside it: the watch may have fallen back to the wrist while the strap dropped out).
// None of this is the captain's word: his rule (data/connectors/garmin.json's trustedHeartRate) names the watch whose
// heart rate is shown, and the strap he pairs with it.

import type { HeartRateSensor, SportFamily, StreamInfo, WorkoutEvent, WorkoutStream } from "../../events.ts";
import { FIT_EPOCH_S, readFit, TIMESTAMP, type FitMessage, type FitValue } from "./fit.ts";

export type { HeartRateSensor };

/** RR intervals logged this close to a sample (seconds) say it is a chest strap's. */
export const RR_REACH_S = 5;

/** What of Garmin's activity search's item is read here; the copy keeps all of it. */
export interface GarminSummary {
  activityId: number;
  activityName?: string;
  /** UTC, "YYYY-MM-DD HH:MM:SS". */
  startTimeGMT?: string;
  startTimeLocal?: string;
  /** Seconds. */
  duration?: number;
  elapsedDuration?: number;
  distance?: number;
  activityType?: { typeKey?: string };
  deviceId?: number;
  manufacturer?: string;
}

/** An external heart-rate sensor the watch lists: its maker (by FIT's number, named when known), product and how it was paired. */
export interface ExternalSensor {
  maker: string | null;
  product: number | null;
  name: string | null;
  via: "ant+" | "bluetooth";
}

/** One record: seconds from the start, and each reading it holds (null where it has none). */
export interface GarminRecord {
  t: number;
  heartRate: number | null;
  /** Where its heart rate came from, when it has one. */
  sensor: HeartRateSensor | null;
  lat: number | null;
  lon: number | null;
  /** Metres so far. */
  distance: number | null;
  altitude: number | null;
  /** Metres a second. */
  speed: number | null;
  cadence: number | null;
  power: number | null;
  temperature: number | null;
}

/** A Garmin activity whole, as its FIT file holds it. */
export interface GarminActivity {
  /** When it started and ended, ms since the epoch. */
  at: number;
  endAt: number;
  sport: string;
  family: SportFamily;
  distanceMeters: number | null;
  /** The watch, by its product's name ("Forerunner 965"), or Garmin's number for it. */
  recorder: string | null;
  sensors: { external: ExternalSensor[]; wrist: boolean };
  records: GarminRecord[];
  /** When its timer ran (timerRunning), seconds from the start; none when the file does not say. */
  running?: TimerRunning;
  /** How many RR intervals the file logged. */
  rr: number;
}

/**
 * When a recording's timer ran: its stretches [from, to), seconds from its start, in order, the last one's end
 * Infinity when the file never says it stopped. Time outside them is a pause (or before the start, after the stop).
 */
export type TimerRunning = ReadonlyArray<readonly [from: number, to: number]>;

// FIT's message numbers and the values read of them (FIT SDK's Profile.xlsx).
const FILE_ID = 0;
const SESSION = 18;
const RECORD = 20;
const EVENT = 21;
const DEVICE_INFO = 23;
const HRV = 78;
/** An event message's event (field 0) that is the timer's, and its types (field 1) that start it and stop it. */
const TIMER = 0;
const TIMER_START = 0;
const TIMER_STOPS = new Set([1, 4, 8, 9]);
const SOURCE = { ant: 0, antplus: 1, bluetooth: 2, bluetoothLowEnergy: 3, local: 5 } as const;
const ANTPLUS_HEART_RATE = 120;
const BLE_HEART_RATE = 1;
const LOCAL_WRIST_HEART_RATE = 10;
const GARMIN = 1;

/** Makers by FIT's number, for the page; the rest by their number. */
const MAKERS: Record<number, string> = { 1: "Garmin", 23: "Suunto", 32: "Wahoo", 123: "Polar", 294: "COROS" };

/** Garmin's products by FIT's number (garmin_product), the watches likely here; the rest by their number. */
const GARMIN_PRODUCTS: Record<number, string> = { 4315: "Forerunner 965", 4257: "Forerunner 265", 4258: "Forerunner 265S", 3113: "Forerunner 945", 4024: "Forerunner 955" };

/** FIT's sports (sport), as Polar's copies spell theirs, so the page writes them alike. */
const SPORTS: Record<number, string> = {
  0: "OTHER", 1: "RUNNING", 2: "CYCLING", 4: "FITNESS_EQUIPMENT", 5: "SWIMMING", 10: "TRAINING", 11: "WALKING", 12: "CROSS_COUNTRY_SKIING",
  15: "ROWING", 17: "HIKING", 19: "PADDLING", 21: "E_BIKING",
};

/** A sub-sport that names the sport better (sub_sport, with its sport): treadmill running, trail running, road biking. */
const SUB_SPORTS: Record<string, string> = {
  "1:1": "TREADMILL_RUNNING", "1:3": "TRAIL_RUNNING", "1:4": "TRACK_RUNNING", "1:45": "INDOOR_RUNNING", "2:6": "INDOOR_CYCLING", "2:7": "ROAD_BIKING",
  "2:8": "MOUNTAIN_BIKING", "5:17": "POOL_SWIMMING", "5:18": "OPEN_WATER_SWIMMING",
};

const FAMILIES: Record<number, SportFamily> = { 1: "run", 2: "ride", 21: "ride", 5: "swim", 11: "walk", 17: "walk" };

const SEMICIRCLE = 180 / 2 ** 31;

const num = (value: FitValue | undefined): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** A FIT time (seconds since FIT's epoch) as ms since the Unix epoch. */
const fitTime = (value: FitValue | undefined): number | null => {
  const s = num(value);
  return s === null ? null : (s + FIT_EPOCH_S) * 1000;
};

/** The activity a FIT file holds, read whole; an Error when it holds none (no session and no records). */
export function readActivity(bytes: Uint8Array): GarminActivity {
  return activityOf(readFit(bytes));
}

/** The activity of a FIT file's messages. */
export function activityOf(messages: readonly FitMessage[]): GarminActivity {
  const sessions = messages.filter((m) => m.num === SESSION);
  const fileId = messages.find((m) => m.num === FILE_ID);
  const devices = messages.filter((m) => m.num === DEVICE_INFO);

  // The records' times, and where the RR intervals were logged (an hrv message is the samples' since the record before it).
  const rows: Array<{ at: number; fields: FitMessage["fields"] }> = [];
  const rrAt: number[] = [];
  let rr = 0;
  for (const message of messages) {
    if (message.num === RECORD) {
      const at = fitTime(message.fields[TIMESTAMP]);
      if (at !== null) rows.push({ at, fields: message.fields });
    } else if (message.num === HRV) {
      const times = message.fields[0];
      const count = Array.isArray(times) ? times.filter((t) => Number.isFinite(t)).length : num(times) === null ? 0 : 1;
      rr += count;
      if (count > 0 && rows.length > 0) rrAt.push(rows.at(-1)!.at);
    }
  }

  const first = sessions[0];
  const last = sessions.at(-1);
  const at = fitTime(first?.fields[2]) ?? rows[0]?.at ?? fitTime(fileId?.fields[4]);
  if (at === null) throw new Error("the FIT file holds no session and no records");
  const elapsed = sessions.reduce((sum, s) => sum + (num(s.fields[7]) ?? 0), 0) / 1000;
  const endAt = elapsed > 0 ? (fitTime(last?.fields[2]) ?? at) + (num(last?.fields[7]) ?? 0) : Math.max(at, rows.at(-1)?.at ?? at, fitTime(last?.fields[TIMESTAMP]) ?? at);
  const sport = num(first?.fields[5]) ?? 0;
  const subSport = num(first?.fields[6]) ?? 0;
  const distance = sessions.reduce<number | null>((sum, s) => (num(s.fields[9]) === null ? sum : (sum ?? 0) + num(s.fields[9])! / 100), null);

  const sensors = sensorsOf(devices);
  const sensorOf = provenance(sensors, rrAt);
  const records = rows.map(({ at: when, fields }): GarminRecord => {
    const heartRate = num(fields[3]);
    const lat = num(fields[0]);
    const lon = num(fields[1]);
    const altitude = num(fields[78]) ?? num(fields[2]);
    const speed = num(fields[73]) ?? num(fields[6]);
    const hasHeart = heartRate !== null && heartRate > 0;
    return {
      t: (when - at) / 1000,
      heartRate: hasHeart ? heartRate : null,
      sensor: hasHeart ? sensorOf(when) : null,
      lat: lat === null || lon === null ? null : lat * SEMICIRCLE,
      lon: lat === null || lon === null ? null : lon * SEMICIRCLE,
      distance: num(fields[5]) === null ? null : num(fields[5])! / 100,
      altitude: altitude === null ? null : altitude / 5 - 500,
      speed: speed === null ? null : speed / 1000,
      cadence: num(fields[4]),
      power: num(fields[7]),
      temperature: num(fields[13]),
    };
  });

  return {
    at,
    endAt: Math.max(at, Math.round(endAt)),
    sport: SUB_SPORTS[`${sport}:${subSport}`] ?? SPORTS[sport] ?? "OTHER",
    family: FAMILIES[sport] ?? "other",
    distanceMeters: distance,
    recorder: recorderOf(fileId, devices),
    sensors,
    records,
    ...withRunning(timerRunning(messages, at)),
    rr,
  };
}

/**
 * When the timer of a FIT file's recording ran (TimerRunning), from its timer events (event 0: a start, then a stop
 * of any kind), seconds from `at` (ms); none when it has no timer event that starts it. Garmin's watch and Polar's Flow app both write
 * them: the watch's pauses (an auto-pause, the button), Polar's.
 */
export function timerRunning(messages: readonly FitMessage[], at: number): TimerRunning | undefined {
  const running: Array<[number, number]> = [];
  let started: number | null = null;
  for (const { num: kind, fields } of messages) {
    if (kind !== EVENT || num(fields[0]) !== TIMER) continue;
    const when = fitTime(fields[TIMESTAMP]);
    const type = num(fields[1]);
    if (when === null || type === null) continue;
    const t = (when - at) / 1000;
    if (type === TIMER_START) started ??= t;
    else if (TIMER_STOPS.has(type) && started !== null) {
      if (t > started) running.push([started, t]);
      started = null;
    }
  }
  if (started !== null) running.push([started, Number.POSITIVE_INFINITY]);
  return running.length > 0 ? running : undefined;
}

/** `running` as an object's field: none when it is not known. */
export const withRunning = (running: TimerRunning | undefined): { running?: TimerRunning } => (running ? { running } : {});

/** The watch: the file's creator, by its product's name or number. */
function recorderOf(fileId: FitMessage | undefined, devices: readonly FitMessage[]): string | null {
  const creator = devices.find((d) => num(d.fields[0]) === 0);
  const name = (typeof fileId?.fields[8] === "string" ? fileId.fields[8] : null) ?? (typeof creator?.fields[27] === "string" ? creator.fields[27] : null);
  if (name) return name;
  const maker = num(fileId?.fields[1]) ?? num(creator?.fields[2]);
  const product = num(fileId?.fields[2]) ?? num(creator?.fields[4]);
  if (product === null) return maker === null ? null : `${MAKERS[maker] ?? `maker ${maker}`} device`;
  if (maker === GARMIN) return GARMIN_PRODUCTS[product] ?? `Garmin product ${product}`;
  return `${maker === null ? "" : `${MAKERS[maker] ?? `maker ${maker}`} `}product ${product}`;
}

/** The heart-rate sensors the watch lists: each external one, once, and whether its own wrist sensor is among them. */
export function sensorsOf(devices: readonly FitMessage[]): GarminActivity["sensors"] {
  const external = new Map<string, ExternalSensor>();
  let wrist = false;
  for (const { fields } of devices) {
    const source = num(fields[25]);
    const type = num(fields[1]);
    if (source === SOURCE.local && type === LOCAL_WRIST_HEART_RATE) wrist = true;
    const viaAnt = (source === SOURCE.antplus || source === SOURCE.ant) && type === ANTPLUS_HEART_RATE;
    const viaBluetooth = (source === SOURCE.bluetoothLowEnergy || source === SOURCE.bluetooth) && type === BLE_HEART_RATE;
    if (!viaAnt && !viaBluetooth) continue;
    const maker = num(fields[2]);
    const product = num(fields[4]);
    const key = `${maker}:${product}:${num(fields[3]) ?? num(fields[21])}`;
    if (!external.has(key)) {
      external.set(key, {
        maker: maker === null ? null : (MAKERS[maker] ?? `maker ${maker}`),
        product,
        name: typeof fields[27] === "string" ? fields[27] : null,
        via: viaAnt ? "ant+" : "bluetooth",
      });
    }
  }
  return { external: [...external.values()], wrist };
}

/** Each sample's sensor, by its time (ms), from the sensors listed and where RR intervals were logged (see the top of this file). */
function provenance(sensors: GarminActivity["sensors"], rrAt: readonly number[]): (at: number) => HeartRateSensor {
  const external = sensors.external.length > 0;
  if (external && !sensors.wrist) return () => "external";
  if (!external && sensors.wrist) return () => "wrist";
  if (!external) return () => "unknown";
  const sorted = [...rrAt].sort((a, b) => a - b);
  return (at) => {
    // The nearest RR log by binary search.
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    const near = [sorted[lo - 1], sorted[lo]].filter((t) => t !== undefined);
    return near.some((t) => Math.abs(t - at) <= RR_REACH_S * 1000) ? "external" : "unknown";
  };
}

/** The usual seconds between readings: the median of the steps between them, null with under two. */
export function medianStep(times: readonly number[]): number | null {
  if (times.length < 2) return null;
  const steps = times.slice(1).map((t, i) => t - times[i]).filter((d) => d > 0).sort((a, b) => a - b);
  if (steps.length === 0) return null;
  return Math.round(steps[Math.floor(steps.length / 2)] * 100) / 100;
}

/** The streams an activity holds: each one's samples and how often, its heart rate's samples counted by sensor. */
export function streamsOf(activity: GarminActivity): Partial<Record<WorkoutStream, StreamInfo>> {
  const streams: Partial<Record<WorkoutStream, StreamInfo>> = {};
  const stream = (name: WorkoutStream, has: (r: GarminRecord) => boolean) => {
    const times = activity.records.filter(has).map((r) => r.t);
    if (times.length > 0) streams[name] = { samples: times.length, everySeconds: medianStep(times) };
  };
  stream("heartRate", (r) => r.heartRate !== null);
  if (streams.heartRate) {
    const sensors: Partial<Record<HeartRateSensor, number>> = {};
    for (const r of activity.records) if (r.sensor) sensors[r.sensor] = (sensors[r.sensor] ?? 0) + 1;
    streams.heartRate.sensors = sensors;
  }
  if (activity.rr > 0) streams.rr = { samples: activity.rr, everySeconds: null };
  stream("gps", (r) => r.lat !== null);
  stream("speed", (r) => r.speed !== null);
  stream("distance", (r) => r.distance !== null);
  stream("cadence", (r) => r.cadence !== null);
  stream("altitude", (r) => r.altitude !== null);
  stream("power", (r) => r.power !== null);
  stream("temperature", (r) => r.temperature !== null);
  return streams;
}

/** Garmin's "YYYY-MM-DD HH:MM:SS" in UTC, as ms; null when it is not one. */
export function gmtInstant(text: string | undefined): number | null {
  if (!text || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(\.\d+)?$/.test(text)) return null;
  const at = Date.parse(`${text.replace(" ", "T")}Z`);
  return Number.isNaN(at) ? null : at;
}

/** The sport family of Garmin's activity type key (running, trail_running, road_biking, lap_swimming, ...). */
export function familyOfType(typeKey: string | undefined): SportFamily {
  const key = (typeKey ?? "").toLowerCase();
  if (/run|jog/.test(key)) return "run";
  if (/walk|hik/.test(key)) return "walk";
  if (/cycl|bik|ride/.test(key)) return "ride";
  if (/swim/.test(key)) return "swim";
  return "other";
}

/**
 * What the module's index keeps of an activity: its summary's copy `file` (its search item, `bytes` long) and, when
 * kept, its FIT file `fit`, whose `activity` (readActivity) is the truth of when, what and which streams. With no FIT
 * (an activity entered by hand on Garmin Connect), the summary alone, with no streams.
 */
export function workoutEvent(summary: GarminSummary, activity: GarminActivity | null, files: { file: string; fit?: string; bytes: number }): WorkoutEvent {
  const id = String(summary.activityId);
  if (activity) {
    return {
      kind: "workout", id, sport: activity.sport, family: activity.family, at: activity.at, endAt: activity.endAt,
      ...(activity.distanceMeters !== null && activity.distanceMeters >= 0 ? { distanceMeters: activity.distanceMeters } : {}),
      ...(activity.recorder ? { recorder: activity.recorder } : {}),
      streams: streamsOf(activity), file: files.file, ...(files.fit ? { rawFile: files.fit } : {}), bytes: files.bytes,
    };
  }
  const at = gmtInstant(summary.startTimeGMT);
  const seconds = summary.elapsedDuration ?? summary.duration;
  if (at === null || typeof seconds !== "number" || !(seconds >= 0)) throw new Error("a Garmin activity with neither a FIT file nor a start and duration this connector can read");
  const type = summary.activityType?.typeKey;
  return {
    kind: "workout", id, sport: (type ?? "other").toUpperCase(), family: familyOfType(type), at, endAt: at + Math.round(seconds * 1000),
    ...(typeof summary.distance === "number" && Number.isFinite(summary.distance) && summary.distance >= 0 ? { distanceMeters: summary.distance } : {}),
    streams: {}, file: files.file, bytes: files.bytes,
  };
}
