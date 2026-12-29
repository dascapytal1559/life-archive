// The meals he described for a day: those his journal tells of (read by the archive's AI, read.ts) and those he
// logged (a logbook entry of kind meal: "Dinner", "Lunch: noodle soup"), one meal where both tell of it. Each is what the
// day reconcile matches the day's meal photos against (decide.ts), and the event they join: the logged entry where there
// is one, else one made from his journal's words (run.ts).
//
// Plain rules over his words and the logbook's facts; nothing here sees a picture.

import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { LoggedEntry } from "../services.ts";
import { quoteIn } from "life-archive/sdk/server.ts";
import { foodInLabel, mealAtHour, mealOfLabel, STATED_SLACK_MINUTES, type Meal } from "./words.ts";

/** A meal his journal tells of, as the archive's AI read it: which meal, its dish and food in a few words, his own words for it, and the time he said. */
export interface JournalMeal {
  readonly meal: Meal;
  /** The dish's name in a few words, as his words name it ("tuna salad"), what a meal made from them is titled by; "" for none. */
  readonly dish: string;
  /** The food in a few words ("miso-glazed king salmon with a cold acidic salad"), what the models are given to match. */
  readonly food: string;
  /** His sentences that tell of it, word for word from the journal; null when the model's quote was not found in it. */
  readonly quote: string | null;
  /** The clock time he said for it (HH:MM), or null when he said none. */
  readonly time: string | null;
  /** The logged entry it is, as the AI said, or null for none said. */
  readonly logged?: EntryKey | null;
  /**
   * Whether the AI said it is none of the meals he had logged (its `logged` 0, with some listed: a second dinner, hours
   * after the one he logged): then it is joined to no logged meal by its name.
   */
  readonly notLogged?: boolean;
  /** When he said it: the written time of the journal its words are in, or null. */
  readonly saidAt?: number | null;
}

/** A meal he described for the day, and where it is kept. */
export interface Described {
  readonly meal: Meal;
  /** The dish's name his journal gives it, through the archive's AI ("tuna salad"); "" for a meal he logged, or none named. */
  readonly dish: string;
  /** The food in a few words, which the model scores each photo against. */
  readonly food: string;
  /** His own words for it: the journal's sentences, else the logged entry's note; the note of an event made for it. */
  readonly words: string;
  /** The time he gave it (HH:MM), or null. */
  readonly time: string | null;
  /** The logbook entry it is, or null when only his journal tells of it. */
  readonly entry: EntryKey | null;
  /** When his journal said it (its file's written time), or null for a meal he logged alone. */
  readonly saidAt: number | null;
  /** Whether the AI said it is none of the meals he had logged (JournalMeal's `notLogged`): no logged meal is joined to it by its name. */
  readonly notLogged: boolean;
}

/**
 * The meal a logged meal is: the one its label names ("Dinner", "Lunch: noodle soup"), else the one its time looks like
 * (mealAtHour), else null for one that names none and has no time ("Pho"), which nothing can place.
 */
export function mealOfEntry(entry: Pick<LoggedEntry, "what" | "at">): Meal | null {
  return mealOfLabel(entry.what) ?? (entry.at === null ? null : mealAtHour(entry.at));
}

/**
 * The time a logged meal says it was eaten at, as its photos are matched to it (words.ts's mealWindow): its own time,
 * but none for one whose time is only when he told it (the rule's message_received: an agent logged it as he told it,
 * with no time said), since he tells of a meal after eating it, an hour or more later; such a meal is matched over its
 * meal's usual hours, and then timed by its first photo (meals.ts).
 */
export const eatenAt = (entry: Pick<LoggedEntry, "time" | "timeBasis">): string | null => (entry.timeBasis === "message_received" ? null : entry.time);

/** What a logged meal says was eaten: its label's words of food (foodInLabel), and its note; "" when it says nothing. */
export const foodOf = (entry: Pick<LoggedEntry, "what" | "note">): string => [foodInLabel(entry.what), entry.note.trim()].filter((part) => part !== "").join(". ");

/** The logged entries of `day` that are meals (the logbook's kind meal), each with the meal it is (mealOfEntry). */
export function mealEntries(entries: readonly LoggedEntry[], day: string): Array<{ meal: Meal; entry: LoggedEntry }> {
  return entries.flatMap((entry) => {
    const meal = entry.kind === "meal" ? mealOfEntry(entry) : null;
    return meal !== null && entry.day === day ? [{ meal, entry }] : [];
  });
}

/**
 * The meals he described for `day`: each his journal tells of, joined with the logged entry the AI said it is, else
 * with one of the same meal where there is one (the first, in the day's order) unless the AI said it is none of them,
 * and each logged meal the journal does not tell of, when its label or note says what was eaten. A logged "Dinner" or "Dinner with Ada", with no words of food, describes nothing a photo could be matched to.
 */
export function describedMeals(day: string, journal: readonly JournalMeal[], entries: readonly LoggedEntry[]): Described[] {
  const logged = mealEntries(entries, day);
  const used = new Set<LoggedEntry>();
  const described: Described[] = [];
  const keyOf = (key: EntryKey) => `${key.module}\n${key.origin}\n${key.nativeId}`;
  for (const told of journal) {
    // The logged meal the AI said it is, when it is one of the day's not taken; else the first of the same meal, unless
    // the AI said it is none of them.
    const said = told.logged ? logged.find(({ entry }) => keyOf(entry.key) === keyOf(told.logged!) && !used.has(entry)) : undefined;
    const match = said ?? (told.notLogged ? undefined : logged.find(({ meal, entry }) => meal === told.meal && !used.has(entry)));
    if (match) used.add(match.entry);
    described.push({
      meal: told.meal,
      dish: told.dish,
      food: told.food,
      words: told.quote ?? match?.entry.note ?? "",
      time: (match ? eatenAt(match.entry) : null) ?? told.time,
      entry: match?.entry.key ?? null,
      saidAt: told.saidAt ?? null,
      notLogged: match === undefined && told.notLogged === true,
    });
  }
  for (const { meal, entry } of logged) {
    if (used.has(entry)) continue;
    const food = foodOf(entry);
    if (food === "") continue;
    described.push({ meal, dish: "", food, words: entry.note.trim(), time: eatenAt(entry), entry: entry.key, saidAt: null, notLogged: false });
  }
  return described;
}

/**
 * `described` as the logbook has it now (`entries`), each in its place: null for one whose logged entry is no meal of
 * the day any more (he deleted it, or moved it), and one only his journal told of joined with an entry of that meal
 * logged since, unless the AI said it is none of the meals he had logged.
 */
export function describedNow(day: string, described: readonly Described[], entries: readonly LoggedEntry[]): Array<Described | null> {
  const keyOf = (key: EntryKey) => `${key.module}\n${key.origin}\n${key.nativeId}`;
  const logged = mealEntries(entries, day);
  const byKey = new Map(logged.map(({ entry }) => [keyOf(entry.key), entry]));
  const used = new Set(described.flatMap(({ entry }) => (entry === null ? [] : [keyOf(entry)])));
  return described.map((one) => {
    if (one.entry !== null) {
      const entry = byKey.get(keyOf(one.entry));
      return entry ? { ...one, time: eatenAt(entry) ?? one.time } : null;
    }
    const match = one.notLogged ? undefined : logged.find(({ meal, entry }) => meal === one.meal && !used.has(keyOf(entry.key)));
    if (!match) return one;
    used.add(keyOf(match.entry.key));
    return { ...one, time: eatenAt(match.entry) ?? one.time, entry: match.entry.key };
  });
}

/** The meals more than one of which is never eaten at one sitting of a day: a snack may be had many times. */
const ONCE_A_SITTING: readonly Meal[] = ["breakfast", "brunch", "lunch", "dinner"];

/**
 * His journal's meals one to a sitting (the captain's word of 2 December 2026, answering a tasting menu read as seven
 * lunches): a breakfast, brunch, lunch or dinner told of twice (one dish then another, a course after a course, the same
 * dinner told again) is one meal, unless he said two clock times for them more than STATED_SLACK_MINUTES apart. The meal
 * keeps the first's dish, all their food, his words for all of them (quoteIn over their quotes, from the first in the
 * journal to the last), and the first time he said. Snacks are left as they are.
 */
export function oneASitting(journal: string, told: readonly JournalMeal[]): JournalMeal[] {
  const minutes = (time: string) => { const [h, m] = time.split(":").map(Number) as [number, number]; return h * 60 + m + (h < 6 ? 1440 : 0); };
  const apart = (a: string | null, b: string | null) => a !== null && b !== null && Math.abs(minutes(a) - minutes(b)) > STATED_SLACK_MINUTES;
  const meals: JournalMeal[] = [];
  for (const one of told) {
    const at = ONCE_A_SITTING.includes(one.meal) ? meals.findIndex((kept) => kept.meal === one.meal && !apart(kept.time, one.time)) : -1;
    if (at < 0) {
      meals.push(one);
      continue;
    }
    const kept = meals[at]!;
    const quote = kept.quote === null || one.quote === null ? (kept.quote ?? one.quote) : (quoteIn(journal, `${kept.quote} ... ${one.quote}`) ?? quoteIn(journal, `${one.quote} ... ${kept.quote}`) ?? kept.quote);
    meals[at] = { meal: kept.meal, dish: kept.dish || one.dish, food: `${kept.food}; ${one.food}`.slice(0, 300), quote, time: kept.time ?? one.time, logged: kept.logged ?? one.logged ?? null, notLogged: !(kept.logged ?? one.logged) && (kept.notLogged === true || one.notLogged === true), saidAt: Math.max(kept.saidAt ?? 0, one.saidAt ?? 0) || null };
  }
  return meals;
}
