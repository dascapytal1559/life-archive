// Made-up nights in bed, never anyone's: sessions written as Eight Sleep's data export writes them (sleep_nights.ndjson,
// a session a line: ts, score, stages, snoring, elevationEvents, timeseries), for the connector's and the Sleep page's
// tests and for the testing data and the demo (module.ts's fixtures), which also get them as an export to import again
// (platform-exports/eight-sleep/<date>/eight_sleep_data.zip) and in its database already: half a year of them, so the
// page's trends over weeks and months have something to show. Each night is made from its number and its day alone,
// so the same night is the same session every time: later to bed and later up on Friday and Saturday nights, and
// bedtimes that drift later and back over the weeks. The testing data's half year has naps, nights he went back to
// bed in and short dozes cut off from their nights besides (madeUpNapsAndReturns), so the page has each to show, and
// now and then a night he stayed up until after 06:00 (stayedUp), whose sleep then closes the day before.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, EXPORTS_FOLDER, wallClock, writeZip } from "life-archive/sdk/server.ts";
import { readNight, type EightSleepSession } from "../connectors/eight-sleep-export/night.ts";
import { applySleep } from "../server/nights.ts";

/** Where the testing data's made-up export is, under the archive's folder, and its zip's name, as Eight Sleep names it. */
export const MADE_UP_EIGHT_SLEEP = join(EXPORTS_FOLDER, "eight-sleep", "2026-03-02");
export const EIGHT_SLEEP_ZIP = "eight_sleep_data.zip";

/** A number from 0 to 1 that `seed` always gives. */
function chance(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

/** Whether the night that begins on the evening of `day` is a Friday's or a Saturday's, with no work the morning after. */
const weekendNight = (day: string): boolean => [5, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());

/**
 * The made-up session of night `n` that begins on the evening of `day` (YYYY-MM-DD), never before 22:40: out of bed a
 * while, in bed awake, five cycles of light, deep and REM (one night in four with a trip out of bed in the middle),
 * awake again, and up; on a Friday or Saturday night to bed later and a lie-in at the end. Its heart rate, HRV and
 * RMSSD every five minutes asleep, the room and bed each hour, breathing, a few tosses and turns and a snore. Every
 * other night has a score; the others have the export's 0 for none. One he `stayedUp` for begins at 07:00 to 07:10
 * the next morning instead, so he falls asleep after 06:00 and wakes in the afternoon.
 */
export function madeUpSession(day: string, n: number, stayedUp = false): EightSleepSession {
  const random = chance(n + 1);
  const minutes = (low: number, high: number) => Math.round(low + random() * (high - low));
  const weekend = weekendNight(day);
  // Over about four months bedtimes drift up to 40 minutes later and back.
  const drift = Math.round(20 - 20 * Math.cos((n / 60) * Math.PI));
  const ts = stayedUp
    ? Math.round(wallClock(addDays(day, 1), "07:00") / 1000) + minutes(0, 10) * 60
    : Math.round(wallClock(day, "22:40") / 1000) + (minutes(0, 60) + drift + (weekend ? minutes(40, 80) : 0)) * 60;
  const stages: Array<{ stage: string; duration: number }> = [
    { stage: "out", duration: minutes(5, 30) * 60 },
    { stage: "awake", duration: minutes(5, 25) * 60 },
  ];
  for (let cycle = 0; cycle < 5; cycle++) {
    stages.push({ stage: "light", duration: minutes(20, 40) * 60 }, { stage: "deep", duration: minutes(cycle < 2 ? 25 : 5, cycle < 2 ? 45 : 15) * 60 }, { stage: "rem", duration: minutes(10, 30) * 60 });
    if (cycle === 1 && n % 4 === 0) stages.push({ stage: "out", duration: minutes(3, 8) * 60 }, { stage: "awake", duration: minutes(2, 6) * 60 });
    else stages.push({ stage: "awake", duration: minutes(0, 3) * 60 });
  }
  stages.push({ stage: "light", duration: minutes(weekend ? 40 : 10, weekend ? 80 : 30) * 60 }, { stage: "awake", duration: minutes(5, 15) * 60 }, { stage: "out", duration: minutes(1, 10) * 60 });
  const start = ts * 1000;
  const asleep = start + (stages[0].duration + stages[1].duration) * 1000;
  const end = start + stages.reduce((total, s) => total + s.duration, 0) * 1000;
  const every = (ms: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / ms) }, (_, i) => from + i * ms);
  const fiveMinutes = every(5 * 60_000, asleep, end - 20 * 60_000);
  const hours = every(60 * 60_000, start, end);
  return {
    ts,
    score: n % 2 === 0 ? minutes(70, 95) : 0,
    stages,
    snoring: [{ start: iso(asleep + 3_600_000), end: iso(asleep + 3_600_000 + minutes(2, 10) * 60_000), duration: 0, intensity: n % 3 === 0 ? "medium" : "light" }],
    elevationEvents: [],
    timeseries: {
      tnt: every(47 * 60_000, asleep, end).map((at) => [iso(at), 1]),
      tempRoomC: hours.map((at) => [iso(at), 18 + random() * 3]),
      tempBedC: hours.map((at) => [iso(at), 26 + random() * 2]),
      respiratoryRate: [[iso(asleep + 1_800_000), 13 + random() * 2]],
      refinedRespiratoryRate: hours.map((at) => [iso(at), 13 + random() * 2]),
      refinedRespiratoryRateNightly: [[iso(asleep + 1_800_000), 13 + random() * 2]],
      heartRate: fiveMinutes.map((at) => [iso(at), minutes(52, 66)]),
      heating: [],
      hrv: fiveMinutes.map((at) => [iso(at), 35 + random() * 30]),
      rmssd: fiveMinutes.map((at) => [iso(at), 25 + random() * 20]),
    },
  };
}

/** The made-up export's sessions: a night each evening of the `nights` days up to the evening before `now`'s day, oldest first. */
export function madeUpSessions(now: number, nights = 42): EightSleepSession[] {
  const last = addDays(calendarDayOf(now), -1);
  return Array.from({ length: nights }, (_, i) => madeUpSession(addDays(last, i - nights + 1), i));
}

/** When a made-up session's recording ends (ms). */
export const sessionEnd = (session: EightSleepSession): number => (session.ts! + session.stages!.reduce((total, s) => total + s.duration!, 0)) * 1000;

/**
 * Writes `sessions` as Eight Sleep's export into the archive's folder `dataDir`, at `folder` under it: its zip, as the
 * platform sends it, its files stamped in UTC with when it was built (`builtAt`, ms; by default half a day after the
 * last session's recording ends, so none is still being recorded).
 */
export async function writeMadeUpExport(dataDir: string, sessions: readonly EightSleepSession[], folder = MADE_UP_EIGHT_SLEEP, builtAt?: number): Promise<string> {
  const dir = join(dataDir, folder);
  await mkdir(dir, { recursive: true });
  const zip = join(dir, EIGHT_SLEEP_ZIP);
  // A line that is no session (as a test writes one) has no end.
  const ends = sessions.filter((s) => typeof s.ts === "number" && Array.isArray(s.stages)).map(sessionEnd);
  const built = builtAt ?? Math.max(Date.parse("2026-01-01T00:00:00Z"), ...ends) + 12 * 3_600_000;
  const modified = new Date(built).toISOString().slice(0, 19);
  await writeZip(zip, [
    { name: "README.md", data: "# Exported data\n\nA made-up export, written as Eight Sleep writes its own.\n", modified },
    { name: "sleep_nights.ndjson", data: `${sessions.map((s) => JSON.stringify(s)).join("\n")}\n`, modified },
    { name: "user_profile.json", data: "{}\n", modified },
  ]);
  return zip;
}

/** A short made-up sleep from `ms`: a few minutes out, ten awake, `asleep` minutes of light and REM sleep, five awake, a few out, with a reading of its heart rate and RMSSD every five minutes asleep. */
function madeUpShort(ms: number, n: number, asleep: number): EightSleepSession {
  const random = chance(n + 1000);
  const stages = [
    { stage: "out", duration: 4 * 60 },
    { stage: "awake", duration: 10 * 60 },
    { stage: "light", duration: Math.round(asleep * 0.8) * 60 },
    { stage: "rem", duration: Math.round(asleep * 0.2) * 60 },
    { stage: "awake", duration: 5 * 60 },
    { stage: "out", duration: 3 * 60 },
  ];
  const from = ms + 14 * 60_000;
  const readings = Array.from({ length: Math.floor(asleep / 5) }, (_, i) => from + i * 5 * 60_000);
  return {
    ts: Math.round(ms / 1000),
    score: 0,
    stages,
    snoring: [],
    elevationEvents: [],
    timeseries: {
      heartRate: readings.map((at) => [iso(at), Math.round(56 + random() * 10)]),
      rmssd: readings.map((at) => [iso(at), 25 + random() * 20]),
    },
  };
}

/** How long a made-up short sleep of `asleep` minutes runs from its start, ms: madeUpShort's stages. */
const shortLength = (asleep: number): number => (22 + Math.round(asleep * 0.8) + Math.round(asleep * 0.2)) * 60_000;

/**
 * Now and then a nap, a night he went back to bed in, and a doze cut off from its night, beside `nights`
 * (madeUpSessions'): an afternoon nap of 40 to 70 minutes the day after every ninth night; after every thirteenth a
 * short sleep he went back to bed for half an hour to an hour after he got up, which the page joins to its night
 * (server/sleeps.ts); before every eleventh a doze of 3 to 9 minutes that he got up from 35 to 80 minutes before
 * lying down for the night, and after another of every eleven (not one he went back to bed after) one he lay down
 * for half an hour to an hour after getting up, both joined to their nights and left out of when he fell asleep
 * and woke. Oldest first.
 */
export function madeUpNapsAndReturns(nights: readonly EightSleepSession[]): EightSleepSession[] {
  return nights
    .flatMap((night, n) => {
      const random = chance(n + 500);
      const end = sessionEnd(night);
      const day = addDays(calendarDayOf(night.ts! * 1000), 1);
      const dozing = chance(n + 700);
      const doze = 3 + Math.round(dozing() * 6);
      return [
        ...(n % 11 === 3 ? [madeUpShort(night.ts! * 1000 - shortLength(doze) - (35 + Math.round(dozing() * 45)) * 60_000, n + 2, doze)] : []),
        ...(n % 9 === 4 ? [madeUpShort(wallClock(day, "14:30") + Math.round(random() * 60) * 60_000, n, 40 + Math.round(random() * 30))] : []),
        ...(n % 13 === 6 ? [madeUpShort(end + (30 + Math.round(random() * 30)) * 60_000, n + 1, 45 + Math.round(random() * 30))] : []),
        ...(n % 11 === 8 && n % 13 !== 6 ? [madeUpShort(end + (30 + Math.round(dozing() * 30)) * 60_000, n + 3, doze)] : []),
      ];
    })
    .toSorted((a, b) => a.ts! - b.ts!);
}

/** How many nights the testing data and the demo have: half a year, so the trends' months have several. */
export const MADE_UP_NIGHTS = 182;

/**
 * Whether the testing data's night `back` evenings before yesterday's is one he stayed up for (madeUpSession's
 * `stayedUp`): one in forty, the first of them five evenings back, so this week's calendar has one. None of them has a doze before it
 * (madeUpNapsAndReturns), which would join it to a sleep begun before 06:00.
 */
export const stayedUp = (back: number): boolean => back % 40 === 5;

/**
 * The testing data's nights, its naps, the mornings he went back to bed and the nights he stayed up: the made-up export, and its sessions in
 * the module's database `db`, as an import of it would leave them (one source, the connector's). Their calendar rows
 * are built from the database as the testing data's calendar is, so there is nothing to push here.
 */
export async function writeMadeUpNights(dataDir: string, db: DatabaseSync, now = Date.now()): Promise<void> {
  const last = addDays(calendarDayOf(now), -1);
  const back = (n: number) => MADE_UP_NIGHTS - 1 - n;
  const nights = madeUpSessions(now, MADE_UP_NIGHTS).map((session, n) => (stayedUp(back(n)) ? madeUpSession(addDays(last, -back(n)), n, true) : session));
  const sessions = [...nights, ...madeUpNapsAndReturns(nights)].toSorted((a, b) => a.ts! - b.ts!);
  const zip = await writeMadeUpExport(dataDir, sessions);
  const source = Number(
    db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', 'eight-sleep-export', 'export', 'testing data', ?, ?, 'ok')").run(now, now)
      .lastInsertRowid,
  );
  const { counts } = applySleep(
    sessions.map((session) => readNight(session, zip).night),
    db,
    { id: source, platform: "eight-sleep", kind: "export", seenAt: now, folder: dataDir },
  );
  db.prepare("UPDATE source SET counts_json = ? WHERE id = ?").run(JSON.stringify(counts), source);
}
