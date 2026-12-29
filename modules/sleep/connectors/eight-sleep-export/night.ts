// A session of Eight Sleep's data export (sleep_nights.ndjson, one JSON object a line; the export's README.md describes
// it) as the night it is (../../events.ts's sleep_night):
//   - its times: the session runs from `ts` (seconds) for its stages' lengths, out of bed before he lies down and after
//     he gets up as well as in the night; he went to bed at the first stage not `out`, fell asleep at the first of
//     light, deep or REM, woke at the end of the last of them, and got out of bed at the end of the last stage not `out`.
//   - its seconds in each stage, from going to bed to getting up (the `out` stages between them are the night's trips
//     out of bed).
//   - its vitals: the mean, lowest and highest heart rate, RMSSD's mean (corrected RMSSD where the night has it), the
//     median of the export's `hrv` signal (a measure of its own, several times RMSSD, with readings in the hundreds of
//     ms that the export does not explain, so its median rather than its mean), the breathing rate (the nightly figure, else the mean), the room's and bed's mean temperature, how often he
//     tossed and turned, and how long he snored.
//   - its signals (`timeseries`, each [ISO time, number]) kept whole under the export's own names, a legacy name as
//     written, each time made milliseconds; its snoring spans and the base's elevation changes.
// A score of 0 is read as none (no night scores 0), so it is left out, and the connector counts such nights. What the
// export's README describes that this does not keep (refinedStages, the `health` statistics) is said: the session's
// `ignored` names it. A session this cannot read throws, and the connector counts it.

import { SLEEP_NIGHT, type Elevation, type Marked, type NightVitals, type Series, type SleepNightEvent, type StageSeconds } from "../../events.ts";
import { ASLEEP, SLEEP_STAGES, type SleepStage } from "../../wire.ts";

/** What of a session is read here. */
export interface EightSleepSession {
  ts?: number;
  score?: number;
  stages?: Array<{ stage?: string; duration?: number }>;
  snoring?: Array<{ start?: string; end?: string; duration?: number; intensity?: string }>;
  elevationEvents?: Array<{ timestamp?: string; presetName?: string; reason?: string; headAngle?: number; feetAngle?: number }>;
  timeseries?: Record<string, unknown>;
  [field: string]: unknown;
}

/** The session's fields this reads; another (refinedStages, health) it does not keep. */
const READ = new Set(["ts", "score", "stages", "snoring", "elevationEvents", "timeseries"]);

/** A night read, and the fields of its session left unkept. */
export interface ReadNight {
  night: SleepNightEvent;
  ignored: string[];
  /** Whether its score was 0, the export's word for none. */
  noScore: boolean;
}

const instant = (iso: unknown): number | null => {
  if (typeof iso === "number" && Number.isFinite(iso)) return Math.round(iso * 1000);
  if (typeof iso !== "string") return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const median = (values: readonly number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/** A signal's readings as [ms, number], in time order; a reading with no time or no number is left out. */
function seriesOf(value: unknown): Series | null {
  if (!Array.isArray(value)) return null;
  const readings: Series = [];
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const at = instant(pair[0]);
    if (at !== null && finite(pair[1])) readings.push([at, pair[1]]);
  }
  return readings.sort((a, b) => a[0] - b[0]);
}

/** What the night's signals came to. */
export function vitalsOf(series: Record<string, Series>, snoring: readonly Marked[]): NightVitals {
  const values = (name: string, keep: (v: number) => boolean = () => true) => (series[name] ?? []).map(([, v]) => v).filter(keep);
  const vitals: NightVitals = {};
  const heart = values("heartRate", (v) => v > 0);
  if (heart.length > 0) vitals.heartRate = { average: round(mean(heart), 1), lowest: Math.min(...heart), highest: Math.max(...heart) };
  const hrv = values("hrv", (v) => v > 0);
  if (hrv.length > 0) vitals.hrv = round(median(hrv), 1);
  const corrected = values("correctedRmssd", (v) => v > 0);
  const rmssd = corrected.length > 0 ? corrected : values("rmssd", (v) => v > 0);
  if (rmssd.length > 0) vitals.rmssd = round(mean(rmssd), 1);
  const breathing = [values("refinedRespiratoryRateNightly", (v) => v > 0), values("respiratoryRate", (v) => v > 0), values("refinedRespiratoryRate", (v) => v > 0)].find((v) => v.length > 0);
  if (breathing) vitals.breathingRate = round(mean(breathing), 1);
  const room = values("tempRoomC");
  if (room.length > 0) vitals.roomCelsius = round(mean(room), 1);
  const bed = values("tempBedC");
  if (bed.length > 0) vitals.bedCelsius = round(mean(bed), 1);
  if (series.tnt) vitals.tossTurns = Math.round(values("tnt", (v) => v > 0).reduce((a, b) => a + b, 0));
  const snored = snoring.filter((s) => s.intensity !== "none");
  if (snoring.length > 0) vitals.snoringSeconds = Math.round(snored.reduce((n, s) => n + (s.endAt - s.at), 0) / 1000);
  return vitals;
}

/** The session `session`, read from the export file `file` (absolute), as the night it is. */
export function readNight(session: EightSleepSession, file: string): ReadNight {
  if (!finite(session.ts) || !Number.isSafeInteger(session.ts)) throw new Error("a session has no start (ts)");
  const at = session.ts * 1000;
  const stages: SleepNightEvent["stages"] = [];
  for (const s of session.stages ?? []) {
    if (!(SLEEP_STAGES as readonly string[]).includes(s.stage ?? "") || !finite(s.duration) || s.duration < 0) throw new Error("a session has a stage this reader does not know");
    stages.push({ stage: s.stage as SleepStage, seconds: Math.round(s.duration) });
  }
  let t = at;
  const spans = stages.map(({ stage, seconds }) => {
    const span = { stage, from: t, to: t + seconds * 1000 };
    t = span.to;
    return span;
  });
  const endAt = t;
  const inBed = spans.filter((s) => s.stage !== "out" && s.to > s.from);
  const asleep = spans.filter((s) => ASLEEP.has(s.stage) && s.to > s.from);
  const bedAt = inBed[0]?.from;
  const upAt = inBed.at(-1)?.to;
  const seconds: StageSeconds = { light: 0, deep: 0, rem: 0, awake: 0, out: 0 };
  if (bedAt !== undefined && upAt !== undefined) for (const s of spans) if (s.from >= bedAt && s.to <= upAt) seconds[s.stage] += (s.to - s.from) / 1000;

  const series: Record<string, Series> = {};
  for (const [name, value] of Object.entries(session.timeseries ?? {})) {
    const readings = seriesOf(value);
    if (readings) series[name] = readings;
  }
  const snoring: Marked[] = [];
  for (const s of session.snoring ?? []) {
    const from = instant(s.start);
    const to = instant(s.end);
    if (from !== null && to !== null && to >= from) snoring.push({ at: from, endAt: to, intensity: s.intensity || "unknown" });
  }
  const elevation: Elevation[] = [];
  for (const e of session.elevationEvents ?? []) {
    const when = instant(e.timestamp);
    if (when !== null) elevation.push({ at: when, preset: e.presetName ?? null, reason: e.reason ?? null, headAngle: finite(e.headAngle) ? e.headAngle : null, feetAngle: finite(e.feetAngle) ? e.feetAngle : null });
  }
  const score = finite(session.score) && Number.isInteger(session.score) && session.score >= 1 && session.score <= 100 ? session.score : undefined;
  const night: SleepNightEvent = {
    kind: SLEEP_NIGHT,
    id: String(session.ts),
    at,
    endAt,
    ...(bedAt !== undefined ? { bedAt } : {}),
    ...(asleep.length > 0 ? { asleepAt: asleep[0].from, wokeAt: asleep.at(-1)!.to } : {}),
    ...(upAt !== undefined ? { upAt } : {}),
    ...(score !== undefined ? { score } : {}),
    stages,
    seconds,
    vitals: vitalsOf(series, snoring),
    series,
    snoring,
    elevation,
    file,
  };
  const ignored = Object.keys(session).filter((key) => !READ.has(key) && session[key] !== null && !(Array.isArray(session[key]) && (session[key] as unknown[]).length === 0));
  return { night, ignored, noScore: session.score === 0 };
}
