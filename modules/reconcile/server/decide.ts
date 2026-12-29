// What the day reconcile does with a day's meal photos, once its models have looked (look.ts, run.ts): which join a meal he
// described, which join a meal by their time alone, and which make a meal of their own. Plain rules over the models'
// answers and the calendar's facts; the rules are the captain's:
//
// - a photo the models took for a meal, taken while a meal he described may have been eaten (words.ts's
//   mealWindow), whose picture the models scored at MATCH_SCORE or more against that meal's food, joins it: all four
//   photos of one dinner, each scored on its own, join the one dinner. Matching a meal he described wins over the rest;
// - a meal photo that matched nothing he described, taken within SITTING_MS of a photo already in a meal of the day (this
//   run's or an earlier one's), is of the same sitting (a second dish, a dessert) and joins that meal (`sittings`);
// - the rest are meals from his photos alone (by his word of 1 December 2026: "We don't even need Albert to log dinners
//   because we can just use our photo parsing process to do it"): photos close in time are one meal (`groups`: each
//   within SITTING_MS of the one before), which is the meal its first photo's time of day says (words.ts's mealAtHour).
//   It fills a meal of the day already on his calendar where one fits (`mealFor`: he logged it with no words of food
//   and no note, as "Dinner" or "Dinner with Ada" (words.ts's foodInLabel: food is what follows a separator right after
//   the meal's name, or the first ":" or dash anywhere after it, and is no mere time, or a whole label that names no meal), or the reconcile made it), else the reconcile makes it.

import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { Described } from "./described.ts";
import type { LinkHow } from "./store.ts";
import { mealAtHour, mealWindow, type Meal } from "./words.ts";

/** The score (0 to 10) a photo needs against a meal's food to join it: the proof of concept's, 14 of 14 on the test set. */
export const MATCH_SCORE = 6;

/** How near in time two meal photos are taken to be of one sitting. */
export const SITTING_MS = 40 * 60_000;

/** A photo of the day the models took for a meal. */
export interface MealPhoto {
  readonly uuid: string;
  readonly taken: number;
}

/** What the model scored a photo against each meal it was asked about, by the meal's place in the day's described meals. */
export type Scores = ReadonlyMap<string, ReadonlyMap<number, number>>;

/** A photo joining a meal he described (by its place in the day's described meals). */
export interface Join {
  readonly uuid: string;
  readonly meal: number;
}

/** The described meals (their places) `photo` may be of, by when it was taken: those whose window holds it. */
export function candidates(day: string, photo: Pick<MealPhoto, "taken">, described: ReadonlyArray<Pick<Described, "meal" | "time">>): number[] {
  return described.flatMap((meal, at) => {
    const { from, to } = mealWindow(day, meal.meal, meal.time);
    return photo.taken >= from && photo.taken < to ? [at] : [];
  });
}

/** Where a meal's window is centred: the time he gave, else its usual hours' middle. */
export function centre(day: string, meal: Meal, time: string | null): number {
  const { from, to } = mealWindow(day, meal, time);
  return (from + to) / 2;
}

/**
 * Which of the day's meal photos join a meal he described, and which matched none; a described meal that is null (its
 * entry gone since) is joined by none. Each photo joins the meal it scored
 * best against at MATCH_SCORE or more (on a tie, the meal whose time is nearest); a photo scored against no meal, or
 * below MATCH_SCORE against each, is unmatched.
 */
export function decide(day: string, photos: readonly MealPhoto[], described: readonly (Described | null)[], scores: Scores): { joins: Join[]; unmatched: MealPhoto[] } {
  const joins: Join[] = [];
  const unmatched: MealPhoto[] = [];
  for (const photo of photos) {
    let best: { meal: number; score: number; off: number } | null = null;
    for (const [meal, score] of scores.get(photo.uuid) ?? []) {
      const of = described[meal];
      if (score < MATCH_SCORE || !of) continue;
      const off = Math.abs(photo.taken - centre(day, of.meal, of.time));
      if (!best || score > best.score || (score === best.score && off < best.off)) best = { meal, score, off };
    }
    if (best) joins.push({ uuid: photo.uuid, meal: best.meal });
    else unmatched.push(photo);
  }
  return { joins, unmatched };
}

/** A photo in a meal of the day already: when it was taken, the meal's event, and how it joined. */
export interface Anchor {
  readonly taken: number;
  readonly entry: EntryKey;
  readonly how: LinkHow;
}

/** A photo joining a meal's event by its time (beside photos in it, or as a meal of its photos alone). */
export interface Sat {
  readonly uuid: string;
  readonly taken: number;
  readonly entry: EntryKey;
  readonly how: Extract<LinkHow, "matched" | "alone">;
}

/**
 * The unmatched photos of the same sitting as a photo in a meal (`anchors`): each within SITTING_MS of one joins the
 * meal of the nearest, and is a photo of that meal in turn, so a long dinner's last photo joins it too. One beside a
 * photo the model matched is `matched` as that one is; any other, `alone`. The rest are left.
 */
export function sittings(unmatched: readonly MealPhoto[], anchors: readonly Anchor[]): { sat: Sat[]; rest: MealPhoto[] } {
  const known = [...anchors];
  const sat: Sat[] = [];
  let rest = [...unmatched];
  for (let changed = true; changed; ) {
    changed = false;
    const left: MealPhoto[] = [];
    for (const photo of rest) {
      let near: { anchor: Anchor; off: number } | null = null;
      for (const anchor of known) {
        const off = Math.abs(anchor.taken - photo.taken);
        if (off <= SITTING_MS && (!near || off < near.off)) near = { anchor, off };
      }
      if (!near) {
        left.push(photo);
        continue;
      }
      const how = near.anchor.how === "matched" ? "matched" : "alone";
      sat.push({ uuid: photo.uuid, taken: photo.taken, entry: near.anchor.entry, how });
      known.push({ taken: photo.taken, entry: near.anchor.entry, how });
      changed = true;
    }
    rest = left;
  }
  return { sat, rest };
}

/** The meal photos left as meals of their own: in the order taken, a new meal after a gap of more than SITTING_MS. */
export function groups(photos: readonly MealPhoto[]): MealPhoto[][] {
  const meals: MealPhoto[][] = [];
  for (const photo of [...photos].sort((a, b) => a.taken - b.taken || a.uuid.localeCompare(b.uuid))) {
    const last = meals.at(-1);
    if (last && photo.taken - last.at(-1)!.taken <= SITTING_MS) last.push(photo);
    else meals.push([photo]);
  }
  return meals;
}

/** A meal of the day already on his calendar: its event, which meal it is, and the time it has (HH:MM), or none. */
export interface DayMeal {
  readonly entry: EntryKey;
  readonly meal: Meal;
  readonly time: string | null;
}

/**
 * The meal of the day a meal of photos alone (`group`, in the order taken) fills, or null for none: one of the meal its
 * first photo's time of day says whose window holds that photo (words.ts's mealWindow: the time it has, an hour and a
 * half either side, else that meal's usual hours), a brunch with no time whose hours (09:00 to 14:00) hold it, since no
 * time of day says brunch, or one of any meal whose own time is within an hour and a half of it (a dinner he logged at
 * 22:00, a photo at 22:40); the nearest in time when several fit.
 */
export function mealFor(day: string, group: readonly MealPhoto[], meals: readonly DayMeal[]): DayMeal | null {
  const first = group[0]!.taken;
  const meal = mealAtHour(first);
  let best: { one: DayMeal; off: number } | null = null;
  for (const one of meals) {
    const { from, to } = mealWindow(day, one.meal, one.time);
    const holds = first >= from && first < to;
    // A meal of another name but brunch fits only by the time it has (its window then its time's hour and a half either side).
    if (!holds || (one.meal !== meal && one.meal !== "brunch" && one.time === null)) continue;
    const off = Math.abs(first - centre(day, one.meal, one.time));
    if (!best || off < best.off) best = { one, off };
  }
  return best?.one ?? null;
}
