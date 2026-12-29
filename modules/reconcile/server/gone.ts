// Photos he deleted from his Photos library leave their events (by the captain's word of 1 December 2026: "sometimes I
// might also delete photos from my iCloud. They would get automatically deleted from the events right that would be
// intended"). Each time a load of the library changes what it holds, and before each run, every photo the store names
// that the library no longer shows (deleted, or in its Recently Deleted) is taken out of its events and facts, and
// nothing of it is kept. A photo the Photos page leaves out (hidden, a screenshot) is still in the library and stays.
//
// A meal the reconcile made from photos alone that has no photo left is erased with them, as the Events page's Delete
// erases an entry, while nobody has changed it (the logbook's eraseUnchanged: one he edited is his now, and stays); so
// is one whose last photo he took out. A meal from his journal, one he logged, and a workout stay, whatever photos they
// lose.
//
// A meal the reconcile made of a kind it may no longer log (words.ts's MAY_LOG: lunch and dinner alone, by the captain's
// word of 10 December 2026) is erased as a run of its day begins (eraseUnallowed), the same way, with its photos taken
// out of it, while nobody has changed it; one edited since is his, and stays with its photos.
//
// A look that would take out more than half of every photo named (and more than MOST_AT_ONCE) is taken for a library
// read wrong, or another library, and takes out nothing: the server's log says so, and
// `npm run module -- reconcile gone --force` takes them out when he meant it.

import { Effect, Option } from "effect";
import { LogbookEntries, PhotoPictures, type LoggedEntry } from "../services.ts";
import { mealOfEntry } from "./described.ts";
import { READER } from "./logged.ts";
import type { ReconcileStore } from "./store.ts";
import { mayLog } from "./words.ts";

/** How many photos one look takes out whatever share of the whole they are. */
export const MOST_AT_ONCE = 10;

/** What a look did: how many photos it took out, and of the meals made from photos alone left empty, how many it erased and how many it kept (his now); or why it took out nothing. */
export type GoneReport = { readonly dropped: number; readonly erased: number; readonly kept: number } | { readonly skipped: string };

/**
 * The meals the reconcile made from photos alone that hold no photo now, each erased while nobody has changed it, else
 * kept as his; each forgotten as made either way. With the logbook off, left for a look when it is on.
 */
export const settleMade = (store: Pick<ReconcileStore, "madeEmpty" | "forgetMade">): Effect.Effect<{ erased: number; kept: number }> =>
  Effect.gen(function* () {
    const counts = { erased: 0, kept: 0 };
    const logbook = yield* Effect.serviceOption(LogbookEntries);
    if (Option.isNone(logbook)) return counts;
    for (const made of store.madeEmpty()) {
      const answer = yield* logbook.value.eraseUnchanged(made.entry, READER);
      if (answer === "erased") counts.erased++;
      if (answer === "kept") counts.kept++;
      store.forgetMade(made.entry);
    }
    return counts;
  });

/**
 * The meals among `entries` the reconcile made of a kind it may no longer log (words.ts's MAY_LOG), known by the label
 * it gave each ("Snack: salad?"), each erased while nobody has changed it, its photos taken out of their events with it
 * so a run looks at them again as any other's; one edited since is his now, and stays with its photos. Each is forgotten
 * as made either way. Answers how many it erased.
 */
export const eraseUnallowed = (
  logbook: LogbookEntries["Service"],
  store: Pick<ReconcileStore, "madeOf" | "linksOf" | "dropPhotos" | "forgetMade">,
  entries: readonly LoggedEntry[],
): Effect.Effect<number> =>
  Effect.gen(function* () {
    let erased = 0;
    for (const entry of entries) {
      if (store.madeOf(entry.key) === null || mayLog(mealOfEntry(entry))) continue;
      const photos = store.linksOf([entry.key]).map((link) => link.uuid);
      const answer = yield* logbook.eraseUnchanged(entry.key, READER);
      if (answer === "erased") erased++;
      if (answer !== "kept") store.dropPhotos(photos);
      store.forgetMade(entry.key);
    }
    return erased;
  });

/**
 * Takes every photo the library of the last load no longer shows out of its events, then settles the meals left empty
 * (settleMade). Null while no load of a library is held (none since the server started, the made-up library, or the
 * photos module off): nothing is known gone then. With `force`, past the guard against a library read wrong.
 */
export const dropGone = (store: Pick<ReconcileStore, "photoIds" | "dropPhotos" | "madeEmpty" | "forgetMade">, force = false): Effect.Effect<GoneReport | null> =>
  Effect.gen(function* () {
    const photos = yield* Effect.serviceOption(PhotoPictures);
    if (Option.isNone(photos)) return null;
    const named = store.photoIds();
    const library = yield* photos.value.missing(named);
    if (library === null) return null;
    if (library.held === 0) return { skipped: "the library read holds no item at all, so nothing was taken out" };
    const gone = library.missing;
    if (!force && gone.length > MOST_AT_ONCE && gone.length * 2 > named.length) {
      return { skipped: `${gone.length} of the ${named.length} photos in events are not in the library read, too many at once to be photos deleted, so none was taken out; \`npm run module -- reconcile gone --force\` takes them out` };
    }
    store.dropPhotos(gone);
    return { dropped: gone.length, ...(yield* settleMade(store)) };
  });

/** A look's line for the server's log, or null for one that did nothing worth a line. */
export function goneLine(report: GoneReport | null): string | null {
  if (report === null) return null;
  if ("skipped" in report) return `photos gone from the library: ${report.skipped}`;
  if (report.dropped === 0 && report.erased === 0 && report.kept === 0) return null;
  return `photos gone from the library: ${report.dropped} taken out of their events, ${report.erased} meals made from photos alone erased with them, ${report.kept} kept as edited`;
}
