// What a run asks: its three questions to the archive's AI, which hold no picture (read.ts: his journals' words;
// places.ts: the words naming his plans' venues; heldQuestion.ts: the event each detail of his holding list is about), and its look at his photos, on this machine's own models alone (look.ts); or
// stand-ins for all of them: the testing data's (../fixtures/madeUpDay.ts) and a test's. Each question put to the
// archive's AI is counted (counted), so a run keeps how many it asked; the look asks it nothing.

import { Data, Effect } from "effect";
import type { Ai } from "life-archive/sdk/server.ts";
import type { UnplacedPlan, VenueWords } from "../services.ts";
import { heldFrom, heldQuestion, type HeldAnswer, type HeldInput } from "./heldQuestion.ts";
import type { Look } from "./look.ts";
import { placesFrom, placesQuestion } from "./places.ts";
import { wordsFrom, wordsQuestion, type WordsInput, type WordsRead } from "./read.ts";

/** A question the AI could not answer, or answered so it could not be read: what failed, never what it was reading. */
export class AiFailed extends Data.TaggedError("AiFailed")<{ readonly message: string }> {}

/** What a run asks: its words read, its photos looked at, the words naming the venues of its plans the plans module cannot place, and the event each detail he told is about. */
export interface DayAi {
  /** For each plan, the words of its title, location or his words that name its venue ("" when none, or not sure). */
  readonly places: (day: string, plans: readonly UnplacedPlan[]) => Effect.Effect<readonly VenueWords[], AiFailed>;
  readonly read: (input: WordsInput) => Effect.Effect<WordsRead, AiFailed>;
  /** What each detail of his holding list is, in their order: an event of the day, a new one, or neither (held.ts). */
  readonly held: (input: HeldInput) => Effect.Effect<readonly HeldAnswer[], AiFailed>;
  /** Each photo's look, by id, on this machine's models (look.ts); the meals he described numbered as given. */
  readonly look: Look;
}

const failed = (error: unknown): AiFailed => new AiFailed({ message: error instanceof Error ? error.message : String(error) });

/** The questions put to `ai`, the installation's adapter, and the photos looked at by `look`, this machine's models. */
export function aiDay(ai: Ai, look: Look): DayAi {
  const ask = (question: Parameters<Ai["ask"]>[0]) => Effect.tryPromise({ try: () => ai.ask(question), catch: failed });
  return {
    read: (input) => ask(wordsQuestion(input)).pipe(Effect.flatMap((answer) => Effect.try({ try: () => wordsFrom(answer, input), catch: failed }))),
    places: (day, plans) => ask(placesQuestion(day, plans)).pipe(Effect.flatMap((answer) => Effect.try({ try: () => placesFrom(answer, plans), catch: failed }))),
    held: (input) => ask(heldQuestion(input)).pipe(Effect.flatMap((answer) => Effect.try({ try: () => heldFrom(answer, input), catch: failed }))),
    look,
  };
}

/** `day` with each question it would put to the archive's AI counted in `asked`: one for the words, one for the places, one for his holding list; the look is none. */
export const counted = (day: DayAi, asked: { calls: number }): DayAi => ({
  read: (input) => Effect.suspend(() => (asked.calls++, day.read(input))),
  places: (on, plans) => Effect.suspend(() => (asked.calls++, day.places(on, plans))),
  held: (input) => Effect.suspend(() => (asked.calls++, day.held(input))),
  look: day.look,
});
