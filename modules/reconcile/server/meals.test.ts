// The day reconcile's plain rules for meals, on made-up days: which meal a label names and when a meal may be eaten (words.ts),
// a meal's title (words.ts), what he described and his words for it (described.ts), which meal photos join a meal he
// described, which join a meal by their time and which are meals of their own (decide.ts), which meals of photos alone
// are at a meal he described and how sure the reconcile is of each (conflicts.ts), and which photos join a workout
// (exercise.ts). No AI is asked here and no picture is looked at.

import { describe, expect, it } from "vitest";
import { addDays, calendarDateOf, Effect, wallClock } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { LoggedEntry } from "../services.ts";
import { candidates, decide, groups, MATCH_SCORE, mealFor, SITTING_MS, sittings, type DayMeal, type MealPhoto } from "./decide.ts";
import { atMeals, confidenceOf, mayBe } from "./conflicts.ts";
import { duringWorkouts, followWorkouts } from "./exercise.ts";
import { describedMeals, describedNow, mealEntries, mealOfEntry, oneASitting, type JournalMeal } from "./described.ts";
import { dayWindow, dishWords, DISH_MOST, foodInLabel, mealAtHour, mealOfLabel, mealTitle, mealWindow } from "./words.ts";
import { standInWorkouts, storeOf } from "../testing/standIns.ts";

const DAY = "2026-03-14";
const at = (time: string, day = DAY) => wallClock(day, time);
/** A made-up logged entry on the archive's day `day`, a meal unless `kind` says otherwise, as the logbook tells of one: a time before 06:00 the small hours ending it. */
const entry = (id: number, what: string, time: string | null, note = "", day = DAY, kind: LoggedEntry["kind"] = "meal"): LoggedEntry => ({
  key: { module: "logbook", origin: "logbook", nativeId: `entry/${id}` }, kind, what, day, time, at: time === null ? null : wallClock(calendarDateOf(day, time), time), timeBasis: time === null ? null : "user_stated", toldAt: 0, note,
});

describe("the meals as words and times", () => {
  it("knows a meal by any word of its label, supper as dinner, and a label that names none as none", () => {
    expect(["Dinner", "dinner with Ada", "Late supper", "Lunch: noodle soup", "Breakfast", "Brunch at the Larder", "A snack"].map(mealOfLabel)).toEqual(["dinner", "dinner", "dinner", "lunch", "breakfast", "brunch", "snack"]);
    // The first one it names, where it names more.
    expect(["Dinner: leftover lunch curry", "Lunch: breakfast burrito", "Snack before dinner"].map(mealOfLabel)).toEqual(["dinner", "lunch", "snack"]);
    expect(["Last coffee", "Dentist", "Dinnerware shopping"].map(mealOfLabel)).toEqual([null, null, null]);
  });

  it("takes for food what follows a separator right after the meal's name, or a colon or dash further on, or a whole label that names no meal, and never a time alone", () => {
    const food = { "Dinner: lemon chicken": "lemon chicken", "Lunch - noodle soup": "noodle soup", "Supper — stew": "stew", "Dinner, miso salmon": "miso salmon", "Lunch: breakfast burrito": "breakfast burrito", "Snack: 2 eggs": "2 eggs", "Dinner: stew at 7pm": "stew at 7pm", "Dinner with Ada: miso salmon": "miso salmon", "Lunch at the Larder - noodle soup": "noodle soup", "Dinner 7 - 8 pm: stew": "stew", Pho: "Pho" };
    for (const [label, words] of Object.entries(food)) expect(foodInLabel(label), label).toBe(words);
    for (const label of ["Dinner", "Dinner:", "Dinner with Ada", "Dinner with Ada, late", "Late supper", "Brunch at the Larder", "Dinner at 7:30", "Dinner 7 - 8 pm", "Dinner-party", "Dinner: 19:30", "Dinner: 7:30", "Dinner, 7pm", "Lunch: 2pm", "Lunch - 2 pm", "Breakfast: 7.30am", "Dinner with Ada: 19:30"]) expect(foodInLabel(label), label).toBe("");
  });

  it("gives a rituals day from 06:00 to 06:00, a meal its usual hours, and a stated time an hour and a half either side, inside the day", () => {
    expect(dayWindow(DAY)).toEqual({ from: at("06:00"), to: at("06:00", "2026-03-15") });
    expect(mealWindow(DAY, "dinner", null)).toEqual({ from: at("16:30"), to: at("23:30") });
    expect(mealWindow(DAY, "lunch", "12:30")).toEqual({ from: at("11:00"), to: at("14:00") });
    // A late snack stated in the small hours is the night after the day's date, and stops at 06:00.
    expect(mealWindow(DAY, "snack", "05:00")).toEqual({ from: at("03:30", addDays(DAY, 1)), to: at("06:00", addDays(DAY, 1)) });
    expect(mealWindow(DAY, "snack", null)).toEqual(dayWindow(DAY));
  });

  it("names a photo's meal by its time of day alone, on the archive's day: breakfast 06:00-11:00, lunch 11:00-15:00, dinner 17:00-22:30, else a snack", () => {
    const times = ["06:00", "10:59", "11:00", "14:59", "15:00", "16:59", "17:00", "22:29", "22:30", "23:30"];
    expect(times.map((time) => mealAtHour(at(time)))).toEqual(["breakfast", "breakfast", "lunch", "lunch", "snack", "snack", "dinner", "dinner", "snack", "snack"]);
    // The small hours ending the day are a snack, the minutes before its 06:00 among them.
    expect(["00:40", "05:59"].map((time) => mealAtHour(at(time, addDays(DAY, 1))))).toEqual(["snack", "snack"]);
  });
});

describe("the meals he described", () => {
  const told: JournalMeal[] = [
    { meal: "lunch", dish: "", food: "noodle soup with pork and cabbage", quote: "Lunch was a made-up noodle soup.", time: null },
    { meal: "dinner", dish: "", food: "lemon chicken with roast vegetables", quote: "Dinner was a made-up lemon chicken.", time: null },
  ];

  it("keeps a logged meal of the day asked, the logbook's archive day, the small hours after its evening among them", () => {
    const meals = mealEntries([entry(1, "Dinner", null), entry(2, "Dentist", "10:00", "", DAY, "entry"), entry(3, "Snack", "01:00"), entry(4, "Breakfast", "07:00", "", addDays(DAY, 1))], DAY);
    expect(meals.map(({ meal }) => meal)).toEqual(["dinner", "snack"]);
    // The small hours' snack is at 01:00 on the next date, and is a snack by that time.
    expect(meals[1]!.entry.at).toBe(wallClock(addDays(DAY, 1), "01:00"));
    expect(mealOfEntry(entry(5, "Pho", "00:40"))).toBe("snack");
  });

  it("takes the logbook's meals by their kind alone: a plain entry or a coffee is no meal whatever its label says", () => {
    expect(mealEntries([entry(1, "Dinner", "19:00", "", DAY, "entry"), entry(2, "Lunch", "12:30", "", DAY, "coffee"), entry(3, "Breakfast", "08:00")], DAY).map(({ entry: one }) => one.key.nativeId)).toEqual(["entry/3"]);
  });

  it("knows a logged meal by its label, else by its time, and leaves one that names no meal and has no time unplaced", () => {
    expect([entry(1, "Dinner with Ada", "12:00"), entry(2, "Pho", "12:30"), entry(3, "Pho", "19:15"), entry(4, "Pho", null)].map(mealOfEntry)).toEqual(["dinner", "lunch", "dinner", null]);
    expect(mealEntries([entry(4, "Pho", null)], DAY)).toEqual([]);
  });

  it("joins a meal his journal tells of to the entry he logged for it, its time the entry's, his journal's words its own", () => {
    const described = describedMeals(DAY, told, [entry(44, "Dinner", null), entry(45, "Last coffee", "13:00", "", DAY, "coffee")]);
    expect(described).toEqual([
      { meal: "lunch", dish: "", food: "noodle soup with pork and cabbage", words: "Lunch was a made-up noodle soup.", time: null, entry: null, saidAt: null, notLogged: false },
      { meal: "dinner", dish: "", food: "lemon chicken with roast vegetables", words: "Dinner was a made-up lemon chicken.", time: null, entry: { module: "logbook", origin: "logbook", nativeId: "entry/44" }, saidAt: null, notLogged: false },
    ]);
  });

  it("joins a meal the AI said is none of those he logged to no logged meal by its name, then or once he logs more", () => {
    // A pad thai dinner logged at 19:10; his journal tells of a second dinner, a burger around 23:00, and the AI says it is none of them.
    const second: JournalMeal = { meal: "dinner", dish: "made-up burger", food: "burger", quote: "Around 23:00 a second dinner, a made-up burger.", time: "23:00", logged: null, notLogged: true, saidAt: 9 };
    const padThai = entry(47, "Dinner: made-up pad thai", "19:10");
    const described = describedMeals(DAY, [second], [padThai]);
    expect(described).toEqual([
      expect.objectContaining({ meal: "dinner", dish: "made-up burger", entry: null, time: "23:00", notLogged: true }),
      expect.objectContaining({ meal: "dinner", food: "made-up pad thai", entry: padThai.key, notLogged: false }),
    ]);
    expect(describedNow(DAY, described, [padThai, entry(48, "Dinner", "21:00")])).toEqual(described);
    // A meal the AI said nothing of is still joined by its name, then and since.
    expect(describedMeals(DAY, [{ ...second, notLogged: false }], [padThai])).toEqual([expect.objectContaining({ entry: padThai.key, time: "19:10", notLogged: false })]);
    const unsaid = describedMeals(DAY, [{ ...second, notLogged: false }], []);
    expect(describedNow(DAY, unsaid, [padThai])).toEqual([expect.objectContaining({ entry: padThai.key })]);
  });

  it("takes the logged entry the AI named for a meal of his journal over one found by the meal's name, and keeps when he said it", () => {
    const named = { module: "logbook", origin: "logbook", nativeId: "entry/46" };
    const described = describedMeals(DAY, [{ ...told[1]!, logged: named, saidAt: 9 }], [entry(44, "Dinner", null), entry(46, "Pho", "19:30")]);
    expect(described).toEqual([expect.objectContaining({ meal: "dinner", entry: named, saidAt: 9 })]);
  });

  it("describes a logged meal the journal does not tell of only by words of food in its label or note", () => {
    const described = describedMeals(DAY, [], [entry(1, "Dinner", "19:00"), entry(2, "Lunch: dumplings", "12:30"), entry(3, "Breakfast", "08:00", "A made-up note: toast and eggs.")]);
    expect(described.map(({ meal, food, time }) => ({ meal, food, time }))).toEqual([
      { meal: "lunch", food: "dumplings", time: "12:30" },
      { meal: "breakfast", food: "A made-up note: toast and eggs.", time: "08:00" },
    ]);
  });

  it("makes one meal of a sitting told of twice: a lunch of courses, a dinner told again, but not two snacks or times far apart", () => {
    const journal = "Lunch began with made-up oysters. A long walk. Then came the made-up lamb, slow cooked. Two made-up biscuits later. A made-up apple too.";
    const told: JournalMeal[] = [
      { meal: "lunch", dish: "made-up oysters", food: "oysters", quote: "Lunch began with made-up oysters.", time: null },
      { meal: "snack", dish: "", food: "biscuits", quote: "Two made-up biscuits later.", time: null },
      { meal: "lunch", dish: "made-up lamb", food: "slow-cooked lamb", quote: "Then came the made-up lamb, slow cooked.", time: "13:30" },
      { meal: "snack", dish: "", food: "apple", quote: "A made-up apple too.", time: null },
    ];
    expect(oneASitting(journal, told)).toEqual([
      { meal: "lunch", dish: "made-up oysters", food: "oysters; slow-cooked lamb", quote: "Lunch began with made-up oysters. A long walk. Then came the made-up lamb, slow cooked.", time: "13:30", logged: null, notLogged: false, saidAt: null },
      told[1], told[3],
    ]);
    // His words in either order in the journal, and the words of either when the other has none.
    const backwards = oneASitting(journal, [told[2]!, { ...told[0]!, quote: null }]);
    expect(backwards.map(({ quote }) => quote)).toEqual(["Then came the made-up lamb, slow cooked."]);
    expect(oneASitting(journal, [told[2]!, told[0]!])[0]!.quote).toBe("Lunch began with made-up oysters. A long walk. Then came the made-up lamb, slow cooked.");
    // Two dinners he said were hours apart stay two.
    expect(oneASitting("", [{ ...told[0]!, meal: "dinner", time: "17:00" }, { ...told[2]!, meal: "dinner", time: "21:30" }])).toHaveLength(2);
  });
});

describe("a meal's title", () => {
  it("names the dish after the meal, asked with a \"?\" when not sure, and the meal alone with no dish", () => {
    expect(mealTitle("dinner", "tuna salad", true)).toBe("Dinner: tuna salad");
    expect(mealTitle("dinner", "tuna salad", false)).toBe("Dinner: tuna salad?");
    expect([mealTitle("lunch", "", true), mealTitle("lunch", "", false)]).toEqual(["Lunch", "Lunch"]);
  });

  it("takes a model's dish on one line, without the marks about it, cut at a word, or at 60 characters with no word to cut at", () => {
    expect(dishWords('  "Miso   salmon."\n')).toBe("Miso   salmon".replace(/\s+/g, " "));
    expect(dishWords("tuna salad?")).toBe("tuna salad");
    expect([dishWords(null), dishWords(""), dishWords(" - ")]).toEqual(["", "", ""]);
    const long = dishWords("made-up ".repeat(20));
    expect(long.length).toBeLessThanOrEqual(DISH_MOST);
    expect(long.endsWith("made-up")).toBe(true);
    // A name with no space in its first 60 characters is cut at the 60th, not to a letter.
    expect(dishWords(`${"x".repeat(70)} salad`)).toBe("x".repeat(60));
    expect(dishWords(`${"made-up-".repeat(10)}stew`)).toBe("made-up-".repeat(7).concat("made"));
  });

  it("takes no dish of words that name none: a meal's name alone, a word that points, or a model's not knowing", () => {
    expect(["dinner", "Dinner.", "a meal", "some food", "these", "not specified", "Unknown", "n/a"].map(dishWords)).toEqual(Array(8).fill(""));
    expect(["dinner rolls", "leftovers", "fish and these chips"].map(dishWords)).toEqual(["dinner rolls", "leftovers", "fish and these chips"]);
  });
});

describe("which meal photos join a meal he described", () => {
  const described = describedMeals(DAY, [
    { meal: "dinner", dish: "", food: "lemon chicken with roast vegetables", quote: null, time: null },
    { meal: "lunch", dish: "", food: "noodle soup", quote: null, time: "12:30" },
  ], []);
  const photo = (uuid: string, time: string): MealPhoto => ({ uuid, taken: at(time) });

  it("asks only of the meals whose time could hold the photo", () => {
    expect(candidates(DAY, photo("a", "19:05"), described)).toEqual([0]);
    expect(candidates(DAY, photo("b", "12:00"), described)).toEqual([1]);
    expect(candidates(DAY, photo("c", "15:30"), described)).toEqual([]);
  });

  it("joins every photo of one dinner that scores well enough to it, and leaves the rest unmatched", () => {
    // The captain's case, made up: four photos of one dinner, minutes apart, each scored on its own.
    const photos = [photo("d1", "19:02"), photo("d2", "19:04"), photo("d3", "19:06"), photo("d4", "19:09"), photo("tart", "19:40"), photo("toast", "08:10")];
    const scores = new Map([["d1", new Map([[0, 9]])], ["d2", new Map([[0, 7]])], ["d3", new Map([[0, 9]])], ["d4", new Map([[0, MATCH_SCORE]])], ["tart", new Map([[0, 2]])]]);
    const { joins, unmatched } = decide(DAY, photos, described, scores);
    expect(joins).toEqual(["d1", "d2", "d3", "d4"].map((uuid) => ({ uuid, meal: 0 })));
    expect(unmatched.map((one) => one.uuid)).toEqual(["tart", "toast"]);
  });

  it("matches nothing on its time alone: a dinner photo scored below the mark is unmatched", () => {
    const { joins, unmatched } = decide(DAY, [photo("p", "19:30")], described, new Map([["p", new Map([[0, MATCH_SCORE - 1]])]]));
    expect(joins).toEqual([]);
    expect(unmatched.map((one) => one.uuid)).toEqual(["p"]);
  });

  it("on a photo two meals could take, joins the one it scored best, and on a tie the one nearest in time", () => {
    const two = describedMeals(DAY, [{ meal: "lunch", dish: "", food: "soup", quote: null, time: "13:00" }, { meal: "snack", dish: "", food: "soup", quote: null, time: "14:00" }], []);
    expect(decide(DAY, [photo("s", "13:50")], two, new Map([["s", new Map([[0, 8], [1, 7]])]])).joins).toEqual([{ uuid: "s", meal: 0 }]);
    expect(decide(DAY, [photo("s", "13:50")], two, new Map([["s", new Map([[0, 8], [1, 8]])]])).joins).toEqual([{ uuid: "s", meal: 1 }]);
  });
});

describe("the meal photos that matched nothing he described", () => {
  const photo = (uuid: string, time: string): MealPhoto => ({ uuid, taken: at(time) });
  const dinner = { module: "logbook", origin: "logbook", nativeId: "entry/7" };
  const lunch = { module: "logbook", origin: "logbook", nativeId: "entry/8" };

  it("joins one of the same sitting as a photo in a meal, chained through each, the dessert beside the dinner it matched", () => {
    const anchors = [{ taken: at("19:09"), entry: dinner, how: "matched" as const }, { taken: at("12:40"), entry: lunch, how: "alone" as const }];
    const { sat, rest } = sittings([photo("tart", "19:40"), photo("coffee", "20:15"), photo("cookie", "13:15"), photo("toast", "08:10")], anchors);
    expect(sat).toEqual([
      { uuid: "tart", taken: at("19:40"), entry: dinner, how: "matched" },
      // Within SITTING_MS of the tart, which joined the dinner just before.
      { uuid: "coffee", taken: at("20:15"), entry: dinner, how: "matched" },
      { uuid: "cookie", taken: at("13:15"), entry: lunch, how: "alone" },
    ]);
    expect(rest.map((one) => one.uuid)).toEqual(["toast"]);
    expect(at("20:15") - at("19:09")).toBeGreaterThan(SITTING_MS);
  });

  it("makes photos close in time one meal: a new one after a gap of more than SITTING_MS", () => {
    const made = groups([photo("c", "13:30"), photo("a", "12:40"), photo("b", "13:15"), photo("d", "19:00")]);
    expect(made.map((group) => group.map((one) => one.uuid))).toEqual([["a", "b", "c"], ["d"]]);
  });

  it("fills a meal of the day of the same meal whose window holds the first photo, else one of another name only by the time it has, else none", () => {
    const meals: DayMeal[] = [
      { entry: dinner, meal: "dinner", time: null },
      { entry: lunch, meal: "lunch", time: "12:30" },
      { entry: { ...lunch, nativeId: "entry/9" }, meal: "dinner", time: "22:00" },
    ];
    // A dinner photo at 19:30: the untimed dinner (its usual hours hold it).
    expect(mealFor(DAY, [photo("a", "19:30")], meals)?.entry).toEqual(dinner);
    // A lunch photo at 13:10: the lunch logged at 12:30 (an hour and a half either side).
    expect(mealFor(DAY, [photo("b", "13:10")], meals)?.entry).toEqual(lunch);
    // 22:40 is a snack by the hour, but the dinner logged at 22:00 holds it by its time.
    expect(mealFor(DAY, [photo("c", "22:40")], meals)?.entry.nativeId).toBe("entry/9");
    // A breakfast photo: no breakfast is on the calendar.
    expect(mealFor(DAY, [photo("d", "08:10")], meals)).toBeNull();
    // An afternoon snack is no untimed dinner's, though dinner's usual hours begin at 16:30.
    expect(mealFor(DAY, [photo("e", "16:40")], [{ entry: dinner, meal: "dinner", time: null }])).toBeNull();
    // A brunch logged with no time, which no time of day says: a photo in its own hours, 09:00 to 14:00.
    const brunch: DayMeal = { entry: { ...lunch, nativeId: "entry/10" }, meal: "brunch", time: null };
    expect(["08:50", "09:30", "11:30", "14:10"].map((time) => mealFor(DAY, [photo("f", time)], [brunch])?.entry.nativeId ?? null)).toEqual([null, "entry/10", "entry/10", null]);
  });
});

describe("the photos taken during a workout", () => {
  const run = { key: { module: "exercise", origin: "polar", nativeId: "run1" }, copies: [], family: "run" as const, start: at("07:00"), end: at("07:40") };
  const gym = { key: { module: "exercise", origin: "rituals", nativeId: "rituals-1" }, copies: [], family: "other" as const, start: at("07:20"), end: at("07:30") };

  it("joins each to the workout it was taken in, start and end both included, the one begun last when two hold it", () => {
    const photos = [{ uuid: "start", taken: at("07:00") }, { uuid: "inside", taken: at("07:25") }, { uuid: "end", taken: at("07:40") }, { uuid: "after", taken: at("07:41") }];
    expect(duringWorkouts(photos, [run, gym]).map((one) => [one.uuid, one.entry.nativeId])).toEqual([["start", "run1"], ["inside", "rituals-1"], ["end", "run1"]]);
    expect(duringWorkouts(photos, [])).toEqual([]);
  });

  it("joins none to a workout with no span, however near, by the captain's word that the times are the spine", () => {
    const logged = { key: { module: "exercise", origin: "rituals", nativeId: "rituals-2" }, copies: [], family: "other" as const, start: at("07:25"), end: at("07:25") };
    expect(duringWorkouts([{ uuid: "at", taken: at("07:25") }, { uuid: "near", taken: at("07:26") }], [logged])).toEqual([]);
  });

  // Found on 2 December 2026: a workout logged in Rituals leaves the calendar once the watch's copy of it arrives.
  it("moves the photos of a workout gone from the calendar to the workout covering their time, whatever their day, and leaves one no workout covers", async () => {
    const store = storeOf();
    const gone = { module: "exercise", origin: "rituals", nativeId: "rituals-3" };
    const link = (uuid: string, time: string, entry: EntryKey = gone) => store.link({ uuid, kind: "exercise", entry, day: DAY, taken: at(time), how: "during" }, 1);
    link("warm-up", "07:05");
    link("last", "07:40");
    link("after", "07:50");
    link("kept", "07:25", gym.key);
    const moved = await Effect.runPromise(followWorkouts(store, (entry) => entry.nativeId !== gone.nativeId).pipe(Effect.provide(standInWorkouts([run, gym]).layer)));
    expect(moved).toBe(2);
    expect(store.linksOn(DAY).map((one) => [one.uuid, one.entry.nativeId])).toEqual([["warm-up", "run1"], ["kept", "rituals-1"], ["last", "run1"], ["after", "rituals-3"]]);
  });
});

describe("the meals of photos alone at a meal he described", () => {
  const told = describedMeals(DAY, [
    { meal: "dinner", dish: "", food: "made-up fish", quote: null, time: null },
    { meal: "lunch", dish: "", food: "made-up soup", quote: null, time: null },
    { meal: "snack", dish: "", food: "made-up nuts", quote: null, time: "16:00" },
    { meal: "brunch", dish: "", food: "made-up eggs", quote: null, time: null },
  ], []);

  it("are at one taken while it may have been eaten, of the same meal by its time of day, or any meal at a time he said", () => {
    expect(mayBe(DAY, at("19:30"), told[0]!)).toBe(true);
    expect(mayBe(DAY, at("13:00"), told[0]!)).toBe(false);
    // 16:45 is a snack's time of day, inside a dinner's hours: not the dinner.
    expect(mayBe(DAY, at("16:45"), told[0]!)).toBe(false);
    // A snack he said was at 16:00 takes a lunch-time photo within its hour and a half.
    expect(mayBe(DAY, at("14:45"), told[2]!)).toBe(true);
    expect([mayBe(DAY, at("10:30"), told[3]!), mayBe(DAY, at("12:30"), told[3]!)]).toEqual([true, true]);
  });

  it("are paired one to one, the nearest first, with a meal no photo joined", () => {
    expect(atMeals(DAY, [at("19:00"), at("21:30"), at("13:30")], told, () => true)).toEqual([0, null, 1]);
    // A lunch-time photo near a brunch's middle is the brunch's.
    expect(atMeals(DAY, [at("11:40")], told, () => true)).toEqual([3]);
    expect(atMeals(DAY, [at("21:30"), at("19:00")], told, () => true)).toEqual([null, 0]);
    expect(atMeals(DAY, [at("19:00")], told, (at) => at !== 0)).toEqual([null]);
  });

  it("make a meal sure when a photo matched his words, else from photos alone, or to settle at a meal he described", () => {
    expect(confidenceOf(["alone", "matched"], true)).toBe("agree");
    expect(confidenceOf(["alone"], false)).toBe("photos-only");
    expect(confidenceOf(["alone", "added"], true)).toBe("conflict");
  });
});
