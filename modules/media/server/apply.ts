// How the module's connectors' imports land (module.ts's `connectors`, sdk/server.ts's ModuleConnectors): the core's
// host runs letterboxd-rss, letterboxd-export, audible-export, jellyfin and audiobookshelf, checks every event they write (each of the module's
// kinds by its own check, events.ts), and hands each import's (or each live batch's) events here, its own and the
// tallies, inside its transaction of the module's database. Each
// `film-watch` is a copy of a viewing (diary.ts's copyWatch), its film the catalogue's by TMDB's id (one the catalogue
// has not looked up is kept as the copy names it), but for one he took out, which stays out; each `book-read` a copy of a
// reading, its edition the catalogue's by ASIN when it knows it; each `book-sitting` a listen of one; a `book-shelf` the
// books his server holds, which every audiobook's row says its own of (shelf.ts). Nothing is looked up here: an import
// never waits on the web (editions.ts looks Audiobookshelf's up after). What changed comes back as
// calendar rows (calendar.ts), which the core pushes once the transaction has committed.

import type { DatabaseSync } from "node:sqlite";
import { emptyCounts, type AppliedSource, type CalendarRow, type HandedEvent, type ImportCounts } from "life-archive/sdk/server.ts";
import { BOOK_READ, BOOK_SHELF, BOOK_SITTING, FILM_WATCH, type MediaEvent } from "../events.ts";
import { audiobookRows, readingCatalogue, readRow, sittingRow, watchRow } from "./calendar.ts";
import { Diary, type Written } from "./diary.ts";
import { keepShelf } from "./shelf.ts";

/** Applies one import's events to the diary on `db`, in the caller's transaction: the counts, and the calendar rows of what changed. */
export function applyMedia(events: Iterable<HandedEvent<MediaEvent>>, db: DatabaseSync, source: AppliedSource): { counts: ImportCounts; rows: CalendarRow[] } {
  const counts = emptyCounts();
  const diary = new Diary(db);
  const catalogue = readingCatalogue(db);
  const rows: CalendarRow[] = [];
  const tally = (kind: string, written: Written) => {
    const bucket = (counts.events[kind] ??= { added: 0, updated: 0, unchanged: 0 });
    bucket[written]++;
  };
  let shelved = false;
  for (const event of events) {
    switch (event.kind) {
      case FILM_WATCH: {
        if (diary.tookOut(source.platform, event.id)) {
          tally("film_watch", "unchanged");
          break;
        }
        const film = catalogue.filmOfCopy({ title: event.title, year: event.year ?? null, tmdb: event.tmdb ?? null, letterboxd: event.letterboxd ?? null });
        const { watch, written } = diary.copyWatch(source.platform, event, film.id, source.id, source.seenAt);
        tally("film_watch", written);
        if (written !== "unchanged") rows.push(watchRow(watch, catalogue));
        break;
      }
      case BOOK_READ: {
        const edition = event.asin === undefined ? null : catalogue.audiobook(event.asin);
        const { read, written } = diary.copyRead(source.platform, event, edition?.bookId ?? null, source.id, source.seenAt);
        tally("book_read", written);
        // Its sittings' rows are of its book too.
        if (written !== "unchanged") rows.push(readRow(read, catalogue), ...diary.sittingsOf(read).map((sitting) => sittingRow(sitting, read, catalogue)));
        break;
      }
      case BOOK_SITTING: {
        const { sitting, written } = diary.copySitting(source.platform, event, source.id, source.seenAt);
        tally("book_sitting", written);
        if (written !== "unchanged") rows.push(sittingRow(sitting, diary.readByKey(sitting.origin, sitting.book), catalogue));
        break;
      }
      case BOOK_SHELF:
        if (keepShelf(db, event.books)) shelved = true;
        break;
      case "tally":
        counts.tallies[event.name] = (counts.tallies[event.name] ?? 0) + event.count;
        break;
    }
  }
  // A book come to the server, or gone from it, changes the link of each reading and sitting of it, whoever kept them.
  if (shelved) rows.push(...audiobookRows(diary, catalogue));
  return { counts, rows };
}

/** What the diary holds now that each connector first brought, for the Sources tab. */
export function broughtMedia(db: DatabaseSync): Array<{ connector: string; kind: string; count: number }> {
  return db
    .prepare(
      `SELECT s.connector, 'film_watch' AS kind, count(*) AS count FROM film_watch w JOIN source s ON s.id = w.first_source_id GROUP BY s.connector
       UNION ALL SELECT s.connector, 'book_read' AS kind, count(*) AS count FROM book_read r JOIN source s ON s.id = r.first_source_id GROUP BY s.connector
       UNION ALL SELECT s.connector, 'book_sitting' AS kind, count(*) AS count FROM book_sitting b JOIN source s ON s.id = b.first_source_id GROUP BY s.connector`,
    )
    .all() as Array<{ connector: string; kind: string; count: number }>;
}
