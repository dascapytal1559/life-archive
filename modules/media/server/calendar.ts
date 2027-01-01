// The module's rows in the core's calendar (sdk/server.ts's ModuleEvents; docs/events.md's "The calendar"): each copy
// of a viewing (film_watch) and of a reading (book_read) is a moment on its day, keyed on its origin and the source's
// own id: his own entries under media (watch/<id>, read/<id>), Letterboxd's, Jellyfin's and Audible's copies under
// theirs. His own entry with a time of day (start_here's "Times on anything you log": stated, or time told) is at it,
// with how it is known (timeBasis); a Jellyfin copy is at the time its play began, and an
// Audiobookshelf one at the time it was finished or begun, which the source recorded itself (no timeBasis, as for any
// source's timestamp); every other copy is on its day with no time (fact `timed` false), as a
// workout logged in Rituals with none is. Which copy's time a viewing is shown at is the Films table's (tabs.ts's
// TIME_RANK): a time he stated, else Jellyfin's, else the time he told it. Its facts are what the Films and Books tables
// read (tabs.ts): the title, year and ids the copies are joined by, the rating, the director or authors, the format, and
// the address of the archive's own copy of its poster or cover. A reading is on the day it was finished, or begun while
// it is not. His own entries also keep when he told the archive of them (toldAt). Never his note: a row says only
// whether he left one. Each listen Audiobookshelf recorded (book_sitting) is a moment too, from when it began for as long
// as was listened, with its book's title and cover.

import type { DatabaseSync } from "node:sqlite";
import { timeText, wallClock, type CalendarRow, type ModuleEvents, type OwnerDetail, type TimeBasis } from "life-archive/sdk/server.ts";
import { artUrl, noteUrl } from "../wire.ts";
import { Catalogue, titleKey } from "./catalogue.ts";
import { AUDIOBOOKSHELF, BOOK_KIND, FILM_KIND, JELLYFIN, MEDIA, OWN, SITTING_KIND } from "./db.ts";
import { Diary, gaveTime, type Read, type Sitting, type Watch } from "./diary.ts";
import { noWeb } from "./lookup/web.ts";

/** The sources, as the tables and drawers say them. */
export const ORIGIN_NAMES: Record<string, string> = { [OWN]: "Your diary", letterboxd: "Letterboxd", [JELLYFIN]: "Jellyfin", audible: "Audible", [AUDIOBOOKSHELF]: "Audiobookshelf" };

export const FORMAT_NAMES: Record<string, string> = { print: "Print", ebook: "Ebook", audio: "Audiobook" };

/** The catalogue as the rows read it: no lookups. */
export const readingCatalogue = (db: DatabaseSync) => new Catalogue(db, { web: noWeb, folder: "", tmdb: null, now: Date.now });

/**
 * Where a copy is on its day: at its time of day (his own entry's, with how it is known; a source's that recorded it,
 * with none); else at the day's start, untimed.
 */
function placedOn(day: string, entry: { origin: string; time: string | null; timeBasis: TimeBasis | null; timeSource: string | null }): { at: number; timed: boolean; timeBasis?: TimeBasis; timeSource?: string } {
  if (entry.time === null) return { at: wallClock(day, "00:00"), timed: false };
  return {
    at: wallClock(day, entry.time), timed: true,
    ...(entry.origin !== OWN || entry.timeBasis === null ? {} : { timeBasis: entry.timeBasis }),
    ...(entry.origin !== OWN || entry.timeSource === null ? {} : { timeSource: entry.timeSource }),
  };
}

/** A viewing's copy as its calendar row. */
export function watchRow(watch: Watch, catalogue: Catalogue): CalendarRow {
  const film = watch.filmId === null ? null : catalogue.film(watch.filmId);
  const own = watch.origin === OWN;
  const placed = placedOn(watch.day, watch);
  return {
    module: MEDIA, origin: watch.origin, nativeId: watch.nativeId, shape: "moment", kind: FILM_KIND, subkind: watch.rewatch ? "rewatch" : "first",
    at: placed.at, atEnd: null, day: watch.day,
    self: true, direction: null, size: own ? (watch.note === "" ? null : watch.note.length) : watch.reviewChars, hasContent: own && watch.note !== "", people: [],
    facts: {
      title: film?.title ?? watch.title, title_key: titleKey(watch.title), year: watch.year ?? film?.year ?? null, tmdb: watch.tmdb ?? film?.tmdb ?? null,
      rating: watch.rating, liked: watch.liked, directors: film && film.directors.length > 0 ? film.directors.join(", ") : null,
      poster: film?.posterFile ? artUrl(film.posterFile) : null, film: film?.id ?? null, runtime: film?.runtimeMinutes ?? null, timed: placed.timed,
    },
    summary: null,
    // His own entry was told to the archive, so it keeps when, and how its time is known; a source's copy is that source's record.
    ...(own ? { toldAt: watch.loggedAt } : {}),
    ...(placed.timeBasis === undefined ? {} : { timeBasis: placed.timeBasis }),
    ...(placed.timeSource === undefined ? {} : { timeSource: placed.timeSource }),
  };
}

/** A reading's copy as its calendar row: on the day it was finished, or begun while it is not. */
export function readRow(read: Read, catalogue: Catalogue): CalendarRow {
  const book = read.bookId === null ? null : catalogue.book(read.bookId);
  const edition = read.asin === null ? null : catalogue.audiobook(read.asin);
  const day = (read.finished ?? read.started)!;
  const own = read.origin === OWN;
  const cover = edition?.coverFile ?? book?.coverFile ?? null;
  const placed = placedOn(day, read);
  const shelfItem = read.format === "audio" ? catalogue.shelfItem(read.asin, read.title) : null;
  const authors = read.authors.length > 0 ? read.authors : (book?.authors ?? edition?.authors ?? []);
  return {
    module: MEDIA, origin: read.origin, nativeId: read.nativeId, shape: "moment", kind: BOOK_KIND, subkind: read.format,
    at: placed.at, atEnd: null, day,
    self: true, direction: null, size: own && read.note !== "" ? read.note.length : null, hasContent: own && read.note !== "", people: [],
    facts: {
      title: book?.title ?? read.title, title_key: titleKey(read.title), authors: authors.length > 0 ? authors.join(", ") : null, asin: read.asin,
      format: read.format, started: read.started, finished: read.finished, rating: read.rating,
      narrators: edition && edition.narrators.length > 0 ? edition.narrators.join(", ") : null, length_minutes: edition?.lengthMinutes ?? null,
      listened_minutes: read.listenedMinutes, cover: cover ? artUrl(cover) : null, book: book?.id ?? null, timed: placed.timed,
      // Left out while his server holds no such audiobook, as every row was before he had one.
      ...(shelfItem === null ? {} : { shelf_item: shelfItem }),
    },
    summary: null,
    ...(own ? { toldAt: read.loggedAt } : {}),
    ...(placed.timeBasis === undefined ? {} : { timeBasis: placed.timeBasis }),
    ...(placed.timeSource === undefined ? {} : { timeSource: placed.timeSource }),
  };
}

/** One listen as its calendar row, its book as `read`, the copy it is a listen of, has it (looked up, perhaps). */
export function sittingRow(sitting: Sitting, read: Read | null, catalogue: Catalogue): CalendarRow {
  const of = read === null ? null : readRow(read, catalogue).facts;
  const at = wallClock(sitting.day, sitting.time);
  return {
    module: MEDIA, origin: sitting.origin, nativeId: sitting.nativeId, shape: "moment", kind: SITTING_KIND, subkind: null,
    at, atEnd: at + sitting.minutes * 60_000, day: sitting.day,
    self: true, direction: null, size: null, hasContent: false, people: [],
    facts: {
      title: of?.title ?? sitting.title, authors: of?.authors ?? null, cover: of?.cover ?? null, minutes: sitting.minutes,
      shelf_item: of?.shelf_item ?? catalogue.shelfItem(null, sitting.title),
    },
    summary: null,
  };
}

/** The rows of every audiobook read, and of every sitting: what the server's shelf is on. */
export function audiobookRows(diary: Diary, catalogue: Catalogue): CalendarRow[] {
  const reads = diary.reads().filter((read) => read.format === "audio");
  const byKey = new Map(reads.map((read) => [`${read.origin}/${read.nativeId}`, read]));
  return [...reads.map((read) => readRow(read, catalogue)), ...diary.sittings().map((sitting) => sittingRow(sitting, byKey.get(`${sitting.origin}/${sitting.book}`) ?? null, catalogue))];
}

/** Every row the module pushes: each copy of each viewing and reading, and each sitting. */
export function mediaRows(db: DatabaseSync): CalendarRow[] {
  const diary = new Diary(db);
  const catalogue = readingCatalogue(db);
  return [...diary.watches().map((watch) => watchRow(watch, catalogue)), ...diary.reads().filter((read) => read.format !== "audio").map((read) => readRow(read, catalogue)), ...audiobookRows(diary, catalogue)];
}

/**
 * The module's answers for its rows: nobody is on one; a drawer says the film's or book's detail (which sources keep a
 * copy is its table's Kept in), whether Letterboxd still lacks a viewing of his, and offers his note.
 */
export function mediaEvents(db: DatabaseSync): ModuleEvents {
  const diary = new Diary(db);
  const catalogue = readingCatalogue(db);
  return {
    labelPeople: () => ({}),
    detail: (kind, origin, nativeId): OwnerDetail | null => {
      if (kind === FILM_KIND) {
        const watch = diary.watchByKey(origin, nativeId);
        if (!watch) return null;
        const film = watch.filmId === null ? null : catalogue.film(watch.filmId);
        const copies = [watch, ...diary.copiesOf(watch)];
        return {
          more: [
            ...(film?.runtimeMinutes ? [{ label: "Length", kind: "duration" as const, value: film.runtimeMinutes * 60 }] : []),
            ...(own(watch) && !copies.some((copy) => copy.origin === "letterboxd") ? [{ label: "Letterboxd", kind: "text" as const, value: "Not there yet: in the import file" }] : []),
            ...playedOnJellyfin(copies),
            ...(film?.letterboxd ? [{ label: "On Letterboxd", kind: "text" as const, value: `letterboxd.com/film/${film.letterboxd}/` }] : []),
          ],
          views: [],
          ...(own(watch) && watch.note !== "" ? { read: { label: "Show the note", url: noteUrl("film", watch.id) } } : {}),
        };
      }
      if (kind === BOOK_KIND) {
        const read = diary.readByKey(origin, nativeId);
        if (!read) return null;
        const book = read.bookId === null ? null : catalogue.book(read.bookId);
        const edition = read.asin === null ? null : catalogue.audiobook(read.asin);
        return {
          more: [
            ...(read.started ? [{ label: "Begun", kind: "text" as const, value: read.started }] : []),
            ...(book?.pages ? [{ label: "Pages", kind: "count" as const, value: book.pages }] : []),
            ...(edition?.version ? [{ label: "Edition", kind: "text" as const, value: `${edition.version}${edition.publisher ? `, ${edition.publisher}` : ""} (${edition.asin})` }] : []),
            ...(read.listenedMinutes ? [{ label: "Listened", kind: "duration" as const, value: read.listenedMinutes * 60 }] : []),
          ],
          views: [],
          ...(own(read) && read.note !== "" ? { read: { label: "Show the note", url: noteUrl("book", read.id) } } : {}),
        };
      }
      if (kind === SITTING_KIND) return { more: [], views: [] };
      return null;
    },
    rows: () => mediaRows(db),
  };
}

const own = (entry: { origin: string }) => entry.origin === OWN;

/**
 * When Jellyfin played the viewing, for its drawer: the time each of its plays began, and whether that is the time the
 * viewing is shown at (none stated by him) or one he stated stands.
 */
function playedOnJellyfin(copies: readonly Watch[]): Array<{ label: string; kind: "text"; value: string }> {
  const times = copies
    .filter((copy) => copy.origin === JELLYFIN && copy.time !== null)
    .map((copy) => wallClock(copy.day, copy.time!))
    .sort((a, b) => a - b)
    .map((at) => timeText(at));
  if (times.length === 0) return [];
  const gave = copies.some(gaveTime);
  return [{ label: "On Jellyfin", kind: "text", value: `Began ${times.join(", ")}${gave ? "; the time you gave is kept" : ", the time it is shown at"}` }];
}
