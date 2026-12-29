// What the day reconcile writes to his logbook, through the logbook's service (services.ts's LogbookEntries), for a
// run (run.ts) and for his answer to a conflict (settle.ts) alike; each write kept in the logbook's own record of edits,
// by the reconcile (READER) for a reason in words, and undone there:
//
// - a meal his journal tells of, made from his words: titled by its dish as his words name it (words.ts's mealTitle:
//   "Dinner: tuna salad"), at its first photo's time, his sentences its note;
// - a meal of his photos alone: titled by the dish this machine's models (look.ts) saw in its first photo that named
//   one, asked with a "?" ("Dinner: tuna salad?"; the meal's name alone when none did), at its first photo's time, with
//   no note, its photos attached to it as it is kept;
// - a meal of photos alone made before his journal told of it, given his words: his journal's title and sentences
//   (while nobody else has changed it), or, for one he logged himself since, its photos moved to his entry and the
//   reconcile's own erased (while unchanged);
// - an entry retimed to its first photo's time (photos are the spine: his word of 2 December 2026, "we're still 100%
//   respecting timestamps, which is a spine that coordinates everything"), earlier or later than the time it had, kept
//   as read from his recorded data ("photos: first of 4, 18:12"), when he told it kept as it was;
// - an entry's title corrected by his later words (his journal, written after he told it, naming another dish).
//
// It logs a meal of its own only of a kind it may (words.ts's MAY_LOG: lunch and dinner), and refuses any other here,
// whoever asks, so none is ever written.
//
// None of these writes over an edit of his made after the reconcile last wrote the entry, nor an entry he logged himself
// by hand, nor over another agent's, but for a retime: a meal an agent timed, though on his word, moves to its first photo (his "yes" of 5 December 2026,
// asked whether a meal Albert timed on his word should), its title and note the agent's still (LogbookEntries'
// correctUnchanged and eraseUnchanged). Each made event is logged for the archive's day its first photo
// is in (calendarDayOf: one taken in the small hours is the day before's), at that photo's time, and kept as the
// reconcile's (store.ts's made), so it can go again with its last photo (gone.ts).

import { Effect } from "effect";
import { calendarDayOf, dayKey, timeOfDay } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { LogbookEntries } from "../services.ts";
import type { LinkHow, ReconcileStore, ToldMeal } from "./store.ts";
import { MAY_LOG, mayLog, mealTitle, type Meal } from "./words.ts";

/** The reconcile's name, as the trail of content reads and the logbook's record know it: what it reads and writes is kept as its. */
export const READER = "reconcile";

/** What writing a meal needs: the logbook, the store's record of what it made and attached, the run's day, and when. */
export interface MealWriter {
  readonly logbook: LogbookEntries["Service"];
  readonly store: Pick<ReconcileStore, "made" | "link" | "inOne" | "setHow" | "moveLinks" | "forgetMade">;
  readonly day: string;
  readonly at: number;
}

/**
 * `write` (a logbook write and the store's record of it, or the holding list's: held.ts) whole: a run cut short (the server stopping, schedule.ts) never
 * stops between the two, which would leave a meal the reconcile made that it does not know it made (made again by the
 * next run), or one it erased still kept as made.
 */
export const whole = <A, E>(write: Effect.Effect<A, E>): Effect.Effect<A, E> => Effect.uninterruptible(write);

/** Where a time read from photos was read (the logbook's timeSource): the first of `count` photos, taken at `first`. */
export const PHOTO_TIME = (first: number, count: number): string => `photos: first of ${count}, ${dayKey(first)} ${timeOfDay(first)}`;

/** Refused for a meal of a kind the reconcile may not log (words.ts's MAY_LOG), so none is ever written. */
const mayMake = (meal: Meal): Effect.Effect<void, Error> =>
  mayLog(meal) ? Effect.void : Effect.fail(new Error(`the day reconcile logs a meal of its own only for ${MAY_LOG.join(" or ")}, never a ${meal}`));

/** A meal made from his words for `told`, its first photo (of `count`) taken at `first`; its key. Refused for a meal it may not log. */
export const fromJournal = ({ logbook, store, day, at }: MealWriter, told: ToldMeal, first: number, count: number, why: string): Effect.Effect<EntryKey, Error> =>
  mayMake(told.meal).pipe(Effect.andThen(() => whole(logbook.add({ kind: "meal", what: mealTitle(told.meal, told.dish, true), day: calendarDayOf(first), time: timeOfDay(first), timeSource: PHOTO_TIME(first, count), note: told.words }, { by: READER, why }).pipe(
    Effect.map((made) => {
      store.made({ entry: made.key, kind: "meal", day, from: "journal" }, at);
      return made.key;
    }),
  ))));

/**
 * A `meal` of `photos` alone, at the first one's time, titled `title` (words.ts's mealTitle, not sure), its photos attached as `how` in the one step that keeps it as made, so a meal the
 * reconcile made never stands without its photos (gone.ts erases one that does); its key, and how many of its photos
 * were attached now. Refused for a meal it may not log.
 */
export const fromPhotos = (
  { logbook, store, day, at }: MealWriter,
  meal: Meal,
  title: string,
  photos: readonly { readonly uuid: string; readonly taken: number }[],
  how: LinkHow,
  why: string,
): Effect.Effect<{ readonly entry: EntryKey; readonly linked: number }, Error> => {
  const first = Math.min(...photos.map((photo) => photo.taken));
  return mayMake(meal).pipe(Effect.andThen(() => whole(logbook.add({ kind: "meal", what: title, day: calendarDayOf(first), time: timeOfDay(first), timeSource: PHOTO_TIME(first, photos.length), note: "" }, { by: READER, why }).pipe(
    Effect.map((made) => ({
      entry: made.key,
      linked: store.inOne(() => {
        store.made({ entry: made.key, kind: "meal", day, from: "photos" }, at);
        return photos.filter((photo) => store.link({ uuid: photo.uuid, kind: "meal", entry: made.key, day, taken: photo.taken, how }, at)).length;
      }),
    })),
  ))));
};

/**
 * The reconcile's meal of photos alone `event` given his words for `told`: one he logged himself (`told.entry`) takes
 * its photos, matched, and the reconcile's goes while unchanged; else it takes his journal's title and sentences while
 * nobody else has changed it, and its photos match his words either way. Answers the meal that holds the photos now.
 */
export const worded = ({ logbook, store, day, at }: MealWriter, event: EntryKey, told: ToldMeal, why: string): Effect.Effect<EntryKey> =>
  whole(Effect.gen(function* () {
    if (told.entry !== null) {
      store.moveLinks(event, told.entry, "matched");
      yield* logbook.eraseUnchanged(event, READER);
      store.forgetMade(event);
      return told.entry;
    }
    const answer = yield* logbook.correctUnchanged(event, { what: mealTitle(told.meal, told.dish, true), note: told.words }, { by: READER, why });
    store.setHow(event, "matched");
    if (answer === "corrected") store.made({ entry: event, kind: "meal", day, from: "journal" }, at);
    return event;
  }));

/** The entry at `key` moved to `first`, the first of `count` photos of it; whether it was (not when he edited it by hand since). */
export const retimed = (logbook: LogbookEntries["Service"], key: EntryKey, first: number, count: number, why: string): Effect.Effect<boolean> =>
  logbook
    .correctUnchanged(key, { at: { day: calendarDayOf(first), time: timeOfDay(first), timeSource: PHOTO_TIME(first, count) } }, { by: READER, why })
    .pipe(Effect.map((answer) => answer === "corrected"));

/** The entry at `key` titled `what` by his later words; whether it was (not when he or another agent changed it since). */
export const retitled = (logbook: LogbookEntries["Service"], key: EntryKey, what: string, why: string): Effect.Effect<boolean> =>
  logbook.correctUnchanged(key, { what }, { by: READER, why }).pipe(Effect.map((answer) => answer === "corrected"));
