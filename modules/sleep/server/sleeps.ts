// The nights as he slept them, from the sessions the tracker recorded (db.ts's sleep_night, a row a session): what the
// Sleep page (http.ts), the calendar (calendar.ts) and the agents (agents.ts) read, so each counts a night alike.
//
// The tracker starts a session each time he lies down, so a night he got up from and went back to bed is two sessions,
// and the second, past 06:00, would be the next day's night. Sessions he was out of bed less than BACK_TO_BED_SECONDS
// between are one night (the captain: "If I get back in bed within two hours, consider that a continuation. I guess it
// goes both directions. If I got up but then go back into bed within two hours, consider that a continuation."): it
// goes to bed with the first and gets up with the last up, the gaps between them are time out of bed, as a trip out of bed
// in the night is, and its stages run on through them; a run of three or more joins alike. Where two sessions were in bed at once,
// that time is the one's that went to bed first, and counts once; a session all of whose time is another's adds nothing.
// What is left that slept
// under NAP_SECONDS is a nap (../wire.ts's isNap).
//
// A night he got up in for UP_SECONDS or more is broken there (the recommended option A of the call on how the Sleep
// page reads a night, from the nights a short doze or a long time up had set the wrong times of): each such stretch out of bed is a gap,
// which the calendar draws as his getting up and going back to bed (../calendarKind.ts's nightCards), and a doze of
// DOZE_SECONDS or less asleep at either end of the night, a gap from the rest of it, sets neither when he fell asleep
// nor when he woke: those are the main sleep's (brokenNight). Its seconds asleep still count, and the two-hour rule
// above stands as it is. A session with no time in bed (no stages, or out of bed alone) is
// neither: the tracker saw him lie down for no time, so it has no times and no sleep, and it is left out here.
//
// A joined night's vitals are its sessions' weighted by each one's time in bed: the heart rate's average, RMSSD, the
// tracker's own HRV (a median each, so this is near it, not its median), breathing, the room's and bed's temperature
// and the tracker's score (rounded); its lowest heart rate is the lowest of any, its highest the highest, and its
// tosses and turns and snoring their sum.

import type { DatabaseSync } from "node:sqlite";
import { calendarDayOf } from "life-archive/sdk/server.ts";
import { ASLEEP, isNap, STAGED_NIGHTS, type SleepAnswer, type SleepNight, type SleepStage } from "../wire.ts";
import { activityInSleep, type Activity, type Stretch } from "./activity.ts";

/** Out of bed for less than this between two sessions, he went back to bed: they are one night. Two hours. */
export const BACK_TO_BED_SECONDS = 2 * 3600;

/** Out of bed this long or longer inside a night, he was up: a gap in the night. Thirty minutes. */
export const UP_SECONDS = 30 * 60;

/** Asleep this long or less between a night's end and a gap, a doze, which sets neither when he fell asleep nor when he woke. Ten minutes. */
export const DOZE_SECONDS = 10 * 60;

/** A stretch of a night he was out of bed for UP_SECONDS or more, ms. */
export type Gap = Stretch;

/**
 * A sleep as the server reads it: the night (or nap), the tracker's key of its first session, which its calendar row is
 * keyed on, the gaps in it, and the stretches he slept through in it (of a night they were asked for of, else none), each
 * in order.
 */
export interface Sleep {
  nativeId: string;
  night: SleepNight;
  gaps: Gap[];
  asleep: Stretch[];
}

/** A session as it is joined: when it began and ended, and when he went to bed and got up in it (each null when it has none). */
export interface Joinable {
  at: number;
  endAt: number;
  bedAt: number | null;
  upAt: number | null;
}

/** When he left the session `s`: when he got up, else (the tracker saw none) its end. */
const leftAt = (s: Joinable): number => s.upAt ?? s.endAt;

/**
 * `sessions` (in any order) as the nights they are, each its sessions oldest first, the nights oldest first: a session
 * joins the one before it when he went to bed in it less than BACK_TO_BED_SECONDS after he got up from that (or from
 * any of its night's before it, should they overlap). A session he never lay down in is in none.
 */
export function joinSessions<T extends Joinable>(sessions: readonly T[]): T[][] {
  const nights: T[][] = [];
  let up = -Infinity;
  for (const session of sessions.filter((s) => s.bedAt !== null).toSorted((a, b) => a.at - b.at)) {
    if (nights.length > 0 && session.bedAt! - up < BACK_TO_BED_SECONDS * 1000) nights.at(-1)!.push(session);
    else {
      nights.push([session]);
      up = -Infinity;
    }
    up = Math.max(up, leftAt(session));
  }
  return nights;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** The sum of those of `values` that are known; null when none is. */
const knownSum = (values: ReadonlyArray<number | null>): number | null => (values.every((v) => v === null) ? null : sum(values.map((v) => v ?? 0)));

/** A stretch of a session's stages, by its instants. */
interface Span {
  stage: SleepStage;
  from: number;
  to: number;
}

/** The stages of `part` in bed, from going to bed to getting up, by their instants. */
function spansInBed(part: SleepNight): Span[] {
  let at = part.at;
  return part.stages!.flatMap(([stage, seconds]) => {
    const span = { stage, from: Math.max(at, part.bedAt!), to: Math.min(at + seconds * 1000, leftAt(part)) };
    at += seconds * 1000;
    return span.to > span.from ? [span] : [];
  });
}

const inBedOrder = <T extends Joinable>(sessions: readonly T[]): T[] => sessions.toSorted((a, b) => a.bedAt! - b.bedAt! || a.at - b.at);

/** Whether any two of `sessions` (each gone to bed in) were in bed at once. */
function overlap(sessions: readonly Joinable[]): boolean {
  let left = -Infinity;
  return inBedOrder(sessions).some((session) => {
    const overlaps = session.bedAt! < left;
    left = Math.max(left, leftAt(session));
    return overlaps;
  });
}

/** `part` from `from` on, its times and seconds worked out from its stages again; null when no time in bed is left. */
function cut(part: SleepNight, from: number): SleepNight | null {
  const rest = spansInBed(part).flatMap((span) => (span.to > from ? [{ ...span, from: Math.max(span.from, from) }] : []));
  const bedAt = rest.find((span) => span.stage !== "out")?.from;
  if (bedAt === undefined) return null;
  const spans = rest.filter((span) => span.from >= bedAt);
  const asleep = spans.filter((span) => ASLEEP.has(span.stage));
  const seconds = (stage: SleepStage) => sum(spans.filter((span) => span.stage === stage).map((span) => (span.to - span.from) / 1000));
  const [light, deep, rem] = [seconds("light"), seconds("deep"), seconds("rem")];
  return { ...part, bedAt, asleepAt: asleep[0]?.from ?? null, wokeAt: asleep.at(-1)?.to ?? null, sleep: light + deep + rem, light, deep, rem, awake: seconds("awake"), out: seconds("out") };
}

/** `sessions` in the order he went to bed in them, no two in bed at once: each cut to what is left once those before it got up. */
function apart(sessions: readonly SleepNight[]): SleepNight[] {
  let left = -Infinity;
  return inBedOrder(sessions).flatMap((session) => {
    const own = session.bedAt! < left ? cut(session, left) : session;
    left = Math.max(left, leftAt(session));
    return own ? [own] : [];
  });
}

/**
 * The sessions `sessions` (oldest first, each as its own night; with their stages where two were in bed at once) as the
 * one night they are: its times from the first to go to bed and the last to get up, its seconds summed with the time
 * out of bed between them, its vitals weighted by each session's time in bed, and its stages run on through the gaps
 * (only when every session has its stages).
 */
export function joinedNight(sessions: readonly SleepNight[]): SleepNight {
  const [first] = sessions;
  if (sessions.length === 1) return first;
  const parts = apart(sessions);
  let left = leftAt(parts[0]);
  let between = 0;
  for (const part of parts.slice(1)) {
    between += Math.max(0, part.bedAt! - left);
    left = Math.max(left, leftAt(part));
  }
  const known = (pick: (p: SleepNight) => number | null, of: (...values: number[]) => number): number | null => {
    const values = parts.map(pick).filter((v) => v !== null);
    return values.length === 0 ? null : of(...values);
  };
  const inBed = (p: SleepNight) => p.sleep + p.awake + p.out;
  const weighted = (pick: (p: SleepNight) => number | null): number | null => {
    const known = parts.filter((p) => pick(p) !== null);
    if (known.length === 0) return null;
    const weights = known.map(inBed);
    const total = sum(weights);
    return total === 0 ? sum(known.map((p) => pick(p)!)) / known.length : sum(known.map((p, i) => pick(p)! * weights[i])) / total;
  };
  const hearts = parts.flatMap((p) => (p.heartRate === null ? [] : [p.heartRate]));
  const average = weighted((p) => p.heartRate?.average ?? null);
  const score = weighted((p) => p.score);
  const sleep = sum(parts.map((p) => p.sleep));
  return {
    id: first.id,
    day: first.day,
    nap: isNap(sleep),
    origin: first.origin,
    at: first.at,
    endAt: Math.max(...sessions.map((s) => s.endAt)),
    bedAt: parts[0].bedAt,
    asleepAt: known((p) => p.asleepAt, Math.min),
    wokeAt: known((p) => p.wokeAt, Math.max),
    upAt: known((p) => p.upAt, Math.max),
    sleep,
    light: sum(parts.map((p) => p.light)),
    deep: sum(parts.map((p) => p.deep)),
    rem: sum(parts.map((p) => p.rem)),
    awake: sum(parts.map((p) => p.awake)),
    out: sum(parts.map((p) => p.out)) + Math.round(between / 1000),
    score: score === null ? null : Math.round(score),
    heartRate: average === null ? null : { average, lowest: Math.min(...hearts.map((h) => h.lowest)), highest: Math.max(...hearts.map((h) => h.highest)) },
    rmssd: weighted((p) => p.rmssd),
    hrv: weighted((p) => p.hrv),
    nightlyHeartRate: weighted((p) => p.nightlyHeartRate),
    nightlyHrv: weighted((p) => p.nightlyHrv),
    breathingRate: weighted((p) => p.breathingRate),
    roomCelsius: weighted((p) => p.roomCelsius),
    bedCelsius: weighted((p) => p.bedCelsius),
    tossTurns: knownSum(parts.map((p) => p.tossTurns)),
    snoring: knownSum(parts.map((p) => p.snoring)),
    stages: parts.every((p) => p.stages !== null) ? stagesThrough(parts, first.at, Math.max(...sessions.map((s) => s.endAt))) : null,
  };
}

/** The stages of `parts` (no two in bed at once) in order, from `at` to `endAt`, the time in bed in none of them out of bed. */
function stagesThrough(parts: readonly SleepNight[], at: number, endAt: number): Array<[SleepStage, number]> {
  const stages: Array<[SleepStage, number]> = [];
  let end = at;
  const outUntil = (next: number) => {
    const gap = Math.round((next - end) / 1000);
    if (gap > 0) stages.push(["out", gap]);
    end = next;
  };
  for (const { stage, from, to } of parts.flatMap(spansInBed)) {
    outUntil(from);
    stages.push([stage, Math.round((to - from) / 1000)]);
    end = to;
  }
  outUntil(endAt);
  return stages;
}

/** When `night` fell asleep and woke as its main sleep has them, and its gaps (Sleep's). */
export interface BrokenNight {
  asleepAt: number | null;
  wokeAt: number | null;
  gaps: Gap[];
}

/**
 * `night` (with its stages, else read as it is) as the gaps part it: each stretch out of bed of UP_SECONDS or more
 * between going to bed and getting up (the stages out of bed in a row as one), and, when the time in bed before its
 * first gap or after its last slept DOZE_SECONDS or less and some time in bed between them slept longer, when he fell
 * asleep and woke from what is left: the doze, however many in a row, is left out of them.
 */
export function brokenNight(night: SleepNight): BrokenNight {
  const as = { asleepAt: night.asleepAt, wokeAt: night.wokeAt };
  if (night.stages === null || night.bedAt === null || night.upAt === null) return { ...as, gaps: [] };
  const spans = spansInBed(night);
  const gaps: Gap[] = [];
  let out: Gap | null = null;
  for (const span of [...spans, null]) {
    if (span?.stage === "out" && out !== null && span.from <= out.to) out.to = span.to;
    else {
      if (out !== null && out.to - out.from >= UP_SECONDS * 1000) gaps.push(out);
      out = span?.stage === "out" ? { from: span.from, to: span.to } : null;
    }
  }
  if (gaps.length === 0) return { ...as, gaps };
  const bounds = [night.bedAt, ...gaps.flatMap((gap) => [gap.from, gap.to]), leftAt(night)];
  const lieDowns = Array.from({ length: gaps.length + 1 }, (_, i) => {
    const [from, to] = [bounds[2 * i], bounds[2 * i + 1]];
    const asleep = spans.filter((span) => ASLEEP.has(span.stage) && span.from >= from && span.to <= to);
    return { asleep, seconds: sum(asleep.map((span) => (span.to - span.from) / 1000)) };
  });
  const slept = (lieDown: (typeof lieDowns)[number]) => lieDown.seconds > DOZE_SECONDS;
  const first = lieDowns.findIndex(slept);
  const last = lieDowns.findLastIndex(slept);
  if (first === -1 || (first === 0 && last === lieDowns.length - 1)) return { ...as, gaps };
  const main = lieDowns.slice(first, last + 1).flatMap((lieDown) => lieDown.asleep);
  return { asleepAt: first === 0 ? as.asleepAt : main[0].from, wokeAt: last === lieDowns.length - 1 ? as.wokeAt : main.at(-1)!.to, gaps };
}

/** The stretches of `night` (with its stages, else none) asleep with no waking between, a doze's among them. */
function stretchesAsleep(night: SleepNight): Stretch[] {
  const stretches: Stretch[] = [];
  if (night.stages === null || night.bedAt === null) return stretches;
  for (const { stage, from, to } of spansInBed(night)) {
    if (!ASLEEP.has(stage)) continue;
    const last = stretches.at(-1);
    if (last?.to === from) last.to = to;
    else stretches.push({ from, to });
  }
  return stretches;
}

interface SessionRow {
  id: number;
  origin: string;
  native_id: string;
  day: string;
  at: number;
  at_end: number;
  bed_at: number | null;
  asleep_at: number | null;
  woke_at: number | null;
  up_at: number | null;
  light_s: number;
  deep_s: number;
  rem_s: number;
  awake_s: number;
  out_s: number;
  score: number | null;
  hr_avg: number | null;
  hr_min: number | null;
  hr_max: number | null;
  hrv: number | null;
  rmssd: number | null;
  nightly_hr: number | null;
  nightly_hrv: number | null;
  breathing_rate: number | null;
  room_c: number | null;
  bed_c: number | null;
  toss_turns: number | null;
  snoring_s: number | null;
}

/** A session as the night it would be alone, its stages not read. */
const sessionNight = (r: SessionRow): SleepNight => {
  const sleep = r.light_s + r.deep_s + r.rem_s;
  return {
    id: r.id,
    day: r.day,
    nap: isNap(sleep),
    origin: r.origin,
    at: r.at,
    endAt: r.at_end,
    bedAt: r.bed_at,
    asleepAt: r.asleep_at,
    wokeAt: r.woke_at,
    upAt: r.up_at,
    sleep,
    light: r.light_s,
    deep: r.deep_s,
    rem: r.rem_s,
    awake: r.awake_s,
    out: r.out_s,
    score: r.score,
    heartRate: r.hr_avg === null || r.hr_min === null || r.hr_max === null ? null : { average: r.hr_avg, lowest: r.hr_min, highest: r.hr_max },
    hrv: r.hrv,
    rmssd: r.rmssd,
    nightlyHeartRate: r.nightly_hr,
    nightlyHrv: r.nightly_hrv,
    breathingRate: r.breathing_rate,
    roomCelsius: r.room_c,
    bedCelsius: r.bed_c,
    tossTurns: r.toss_turns,
    snoring: r.snoring_s,
    stages: null,
  };
};

const SESSION_COLUMNS =
  "id, origin, native_id, day, at, at_end, bed_at, asleep_at, woke_at, up_at, light_s, deep_s, rem_s, awake_s, out_s, score, hr_avg, hr_min, hr_max, hrv, rmssd, nightly_hr, nightly_hrv, breathing_rate, room_c, bed_c, toss_turns, snoring_s";

/** The stages of the sessions `ids`, by id, as kept (events.ts's `stages`). */
function stagesOf(db: DatabaseSync, ids: readonly number[]): Map<number, Array<[SleepStage, number]>> {
  const rows = db.prepare("SELECT id, stages FROM sleep_night WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify(ids)) as Array<{ id: number; stages: string }>;
  return new Map(rows.map((r) => [r.id, (JSON.parse(r.stages) as Array<{ stage: SleepStage; seconds: number }>).map(({ stage, seconds }): [SleepStage, number] => [stage, seconds])]));
}

/**
 * Every night (and nap) in `db`, newest first, each with the key of its first session and its gaps (brokenNight, read
 * from the stages of each night out of bed long enough to have one); the `staged` newest nights (no nap) with their
 * stages in order, the others without (none unless asked for); and the stretches asleep of the nights `asleepOf` names
 * by id. Joined over every session, so a night's sessions join
 * whatever range a reader then keeps.
 */
export function sleeps(db: DatabaseSync, { staged = 0, asleepOf }: { staged?: number; asleepOf?: { has(id: number): boolean } } = {}): Sleep[] {
  const rows = db.prepare(`SELECT ${SESSION_COLUMNS} FROM sleep_night`).all() as unknown as SessionRow[];
  const joined = joinSessions(rows.map((row) => ({ row, ...sessionNight(row) }))).toReversed();
  type Parts = (typeof joined)[number];
  const stagesRead = (nights: readonly Parts[]) => stagesOf(db, nights.flatMap((parts) => parts.map((p) => p.id)));
  const nightOf = (parts: Parts, stages: ReadonlyMap<number, Array<[SleepStage, number]>>) => joinedNight(parts.map(({ row: _, ...night }) => ({ ...night, stages: stages.get(night.id) ?? null })));
  const overlapped = stagesRead(joined.filter(overlap));
  const nights = joined.map((parts) => ({ parts, night: nightOf(parts, overlapped) }));
  const drawn = new Set(nights.filter(({ night }) => !night.nap).slice(0, staged));
  const read = new Set(nights.filter((one) => drawn.has(one) || one.night.out >= UP_SECONDS || asleepOf?.has(one.night.id)));
  const stages = stagesRead([...read].map(({ parts }) => parts));
  return nights.map((one) => {
    const night = read.has(one) ? nightOf(one.parts, stages) : one.night;
    const { asleepAt, wokeAt, gaps } = brokenNight(night);
    // Its day by the calendar's closes as they are now, which this night may have settled: not the one it was kept with.
    const day = calendarDayOf(night.bedAt ?? night.at);
    return { nativeId: one.parts[0].row.native_id, night: { ...night, day, asleepAt, wokeAt, stages: drawn.has(one) ? night.stages : null }, gaps, asleep: asleepOf?.has(night.id) ? stretchesAsleep(night) : [] };
  });
}

/**
 * The nights he slept, no nap among them and none without a time asleep and woke: each night's main sleep (a doze at
 * either end left out) and its seconds asleep, keyed as its row in the calendar, for where the calendar's days part
 * (sdk/server.ts's `nightsSlept`).
 */
export function nightsSlept(db: DatabaseSync) {
  return sleeps(db).flatMap(({ nativeId, night }) =>
    night.nap || night.asleepAt === null || night.wokeAt === null ? [] : [{ origin: night.origin, nativeId, asleepAt: night.asleepAt, wokeAt: night.wokeAt, sleptSeconds: night.sleep }],
  );
}

/** The nights (and naps) of the days from `from` to `to` (YYYY-MM-DD, either left out for no limit), newest first, without their stages. */
export function nights(db: DatabaseSync, { from = null, to = null }: { from?: string | null; to?: string | null } = {}): SleepNight[] {
  return sleeps(db)
    .map((s) => s.night)
    .filter((n) => (from === null || n.day >= from) && (to === null || n.day <= to));
}

/** The Sleep page's answer: every night and nap, the newest with their stages, and what of `did` (what he did in bed, by the night's id) fell inside their sleep. */
export function sleepAnswer(db: DatabaseSync, did: ReadonlyMap<number, readonly Activity[]>): SleepAnswer {
  const found = sleeps(db, { staged: STAGED_NIGHTS, asleepOf: did });
  return { nights: found.map((s) => s.night), activity: found.flatMap(({ night, asleep }) => activityInSleep(night.id, asleep, did.get(night.id) ?? [])) };
}
