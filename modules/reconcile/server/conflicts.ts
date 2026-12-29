// The conflicts of a day, by the captain's word of 2 December 2026 ("Need to settle first", answering the dinners where
// his photos and his journal disagreed): a meal of his photos alone at a meal he described (his journal's, or one he
// logged with words of food) that its photos did not match. Most are one meal seen twice, a dish the model scored below
// the bar against his words; some are two. Nobody but he can tell, at a glance, so the reconcile asks him (the Events
// page's Reconcile, or the morning briefing through reconcile_settle) and logs neither until he answers: `one`, the photos are of the meal he described; `two`, they are a meal of
// their own. A meal of photos alone made before his journal told of the meal (a journal filed after an earlier run)
// is asked about the same way, as it stands.
//
// And how sure the reconcile is of each meal it joined photos to (wire.ts's Confidence): `agree`, photos matched his words
// (or he said they were the meal he described); `conflict`, photos alone at a meal he described, his answer awaited;
// `photos-only`, photos alone at no meal he described.
//
// Plain rules over times and the models' answers; nothing here sees a picture.

import { centre } from "./decide.ts";
import type { Described } from "./described.ts";
import type { Confidence } from "../wire.ts";
import type { LinkHow, ToldMeal } from "./store.ts";
import { mealAtHour, mealWindow } from "./words.ts";

/**
 * Whether a meal of photos alone whose first photo was taken at `first` may be `told`, a meal he described: taken while
 * it may have been eaten (words.ts's mealWindow), and the same meal by its time of day (words.ts's mealAtHour), a brunch
 * either a breakfast or a lunch, or any meal at all when he said its time.
 */
export function mayBe(day: string, first: number, told: Pick<Described, "meal" | "time">): boolean {
  const { from, to } = mealWindow(day, told.meal, told.time);
  if (first < from || first >= to) return false;
  const meal = mealAtHour(first);
  return told.time !== null || told.meal === meal || (told.meal === "brunch" && (meal === "breakfast" || meal === "lunch"));
}

/**
 * The meal he described that each meal of photos alone (by its first photo's time, `firsts`) is at, by its place in
 * `told`, or null for none: one to one, the nearest in time first, among those `open` says no photo joined.
 */
export function atMeals(day: string, firsts: readonly number[], told: readonly (Described | null)[], open: (at: number) => boolean): Array<number | null> {
  const pairs: Array<{ alone: number; at: number; off: number }> = [];
  firsts.forEach((first, alone) =>
    told.forEach((one, at) => {
      if (one && open(at) && mayBe(day, first, one)) pairs.push({ alone, at, off: Math.abs(first - centre(day, one.meal, one.time)) });
    }),
  );
  pairs.sort((a, b) => a.off - b.off || a.alone - b.alone || a.at - b.at);
  const found: Array<number | null> = firsts.map(() => null);
  const used = new Set<number>();
  for (const { alone, at } of pairs) {
    if (found[alone] !== null || used.has(at)) continue;
    found[alone] = at;
    used.add(at);
  }
  return found;
}

/** A meal he described as a conflict keeps it. */
export const toldOf = ({ meal, dish, food, words, time, entry }: Described): ToldMeal => ({ meal, dish, food, words, time, entry });

/** How sure the reconcile is of a meal by how its photos joined it, and whether a conflict awaits his answer on it. */
export function confidenceOf(hows: readonly LinkHow[], conflicted: boolean): Confidence {
  if (hows.includes("matched")) return "agree";
  return conflicted ? "conflict" : "photos-only";
}
