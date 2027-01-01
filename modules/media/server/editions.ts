// The editions of the books Audiobookshelf recorded him listening to, looked up in Audible's catalogue after each came
// (an import waits on no lookup, apply.ts): the module's own work while the server runs (module.ts's `work`). A copy
// with an ASIN has that edition looked up; one with none, the edition of its title and author whose length is the
// server's copy's, since one title has audiobooks of different lengths and casts, and is left without when none is.
// An edition found gives the copy its ASIN, narrator, length and cover, and its rows are pushed again, its sittings'
// with it. What is waiting is read from the database each minute, a small read of its own, so an import by hand in
// another process is found too; a lookup that failed (the web down) is tried again an hour later, and a book no edition
// was found for not until the server starts again.

import type { DatabaseSync } from "node:sqlite";
import { Duration } from "effect";
import { Clock, Effect, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { readingCatalogue, readRow, sittingRow } from "./calendar.ts";
import { Catalogue, type Audiobook, type Looking } from "./catalogue.ts";
import { AUDIOBOOKSHELF } from "./db.ts";
import { Diary, type Read } from "./diary.ts";
import { shelfMinutes } from "./shelf.ts";

const LOOK_EVERY_MS = 60_000;
const FAILED_WAIT_MS = 60 * 60_000;

/** The edition of `editions` that is `minutes` long, within two in a hundred (at least three minutes): the nearest, or null. */
export function editionOfLength(editions: readonly Audiobook[], minutes: number | null): Audiobook | null {
  if (minutes === null) return null;
  const off = (edition: Audiobook) => Math.abs((edition.lengthMinutes ?? Infinity) - minutes);
  const nearest = [...editions].sort((a, b) => off(a) - off(b))[0];
  return nearest !== undefined && off(nearest) <= Math.max(3, minutes * 0.02) ? nearest : null;
}

/** Audiobookshelf's copies with no edition yet, but for those in `none`. */
const waiting = (db: DatabaseSync, none: ReadonlySet<string>): Read[] =>
  (db.prepare("SELECT id FROM book_read r WHERE origin = ? AND (asin IS NULL OR NOT EXISTS (SELECT 1 FROM audiobook a WHERE a.asin = r.asin)) ORDER BY id").all(AUDIOBOOKSHELF) as Array<{ id: number }>)
    .map(({ id }) => new Diary(db).read(id)!)
    .filter((read) => !none.has(keyOf(read)));

const keyOf = (read: Read) => `${read.nativeId} ${read.asin ?? ""} ${read.title}`;

/** Looks up the edition of each copy waiting for one, pushing its rows again; `none` gains each found to have none. Whether a lookup failed. */
export async function lookEditionsUp(db: DatabaseSync, looking: Looking, calendar: Pick<ModuleCalendar, "push">, none: Set<string>): Promise<boolean> {
  const catalogue = new Catalogue(db, looking);
  const diary = new Diary(db);
  for (const read of waiting(db, none)) {
    const asked = read.asin === null ? await catalogue.findAudiobooks(read.title, read.authors[0] ?? null, null) : await catalogue.findAudiobook(read.asin, null);
    if (asked.failed !== null) return true;
    const edition = Array.isArray(asked.found) ? editionOfLength(asked.found, shelfMinutes(db, read.nativeId)) : (asked.found as Audiobook | null);
    if (edition === null) {
      none.add(keyOf(read));
      continue;
    }
    db.prepare("UPDATE book_read SET asin = coalesce(asin, ?), book_id = coalesce(book_id, ?) WHERE id = ?").run(edition.asin, edition.bookId, read.id);
    const kept = diary.read(read.id)!;
    const rows = readingCatalogue(db);
    calendar.push([readRow(kept, rows), ...diary.sittingsOf(kept).map((sitting) => sittingRow(sitting, kept, rows))]);
  }
  return false;
}

/** Looks editions up for as long as the server runs. */
export const editionsWatch = (db: DatabaseSync, looking: Looking, calendar: Pick<ModuleCalendar, "push">): Effect.Effect<void> =>
  Effect.gen(function* () {
    const none = new Set<string>();
    let notBefore = 0;
    while (true) {
      const now = yield* Clock.currentTimeMillis;
      if (now >= notBefore) {
        const failed = yield* Effect.promise(() => lookEditionsUp(db, looking, calendar, none).catch((error: unknown) => (console.error(`[media] editions not looked up: ${(error as Error).message}`), true)));
        if (failed) notBefore = now + FAILED_WAIT_MS;
      }
      yield* Effect.sleep(Duration.millis(LOOK_EVERY_MS));
    }
  });
