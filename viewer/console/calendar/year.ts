// The Calendar's year (YearGrid.tsx draws it): twelve small months at a glance, each day shaded by how much happened
// on it, as GitHub's graph of contributions shades a day ("The calendar view also needs a yearly view"). Pure, so
// year.test.ts holds it: the year's days and months, stepping a year, what each kind is asked for, and the measure
// a day is shaded by.
//
// The measure: every kind on gives a day up to one point, its count against its own busy day of the year (the 90th
// percentile of the year's days that have any of it), so the kinds' scales do not drown one another: 400 messages on
// a year whose busy day has 300 is a point, as one hangout on a year whose busy day has one. A day's points add up,
// and its shade is a quarter of the year's fullest day a step (shadeOf, as the month tints its messages).

import { addDays } from "../../../src/time.ts";
import { NO_FILTERS, type Filters } from "../../wire.ts";
import { countText } from "../../format.ts";
import { countLabel, countValue, shadeOf, type Tally } from "./calendar.ts";
import type { CalendarKind } from "./kind.ts";

/** The first day of the year `day` is in. */
export const yearStart = (day: string): string => `${day.slice(0, 4)}-01-01`;

/** The days of the year `day` is in, 1 January to 31 December. */
export function yearDays(day: string): string[] {
  const days: string[] = [];
  const next = `${Number(day.slice(0, 4)) + 1}-01-01`;
  for (let d = yearStart(day); d < next; d = addDays(d, 1)) days.push(d);
  return days;
}

/** The first day of each of the year's twelve months. */
export function yearMonths(day: string): string[] {
  return Array.from({ length: 12 }, (_, i) => `${day.slice(0, 4)}-${String(i + 1).padStart(2, "0")}-01`);
}

/** The day picked on the year `years` from `day`'s: today when that year is today's, else its 1 January. */
export function stepYear(day: string, years: number, today: string): string {
  const year = String(Number(day.slice(0, 4)) + years).padStart(4, "0");
  return today.slice(0, 4) === year ? today : `${year}-01-01`;
}

/**
 * How each of `kinds` a chart counts is counted by the day over [from, to): a kind with no total and a measure for the
 * year (its cards' `year`), its tab's chart by day by that measure, filtered as its chip's menu's ticks (`ticked`, by
 * kind) choose (the calls the Calls chip's menu shows). A kind with a total is no chart: the year counts it from the
 * calendar's day rows.
 */
export function yearAsks(kinds: readonly CalendarKind[], from: number, to: number, ticked: (kind: string) => ReadonlySet<string>): Array<{ kind: string; tab: string; measure: string; filters: Filters }> {
  return kinds.flatMap((kind) => {
    if (kind.total || !kind.cards?.year) return [];
    return [{ kind: kind.kind, tab: kind.kind, measure: kind.cards.year.measure, filters: { ...NO_FILTERS, from, to, choices: kind.cards.choices?.(ticked(kind.kind)) ?? {} } }];
  });
}

/** A year's counts as read: each kind asked for, by its key, then by day (YYYY-MM-DD); a kind not asked for is left out. */
export type YearCounts = Partial<Record<string, Readonly<Record<string, number>>>>;

/** The 90th percentile of the values above nought (the nearest rank), at least 1: a kind's busy day of the year. */
export function busyLevel(values: Iterable<number>): number {
  const some = [...values].filter((n) => n > 0).sort((a, b) => a - b);
  if (some.length === 0) return 1;
  return Math.max(1, some[Math.ceil(0.9 * some.length) - 1]);
}

/** A day of the year: its count of each kind counted, its points, and its shade (0 for nothing, 1 to 4). */
export interface YearDay {
  day: string;
  counts: Partial<Record<string, number>>;
  points: number;
  shade: number;
}

/** A kind's year: how many in all, on how many days, and its busy day's count (what a full point is). */
export interface KindYear {
  kind: string;
  total: number;
  days: number;
  busy: number;
}

/** The year shaded: each of its days, and each kind counted, in the kinds' order. */
export interface YearPlan {
  days: YearDay[];
  kinds: KindYear[];
}

/** The kinds a year counts, by key: those on (`kinds`) and read, in the kinds' order. */
export const countedKinds = (counts: YearCounts, kinds: readonly CalendarKind[]): string[] => kinds.map((kind) => kind.kind).filter((kind) => counts[kind] !== undefined);

/** `days` counted, pointed and shaded, of the kinds on (`kinds`) that were read (see the measure above). */
export function planYear(counts: YearCounts, days: readonly string[], kinds: readonly CalendarKind[]): YearPlan {
  const counted = countedKinds(counts, kinds).map((kind): KindYear => {
    const values = days.map((day) => counts[kind]![day] ?? 0);
    return { kind, total: values.reduce((sum, n) => sum + n, 0), days: values.filter((n) => n > 0).length, busy: busyLevel(values) };
  });
  const planned = days.map((day): YearDay => {
    const of: Partial<Record<string, number>> = {};
    let points = 0;
    for (const { kind, busy } of counted) {
      const n = counts[kind]![day] ?? 0;
      of[kind] = n;
      points += Math.min(1, n / busy);
    }
    return { day, counts: of, points, shade: 0 };
  });
  const fullest = Math.max(0, ...planned.map((d) => d.points));
  for (const d of planned) d.shade = shadeOf(d.points, fullest);
  return { days: planned, kinds: counted };
}

/** A kind's count over one small month, as its tally says it. */
export interface MonthCount {
  kind: string;
  total: number;
}

/**
 * The month beginning `first` tallied as the year's chips are, over its own days only ("Each month in the calendar tab
 * should get its own tally"): each kind on and read, in the chips' order, and none with nothing that month. A month
 * still to come has no tally, nor one with nothing.
 */
export function monthTally(plan: YearPlan, first: string, today: string): MonthCount[] {
  if (first > today) return [];
  const month = first.slice(0, 7);
  const totals = new Map(plan.kinds.map((k) => [k.kind, 0]));
  for (const d of plan.days) {
    if (d.day.slice(0, 7) !== month) continue;
    for (const [kind, total] of totals) totals.set(kind, total + (d.counts[kind] ?? 0));
  }
  return [...totals].filter(([, total]) => total > 0).map(([kind, total]) => ({ kind, total }));
}

/** The year's totals as the kind chips carry them: each kind on and read (of `kinds`), how many and on how many days, in its chip. */
export function yearTally(plan: YearPlan, kinds: readonly CalendarKind[]): Tally {
  const tally: Tally = {};
  for (const k of plan.kinds) {
    const kind = kinds.find((one) => one.kind === k.kind);
    if (kind) tally[k.kind] = { label: countLabel(kind), value: countValue(kind, k.total), note: `on ${countText(k.days)} ${k.days === 1 ? "day" : "days"}` };
  }
  return tally;
}
