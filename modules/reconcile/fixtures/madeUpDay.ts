// The day reconcile's part of the testing data: a marker in its folder (MADE_UP_FILE) that says the archive is a testing
// one, with the nightly job switched on; and stand-ins for the archive's AI and the look (its local models) over the
// photos module's made-up day (modules/photos/fixtures/madeUpDay.ts: painted photographs, nobody's, each known by its id,
// MADE-UP-DAY-NN), which say of each what the models would of a real day's:
//
// - 00 (10:05) nothing in particular; 02 (16:20) a receipt; 07 (06:55, the day's own morning, as it opens at 06:00) taken during the
//   exercise module's made-up morning run (its fixtures/polar.ts's recentRuns) or nothing;
// - 01 (12:40) a lunch of noodle soup: the journal's made-up day tells of a lunch with friends without naming its dish
//   (modules/journal/fixtures/voiceJournal.ts), so the photo does not match it, and a conflict waits for his answer;
// - 03, 04, 05 (19:05 to 19:12) the dinner the logbook's made-up "Dinner" tells of (modules/logbook/fixtures/logbook.ts),
//   salmon and a salad; 06 (19:45) a dessert taken beside it, the same sitting;
// - 08 (15:40) an afternoon snack nobody described: a meal of photos alone of a kind the reconcile does not log
//   (words.ts's MAY_LOG), so it is in no meal.
//
// Over a testing folder the server runs the real reconcile over that day with these stand-ins as it starts (module.ts),
// so the Events page's Reconcile, an event's sources and the public demo show a day as it is worked, and no AI is needed
// to try it.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import type { DayAi } from "../server/ai.ts";
import type { PhotoKind } from "../server/look.ts";
import { ReconcileStore } from "../server/store.ts";
import { RECONCILE } from "../wire.ts";

/** The marker `npm run testing-data` leaves in the module's folder. */
export const MADE_UP_FILE = "made-up.json";

/** What the stand-ins say of each photo of the made-up day, by its place: its kind, its dish, and the words of food it matches. */
const SAID: ReadonlyArray<{ kind: PhotoKind; dish: string; matches: readonly string[] }> = [
  { kind: "other", dish: "", matches: [] },
  { kind: "meal", dish: "made-up noodle soup", matches: ["noodle"] },
  { kind: "receipt", dish: "", matches: [] },
  { kind: "meal", dish: "made-up miso salmon", matches: ["salmon", "dinner"] },
  { kind: "meal", dish: "made-up green salad", matches: ["salad", "dinner"] },
  { kind: "meal", dish: "made-up miso salmon", matches: ["salmon", "dinner"] },
  { kind: "meal", dish: "made-up lemon tart", matches: ["tart"] },
  { kind: "workout", dish: "", matches: [] },
  { kind: "meal", dish: "made-up fruit plate", matches: ["fruit"] },
];

/** The lunch the journal's made-up day tells of, as the AI would read it: no dish named, so no photo matches it. */
export const MADE_UP_LUNCH = "Lunch with Ada and Bruno was the best part, at the [Larder?].";

/** The stand-ins for the archive's AI over the made-up day. A journal tells of the made-up lunch where it holds its sentence, and of no other meal (the made-up dinner is the logbook's). */
export const madeUpDayAi: DayAi = {
  // The made-up plans' places are all known by name (the plans module's fixtures teach them): none is ever asked.
  places: (_day, plans) => Effect.succeed(plans.map((plan) => ({ planId: plan.id, venue: "", words: [], why: "made up: not asked" }))),
  read: (input) =>
    Effect.sync(() => {
      const journal = input.journals.find((one) => one.text.includes(MADE_UP_LUNCH));
      const meals = journal ? [{ meal: "lunch" as const, dish: "", food: "lunch with friends at the Larder", quote: MADE_UP_LUNCH, time: null, number: null, saidAt: journal.writtenAt }] : [];
      return { meals, plans: [], walks: [] };
    }),
  // A detail is about the event whose title he named, or else makes one of the event he named; one he named none for is asked of him.
  held: (input) =>
    Effect.succeed(input.items.map((item) => {
      const event = input.events.findIndex((one) => `${item.about} ${item.words}`.toLowerCase().includes(one.label.toLowerCase()));
      if (event >= 0) return { event };
      return item.about === "" ? null : { make: "entry" as const, title: item.about };
    })),
  look: (_day, photos, meals) =>
    Effect.sync(() => {
      const found = new Map<string, { kind: PhotoKind; dish: string; scores: Map<number, number> }>();
      for (const photo of photos) {
        const at = /^MADE-UP-DAY-(\d\d)$/.exec(photo.uuid);
        const said = at ? SAID[Number(at[1])] : undefined;
        if (!said) continue;
        const scores = new Map(meals.map((meal, i) => [i, said.matches.some((word) => meal.food.toLowerCase().includes(word)) ? 9 : 2] as const));
        found.set(photo.uuid, { kind: said.kind, dish: said.dish, scores });
      }
      return found;
    }),
};

/** Leaves the marker in the testing folder `dataDir`, and switches the nightly job on in its database (`db`). */
export async function writeMadeUpDay(dataDir: string, db: DatabaseSync): Promise<void> {
  const folder = join(dataDir, "modules", RECONCILE);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, MADE_UP_FILE), `${JSON.stringify({ madeUp: true })}\n`);
  new ReconcileStore(db).setNightly(true);
}

/** Whether the archive's folder `dataDir` is a testing one, by its marker. */
export async function isMadeUp(dataDir: string): Promise<boolean> {
  try {
    return (JSON.parse(await readFile(join(dataDir, "modules", RECONCILE, MADE_UP_FILE), "utf8")) as { madeUp?: unknown }).madeUp === true;
  } catch {
    return false;
  }
}
