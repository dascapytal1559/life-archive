// The meals of a day as words and as times: which meal a label names ("Dinner", "Late supper"), when each meal is
// usually eaten, and the window of a day in which photos may be of a meal he described. Plain rules, no model.
//
// A day here is the rituals day (from one 06:00 close to the next, or where that morning's sleep closed it: the Events calendar's day, sdk's calendarDayStart),
// so a late snack at 00:40 is still the evening before's.

import { addDays, calendarDayStart, timeOfDay, wallClock } from "life-archive/sdk/server.ts";

/** The meals the reconcile knows, as the logbook's labels and his journal name them. */
export const MEALS = ["breakfast", "brunch", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];

/**
 * The meals the reconcile may log itself, as entries of its own, from his journal's words or his photos alone: lunch
 * and dinner, and no other (the captain, 10 December 2026, of a "Snack: salad?" it logged from one photo: "I didn't
 * authorize this type of parsing. I think at the moment we should only have walks and events and lunch or dinner.
 * There's no snack parsing that's whitelisted at the moment."). A list of what is allowed, not of what is not: a meal
 * the reconcile comes to know of later is logged by none until it is named here. A meal he logged is his, whatever it
 * is: photos join it, and it is timed by them and titled by his words, as ever.
 */
export const MAY_LOG: readonly Meal[] = ["lunch", "dinner"];

/** Whether the reconcile may log a meal of `meal` itself (MAY_LOG). */
export const mayLog = (meal: Meal | null): meal is Meal => meal !== null && MAY_LOG.includes(meal);

/** A meal's name as a label starts with it: "Dinner". */
export const mealLabel = (meal: Meal): string => `${meal.charAt(0).toUpperCase()}${meal.slice(1)}`;

/** The longest a dish's name may be in a title. */
export const DISH_MOST = 60;

/**
 * Words that name no dish: a meal's name alone ("dinner", "a meal", "food"), a word that points at what is not said
 * ("these", "it"), and a model's way of saying it does not know ("not specified", "unknown"). A dish of these is none:
 * "Dinner: dinner" says nothing ("Dinner" does).
 */
const NO_DISH = /^(?:(?:a|an|the|some|my|our|his|her|their)\s+)?(?:(?:breakfast|brunch|lunch|luncheon|dinner|supper|snacks?|meals?|food|dish(?:es)?)|these|those|this|that|it|them|not (?:specified|mentioned|stated|given|named|said)|unspecified|unknown|none|nothing|n\/?a)$/i;

/**
 * A model's name for a dish as a title carries it: one line, its spaces single, no quote marks or full stop about it,
 * cut at a word to DISH_MOST characters (at DISH_MOST itself where no space comes before it); "" for none, and for words
 * that name no dish (NO_DISH).
 */
export function dishWords(said: unknown): string {
  if (typeof said !== "string") return "";
  const words = said.replace(/\s+/g, " ").replace(/^[\s"'“”‘’.:;,\-–—]+|[\s"'“”‘’.:;,\-–—?!]+$/g, "");
  if (NO_DISH.test(words)) return "";
  if (words.length <= DISH_MOST) return words;
  const cut = words.slice(0, DISH_MOST + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, DISH_MOST)).replace(/[\s,;:\-–—]+$/, "");
}

/**
 * The title of a meal the reconcile makes, by the captain's word of 2 December 2026 ("If confidence high: journal. Otherwise
 * add a "?" Suffix"): the meal's name, then its dish where there is one ("Dinner: tuna salad"), the dish asked with a
 * "?" when it is not sure ("Dinner: tuna salad?", a dish the model saw in photos his words did not match).
 */
export const mealTitle = (meal: Meal, dish: string, sure: boolean): string => (dish === "" ? mealLabel(meal) : `${mealLabel(meal)}: ${dish}${sure ? "" : "?"}`);

/** The words that name each meal in a label, anywhere in it: supper is dinner, luncheon lunch. */
const NAMED: ReadonlyArray<readonly [Meal, RegExp]> = [
  ["breakfast", /\bbreakfast\b/i],
  ["brunch", /\bbrunch\b/i],
  ["lunch", /\blunch(?:eon)?\b/i],
  ["dinner", /\b(?:dinner|supper)\b/i],
  ["snack", /\bsnacks?\b/i],
];

/** The meal `label` names first, and where its name ends; null for a label that names none. */
function firstNamed(label: string): { meal: Meal; end: number } | null {
  const named = NAMED.flatMap(([meal, words]) => {
    const found = words.exec(label);
    return found ? [{ meal, at: found.index, end: found.index + found[0].length }] : [];
  });
  return named.sort((a, b) => a.at - b.at)[0] ?? null;
}

/** The meal a label names, the first where it names more ("Dinner", "Late supper", "Dinner: leftover lunch curry"), or null for one that names none ("Coffee", "Dentist"). */
export const mealOfLabel = (label: string): Meal | null => firstNamed(label)?.meal ?? null;

/** What follows a separator right after a meal's name. */
const AFTER_SEPARATOR = /^\s*(?:[:;,.–—]|-\s)(.*)$/s;

/** What follows the first ":" or dash further on in a label; not one between two digits, which is a time's or a span of times' ("at 7:30", "7 - 8 pm"). */
const AFTER_LATER_SEPARATOR = /(?:(?<!\d):|:(?!\d)|(?<!\d\s*)(?:\s-\s|[–—])|(?:\s-\s|[–—])(?!\s*\d))(.*)$/s;

/** A time of day and nothing else ("19:30", "7.30am", "2 pm"). */
const TIME_ALONE = /^(?:[01]?\d|2[0-3])(?:[:.][0-5]\d(?:\s*[ap]m)?|\s*[ap]m)$/i;

/**
 * A label's words of food: what follows a separator right after the meal's name ("Dinner: miso salmon" and "Lunch -
 * noodle soup"), else the first ":" or dash anywhere after it ("Dinner with Ada: miso salmon", but nothing of "Dinner
 * with Ada" or "Late supper"), or the whole of a label that names no meal ("Pho"); a time of day alone ("Dinner: 19:30")
 * is none.
 */
export function foodInLabel(label: string): string {
  const named = firstNamed(label);
  const after = named === null ? "" : label.slice(named.end);
  const food = named === null ? label : ((AFTER_SEPARATOR.exec(after) ?? AFTER_LATER_SEPARATOR.exec(after))?.[1] ?? "");
  const words = food.replace(/^[\s:;,.\-–—]+|[\s:;,.\-–—]+$/g, "").replace(/\s+/g, " ");
  return TIME_ALONE.test(words) ? "" : words;
}

/**
 * When each meal is usually eaten, in minutes from the midnight that begins the rituals day's date (so past 24:00 is the
 * small hours after it), from and to. Generous at each end: a photo of the plate is often taken as it is cooked, and a
 * late dinner runs past ten. A snack may be any time of the day.
 */
export const MEAL_MINUTES: Readonly<Record<Meal, readonly [number, number]>> = {
  breakfast: [6 * 60, 11 * 60],
  brunch: [9 * 60, 14 * 60],
  lunch: [11 * 60, 15 * 60 + 30],
  dinner: [16 * 60 + 30, 23 * 60 + 30],
  snack: [6 * 60, 30 * 60],
};

/** How far either side of a time he stated a photo of that meal may be taken. */
export const STATED_SLACK_MINUTES = 90;

/** An instant `minutes` after the midnight that begins the date `day`, by the archive's clock. */
function atMinutes(day: string, minutes: number): number {
  const date = addDays(day, Math.floor(minutes / 1440));
  const rest = ((minutes % 1440) + 1440) % 1440;
  return wallClock(date, `${String(Math.floor(rest / 60)).padStart(2, "0")}:${String(rest % 60).padStart(2, "0")}`);
}

/** The rituals day `day` as instants: from its open to its close: 06:00 until that morning's sleep says otherwise. */
export function dayWindow(day: string): { from: number; to: number } {
  return { from: calendarDayStart(day), to: calendarDayStart(addDays(day, 1)) };
}

/**
 * When photos of `meal` on `day` may be taken: around `time` (HH:MM) when he stated one, else the meal's usual hours,
 * each kept inside the rituals day.
 */
export function mealWindow(day: string, meal: Meal, time: string | null): { from: number; to: number } {
  const whole = dayWindow(day);
  let from: number, to: number;
  if (time !== null) {
    const [hour, minute] = time.split(":").map(Number) as [number, number];
    // A stated time in the small hours (00:40) is the night after the day's date.
    const minutes = hour * 60 + minute + (hour < 6 ? 1440 : 0);
    from = atMinutes(day, minutes - STATED_SLACK_MINUTES);
    to = atMinutes(day, minutes + STATED_SLACK_MINUTES);
  } else {
    const [start, end] = MEAL_MINUTES[meal];
    from = atMinutes(day, start);
    to = atMinutes(day, end);
  }
  return { from: Math.max(from, whole.from), to: Math.min(to, whole.to) };
}

/**
 * The meal a photo taken at `ms` is by its time of day alone, on the archive's day (from one close to the next: 06:00, or where that morning's sleep closed it), by the archive's
 * clock: breakfast from 06:00 to 11:00, lunch from 11:00 to 15:00, dinner from 17:00 to 22:30, and a snack at any other
 * time (the afternoon's 15:00 to 17:00, and from 22:30 through the small hours to 06:00). Each from its first minute and
 * up to, not including, its last. What a meal made from photos alone is titled by (its first photo's time), and the
 * meal a logged meal whose label names none is, by its time.
 */
export function mealAtHour(ms: number): Meal {
  const [hour, minute] = timeOfDay(ms).split(":").map(Number) as [number, number];
  const h = hour + minute / 60;
  if (h >= 6 && h < 11) return "breakfast";
  if (h >= 11 && h < 15) return "lunch";
  if (h >= 17 && h < 22.5) return "dinner";
  return "snack";
}
