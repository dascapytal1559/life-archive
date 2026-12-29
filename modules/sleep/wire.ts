// What both of the sleep module's halves share: its id, its page's key, its route's address, the stages a night is
// divided into, and the one answer the Sleep page draws (GET /life-archive/api/m/sleep, server/http.ts): every night the
// archive keeps (server/sleeps.ts), newest first, each with its times, its stages' seconds and its vitals, and the
// newest nights with their stages in order, for the chart of the nights, and what he was doing while the tracker had him
// asleep, which flags a night. The page only draws it. Neither half imports
// the other's files.
//
// A night here is a sleep as he slept it, not a session as the tracker recorded it: sessions he was out of bed less than
// two hours between are one night (server/sleeps.ts), and a sleep of less than three hours asleep is a nap (`nap`),
// which the page shows as one and leaves out of the nights' counts and averages.

import { moduleApi } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/. */
export const SLEEP = "sleep";

/** Its page's key in the rail and the console's address (/life-archive/sleep). */
export const SLEEP_ASPECT = "sleep";

/** Its route, under the modules' API: the nights (SleepAnswer). */
export const SLEEP_API = moduleApi(SLEEP);

/** The stages a night is divided into: out of bed, awake in bed, and the three of sleep. */
export const SLEEP_STAGES = ["out", "awake", "light", "deep", "rem"] as const;
export type SleepStage = (typeof SLEEP_STAGES)[number];

/** The stages that are sleep. */
export const ASLEEP: ReadonlySet<SleepStage> = new Set(["light", "deep", "rem"]);

/** How many of the newest nights the answer gives with their stages in order (the chart of the nights). */
export const STAGED_NIGHTS = 30;

/**
 * A sleep of less than this asleep is a nap, not a night: three hours. One rule for every place that tells them apart:
 * the nights' counts and averages (viewer/summary.ts), the calendar's Nap (calendarKind.ts) and its Awake before's "day"
 * (server/calendar.ts's awakeBefore).
 */
export const NAP_SECONDS = 3 * 3600;

/** Whether a sleep of `secondsAsleep` is a nap. */
export const isNap = (secondsAsleep: number): boolean => secondsAsleep < NAP_SECONDS;

/**
 * One night (or nap), as the Sleep page shows it: the tracker's sessions he was back in bed between within two hours,
 * joined (server/sleeps.ts), the time out of bed between them counted in `out`. Times are ms since the epoch; a time
 * the night lacks is null. */
export interface SleepNight {
  id: number;
  /**
   * The Events calendar's day it is filed on, YYYY-MM-DD: the one he went to bed in (else its first session began in),
   * as the days close now (src/dayCloses.ts): a night he was still up for at 06:00 is the evening's before.
   */
  day: string;
  /** Whether it is a nap: under NAP_SECONDS asleep. */
  nap: boolean;
  /** The tracker it came from, in its source's word (eight-sleep). */
  origin: string;
  /** Its first session's start and its last one's end. */
  at: number;
  endAt: number;
  bedAt: number | null;
  asleepAt: number | null;
  wokeAt: number | null;
  upAt: number | null;
  /** Seconds asleep (light, deep and REM), and in each stage, from going to bed to getting up: `out` takes the time between its sessions too. */
  sleep: number;
  light: number;
  deep: number;
  rem: number;
  awake: number;
  out: number;
  score: number | null;
  heartRate: { average: number; lowest: number; highest: number } | null;
  /** The night's heart rate variability, RMSSD, ms: what the page shows as HRV. */
  rmssd: number | null;
  /** The median of the tracker's own `hrv` signal, ms: a measure of its own, several times RMSSD, which Eight Sleep's export does not explain. */
  hrv: number | null;
  /**
   * The tracker's own one figure for the night's heart rate (beats a minute) and HRV (ms), on a night read from its
   * connector: near the lowest heart rate and RMSSD but neither, so shown marked and never averaged with them.
   */
  nightlyHeartRate: number | null;
  nightlyHrv: number | null;
  breathingRate: number | null;
  roomCelsius: number | null;
  bedCelsius: number | null;
  tossTurns: number | null;
  /** Seconds of snoring. */
  snoring: number | null;
  /**
   * Its stages in order from its start (`at`), each its stage and seconds, the time between two sessions out of bed:
   * for the STAGED_NIGHTS newest nights; null for the others and for naps, whose stages the page does not draw.
   */
  stages: Array<[SleepStage, number]> | null;
}

/** The kinds of his own activity a night is flagged for, in the order they are said and in the words they are said in: a chat message he sent, a prompt he typed to an LLM, a workout. */
export const ACTIVITY_KINDS = ["message", "prompt", "workout"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** What he did of one kind while the tracker had him asleep on one night, which is flagged for it (server/activity.ts). */
export interface ActivityInSleep {
  /** The night's id. */
  night: number;
  kind: ActivityKind;
  /** When each began and ended, ms, in order: a message's or a prompt's two are its one instant. */
  times: Array<[from: number, to: number]>;
}

export interface SleepAnswer {
  /** Newest first. */
  nights: SleepNight[];
  /** The flagged nights' (and naps'), in `nights`' order: a night with none is not flagged. */
  activity: ActivityInSleep[];
}
