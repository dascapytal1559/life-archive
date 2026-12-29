// The walks his journal tells of, confirmed from his phone's (run.ts): the captain's choice of 10 December 2026, "ok" to
// "Location history suggests a walk from the phone's walking motion, and the reconcile confirms it when your journal
// says you walked, never inventing one without phone data", after asking of his journal's walk of 9 December "Did we get
// the walk in?". His words of that day on what the reconcile may log: "we should only have walks and events and lunch
// or dinner".
//
// So a walk is never made from his words: it is the location history's, which writes a walk by itself when his phone's
// motion and its location agree, and asks him of one only where the phone kept too few locations to say (its
// WalksAndRides service). A run says yes to one he is asked of, as he would on his calendar, when his journal for the
// day says he walked and the archive's AI matched his words to that walk by its time (read.ts). A walk his journal tells
// of that his phone did not record is left alone; one he said was neither walk nor ride is left as he said; and one his
// journal does not tell of stays asked, for him. A walk so confirmed, or written already, keeps his sentence as its
// source (an `exercise` fact, keyed as the exercise module keeps a walk of the location history's).

import { Effect, Option } from "effect";
import { WalksAndRides, type ToldWalk } from "../services.ts";
import type { RunCounts } from "../wire.ts";
import type { ReadWalk } from "./read.ts";
import type { Fact } from "./store.ts";

/** The origin of a walk or ride of the location history's, as the exercise module keys it (its services.ts's TRIP_ORIGIN). */
export const WALK_ORIGIN = "location-history";

/** The calendar's key of the workout a walk `id` is kept as. */
export const walkEntry = (id: string) => ({ module: "exercise", origin: WALK_ORIGIN, nativeId: id });

/** The longest of his sentences a walk's source keeps. */
const QUOTE_MOST = 300;

/** The walks his phone recorded that began in [from, to), however each stands; none with the location history off. */
export const walksRecorded = (from: number, to: number): Effect.Effect<readonly ToldWalk[]> =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(WalksAndRides);
    return Option.isSome(service) ? yield* service.value.walks(from, to) : [];
  });

/**
 * Confirms each walk of `walks` that his journal's words tell of (`said`) and that he is still asked of, counting each in
 * `counts.walks`; adds his sentence as the source of each so confirmed, or written already, to `facts`.
 */
export const confirmWalks = (work: { readonly said: readonly ReadWalk[]; readonly walks: readonly ToldWalk[]; readonly counts: { -readonly [K in keyof RunCounts]: RunCounts[K] }; readonly facts: Fact[] }): Effect.Effect<void> =>
  Effect.gen(function* () {
    const service = yield* Effect.serviceOption(WalksAndRides);
    if (Option.isNone(service)) return;
    for (const said of work.said) {
      const walk = work.walks.find((one) => one.id === said.id);
      if (!walk || walk.standing === "neither") continue;
      if (walk.standing === "asked") {
        if (!(yield* service.value.confirm(walk.id))) continue;
        work.counts.walks++;
      }
      const words = said.quote.length > QUOTE_MOST ? `${said.quote.slice(0, QUOTE_MOST - 1)}…` : said.quote;
      work.facts.push({ entry: walkEntry(walk.id), kind: "exercise", source: "journal", ref: said.journalDay, role: "identity", taken: null, how: "said", words: `his journal: ${words}` });
    }
  });
