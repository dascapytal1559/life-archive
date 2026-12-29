// The rankings module's made-up data, for its tests, `npm run testing-data` and the public demo: one board, Fish, of a
// dozen fish, ranked S to E by the made-up owner (you) and by a made-up friend, Mira, a few days apart, each torn
// between two tiers here and there, with a few words on some, and each leaving one fish not ranked yet. Made up, as
// everything in a fixture must be: never a real person's ranking or name.

import type { DatabaseSync } from "node:sqlite";
import { addDays, dayKey } from "life-archive/sdk/server.ts";
import { Rankings } from "../server/store.ts";

/** The made-up friend who ranked the fish too. */
export const MADE_UP_RANKER = "Mira";

/** The made-up fish, in the order added. */
export const MADE_UP_FISH = [
  "Tuna sashimi", "Kingfish", "Salmon", "Flathead", "Snapper", "Barramundi", "Whiting", "Trout", "Cod", "Mackerel", "Sardines", "Eel",
] as const;

type Fish = (typeof MADE_UP_FISH)[number];

/** A made-up ranking: each tier's fish as told, a fish as [its name, the tier it was torn with, a note] where it has either. */
type MadeUpRanking = Record<string, ReadonlyArray<Fish | readonly [Fish, string | null, string | null]>>;

const YOURS: MadeUpRanking = {
  S: ["Tuna sashimi", "Kingfish"],
  A: ["Salmon", ["Flathead", "B", null]],
  B: ["Snapper", "Barramundi", ["Whiting", "C", "only crumbed"]],
  C: ["Trout", "Cod"],
  D: [["Mackerel", null, "too oily"]],
  E: ["Eel"],
};

const MIRA: MadeUpRanking = {
  S: ["Salmon", "Sardines"],
  A: ["Tuna sashimi", ["Mackerel", "B", null]],
  B: ["Kingfish", "Trout", "Cod"],
  C: [["Snapper", "B", null], "Flathead"],
  D: ["Whiting", ["Barramundi", null, "tastes of mud"]],
};

/** Writes the made-up Fish board into the module's database: you ranked it five days before `now`, Mira two days before. */
export function writeMadeUpRankings(db: DatabaseSync, now = Date.now()): void {
  const rankings = new Rankings(db);
  const today = dayKey(now);
  rankings.addBoard("fish", "Fish");
  const ids = new Map(MADE_UP_FISH.map((fish) => [fish, rankings.addItem("fish", fish).id]));
  const rank = (name: string | null, ranking: MadeUpRanking, day: string) => {
    const ranker = rankings.beginBy("fish", name, day);
    for (const [tier, fish] of Object.entries(ranking)) {
      for (const one of fish) {
        const [item, between, note] = typeof one === "string" ? [one, null, null] : one;
        rankings.place({ board: "fish", ranker, item: ids.get(item)!, tier, between, note }, day);
      }
    }
  };
  rank(null, YOURS, addDays(today, -5));
  rank(MADE_UP_RANKER, MIRA, addDays(today, -2));
}
