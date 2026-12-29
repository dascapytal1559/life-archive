// The Sleep page's arithmetic, apart from what draws it: what a run of nights came to (how long asleep and in bed, the
// stages, when he went to bed, fell asleep, woke and got up, his heart rate, HRV and breathing), over the newest
// fortnight (the Nights tab) and over each week or month (the Trends tab); and where a night's times fall on a chart that
// runs from the evening to the next morning.
//
// The answer's nights are as he slept them, a night he went back to bed in joined (../server/sleeps.ts), and naps among
// them: a nap is no night, so each figure here is over the nights alone (`nightsOnly`), its count, its averages and its
// clock alike, and the naps are shown apart (the Nights tab's table, the calendar).
//
// A time of day is averaged round the clock face (a circular mean), so 23:30 and 00:30 average to midnight, and 11:50
// and 12:10 to noon, wherever on the day a habit sits: a mean on a line from noon to noon would put a lie-in that ends
// either side of noon in the evening. A week begins on a Monday; a night is in the week and the month of its day (the
// evening he went to bed).

import { TIME_ZONE } from "life-archive/sdk/viewer.ts";
import type { SleepNight } from "../wire.ts";
import { minutesFromNoon } from "./format.ts";

/** How many of the newest nights the Nights tab's averages are over. */
export const RECENT_NIGHTS = 14;

const DAY_MINUTES = 24 * 60;

/** The average of times of day, each minutes since noon, round the clock face; null for none, or for times spread evenly round it. */
export function averageClock(fromNoon: readonly number[]): number | null {
  if (fromNoon.length === 0) return null;
  const angle = (m: number) => (m / DAY_MINUTES) * 2 * Math.PI;
  const x = fromNoon.reduce((sum, m) => sum + Math.cos(angle(m)), 0);
  const y = fromNoon.reduce((sum, m) => sum + Math.sin(angle(m)), 0);
  if (Math.hypot(x, y) < 1e-9 * fromNoon.length) return null;
  return (((Math.atan2(y, x) / (2 * Math.PI)) * DAY_MINUTES) % DAY_MINUTES + DAY_MINUTES) % DAY_MINUTES;
}

const average = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);
const known = <T,>(values: ReadonlyArray<T | null>): T[] => values.filter((v): v is T => v !== null);

/** A night's seconds in bed: from going to bed to getting up, asleep, awake and out of bed in the night alike. */
export const inBedSeconds = (night: SleepNight): number => night.sleep + night.awake + night.out;

/** The nights of `sleeps`, its naps left out, in its order. */
export const nightsOnly = (sleeps: readonly SleepNight[]): SleepNight[] => sleeps.filter((n) => !n.nap);

/** A night's heart rate or HRV, or the average of some: `nightly` when it is the tracker's own one figure from its connector, else worked out from an export's readings. */
export interface Reading {
  value: number;
  nightly: boolean;
}

const reading = (measured: number | null, nightly: number | null): Reading | null =>
  measured !== null ? { value: measured, nightly: false } : nightly !== null ? { value: nightly, nightly: true } : null;

/** The heart rate the page shows for a night: its lowest, else the tracker's own figure. */
export const heartRateOf = (n: SleepNight): Reading | null => reading(n.heartRate?.lowest ?? null, n.nightlyHeartRate);

/** The HRV the page shows for a night: its RMSSD, else the tracker's own figure. */
export const hrvOf = (n: SleepNight): Reading | null => reading(n.rmssd, n.nightlyHrv);

/** The average of the one measure more of `readings` are of (an export's when level), the others left out: the two differ by as much as a real change would, so an average of both would show one. */
function averageReading(readings: ReadonlyArray<Reading | null>): Reading | null {
  const all = known(readings);
  const nightly = all.filter((r) => r.nightly).length * 2 > all.length;
  const value = average(all.filter((r) => r.nightly === nightly).map((r) => r.value));
  return value === null ? null : { value, nightly };
}

/** What a run of nights came to: each an average a night over those that have it, null when none does. */
export interface Summary {
  nights: number;
  /** Seconds asleep, in bed, and in deep, REM and light sleep. */
  asleep: number | null;
  inBed: number | null;
  deep: number | null;
  rem: number | null;
  light: number | null;
  /** Of the time in bed, the share asleep. */
  efficiency: number | null;
  /** When he went to bed, fell asleep, woke and got up, as minutes since noon. */
  bed: number | null;
  fellAsleep: number | null;
  woke: number | null;
  up: number | null;
  /** His heart rate and HRV, each of one measure (averageReading), breaths a minute, and the tracker's score. */
  heartRate: Reading | null;
  hrv: Reading | null;
  breathing: number | null;
  score: number | null;
}

/** What the nights of `sleeps` came to, in any order, its naps left out. */
export function summary(sleeps: readonly SleepNight[]): Summary {
  const nights = nightsOnly(sleeps);
  const at = (pick: (n: SleepNight) => number | null) => averageClock(known(nights.map(pick)).map(minutesFromNoon));
  const inBed = nights.reduce((sum, n) => sum + inBedSeconds(n), 0);
  return {
    nights: nights.length,
    asleep: average(nights.map((n) => n.sleep)),
    inBed: average(nights.map(inBedSeconds)),
    deep: average(nights.map((n) => n.deep)),
    rem: average(nights.map((n) => n.rem)),
    light: average(nights.map((n) => n.light)),
    efficiency: inBed > 0 ? nights.reduce((sum, n) => sum + n.sleep, 0) / inBed : null,
    bed: at((n) => n.bedAt),
    fellAsleep: at((n) => n.asleepAt),
    woke: at((n) => n.wokeAt),
    up: at((n) => n.upAt),
    heartRate: averageReading(nights.map(heartRateOf)),
    hrv: averageReading(nights.map(hrvOf)),
    breathing: average(known(nights.map((n) => n.breathingRate))),
    score: average(known(nights.map((n) => n.score))),
  };
}

/** What the `count` newest nights of `sleeps` (newest first, as the answer gives them; its naps left out) came to. */
export const recent = (sleeps: readonly SleepNight[], count = RECENT_NIGHTS): Summary => summary(nightsOnly(sleeps).slice(0, count));

/** How the Trends tab groups the nights. */
export type Grouping = "week" | "month";

/** One week or month of nights: its key (a week's Monday, YYYY-MM-DD; a month, YYYY-MM) and what its nights came to. */
export interface Period extends Summary {
  key: string;
}

const dayNumber = (day: string): number => {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const dayOfNumber = (n: number): string => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** The Monday of `day`'s week, YYYY-MM-DD. */
export function weekOf(day: string): string {
  const n = dayNumber(day);
  // 1 January 1970, day 0, was a Thursday: Monday is 3 days before it.
  return dayOfNumber(n - ((n + 3) % 7 + 7) % 7);
}

/** The period of `grouping` a night's `day` is in. */
export const periodOf = (day: string, grouping: Grouping): string => (grouping === "week" ? weekOf(day) : day.slice(0, 7));

/** The period after `key`. */
function nextPeriod(key: string, grouping: Grouping): string {
  if (grouping === "week") return dayOfNumber(dayNumber(key) + 7);
  const [y, m] = key.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/**
 * Every week or month from the first night's to the last's, oldest first, each with what its nights came to (`sleeps`'
 * naps left out): one with none is there too (its `nights` 0), so a chart over them keeps the time between its bars
 * true.
 */
export function periods(sleeps: readonly SleepNight[], grouping: Grouping): Period[] {
  const nights = nightsOnly(sleeps);
  if (nights.length === 0) return [];
  const byPeriod = new Map<string, SleepNight[]>();
  for (const n of nights) {
    const key = periodOf(n.day, grouping);
    const list = byPeriod.get(key);
    if (list) list.push(n);
    else byPeriod.set(key, [n]);
  }
  const days = nights.map((n) => n.day).toSorted();
  const last = periodOf(days.at(-1)!, grouping);
  const all: Period[] = [];
  for (let key = periodOf(days[0], grouping); key <= last; key = nextPeriod(key, grouping)) all.push({ key, ...summary(byPeriod.get(key) ?? []) });
  return all;
}

const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * Where the instant `ms` falls on the night of `day` (the evening he went to bed), in minutes from that day's noon by
 * the archive's clock: 660 at 11 pm, 660.5 half a minute on, 1,140 at 7 the next morning, past 1,440 after the next noon, under 0 before the
 * day's own noon. A chart of nights puts each time by this, so a night's times run on in order across midnight.
 */
export function minutesIntoNight(day: string, ms: number): number {
  const part = (type: string) => dateParts.formatToParts(ms).find((p) => p.type === type)!.value;
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  return (dayNumber(date) - dayNumber(day)) * DAY_MINUTES + Number(part("hour")) * 60 + Number(part("minute")) + (ms % 60_000) / 60_000 - 12 * 60;
}

/**
 * The time of day `fromNoon` (minutes since noon, 0 to 1,440: an averageClock) on the 24-hour turn nearest the times it
 * is the average of, `minutes` from the night's noon as minutesIntoNight counts them, which run past 1,440 after the next
 * noon and under 0 before the day's own: an average of 12:20 pm after the night is 1,460, beside the wakings it is of.
 */
export function onTheTurnOf(fromNoon: number, minutes: readonly number[]): number {
  const middle = average(minutes);
  return middle === null ? fromNoon : fromNoon + Math.round((middle - fromNoon) / DAY_MINUTES) * DAY_MINUTES;
}

/** A chart's span of the night in minutes from noon, from `from` to `to`, on whole hours. */
export interface NightScale {
  from: number;
  to: number;
}

/**
 * The span on whole hours that holds every one of `minutes` (each minutes from the night's noon), and at least 10 pm to
 * 8 am, so a chart of one night alike or of none still reads as a night.
 */
export function nightScale(minutes: readonly number[]): NightScale {
  const from = Math.min(600, ...minutes);
  const to = Math.max(1200, ...minutes);
  return { from: Math.floor(from / 60) * 60, to: Math.ceil(to / 60) * 60 };
}

/** The value a share `q` (0 to 1) of the way through `sorted`, between two of them where it falls between. */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(sorted.length - 1, low + 1)] - sorted[low]) * (at - low);
}

/** How few times of one kind are too few to say which is a stray. */
const FEW_TIMES = 8;

/** The least a time may lie past the middle half and still be usual, in minutes: two hours, however regular the rest. */
const LEAST_REACH = 120;

/**
 * The times of `minutes` that are not strays: each within three times the middle half's width of that middle half
 * (Tukey's "far out"; two hours at least), so an ordinary early night or lie-in stays and a night slept through the
 * afternoon does not. All of them where there are too few to tell.
 */
export function usualTimes(minutes: readonly number[]): number[] {
  if (minutes.length < FEW_TIMES) return [...minutes];
  const sorted = minutes.toSorted((a, b) => a - b);
  const [low, high] = [quantile(sorted, 0.25), quantile(sorted, 0.75)];
  const reach = Math.max(LEAST_REACH, 3 * (high - low));
  return sorted.filter((m) => m >= low - reach && m <= high + reach);
}

/** A times' chart's span, and how many hours apart it names one. */
export interface TimesScale extends NightScale {
  step: number;
}

/** The longest span, in hours, whose every second hour is named; a longer one names every fourth, so its names keep apart. */
const HOURS_BY_TWO = 14;

/**
 * The span the chart of bed and wake times shows: what holds every time but a stray of its kind (usualTimes), and at
 * least 10 pm to 8 am, on whole hours; an hour is named every two, or every four on a long span. Two stray nights no
 * longer squeeze half a year of nights into two thin bands: a stray is drawn on the chart's edge, marked
 * (TimesChart.tsx).
 */
export function timesScale(bed: readonly number[], woke: readonly number[]): TimesScale {
  const scale = nightScale([...usualTimes(bed), ...usualTimes(woke)]);
  return { ...scale, step: scale.to - scale.from > HOURS_BY_TWO * 60 ? 4 : 2 };
}

/** Where `minutes` falls on `scale`, from 0 to 1. */
export const placeOn = (scale: NightScale, minutes: number): number => (minutes - scale.from) / (scale.to - scale.from);

/** The whole hours on `scale` every `step` hours, from its start (minutes from noon). */
export function hoursOn(scale: NightScale, step: number): number[] {
  const hours: number[] = [];
  for (let at = scale.from; at <= scale.to; at += step * 60) hours.push(at);
  return hours;
}

/**
 * A night's stages as spans on the night: each its stage and where it starts and ends, in minutes from the night's noon
 * by the archive's clock (one the clocks went back in ends where it starts, at least).
 */
export function stageSpans(night: SleepNight): Array<{ stage: string; from: number; to: number }> {
  let ms = night.at;
  return (night.stages ?? []).map(([stage, seconds]) => {
    const from = minutesIntoNight(night.day, ms);
    ms += seconds * 1000;
    return { stage, from, to: Math.max(from, minutesIntoNight(night.day, ms)) };
  });
}
