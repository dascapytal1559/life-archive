// His answer to a conflict (conflicts.ts, plans.ts), from the Events page's Reconcile or from an agent he answered
// (reconcile_settle), made at once, with no question to the AI; his words with it kept beside it:
//
// - a meal's `one`: the photos are of the meal he described. Photos waiting in no meal join it, matched: the meal he
//   logged, else one made from his journal's words at the photos' first time (logged.ts's fromJournal); a meal of photos
//   alone already on his calendar is given his words (logged.ts's worded);
// - a meal's `two`: the photos are a meal of their own. Photos waiting in no meal are made into it (logged.ts's
//   fromPhotos, titled as the conflict says, "Dinner: tuna salad?"); a meal of photos alone on his calendar stays;
// - a plan's `went` or `missed`: kept as his word on the plan, through the plans module (DayPlans' agentWord), which
//   wins over what his location says from then on.
//
// The answer is kept with the event it is about now. A run again asks nothing of photos in a meal, nor of a plan he
// answered for; a meal he deleted after answering lets its photos go as any deleted meal's does. A photo taken out of
// meals since, or in a meal since, is left where it is, and one deleted from his library since is in none; with no
// photo of it left, nothing is made and the answer is refused.

import { Effect, Option } from "effect";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { DayPlans, LogbookEntries, PhotoPictures } from "../services.ts";
import type { ConflictAnswer } from "../wire.ts";
import { fromJournal, fromPhotos, READER, worded } from "./logged.ts";
import type { Conflict, ReconcileStore } from "./store.ts";

/** Why an answer could not be made. */
export class NotSettled extends Error {}

/** The answers each kind of conflict takes. */
export const ANSWERS: Readonly<Record<Conflict["kind"], readonly ConflictAnswer[]>> = { meal: ["one", "two"], plan: ["went", "missed"] };

/**
 * Makes his `answer` to conflict `id` as the store holds it when this runs (behind any run under way, which may have
 * settled the day again), with his `words` (null for none: an answer on the page); `there` says whether an event is on
 * the calendar still. Fails NotSettled when it cannot be made (the conflict gone, an answer of the other kind, the owning
 * module off, or answered already).
 */
export const settle = (store: ReconcileStore, id: number, answer: ConflictAnswer, words: string | null, there: (entry: EntryKey) => boolean): Effect.Effect<void, NotSettled> =>
  Effect.gen(function* () {
    const conflict = store.conflictAt(id);
    if (conflict === null) return yield* Effect.fail(new NotSettled(`conflict ${id} is gone: the day was worked over again since it was asked; look at the day again`));
    const kept = (answered: boolean) => (answered ? Effect.void : Effect.fail(new NotSettled(`conflict ${id} went while it was answered; look at the day again`)));
    if (conflict.answer !== null) return yield* Effect.fail(new NotSettled(`that conflict was answered already: ${conflict.answer}`));
    if (!ANSWERS[conflict.kind].includes(answer)) return yield* Effect.fail(new NotSettled(`a ${conflict.kind}'s conflict is answered ${ANSWERS[conflict.kind].map((one) => `"${one}"`).join(" or ")}`));
    const now = Date.now();
    const failed = (error: Error) => new NotSettled(error.message);

    if (conflict.kind === "plan") {
      const plans = yield* Effect.serviceOption(DayPlans);
      if (Option.isNone(plans)) return yield* Effect.fail(new NotSettled("the plans module is off, so his word on the plan cannot be kept"));
      const said = words?.trim() || (answer === "went" ? "He said he went (his answer to the day reconcile)." : "He said he did not go (his answer to the day reconcile).");
      yield* plans.value.agentWord({ planId: conflict.told.planId, went: answer === "went" ? "yes" : "no", words: said, saidAt: now }, READER).pipe(Effect.mapError(failed));
      return yield* kept(store.answer(conflict.id, answer, conflict.event, words));
    }

    const logbook = yield* Effect.serviceOption(LogbookEntries);
    if (Option.isNone(logbook)) return yield* Effect.fail(new NotSettled("the logbook is off, so no meal can be made"));
    const writer = { logbook: logbook.value, store, day: conflict.day, at: now };
    const why = answer === "one"
      ? `He said the photos he took on ${conflict.day} are of the ${conflict.told.meal} he described (the day reconcile).`
      : `He said the photos he took on ${conflict.day} are a ${conflict.meal} of their own, not the ${conflict.told.meal} he described (the day reconcile).`;
    const told = conflict.told.entry !== null && !there(conflict.told.entry) ? { ...conflict.told, entry: null } : conflict.told;

    if (conflict.event !== null) {
      const event = answer === "one" ? yield* worded(writer, conflict.event, told, why) : conflict.event;
      return yield* kept(store.answer(conflict.id, answer, event, words));
    }
    const taken = new Set(store.linksOn(conflict.day).filter((link) => link.kind === "meal" && there(link.entry)).map((link) => link.uuid));
    const out = store.keptOut("meal");
    const library = yield* Effect.serviceOption(PhotoPictures);
    const held = Option.isSome(library) ? yield* library.value.missing(conflict.photos.map((photo) => photo.uuid)) : null;
    const gone = new Set(held === null || held.held === 0 ? [] : held.missing);
    const photos = conflict.photos.filter((photo) => !taken.has(photo.uuid) && !out.has(photo.uuid) && !gone.has(photo.uuid));
    if (photos.length === 0) return yield* Effect.fail(new NotSettled("no photo of that conflict is left to answer for: each is in a meal now, taken out of meals, or deleted from his library"));
    const first = Math.min(...photos.map((photo) => photo.taken));
    const event = answer === "one"
      ? (told.entry ?? (yield* fromJournal(writer, told, first, photos.length, why).pipe(Effect.mapError(failed))))
      : (yield* fromPhotos(writer, conflict.meal, conflict.title, photos, "alone", why).pipe(Effect.mapError(failed))).entry;
    yield* kept(store.inOne(() => {
      for (const photo of photos) store.link({ uuid: photo.uuid, kind: "meal", entry: event, day: conflict.day, taken: photo.taken, how: answer === "one" ? "matched" : "alone" }, now);
      return store.answer(conflict.id, answer, event, words);
    }));
  });
