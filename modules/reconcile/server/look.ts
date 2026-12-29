// The run's look at his photos, on this machine alone (models.ts: the photos module's morning pass's two local models,
// by the captain's word of 6 December 2026): no picture of his camera roll goes to the archive's AI or to any other
// model off this machine.
//
// 1. SigLIP2 sorts every picture of the look into its kind (a meal, a workout, a place or an outing, a receipt or a
//    ticket, people together, or something else);
// 2. Gemma looks again at each SigLIP2 took for a meal: whether it is one and what its dish is (one it finds no meal in
//    is the nearest kind SigLIP2 saw that is no meal), and, for a meal, how well it shows each meal he described that it
//    may be of by when it was taken (decide.ts's candidates), 0 (another dish) to 10 (this dish).
//
// Gemma is started only when SigLIP2 found a meal, and both are stopped as the look ends. Where the models are not on
// this machine the look says so (ModelsMissing, with what is missing) and the run leaves the photos it would have looked at
// where they are (run.ts); it never asks the archive's AI instead.
//
// Of what the models say of a picture, only the dish of a photo taken for a meal is kept, in a meal's title ("Lunch:
// noodle soup?"); the rest goes back to the run alone (run.ts), never to a log or the store.

import { Effect } from "effect";
import type { Picture } from "../services.ts";
import { candidates } from "./decide.ts";
import { ModelsMissing, type LookFailed, type LookModels, type PhotoKind } from "./models.ts";
import type { Meal } from "./words.ts";

export { LookFailed, ModelsMissing, type PhotoKind } from "./models.ts";

/** A photo looked at: its id, when it was taken, and its small picture. */
export interface LookPhoto {
  readonly uuid: string;
  readonly taken: number;
  readonly picture: Picture;
}

/** A meal he described, as the look scores the photos against it: which meal, its food, the time he gave. */
export interface LookMeal {
  readonly meal: Meal;
  readonly food: string;
  readonly time: string | null;
}

/** What the look made of one photo: its kind, a meal's dish ("" for none), and how well a meal photo shows each meal he described it may be of, by the meal's place. */
export interface PhotoLook {
  readonly kind: PhotoKind;
  readonly dish: string;
  readonly scores: ReadonlyMap<number, number>;
}

/** The look at the photos of a day, beside the meals he described (numbered as given). */
export type Look = (day: string, photos: readonly LookPhoto[], meals: readonly LookMeal[]) => Effect.Effect<ReadonlyMap<string, PhotoLook>, LookFailed | ModelsMissing>;

/** The look through the models `modelsNow` finds at each look (so models put in place need no restart): SigLIP2 over every photo, Gemma over those it took for a meal. */
export const localLook =
  (modelsNow: () => LookModels): Look =>
  (day, photos, meals) =>
    Effect.gen(function* () {
      const found = new Map<string, PhotoLook>();
      if (photos.length === 0) return found;
      const models = modelsNow();
      if (models.missing !== null) return yield* new ModelsMissing({ message: models.missing });
      const sorted = yield* models.sort(photos.map((photo) => photo.picture));
      const toMeals: Array<{ photo: LookPhoto; notMeal: PhotoKind }> = [];
      photos.forEach((photo, at) => {
        const said = sorted[at]!;
        if (said.kind === "meal") toMeals.push({ photo, notMeal: said.notMeal });
        else found.set(photo.uuid, { kind: said.kind, dish: "", scores: new Map() });
      });
      if (toMeals.length === 0) return found;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const gemma = yield* models.looker;
          for (const { photo, notMeal } of toMeals) {
            const look = yield* gemma.look(photo.picture);
            if (!look.meal) {
              found.set(photo.uuid, { kind: notMeal, dish: "", scores: new Map() });
              continue;
            }
            const scores = new Map<number, number>();
            for (const at of candidates(day, photo, meals)) scores.set(at, yield* gemma.score(photo.picture, meals[at]!.meal, meals[at]!.food));
            found.set(photo.uuid, { kind: "meal", dish: look.dish, scores });
          }
        }),
      );
      return found;
    });
