// Bryan Johnson's five pillars of exercise, week by week, all of it pure: the Fitness page's Bryan Johnson tab draws
// them (Pillars.tsx), and the exercise_pillars tool answers with them (../server/agents.ts). Once the Don't Die page's,
// the rules are the exploration's (firstmate's la-fitness-pillars-explore, its build-data.mjs), on what the server
// already sends:
//
//   Strength Training       gym sessions logged in Rituals (format.ts's isGym), against liftWeeklySessions
//   Low Intensity Cardio    minutes in zone 2 (each activity's zone2), against zone2WeeklyMinutes
//   High Intensity Cardio   minutes in heart-rate zones 4 and 5 by the trusted strap (format.ts's hiitMinutesOf),
//                           against hiitWeeklyMinutes
//   Mobility & Flexibility  the days the Rituals habit exercise.json's mobilityHabit names was done, of the ritual days it was asked and the day is
//                           over, against every day; a day over with no answer counts as not done (the Daily tab's rule:
//                           the rituals module passes it on as not done)
//   Balance                 the days with a single-legged exercise in a workout's Rituals log (SINGLE_LEGGED: "single
//                           legged exercises count as balance"), against every day; planks never count ("Also don't
//                           count plank as balance.")
//
// A week is Monday to Sunday, local. Mobility in a week with no ritual day to count has nothing to draw that week, not
// a zero.

import { addDays } from "life-archive/sdk/wire.ts";
import type { ActivitySummary, PillarHabitDay, PillarTargets, WeeklyTarget } from "../wire.ts";
import { logLines, weekOf, weeksTo } from "./format.ts";

export type PillarKey = "lift" | "z2" | "hiit" | "mob" | "bal";

export interface Pillar {
  key: PillarKey;
  name: string;
  /** What its value counts. */
  unit: "sessions" | "min" | "days";
  /** What measures it, in a line. */
  how: string;
}

/** The five pillars, in the captain's order (mobility above balance). */
export const PILLARS: readonly Pillar[] = [
  { key: "lift", name: "Strength Training", unit: "sessions", how: "Gym sessions logged in Rituals (push, pull, legs)" },
  { key: "z2", name: "Low Intensity Cardio", unit: "min", how: "Minutes in zone 2 by the chest strap, else a Rituals log's minutes times its zone 2 share" },
  { key: "hiit", name: "High Intensity Cardio", unit: "min", how: "Minutes in heart-rate zones 4 and 5 by the chest strap" },
  { key: "mob", name: "Mobility & Flexibility", unit: "days", how: "Days the Rituals habit named as mobilityHabit in exercise.json was done; a ritual day left unanswered counts as not done" },
  { key: "bal", name: "Balance", unit: "days", how: "Days with a single-legged exercise logged in Rituals (lunges, step-ups, split squats, single-leg work); planks never count" },
];

/**
 * What makes an exercise single-legged, so balance, by its name in a Rituals log: single-leg and one-leg work of any
 * kind (single-leg deadlift, single-leg calf raise), Bulgarian and other split squats, pistol, skater and shrimp squats,
 * step-ups and lunges. A plank never counts, whatever its name says.
 */
export const SINGLE_LEGGED: readonly RegExp[] = [
  /\b(single|one)[- ]?leg(ged)?\b/i,
  /\bsl\s*(rdl|deadlift)s?\b/i,
  /\bbulgarians?\b/i,
  /\bsplit[- ]?squats?\b/i,
  /\b(pistol|skater|shrimp)s?\b/i,
  /\bstep[- ]?ups?\b/i,
  /\blunges?\b/i,
];

/** It is a single-legged exercise, by its name: one of SINGLE_LEGGED, and never a plank. */
export const isSingleLegged = (name: string): boolean => !/\bplanks?\b/i.test(name) && SINGLE_LEGGED.some((re) => re.test(name));

/**
 * The exercises a Rituals log names: each line that names one with its sets ("Lunges: 3 x 10"), and each heading over
 * sets on lines of their own ("Step-ups:"); words that name none are not read as one.
 */
export function loggedExercises(details: string): string[] {
  return logLines(details).flatMap((line) => {
    if (line.kind === "exercise") return [line.name];
    const heading = line.label === null ? /^([^:;]{1,60}):$/.exec(line.text) : null;
    return heading ? [heading[1].trim()] : [];
  });
}

/** A week's totals: what each pillar's value is made of. */
export interface Totals {
  lift: number;
  z2: number;
  hiit: number;
  /** Days stretched, of `mobOf` ritual days counted; null when there were none. */
  mob: number | null;
  mobOf: number;
  /** Days with a single-legged exercise. */
  bal: number;
}

/** A Monday-to-Sunday week. */
export interface PillarWeek {
  /** Its Monday and its Sunday, YYYY-MM-DD. */
  from: string;
  to: string;
  /** Its ISO week number. */
  week: number;
  /** It holds today: still in progress. */
  current: boolean;
  totals: Totals;
}

/** Each pillar's weekly target, or why it has none: balance and mobility are every day, the rest exercise.json's. */
export type Targets = Readonly<Record<PillarKey, WeeklyTarget>>;

export const targetsOf = (set: PillarTargets): Targets => ({ lift: set.lift, z2: set.zone2, hiit: set.hiit, mob: { amount: 7 }, bal: { amount: 7 } });

const DAY = 86_400_000;
const asMs = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

/** The ISO week number of `day`: the week holding its year's first Thursday is week 1. */
export function isoWeek(day: string): number {
  const ms = asMs(day);
  const thursday = ms + (3 - ((new Date(ms).getUTCDay() + 6) % 7)) * DAY;
  const yearStart = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return Math.floor((thursday - yearStart) / (7 * DAY)) + 1;
}

/**
 * The day counts for mobility: done, or not done, which a day over with no answer is too (not asked that day, or today
 * not yet over, is neither).
 */
const counted = (status: string | undefined) => status === "done" || status === "not_done";

/**
 * Every week from the first with anything to count to today's, oldest first: its gym sessions, minutes in zone 2 and
 * in zones 4 and 5, the days it stretched of the ritual days counted, and the days with a single-legged exercise.
 * Habits null: the rituals module is off.
 */
export function pillarWeeks(activities: readonly ActivitySummary[], habits: readonly PillarHabitDay[] | null, today: string): PillarWeek[] {
  const days = (habits ?? []).filter((d) => d.day <= today && counted(d.habits.mobility));
  const balanceDays = new Set(activities.filter((a) => a.logged && loggedExercises(a.logged.details).some(isSingleLegged)).map((a) => a.start.slice(0, 10)));
  const first = [...activities.map((a) => a.start.slice(0, 10)), ...days.map((d) => d.day)].filter((day) => day <= today).sort()[0] ?? today;
  const count = Math.round((asMs(weekOf(today)) - asMs(weekOf(first))) / (7 * DAY)) + 1;
  return weeksTo(activities, today, count).map((w) => {
    const to = addDays(w.from, 6);
    const mobDays = days.filter((d) => d.day >= w.from && d.day <= to);
    return {
      from: w.from,
      to,
      week: isoWeek(w.from),
      current: w.from === weekOf(today),
      totals: {
        lift: w.gym.length,
        z2: w.zone2Minutes,
        hiit: w.hiitMinutes,
        mob: mobDays.length ? mobDays.filter((d) => d.habits.mobility === "done").length : null,
        mobOf: mobDays.length,
        bal: [...balanceDays].filter((day) => day >= w.from && day <= to).length,
      },
    };
  });
}

/** A pillar's value in a week: mobility's is null with no ritual day to count. */
export function valueOf(w: PillarWeek, key: PillarKey): number | null {
  return w.totals[key];
}

/** A pillar's weekly target, or null with none set. */
export const targetOf = (targets: Targets, key: PillarKey): number | null => targets[key].amount;

/** How many days mobility's value is of: the ritual days counted that week (null for the other pillars). */
export const countedOf = (w: PillarWeek, key: PillarKey): number | null => (key === "mob" ? w.totals.mobOf : null);

/** A unit, singular for one: "session", "sessions", "min", "day". */
export const unitText = (unit: Pillar["unit"], n: number): string => (unit === "min" || n !== 1 ? unit : unit.slice(0, -1));

/** Why a pillar has no value in a week (only mobility can have none): no ritual day to count. */
export const NO_VALUE_TEXT = "no ritual days";

/**
 * What a week's tooltip adds after mobility's reading when it counted fewer than seven days: how many, and that a day
 * nobody answered is among them as not done (" (5 ritual days counted, no answer as not done)"); "" otherwise.
 */
export function countedText(w: PillarWeek, key: PillarKey): string {
  const of = countedOf(w, key);
  return of !== null && w.totals.mob !== null && of < 7 ? ` (${of} ritual ${unitText("days", of)} counted, no answer as not done)` : "";
}

/**
 * What an empty chart says, when no week has anything for it: mobility with no ritual day (or why it has none to count,
 * `mobilityWhy`, the pillars' answer's), balance with no single-legged day; null otherwise.
 */
export function emptyText(key: PillarKey, values: readonly (number | null)[], mobilityWhy: string | null = null): string | null {
  if (key === "mob" && values.every((v) => v === null)) return mobilityWhy !== null ? `${mobilityWhy[0]!.toUpperCase()}${mobilityWhy.slice(1)}.` : "No ritual days yet.";
  if (key === "bal" && values.every((v) => !v)) return "No single-legged exercise logged yet.";
  return null;
}

/** A pillar's reading in a week: "2 / 3 sessions", "163 / 300 min", "5 / 7 days"; why when it has no value. */
export function readingText(w: PillarWeek, key: PillarKey, targets: Targets): { value: number | null; of: string } {
  const value = valueOf(w, key);
  const target = targetOf(targets, key);
  const unit = PILLARS.find((pl) => pl.key === key)!.unit;
  if (value === null) return { value: null, of: NO_VALUE_TEXT };
  if (target === null) return { value: Math.round(value), of: "· no target set" };
  return { value: Math.round(value), of: `/ ${target} ${unitText(unit, target)}` };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** A week's name, with its year so a long history reads: "Week 45 · 2–8 Nov 2026", "Week 1 · 29 Dec – 4 Jan 2026". */
export function weekName(w: Pick<PillarWeek, "from" | "to" | "week">): string {
  const span = w.from.slice(5, 7) === w.to.slice(5, 7) ? `${Number(w.from.slice(8, 10))}–${md(w.to)}` : `${md(w.from)} – ${md(w.to)}`;
  return `Week ${w.week} · ${span} ${w.to.slice(0, 4)}`;
}
