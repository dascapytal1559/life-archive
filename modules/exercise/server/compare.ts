// Two copies of one activity side by side: Garmin's (the watch's own recording, its heart rate from the wrist or a
// strap paired with it) and Polar's (the Flow app's, its heart rate the H10's), as the captain asked, 13 Nov 2026:
// "build it so that we can actually compare the data and then we probably be able to do a better analysis".
//
// Content (both heart rates, both routes), read for the activity's page and `npm run module -- exercise compare` alone. Unlike
// the rest of the page, which shows Polar's heart rate when its copy holds a trusted one, it shows the watch's beside it,
// each reading labelled by its sensor: comparing it is the point. Nothing here changes which heart rate is trusted or shown
// (workouts.ts).
//
// Both copies are laid on one clock, each sample at its copy's start plus its own time (track.ts), and compared second
// by second where both have a reading (a reading stands within READING_REACH_S of its time) and both recorders' timers
// were running: a second either was paused (the watch's auto-pause, say, while the phone kept recording) is not
// compared, nor drawn in the series:
//   - heart rate: Garmin less Polar, its mean (the bias), mean absolute and root-mean-square difference, the share
//     within 5 and 10 bpm, the correlation, each by where Garmin's sample came from (strap, wrist, not known), and the
//     minutes that differ most (when he was talking on the phone, say); and the shift of Polar's clock against Garmin's
//     (within MAX_SHIFT_S) that lines the two up best (the least spread in their difference, so a steady bias is not
//     taken for a lag), with the difference at it, since a wrist sensor lags a strap and
//     the two clocks need not agree to the second;
//   - pace: each copy's distance and splits a kilometre at a time, and their pace (min/km from the speed over
//     PACE_WINDOW_S) compared second by second while both are moving;
//   - GPS: how far apart the two routes put him at the same second (median, 90th percentile, most).

import type { SportFamily } from "../events.ts";
import type { Comparison, CopySide, HeartRateDiff, HeartRateSensor } from "../wire.ts";
import { sourceName, type Built } from "./activities.ts";
import { readCopy } from "./copies.ts";
import { valueAt } from "./playback.ts";
import { distanceOverTime, isRunning, metresBetween, MOVING_SPEED, splitsOf, type Timed, type Track } from "./track.ts";

/** Why an activity cannot be compared, in a sentence for the captain. */
export const NOT_COMPARED = {
  copies: "It has no Garmin copy with its FIT file and Polar copy with heart rate to compare.",
  read: "Its copies could not be read.",
  pauses: "Its Polar copy does not say when its timer was paused (the archive has no FIT file of it that does), so its readings cannot be laid beside the watch's.",
} as const;

/**
 * An activity's comparison, its copies read from the archive's folder `dataDir`: its first Garmin copy with a FIT file
 * and its first Polar copy with heart rate, by the activity's order of detail, that can be read and says its own pauses;
 * a reason when it has none.
 */
export async function compareActivity(dataDir: string, copies: Built["copies"], family: SportFamily): Promise<{ comparison: Comparison } | { none: string }> {
  const garmin = copies.find(({ copy, event }) => copy.origin === "garmin" && event?.workout.rawFile);
  const polars = copies.filter(({ copy, event }) => copy.origin === "polar" && event && copy.streams.heartRate);
  if (!garmin?.event || polars.length === 0) return { none: NOT_COMPARED.copies };
  const read = async ({ copy, event }: { copy: Built["copies"][number]["copy"]; event: NonNullable<Built["copies"][number]["event"]> }): Promise<ComparedCopy> => ({
    track: (await readCopy(dataDir, { origin: copy.origin, nativeId: copy.nativeId, file: event.workout.file, rawFile: event.workout.rawFile })).track,
    at: copy.at,
    source: sourceName(copy),
    recorder: copy.recorder,
  });
  try {
    const g = await read({ copy: garmin.copy, event: garmin.event });
    let unsaid = false;
    for (const { copy, event } of polars) {
      const p = event && (await read({ copy, event }).catch(() => null));
      if (!p) continue;
      if (!p.track.pausesUnknown) return { comparison: compareCopies(g, p, family) };
      unsaid = true;
    }
    return { none: unsaid ? NOT_COMPARED.pauses : NOT_COMPARED.read };
  } catch {
    return { none: NOT_COMPARED.read };
  }
}

/** A reading stands this many seconds either side of its time. */
export const READING_REACH_S = 2;
/** The most Polar's clock is shifted against Garmin's, looking for the shift that lines the two heart rates up best. */
export const MAX_SHIFT_S = 30;
/** Pace is the speed over this many seconds, about each second. */
export const PACE_WINDOW_S = 10;
/** The chart's pace is the speed over this many seconds: smoother, for the eye. */
export const CHART_PACE_WINDOW_S = 30;
/** The series for a chart: one point every this many seconds. */
export const SERIES_STEP_S = 5;

/** One copy to compare: its track (the whole of it, every heart-rate reading), when it started (ms), its source and recorder. */
export interface ComparedCopy {
  track: Track;
  at: number;
  source: string;
  recorder: string | null;
}

/** How widely the differences of paired readings spread about their mean: their standard deviation. */
function spread(pairs: ReadonlyArray<readonly [number, number]>): number {
  const d = pairs.map(([g, p]) => g - p);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  return Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
}

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

/** Differences over paired readings, or null with none. */
export function diffOf(pairs: ReadonlyArray<readonly [number, number]>): HeartRateDiff | null {
  if (pairs.length === 0) return null;
  const n = pairs.length;
  const d = pairs.map(([g, p]) => g - p);
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const mg = pairs.reduce((a, [g]) => a + g, 0) / n;
  const mp = pairs.reduce((a, [, p]) => a + p, 0) / n;
  const cov = pairs.reduce((a, [g, p]) => a + (g - mg) * (p - mp), 0);
  const vg = pairs.reduce((a, [g]) => a + (g - mg) ** 2, 0);
  const vp = pairs.reduce((a, [, p]) => a + (p - mp) ** 2, 0);
  return {
    seconds: n,
    mean: round(mean),
    meanAbsolute: round(d.reduce((a, b) => a + Math.abs(b), 0) / n),
    rootMeanSquare: round(Math.sqrt(d.reduce((a, b) => a + b * b, 0) / n)),
    within5: Math.round((d.filter((x) => Math.abs(x) <= 5).length / n) * 100),
    within10: Math.round((d.filter((x) => Math.abs(x) <= 10).length / n) * 100),
    correlation: vg > 0 && vp > 0 ? round(cov / Math.sqrt(vg * vp), 3) : null,
  };
}

/** The speed about each reading of distance so far, over `window` seconds (PACE_WINDOW_S), m/s. */
function speedOf(distance: readonly Timed[], window = PACE_WINDOW_S): Timed[] {
  const half = window / 2;
  const out: Timed[] = [];
  for (const { t } of distance) {
    const a = readingAt(distance, t - half);
    const b = readingAt(distance, t + half);
    if (a !== null && b !== null) out.push({ t, v: (b - a) / window });
  }
  return out;
}

/** The index of `series`' reading nearest `t` and how far it is from `t`; index -1 with none. */
function nearest(series: readonly Timed[], t: number): { index: number; gap: number } {
  let index = -1;
  let gap = Number.POSITIVE_INFINITY;
  // The readings are in time order: a binary search for the nearest.
  let lo = 0;
  let hi = series.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const d = series[mid].t - t;
    if (Math.abs(d) < gap) {
      gap = Math.abs(d);
      index = mid;
    }
    if (d < 0) lo = mid + 1;
    else hi = mid - 1;
  }
  return { index, gap };
}

/** `series`' value at `t`, only when one of its own readings lies within READING_REACH_S of `t`: never drawn across a gap. */
function readingAt(series: readonly Timed[], t: number): number | null {
  return nearest(series, t).gap <= READING_REACH_S ? valueAt(series, t, READING_REACH_S) : null;
}

/** The sensor of a Garmin reading at `t`, the nearest reading's within READING_REACH_S. */
function sensorAt(track: Track, t: number): HeartRateSensor | null {
  if (!track.heartRateSensor) return null;
  const { index, gap } = nearest(track.heartRate, t);
  return index >= 0 && gap <= READING_REACH_S ? track.heartRateSensor[index] : null;
}

const percentile = (sorted: readonly number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];

/** Two copies on Garmin's clock: Polar's time t is Garmin's t + gap; the seconds from and to which both recorded. */
function clockOf(garmin: Pick<ComparedCopy, "track" | "at">, polar: Pick<ComparedCopy, "track" | "at">): { gap: number; from: number; to: number } {
  const last = (track: Track) => Math.max(track.heartRate.at(-1)?.t ?? 0, track.distance.at(-1)?.t ?? 0, track.route.reduce((m, r) => Math.max(m, r.t ?? 0), 0));
  const gap = (garmin.at - polar.at) / 1000;
  return { gap, from: Math.ceil(Math.max(0, -gap)), to: Math.floor(Math.min(last(garmin.track), last(polar.track) - gap)) };
}

/** A second of the two heart rates paired: Garmin's time, each one's reading, and the sensor of Garmin's. */
export interface HeartRatePair {
  t: number;
  g: number;
  p: number;
  sensor: HeartRateSensor | null;
}

/**
 * The two copies' heart rates paired second by second on Garmin's clock, Polar's readings shifted `shift` seconds:
 * each second both have a reading and both timers were running (see the top of this file).
 */
export function heartRatePairs(garmin: Pick<ComparedCopy, "track" | "at">, polar: Pick<ComparedCopy, "track" | "at">, shift = 0): HeartRatePair[] {
  const { gap, from, to } = clockOf(garmin, polar);
  const g = garmin.track;
  const p = polar.track;
  const pairs: HeartRatePair[] = [];
  for (let t = from; t <= to; t++) {
    if (!isRunning(g.running, t) || !isRunning(p.running, t + gap + shift)) continue;
    const gv = readingAt(g.heartRate, t);
    const pv = readingAt(p.heartRate, t + gap + shift);
    if (gv !== null && pv !== null) pairs.push({ t, g: gv, p: pv, sensor: sensorAt(g, t) });
  }
  return pairs;
}

/** The comparison of an activity's Garmin and Polar copies (see the top of this file). */
export function compareCopies(garmin: ComparedCopy, polar: ComparedCopy, family: SportFamily): Comparison {
  const g = garmin.track;
  const p = polar.track;
  const { gap, from, to } = clockOf(garmin, polar);
  // Whether both timers were running at Garmin's second t.
  const running = (t: number) => isRunning(g.running, t) && isRunning(p.running, t + gap);

  const paired = heartRatePairs(garmin, polar);
  const all = diffOf(paired.map((x) => [x.g, x.p] as const));
  const bySensor: Partial<Record<HeartRateSensor, HeartRateDiff>> = {};
  for (const sensor of ["external", "wrist", "unknown"] as const) {
    const diff = diffOf(paired.filter((x) => x.sensor === sensor).map((x) => [x.g, x.p] as const));
    if (diff) bySensor[sensor] = diff;
  }
  let best: { seconds: number; spread: number; pairs: Array<readonly [number, number]> } | null = null;
  if (all) {
    for (let shift = -MAX_SHIFT_S; shift <= MAX_SHIFT_S; shift++) {
      const pairs = heartRatePairs(garmin, polar, shift).map((x) => [x.g, x.p] as const);
      if (pairs.length < all.seconds / 2) continue;
      const s = spread(pairs);
      if (!best || s < best.spread) best = { seconds: shift, spread: s, pairs };
    }
  }
  const bestShift = best ? { seconds: best.seconds, diff: diffOf(best.pairs)! } : null;
  const minutes = new Map<number, typeof paired>();
  for (const x of paired) minutes.set(Math.floor(x.t / 60), [...(minutes.get(Math.floor(x.t / 60)) ?? []), x]);
  const worstMinutes = [...minutes]
    .filter(([, xs]) => xs.length >= 30)
    .map(([minute, xs]) => {
      const sensors = new Set(xs.map((x) => x.sensor ?? "unknown"));
      return {
        minute,
        meanAbsolute: round(xs.reduce((a, x) => a + Math.abs(x.g - x.p), 0) / xs.length),
        garmin: Math.round(xs.reduce((a, x) => a + x.g, 0) / xs.length),
        polar: Math.round(xs.reduce((a, x) => a + x.p, 0) / xs.length),
        sensor: sensors.size === 1 ? [...sensors][0] : ("mixed" as const),
      };
    })
    .sort((a, b) => b.meanAbsolute - a.meanAbsolute || a.minute - b.minute)
    .slice(0, 5);

  // Pace: each copy's speed on Garmin's clock, compared while both move.
  const gDistance = distanceOverTime(g);
  const pOwn = distanceOverTime(p);
  const pDistance = pOwn.map(({ t, v }) => ({ t: t - gap, v }));
  const gSpeed = speedOf(gDistance);
  const pSpeed = speedOf(pDistance);
  const gChart = speedOf(gDistance, CHART_PACE_WINDOW_S);
  const pChart = speedOf(pDistance, CHART_PACE_WINDOW_S);
  const moving = MOVING_SPEED[family];
  const paces: Array<[number, number]> = [];
  for (let t = from; t <= to; t++) {
    if (!running(t)) continue;
    const gs = readingAt(gSpeed, t);
    const ps = readingAt(pSpeed, t);
    if (gs !== null && ps !== null && gs >= moving && ps >= moving) paces.push([1000 / gs, 1000 / ps]);
  }
  const gSplits = splitsOf(gDistance, [], family, g.running);
  const pSplits = splitsOf(pOwn, [], family, p.running);
  const splits = Array.from({ length: Math.max(gSplits.length, pSplits.length) }, (_, i) => ({
    km: i + 1,
    garmin: gSplits[i] ? { distanceM: gSplits[i].distanceM, seconds: gSplits[i].seconds } : null,
    polar: pSplits[i] ? { distanceM: pSplits[i].distanceM, seconds: pSplits[i].seconds } : null,
  }));

  // GPS: the two positions at each second both have one.
  const gLat = g.route.filter((r) => r.t !== null).map((r) => ({ t: r.t!, v: r.lat }));
  const gLon = g.route.filter((r) => r.t !== null).map((r) => ({ t: r.t!, v: r.lon }));
  const pLat = p.route.filter((r) => r.t !== null).map((r) => ({ t: r.t! - gap, v: r.lat }));
  const pLon = p.route.filter((r) => r.t !== null).map((r) => ({ t: r.t! - gap, v: r.lon }));
  const apart: number[] = [];
  for (let t = from; t <= to; t++) {
    if (!running(t)) continue;
    const a = { lat: readingAt(gLat, t), lon: readingAt(gLon, t) };
    const b = { lat: readingAt(pLat, t), lon: readingAt(pLon, t) };
    if (a.lat !== null && a.lon !== null && b.lat !== null && b.lon !== null) apart.push(metresBetween({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }));
  }
  apart.sort((a, b) => a - b);

  const series: Comparison["series"] = [];
  for (let t = from; t <= to; t += SERIES_STEP_S) {
    const on = running(t);
    const gv = on ? readingAt(g.heartRate, t) : null;
    const pv = on ? readingAt(p.heartRate, t + gap) : null;
    const gs = on ? readingAt(gChart, t) : null;
    const ps = on ? readingAt(pChart, t) : null;
    series.push([
      t, gv === null ? null : Math.round(gv), pv === null ? null : Math.round(pv), sensorAt(g, t),
      gs !== null && gs >= moving ? Math.round(1000 / gs) : null, ps !== null && ps >= moving ? Math.round(1000 / ps) : null,
    ]);
  }

  return {
    garmin: side(garmin, gDistance),
    polar: side(polar, distanceOverTime(p)),
    startGapS: round(gap),
    heartRate: { all, bySensor, bestShift, worstMinutes },
    pace: {
      splits,
      meanAbsoluteSPerKm: paces.length > 0 ? round(paces.reduce((a, [x, y]) => a + Math.abs(x - y), 0) / paces.length) : null,
      meanSPerKm: paces.length > 0 ? round(paces.reduce((a, [x, y]) => a + (x - y), 0) / paces.length) : null,
      seconds: paces.length,
    },
    gps: apart.length > 0 ? { seconds: apart.length, medianM: round(percentile(apart, 0.5)), p90M: round(percentile(apart, 0.9)), maxM: round(apart.at(-1)!) } : null,
    series,
  };
}

/** What one copy says, summed up. */
function side(copy: ComparedCopy, distance: readonly Timed[]): CopySide {
  const values = copy.track.heartRate.map((h) => h.v);
  const sensors = copy.track.heartRateSensor;
  const counted: Partial<Record<HeartRateSensor, number>> = {};
  for (const s of sensors ?? []) counted[s] = (counted[s] ?? 0) + 1;
  return {
    source: copy.source,
    recorder: copy.recorder,
    start: copy.at,
    averageHeartRate: values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null,
    maxHeartRate: values.length > 0 ? Math.max(...values) : null,
    distanceM: distance.length > 0 ? Math.round(distance.at(-1)!.v) : null,
    sensors: sensors ? counted : null,
  };
}
