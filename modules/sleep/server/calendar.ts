// The module's rows in the core's calendar (sdk/server.ts's ModuleEvents; docs/events.md's "The calendar"): each night
// (and nap) as he slept it (sleeps.ts: the tracker's sessions he went back to bed between within two hours, joined) is
// one row, of kind `sleep_night`, keyed on its origin and its first session's tracker's own key, so a night imported
// again pushes the same row: from its first event, when he got into bed (or fell asleep, with no time in bed), to when
// he woke (../calendarKind.ts's nightSpan; a moment at its one time when it has one), so the row is on the day its first
// card is on, and in its facts its four times (in bed, asleep, woke, out of bed), the night's day (the rituals day he
// went to bed in, for the Sleep table, table.ts), how many seconds he slept, how long he had been awake, from his
// last waking before it (a night's or a nap's) to the moment he lay down, and whether that waking was a nap's, and
// the night's gaps, the stretches he was up for half an hour or more (sleeps.ts's brokenNight), as JSON text. The
// calendar draws the row as three events, In bed, the sleep (in each place it is: "sleep is an event that occurs both
// on the day before as a sleep and on the next day just before waking up"; "Nap" for a nap) and Out of bed, and two
// more for each gap, his getting up and going back to bed (../calendarKind.ts's nightCards). The tracker timed them itself, so a row carries neither when it was told nor how
// its time is known (server/calendar/rows.ts's toldAt and timeBasis, for what someone tells the archive after the
// fact): each time is exactly as recorded.
//
// A session an import adds or changes may join two nights or part one, and moves the count of hours awake of the night
// after it (awakeBefore, below), so the module's `apply` (nights.ts) answers every night's row, the module's others of
// the kind forgotten, which the host makes so once its transaction has committed; `rows` answers the same for the
// calendar's rebuild and drift check. The two hooks: nobody to name, and a night's drawer, which says how the night
// went: how long he was in bed and slept, each stage, the tracker's score and the night's vitals.

import type { DatabaseSync } from "node:sqlite";
import { dayKey, type CalendarRow, type DetailField, type ModuleEvents, type OwnerDetail } from "life-archive/sdk/server.ts";
import { nightSpan, SLEEP_TIMES } from "../calendarKind.ts";
import { isNap, SLEEP, type SleepNight } from "../wire.ts";
import { sleeps, type Gap, type Sleep } from "./sleeps.ts";

/** The kind of the calendar's rows of the nights. */
export const SLEEP_NIGHT_KIND = "sleep_night";

/** A night as its row reads it: its key, its day, and its four times, each null when it has none. */
export interface NightTimes {
  origin: string;
  nativeId: string;
  /** The Events calendar's day it is filed on: the one he went to bed in, as the days close (../wire.ts's SleepNight.day). */
  day: string;
  bed: number | null;
  asleep: number | null;
  woke: number | null;
  up: number | null;
  /** Seconds asleep that night (light, deep and REM): the sleep's words say them (../calendarKind.ts's nightCards). */
  sleptSeconds: number;
  /** How long he had been awake when he lay down, and whether a nap or a broken night's waking started the count; null when there is none to count from. */
  awake: Awake | null;
  /** The stretches he was up for half an hour or more between going to bed and getting up, in order (Sleep's). */
  gaps: readonly Gap[];
}

/** Hours awake before lying down, and which kind of waking they count from. */
export interface Awake {
  seconds: number;
  nap: boolean;
}

/** A night as `awakeBefore` reads it: when he lay down and woke, and how long he slept. */
export interface Rest {
  id: number;
  bed: number | null;
  woke: number | null;
  sleptSeconds: number;
}

/** The longest he can have been awake for the count to mean anything: a waking more than a day before lying down is no reference. */
export const AWAKE_WINDOW_MS = 24 * 3600_000;

/**
 * How long he had been awake when `rest` lay down: from the latest waking of any other session at or before it, the
 * night before's or a nap's, to the moment he lay down. No count (null) when the night has no bed time, when no session
 * woke before it, or when that waking was a day or more before ("only when the previous night is recorded and its woke
 * time falls within a sane window"). The count is a nap's when the sleep it began from is one (../wire.ts's isNap).
 */
export function awakeBefore(rest: Rest, all: readonly Rest[]): Awake | null {
  if (rest.bed === null) return null;
  let last: Rest | null = null;
  for (const other of all) if (other.id !== rest.id && other.woke !== null && other.woke <= rest.bed && (last === null || other.woke > last.woke!)) last = other;
  if (last === null || rest.bed - last.woke! >= AWAKE_WINDOW_MS) return null;
  return { seconds: Math.round((rest.bed - last.woke!) / 1000), nap: isNap(last.sleptSeconds) };
}

/**
 * A night's facts: its day, its four times (null for one it does not have), the seconds he slept (when he did), the
 * seconds he had been awake when he lay down (when it can say), with `nap: 1` when a nap's waking began the count, and
 * its gaps as JSON text, each [from, to] in ms (when it has any: a fact is a string or a number, never a list).
 */
const factsOf = (night: NightTimes): Record<string, string | number | null> => ({
  night: night.day,
  ...Object.fromEntries(SLEEP_TIMES.map((time) => [time, night[time]])),
  ...(night.sleptSeconds > 0 ? { slept: night.sleptSeconds } : {}),
  ...(night.awake === null ? {} : { awake: night.awake.seconds, ...(night.awake.nap ? { nap: 1 } : {}) }),
  ...(night.gaps.length > 0 ? { gaps: JSON.stringify(night.gaps.map((gap) => [gap.from, gap.to])) } : {}),
});

/** The night as its calendar row, from its first event to when he woke (nightSpan); none for a night with no time at all. */
export function nightRows(night: NightTimes): CalendarRow[] {
  const span = nightSpan(night);
  if (span === null) return [];
  return [{
    module: SLEEP, origin: night.origin, nativeId: night.nativeId, shape: "moment", kind: SLEEP_NIGHT_KIND, subkind: null, at: span.from, atEnd: span.to > span.from ? span.to : null,
    day: dayKey(span.from), self: true, direction: null, size: null, hasContent: false, people: [], facts: factsOf(night), summary: null,
  } satisfies CalendarRow];
}

/** A night as `awakeBefore` reads it. */
const restOf = ({ night }: Sleep): Rest => ({ id: night.id, bed: night.bedAt, woke: night.wokeAt, sleptSeconds: night.sleep });

/** A night as its row reads it, its hours awake before counted over `all`. */
const timesOf = (sleep: Sleep, all: readonly Rest[]): NightTimes => {
  const { nativeId, night, gaps } = sleep;
  return { origin: night.origin, nativeId, day: night.day, bed: night.bedAt, asleep: night.asleepAt, woke: night.wokeAt, up: night.upAt, sleptSeconds: night.sleep, awake: awakeBefore(restOf(sleep), all), gaps };
};

/** Every row the module pushes: each night's and nap's, oldest first. */
export function sleepRows(db: DatabaseSync): CalendarRow[] {
  const all = sleeps(db).toReversed();
  const rests = all.map(restOf);
  return all.flatMap((sleep) => nightRows(timesOf(sleep, rests)));
}

/** A figure with its unit, rounded to `digits` decimals, when the tracker gave it. */
const figure = (label: string, value: number | null, unit: string, digits = 0): DetailField[] =>
  value === null ? [] : [{ label, kind: "text", value: `${Number(value.toFixed(digits))} ${unit}` }];

/**
 * A night's drawer, beside its row's four times, how long he slept and how long he had been awake before (the Sleep
 * table's columns, table.ts): how long he was in bed, each stage of sleep, the time awake in bed and, when he got up in
 * it, out of bed (a night he went back to bed in counts the time between here), the tracker's score when it gave one,
 * and the night's lowest heart rate, HRV and breathing, as the Sleep page's nights say them, Eight Sleep's own figures named as its own (the captain: "clicking on
 * that sleep can bring us the sleep data from that sleep").
 */
function nightDetail(night: SleepNight): OwnerDetail {
  const inBed: DetailField[] = night.bedAt !== null && night.upAt !== null ? [{ label: "Time in bed", kind: "duration", value: Math.round((night.upAt - night.bedAt) / 1000) }] : [];
  return {
    more: [
      ...inBed,
      { label: "Deep", kind: "duration", value: night.deep },
      { label: "REM", kind: "duration", value: night.rem },
      { label: "Light", kind: "duration", value: night.light },
      { label: "Awake in bed", kind: "duration", value: night.awake },
      ...(night.out > 0 ? [{ label: "Out of bed in the night", kind: "duration" as const, value: night.out }] : []),
      ...(night.score === null ? [] : [{ label: "Sleep score", kind: "count" as const, value: night.score }]),
      ...figure("Lowest heart rate", night.heartRate?.lowest ?? null, "bpm"),
      ...figure("HRV", night.rmssd, "ms"),
      ...(night.heartRate === null ? figure("Heart rate, Eight Sleep's figure", night.nightlyHeartRate, "bpm") : []),
      ...(night.rmssd === null ? figure("HRV, Eight Sleep's figure", night.nightlyHrv, "ms") : []),
      ...figure("Breathing", night.breathingRate, "a minute", 1),
    ],
    views: [],
  };
}

/** The module's answers for its rows, over its database. */
export function sleepEvents(db: DatabaseSync): ModuleEvents {
  return {
    labelPeople: () => ({}),
    detail: (kind, origin, nativeId) => {
      if (kind !== SLEEP_NIGHT_KIND) return null;
      const found = sleeps(db).find((sleep) => sleep.night.origin === origin && sleep.nativeId === nativeId);
      return found ? nightDetail(found.night) : null;
    },
    rows: () => sleepRows(db),
  };
}
