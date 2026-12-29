// A run's meals (run.ts): his photos of food joined to the meals he described, his words given to the meals, and each
// meal timed by its photos. The rules are the photos module's morning pass's, as they were on 5 December 2026, its two
// local models looking (look.ts):
//
// 1. the meals he described: those his journal tells of (read.ts, one to a sitting: described.ts's oneASitting) and
//    those he logged with words of food, one meal where both tell of it (described.ts);
// 2. the models look at each of his own photos of the day not in a meal yet (look.ts: a meal, and its dish, and how well it
//    shows each meal he described that it may be of by its time);
// 3. decide.ts's rules: a photo that matches a meal he described joins it (his logged entry, else one made from his
//    journal's words, titled by its dish: logged.ts); one of the same sitting as a photo in a meal joins that meal; the
//    rest are meals of their own, from his photos alone, each filling a meal of the day already on his calendar where
//    one fits, else made ("Lunch: noodle soup?", at its first photo's time). A meal of photos alone at a meal he
//    described that its photos did not match is a conflict (conflicts.ts): it waits for his answer, its photos in no
//    meal. A meal of photos alone made before his journal told of the meal is given his words where its photos match
//    them (logged.ts's worded), else asked about as it stands;
// It logs a meal of its own only of a kind it may (words.ts's MAY_LOG: lunch and dinner). A meal of another kind his
// journal alone tells of is no meal to it (his photos of it are joined to nothing), and photos alone of another kind
// are left in no meal and asked of nobody, but where they fill a meal he logged; a meal of another kind it made before
// is erased as a run begins (gone.ts's eraseUnallowed), but one edited since, his now.
//
// 4. every meal of his that holds photos is timed by its first photo (logged.ts's retimed: photos win over a time he
//    said or the time he told it, both ways, and over one an agent gave on his word, never over his own by hand), and
//    a meal he logged whose dish his journal names otherwise, said after he logged it, is titled by his journal's words
//    (the latest he said wins).
//
// Where the models did not look (his photos not loaded, the photos module handed over fewer pictures than asked for, or
// the models could not run), every photo stays where it is and only step 4's retitles by his later words, which need no
// photo, are made. With the logbook off the models still look, and no meal is joined or made: the photos they took for
// meals are kept out of every other event (a meal photo is a meal's, never a workout's), for a run with the logbook on.
//
// A photo already in a meal, or one he took out of meals, is left as it is; one whose meal is gone from the calendar is
// in none. What stands is read again once the models have looked, so what he logged, deleted or took out meanwhile is what
// the photos are joined by.

import { Effect, Option } from "effect";
import { dayKey, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { LogbookEntries, type DayPhoto, type LoggedEntry, type Picture } from "../services.ts";
import type { RunCounts } from "../wire.ts";
import { atMeals, toldOf } from "./conflicts.ts";
import { eraseUnallowed } from "./gone.ts";
import { candidates, decide, groups, MATCH_SCORE, mealFor, sittings, type Anchor, type DayMeal, type MealPhoto } from "./decide.ts";
import { describedMeals, describedNow, eatenAt, foodOf, mealEntries, oneASitting, type Described } from "./described.ts";
import type { DayAi } from "./ai.ts";
import { fromJournal, fromPhotos, READER, retimed, retitled, worded, type MealWriter } from "./logged.ts";
import type { RunHeld } from "./held.ts";
import { LookFailed, type ModelsMissing, type PhotoLook } from "./look.ts";
import type { ReadMeal } from "./read.ts";
import { keyText, sameEntry, type Fact, type FoundMealConflict, type Link, type ReconcileStore } from "./store.ts";
import { foodInLabel, mayLog, mealAtHour, mealTitle } from "./words.ts";

/** What of the store a run reads and writes: the store itself, or a dry run's, which catches the writes (dryRun.ts). */
export type RunStore = Pick<
  ReconcileStore,
  "linksOn" | "linksOf" | "linksOfPhotos" | "dropPhotos" | "keptOut" | "ran" | "made" | "isMade" | "madeOf" | "madeEmpty" | "forgetMade" | "inOne" | "link" | "setHow" | "moveLinks" | "conflictsOn" | "keepConflicts" | "keepFacts" | "runOf"
> & { readonly held: RunHeld };

/** A link the run makes, before it is kept. */
export type NewLink = Omit<Link, "id" | "at">;

/** What the meals of a run work with, and what they add to. */
export interface MealWork {
  readonly day: string;
  readonly started: number;
  readonly store: RunStore;
  readonly ai: DayAi;
  /** The calendar, asked whether a joined photo's event is still there. */
  readonly there: (entry: EntryKey) => boolean;
  /** His own photos of the day, oldest first. */
  readonly photos: readonly DayPhoto[];
  /** Whether his photos were loaded, so the models may look at them; false leaves every photo where it is. */
  readonly loaded: boolean;
  /** The small pictures of these photos, read now (kept in the trail as the reconcile's). */
  readonly pictures: (ids: readonly string[]) => Effect.Effect<ReadonlyMap<string, Picture>>;
  /** The journals read, their text joined (for his words' quotes), or null for none. */
  readonly journal: string | null;
  /** The meals his words tell of (read.ts), and the logged meals they were numbered by. */
  readonly read: readonly ReadMeal[];
  readonly numbered: readonly LoggedEntry[];
  readonly counts: { -readonly [K in keyof RunCounts]: RunCounts[K] };
  readonly links: NewLink[];
  readonly facts: Fact[];
  /** Told the meals he described for the day, once read (a dry run's). */
  readonly told?: (described: readonly Described[]) => void;
}

/**
 * What the meals leave for the rest of the run: the photos that are meals' (never a workout's or a plan's), the conflicts
 * found, whether the meals were worked (`looked`: when not, the meals' conflicts and sources kept before stand; when the
 * models did not look, every photo of the day is left where it is, in no meal and attached to nothing; with the logbook
 * off they looked, and the photos they took for meals are left out of every event), and why the models did not look
 * (`unlooked`: they are not on this machine, they failed, or not every picture asked for was handed over), or null.
 */
export interface MealsDone {
  readonly mealPhotos: ReadonlySet<string>;
  readonly found: readonly FoundMealConflict[];
  readonly looked: boolean;
  readonly unlooked: LookFailed | ModelsMissing | null;
}

/** A meal of photos alone the reconcile made: its event, its title as made, and its photos in the order taken. */
interface AloneMeal {
  readonly entry: EntryKey;
  readonly title: string;
  readonly photos: readonly Link[];
}

/**
 * The reconcile's meals of photos alone among `links` (those still on the calendar), whose photos match no words of his
 * yet and that he did not settle as a meal of their own (`answered`): what his journal, filed since, may claim.
 */
function aloneMeals(store: RunStore, links: readonly Link[], answered: ReadonlyArray<{ event: EntryKey | null; answer: unknown }>, titleOf: (entry: EntryKey) => string = () => ""): { meals: AloneMeal[]; photos: Set<string> } {
  const byEvent = new Map<string, Link[]>();
  for (const link of links) if (link.kind === "meal") (byEvent.get(keyText(link.entry)) ?? byEvent.set(keyText(link.entry), []).get(keyText(link.entry))!).push(link);
  const meals: AloneMeal[] = [];
  for (const own of byEvent.values()) {
    const entry = own[0]!.entry;
    if (store.madeOf(entry)?.from !== "photos" || own.some((link) => link.how === "matched")) continue;
    if (answered.some((one) => one.answer === "two" && sameEntry(one.event, entry))) continue;
    meals.push({ entry, title: titleOf(entry), photos: [...own].sort((a, b) => a.taken - b.taken) });
  }
  return { meals, photos: new Set(meals.flatMap((one) => one.photos.map((photo) => photo.uuid))) };
}

/** What stands on `day` now: its photos in events still on the calendar, those of them in meals, those in any event, and the photos he took out of meals. */
function standing(work: MealWork): { links: Link[]; inMeals: Set<string>; inEvents: Set<string>; outOfMeals: Set<string> } {
  const links = work.store.linksOn(work.day).filter((link) => work.there(link.entry));
  return {
    links,
    inMeals: new Set(links.filter((link) => link.kind === "meal").map((link) => link.uuid)),
    inEvents: new Set(links.map((link) => link.uuid)),
    outOfMeals: work.store.keptOut("meal"),
  };
}

/** Each meal he logged whose dish his journal (`toldNow`) names otherwise, said after he logged it, titled by his journal's words; how many were. */
const retitles = (logbook: LogbookEntries["Service"], store: RunStore, day: string, toldNow: ReadonlyArray<Described | null>, latest: readonly LoggedEntry[]): Effect.Effect<number> =>
  Effect.gen(function* () {
    let corrected = 0;
    for (const meal of toldNow) {
      if (!meal || meal.dish === "" || meal.entry === null || meal.saidAt === null) continue;
      const entry = latest.find((one) => sameEntry(one.key, meal.entry));
      if (!entry || store.isMade(entry.key)) continue;
      const food = foodInLabel(entry.what).toLowerCase();
      if (food.includes(meal.dish.toLowerCase()) || meal.saidAt <= entry.toldAt) continue;
      if (yield* retitled(logbook, entry.key, mealTitle(meal.meal, meal.dish, true), `His journal of ${day}, written after he logged this ${meal.meal}, says it was ${meal.dish}: the latest he said wins (the day reconcile).`)) corrected++;
    }
    return corrected;
  });

/** The meals of `work`'s day: joined, made, given his words, timed; the conflicts found. */
export const runMeals = (work: MealWork): Effect.Effect<MealsDone, Error> =>
  Effect.gen(function* () {
    const { day, store, counts } = work;
    const logbook = yield* Effect.serviceOption(LogbookEntries);
    const mealPhotos = new Set<string>();
    const found: FoundMealConflict[] = [];

    const loggedNow = (): Effect.Effect<readonly LoggedEntry[], Error> => (Option.isSome(logbook) ? logbook.value.onDays([day], READER) : Effect.succeed([]));
    // The reconcile's own meals of photos alone are none of his: his journal's meal of the same name is not taken for one.
    const his = (entries: readonly LoggedEntry[]) => entries.filter((entry) => store.madeOf(entry.key)?.from !== "photos");
    // 0. The meals it made of a kind it may no longer log go first, so their photos are looked at again as any other's.
    if (Option.isSome(logbook)) counts.erased += yield* eraseUnallowed(logbook.value, store, yield* loggedNow());
    const entriesBefore = yield* loggedNow();
    const before = standing(work);
    const answered = store.conflictsOn(day).filter((one) => one.answer !== null && one.kind === "meal");
    const provisional = aloneMeals(store, before.links, answered);

    // 1. The meals he described.
    // A meal the AI said is none of the meals he had logged (0, with some listed) is joined to none of them by its name.
    const journalMeals = work.read.map(({ number, ...meal }) => ({ ...meal, logged: number === null || number === 0 ? null : (work.numbered[number - 1]?.key ?? null), notLogged: number === 0 && work.numbered.length > 0 }));
    const described = describedMeals(day, work.journal === null ? journalMeals : oneASitting(work.journal, journalMeals), his(entriesBefore));
    work.told?.(described);
    counts.described = described.length;

    // 2. The models look at each of his photos not in an event yet (but the reconcile's meals of photos alone, which his
    // journal may tell of now), nor taken out of meals.
    const toLook = work.photos.filter((photo) => !before.outOfMeals.has(photo.id) && (!before.inEvents.has(photo.id) || provisional.photos.has(photo.id)));
    const pictures = !work.loaded || toLook.length === 0 ? new Map<string, Picture>() : yield* work.pictures(toLook.map((photo) => photo.id));
    const shown = toLook.flatMap((photo) => {
      const picture = pictures.get(photo.id);
      return picture ? [{ uuid: photo.id, taken: photo.taken, picture }] : [];
    });
    // On this machine's models alone (look.ts); where they cannot run, or not every picture asked for was handed over (his
    // library loaded again meanwhile, or the photos module withholds them), the photos stay as they are until a run that
    // can look at them all, and only his later words that need no photo retitle what he logged.
    const looking: Effect.Effect<ReadonlyMap<string, PhotoLook>, LookFailed | ModelsMissing> = shown.length < toLook.length
      ? Effect.fail(new LookFailed({ message: `${toLook.length - shown.length} of the ${toLook.length} pictures asked for were not handed over` }))
      : shown.length === 0 ? Effect.succeed(new Map()) : work.ai.look(day, shown, described.map(({ meal, food, time }) => ({ meal, food, time })));
    const looked = !work.loaded
      ? { looks: null, unlooked: null }
      : yield* looking.pipe(
          Effect.map((looks) => ({ looks, unlooked: null })),
          Effect.catch((unlooked) => Effect.succeed({ looks: null, unlooked })),
        );
    if (looked.looks === null) {
      const latest = yield* loggedNow();
      if (Option.isSome(logbook)) counts.corrected += yield* retitles(logbook.value, store, day, describedNow(day, described, his(latest)), latest);
      return { mealPhotos: new Set(work.photos.map((photo) => photo.id)), found, looked: false, unlooked: looked.unlooked };
    }
    const { looks } = looked;
    const dishes = new Map<string, string>();
    const meals: MealPhoto[] = [];
    const scores = new Map<string, Map<number, number>>();
    for (const photo of shown) {
      const look = looks.get(photo.uuid);
      if (look?.kind !== "meal") continue;
      meals.push({ uuid: photo.uuid, taken: photo.taken });
      mealPhotos.add(photo.uuid);
      if (look.dish !== "") dishes.set(photo.uuid, look.dish);
      if (before.inMeals.has(photo.uuid) && !provisional.photos.has(photo.uuid)) continue;
      // A score only against a meal it may be of by its time.
      const own = new Map<number, number>();
      for (const at of candidates(day, photo, described)) {
        const score = look.scores.get(at);
        if (score !== undefined) own.set(at, score);
      }
      scores.set(photo.uuid, own);
    }
    for (const uuid of before.inMeals) mealPhotos.add(uuid);
    counts.meals = meals.length;
    // With the logbook off no meal is joined or made, and the meals' conflicts and sources stand: the photos the models
    // took for meals stay out of every other event, for a run with the logbook on.
    if (Option.isNone(logbook)) return { mealPhotos, found, looked: false, unlooked: null };

    // 3. What stands now, read again, and the rules.
    const entries = yield* loggedNow();
    const now = standing(work);
    // A meal of a kind it may not log that his journal alone tells of is none to it: nothing is joined to it or made of it.
    const toldNow = describedNow(day, described, his(entries)).map((meal) => (meal === null || meal.entry !== null || mayLog(meal.meal) ? meal : null));
    const fresh = meals.filter((photo) => !now.inMeals.has(photo.uuid) && !now.outOfMeals.has(photo.uuid));
    const { joins, unmatched } = decide(day, fresh, toldNow, scores);
    const taken = new Map(fresh.map((photo) => [photo.uuid, photo.taken]));
    const writer: MealWriter = { logbook: logbook.value, store, day, at: work.started };

    // The meals he described that photos joined: this run's, or before (his entry holds photos already).
    const inEvents = new Set(now.links.filter((link) => link.kind === "meal").map((link) => keyText(link.entry)));
    const joined = new Set(joins.map((join) => join.meal));
    toldNow.forEach((meal, at) => {
      if (meal?.entry && inEvents.has(keyText(meal.entry))) joined.add(at);
    });
    const open = (at: number) => !joined.has(at);
    // The meals he described that hold no photo, by their entries: none is filled by photos that did not match it.
    const unheld = new Set(toldNow.flatMap((meal, at) => (meal?.entry && open(at) ? [keyText(meal.entry)] : [])));

    // The reconcile's meals of photos alone from before, at a meal his journal tells of now: given his words where a
    // photo of it matches them; else asked about as they stand.
    const wordedTo = new Map<string, EntryKey>();
    const standingAlone = aloneMeals(store, now.links, answered, (entry) => entries.find((one) => sameEntry(one.key, entry))?.what ?? "").meals;
    const pairedAlone = atMeals(day, standingAlone.map((one) => one.photos[0]!.taken), toldNow, open);
    for (const [i, one] of standingAlone.entries()) {
      const at = pairedAlone[i];
      if (at === null || at === undefined) continue;
      const meal = toldNow[at]!;
      joined.add(at);
      const conflict: FoundMealConflict = { kind: "meal", day, told: toldOf(meal), event: one.entry, photos: one.photos.map(({ uuid, taken }) => ({ uuid, taken })), meal: mealAtHour(one.photos[0]!.taken), title: one.title };
      if (one.photos.some((photo) => (scores.get(photo.uuid)?.get(at) ?? 0) >= MATCH_SCORE)) {
        const into = yield* worded(writer, one.entry, conflict.told, `His journal for ${day} tells of this ${meal.meal}, filed after the photos he took then made it a meal of their own, and they match it (the day reconcile).`);
        wordedTo.set(keyText(one.entry), into);
        if (meal.entry) unheld.delete(keyText(meal.entry));
        counts.worded++;
      } else found.push(conflict);
    }

    // Each described meal that photos matched is an event: his logged entry, else one made from his journal's words.
    const events = new Map<number, EntryKey>();
    const dayMeals: DayMeal[] = mealEntries(entries, day)
      .filter(({ entry }) => keyText(wordedTo.get(keyText(entry.key)) ?? entry.key) === keyText(entry.key) && (foodOf(entry) === "" || store.isMade(entry.key)))
      .map(({ meal, entry }) => ({ entry: entry.key, meal, time: eatenAt(entry) }));
    // The same sitting as a photo in a meal (this run's or before) joins that meal. Worked out before any meal is made,
    // each meal to be made standing in by a key of its own, so a meal made takes the first photo of all it will hold.
    const pending = (at: number): EntryKey => toldNow[at]!.entry ?? { module: "pending", origin: "run", nativeId: String(at) };
    const matched = joins.map((join) => ({ uuid: join.uuid, taken: taken.get(join.uuid)!, entry: pending(join.meal), how: "matched" as const }));
    const anchors: Anchor[] = [
      ...now.links.filter((link) => link.kind === "meal").map(({ taken, entry, how }) => {
        const into = wordedTo.get(keyText(entry));
        return into ? { taken, entry: into, how: "matched" as const } : { taken, entry, how };
      }),
      ...matched.map(({ taken, entry, how }) => ({ taken, entry, how })),
    ];
    const { sat, rest } = sittings(unmatched, anchors);
    for (const at of new Set(joins.map((join) => join.meal))) {
      const meal = toldNow[at]!;
      if (meal.entry) continue;
      const holds = [...matched, ...sat].filter((one) => sameEntry(one.entry, pending(at)));
      const first = Math.min(...holds.map((one) => one.taken));
      const made = yield* fromJournal(writer, toldOf(meal), first, holds.length, `His journal for ${day} tells of this ${meal.meal}, and photos he took then match it (the day reconcile).`);
      counts.made++;
      events.set(at, made);
      dayMeals.push({ entry: made, meal: meal.meal, time: timeOfDay(first) });
    }
    const real = (entry: EntryKey): EntryKey => (entry.module === "pending" ? events.get(Number(entry.nativeId))! : entry);
    for (const one of [...matched, ...sat]) work.links.push({ uuid: one.uuid, kind: "meal", entry: real(one.entry), day, taken: one.taken, how: one.how });

    // Then the meals of his photos alone: each fills a meal of the day where one fits; one at a meal he described that it
    // did not match waits for his answer, with any later meal of photos alone at that meal (a second dish an hour on).
    const heldAt = new Map<number, Array<{ uuid: string; taken: number }>>();
    for (const group of groups(rest)) {
      const first = group[0]!.taken;
      const meal = mealAtHour(first);
      const dish = group.map((photo) => dishes.get(photo.uuid) ?? "").find((one) => one !== "") ?? "";
      const title = mealTitle(meal, dish, false);
      let into = mealFor(day, group, dayMeals.filter((one) => !unheld.has(keyText(one.entry))));
      if (into === null) {
        const photos = group.map(({ uuid, taken }) => ({ uuid, taken }));
        const waiting = atMeals(day, [first], toldNow, (at) => heldAt.has(at))[0] ?? null;
        if (waiting !== null) {
          heldAt.get(waiting)!.push(...photos);
          continue;
        }
        // Photos alone of a meal it may not log are left in no meal, and nothing of them is asked.
        if (!mayLog(meal)) continue;
        const at = atMeals(day, [first], toldNow, open)[0] ?? null;
        if (at !== null) {
          joined.add(at);
          found.push({ kind: "meal", day, told: toldOf(toldNow[at]!), event: null, photos, meal, title });
          heldAt.set(at, photos);
          continue;
        }
        const made = yield* fromPhotos(writer, meal, title, group, "alone", `Photos he took on ${day} show this ${meal}, and no meal he described or logged had them (the day reconcile).`);
        counts.alone++;
        counts.joined += made.linked;
        into = { entry: made.entry, meal, time: timeOfDay(first) };
        dayMeals.push(into);
      }
      for (const photo of group) work.links.push({ uuid: photo.uuid, kind: "meal", entry: into.entry, day, taken: photo.taken, how: "alone" });
    }
    counts.conflicts += found.length;
    for (const one of found) if (one.event === null) for (const photo of one.photos) mealPhotos.add(photo.uuid);

    // 4. Each meal of his that holds photos is at its first photo's time; one he logged whose dish his journal names
    // otherwise, said after he logged it, takes his journal's words for its title.
    const held = new Map<string, Array<{ uuid: string; taken: number }>>();
    for (const link of [...now.links.filter((one) => one.kind === "meal"), ...work.links.filter((one) => one.kind === "meal")]) {
      const id = keyText(wordedTo.get(keyText(link.entry)) ?? link.entry);
      (held.get(id) ?? held.set(id, []).get(id)!).push({ uuid: link.uuid, taken: link.taken });
    }
    const latest = yield* loggedNow();
    for (const entry of latest) {
      const photos = held.get(keyText(entry.key));
      if (!photos || photos.length === 0) continue;
      const first = photos.reduce((a, b) => (b.taken < a.taken ? b : a));
      const firstMinute = wallClock(dayKey(first.taken), timeOfDay(first.taken));
      const same = entry.at === firstMinute;
      const moved = !same && (yield* retimed(logbook.value, entry.key, first.taken, photos.length, `Photos he took of this ${entry.kind} on ${day} begin at ${timeOfDay(first.taken)}: the first photo's time is the meal's (the day reconcile).`));
      if (moved) counts.retimed++;
      // Its time is the photos' only when it is theirs: an edit of his by hand since stands (an agent's gives way).
      if (same || moved) work.facts.push({ entry: entry.key, kind: "meal", source: "photo", ref: first.uuid, role: "time", taken: first.taken, how: "photos", words: `the first of ${photos.length} photos, ${timeOfDay(first.taken)}` });
    }
    counts.corrected += yield* retitles(logbook.value, store, day, toldNow, latest);
    // His journal's words behind each meal he described that is an event.
    for (const [at, meal] of toldNow.entries()) {
      if (!meal || meal.saidAt === null) continue;
      const entry = meal.entry ?? events.get(at) ?? null;
      if (entry) work.facts.push({ entry, kind: "meal", source: "journal", ref: day, role: "identity", taken: null, how: "said", words: `his journal: ${meal.dish || meal.food}` });
    }
    return { mealPhotos, found, looked: true, unlooked: null };
  });
