// Logging a film or a book from his words, the one path `npm run module -- media watch|read` (cli.ts, through entries.ts) and the agents'
// media_log (agents.ts) both take: the film or book looked up (the catalogue's, else the web's; catalogue.ts), its entry
// kept in his diary (diary.ts) whether or not it was found, and its calendar row made for the caller to push. A film
// no source knows, or a lookup that failed, still logs by its title, and the answer says so: the diary never loses
// what he said because the web was down.

import type { DatabaseSync } from "node:sqlite";
import { calendarDayAt, dayKey, envSetting, isDay, type CalendarRow, type TimeBasis } from "life-archive/sdk/server.ts";
import { tmdbAccess } from "./lookup/films.ts";
import { theWeb, type Web } from "./lookup/web.ts";
import { readingCatalogue, readRow, watchRow } from "./calendar.ts";
import { Catalogue, type Audiobook, type Book, type Film, type Looking } from "./catalogue.ts";
import { OWN } from "./db.ts";
import { Diary, EntryRefused, type Format, type Read, type Watch } from "./diary.ts";

/** How the module looks things up for the archive kept at `folder`: the web, and TMDB when the settings let it be asked. */
export const lookingFor = (folder: string, web: Web = theWeb): Looking => ({ web, folder, tmdb: tmdbAccess((name) => envSetting(name)), now: Date.now });

/**
 * When an entry was told and the time of day it is placed at on its day (sdk/server.ts's placeEntry): its time, basis
 * and source null for none; the source, where a time read from his recorded data was read.
 */
export interface Told {
  time: string | null;
  timeBasis: TimeBasis | null;
  timeSource: string | null;
  toldAt: number;
}

/** What logging a viewing asks. */
export interface FilmAsk extends Told {
  title: string;
  year: number | null;
  day: string;
  rating: number | null;
  rewatch: boolean;
  liked: boolean;
  note: string;
  loggedBy: string;
  why: string | null;
}

/** What logging a reading asks: a book, its format, an edition for an audiobook (ASIN) when he named one, and when. */
export interface BookAsk extends Told {
  title: string;
  author: string | null;
  format: Format;
  asin: string | null;
  started: string | null;
  finished: string | null;
  rating: number | null;
  note: string;
  loggedBy: string;
  why: string | null;
}

/** Why a rating is refused, or null: Letterboxd's scale, 0.5 to 5 in halves. */
export const ratingProblem = (rating: number | null): string | null =>
  rating === null || (rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2)) ? null : `a rating is 0.5 to 5 in halves, not ${rating}`;

function checkDay(day: string | null, what: string, now: number): void {
  if (day === null) return;
  if (!isDay(day)) throw new EntryRefused(`${what} is a day of the calendar, YYYY-MM-DD, not ${JSON.stringify(day)}`);
  if (day > dayKey(now)) throw new EntryRefused(`${what} ${day} is after today: the diary keeps what happened`);
}

/** Logs a viewing: the film looked up, the entry kept; the calendar row to push. Throws EntryRefused. */
export async function logFilm(db: DatabaseSync, looking: Looking, ask: FilmAsk): Promise<{ watch: Watch; film: Film | null; failed: string | null; row: CalendarRow }> {
  const now = looking.now();
  checkDay(ask.day, "the day", now);
  const problem = ratingProblem(ask.rating);
  if (problem) throw new EntryRefused(problem);
  if (ask.title.trim() === "") throw new EntryRefused("say which film");
  const { found: film, failed } = await new Catalogue(db, looking).findFilm(ask.title.trim(), ask.year);
  const watch = new Diary(db).addWatch({
    filmId: film?.id ?? null, title: film?.title ?? ask.title, year: film?.year ?? ask.year, tmdb: film?.tmdb ?? null, day: ask.day, rating: ask.rating,
    rewatch: ask.rewatch, liked: ask.liked, note: ask.note.trim(), loggedBy: ask.loggedBy, why: ask.why, now: ask.toldAt, time: ask.time, timeBasis: ask.timeBasis, timeSource: ask.timeSource,
  });
  return { watch, film, failed, row: watchRow(watch, readingCatalogue(db)) };
}

/** Logs a reading: the book (and for an audiobook its edition) looked up, the entry kept; the calendar row to push. Throws EntryRefused. */
export async function logBook(
  db: DatabaseSync,
  looking: Looking,
  ask: BookAsk,
): Promise<{ read: Read; book: Book | null; edition: Audiobook | null; editions: Audiobook[]; failed: string[]; row: CalendarRow }> {
  const now = looking.now();
  checkDay(ask.started, "started", now);
  checkDay(ask.finished, "finished", now);
  if (ask.started === null && ask.finished === null) throw new EntryRefused("say when it was finished (day) or begun (started)");
  if (ask.started !== null && ask.finished !== null && ask.started > ask.finished) throw new EntryRefused("it was finished before it was begun");
  const problem = ratingProblem(ask.rating);
  if (problem) throw new EntryRefused(problem);
  if (ask.asin !== null && ask.format !== "audio") throw new EntryRefused("an ASIN names an audiobook: give format audio with it");
  if (ask.title.trim() === "") throw new EntryRefused("say which book");
  const catalogue = new Catalogue(db, looking);
  const failed: string[] = [];
  const looked = await catalogue.findBook(ask.title.trim(), ask.author);
  if (looked.failed) failed.push(looked.failed);
  const book = looked.found;
  let edition: Audiobook | null = null;
  let editions: Audiobook[] = [];
  if (ask.format === "audio") {
    if (ask.asin !== null) {
      const asked = await catalogue.findAudiobook(ask.asin, book?.id ?? null);
      if (asked.failed) failed.push(asked.failed);
      edition = asked.found;
    } else {
      const asked = await catalogue.findAudiobooks(book?.title ?? ask.title.trim(), ask.author ?? book?.authors[0] ?? null, book?.id ?? null);
      if (asked.failed) failed.push(asked.failed);
      editions = asked.found ?? [];
      // The most relevant edition, which the answer names with the others, so a wrong one is put right by its ASIN.
      edition = editions[0] ?? null;
    }
  }
  const read = new Diary(db).addRead({
    bookId: book?.id ?? edition?.bookId ?? null, asin: edition?.asin ?? ask.asin, title: book?.title ?? edition?.title ?? ask.title,
    authors: book?.authors ?? edition?.authors ?? (ask.author ? [ask.author] : []), format: ask.format, started: ask.started, finished: ask.finished,
    rating: ask.rating, note: ask.note.trim(), loggedBy: ask.loggedBy, why: ask.why, now: ask.toldAt, time: ask.time, timeBasis: ask.timeBasis, timeSource: ask.timeSource,
  });
  return { read, book, edition, editions, failed, row: readRow(read, readingCatalogue(db)) };
}

/** A film as the tools and the command say it: its facts, never a picture's address. */
export const filmFacts = (film: Film) => ({
  title: film.title, year: film.year, directors: film.directors, runtimeMinutes: film.runtimeMinutes,
  ids: { tmdb: film.tmdb, imdb: film.imdb, wikidata: film.wikidata, letterboxd: film.letterboxd },
  ...(film.letterboxd ? { letterboxdUrl: `https://letterboxd.com/film/${film.letterboxd}/` } : {}),
  poster: film.posterFile !== null,
});

export const bookFacts = (book: Book) => ({ title: book.title, authors: book.authors, year: book.year, pages: book.pages, ids: { openLibrary: book.openLibrary, isbn: book.isbn }, cover: book.coverFile !== null });

export const audiobookFacts = (edition: Audiobook) => ({
  asin: edition.asin, title: edition.title, narrators: edition.narrators, lengthMinutes: edition.lengthMinutes, version: edition.version,
  publisher: edition.publisher, language: edition.language, released: edition.released,
});

/**
 * An entry's time of day as the tools answer it, when it has one: the time, and how it is known (time told when none was
 * said; one read from his recorded data with where, `timeSource`); for a source's copy that recorded it (Jellyfin's, Audiobookshelf's),
 * which source, `timeFrom`.
 */
const timeFacts = (entry: Watch | Read | null) =>
  entry === null || entry.time === null
    ? {}
    : { time: entry.time, ...(entry.origin === OWN ? { timeBasis: entry.timeBasis, ...(entry.timeSource === null ? {} : { timeSource: entry.timeSource }) } : { timeFrom: entry.origin }) };

/**
 * A viewing as the tools answer it, on the day and at the time of `timed` (its own, unless said: diary.ts's timedCopy)
 * when that copy has a time, since Jellyfin's copy can be a day after another's: never his note, only whether there is one.
 * Its day is the archive's (06:00 to 06:00), as media_log takes one: a film ended at 00:40 is the evening before's,
 * though the diary keeps it on the date it was at (calendarDayAt).
 */
export const watchFacts = (watch: Watch, timed: Watch | null = watch) => ({
  entry: watch.id, kind: "film" as const, title: watch.title, year: watch.year, day: watchDay(watch, timed), ...timeFacts(timed), rating: watch.rating, rewatch: watch.rewatch, liked: watch.liked, note: watch.note !== "",
});

/** A viewing's day as the tools answer it and media_list picks it by: the archive's, at `timed`'s time when it has one. */
export const watchDay = (watch: Watch, timed: Watch | null = watch): string => (timed !== null && timed.time !== null ? calendarDayAt(timed.day, timed.time) : watch.day);

/**
 * A reading as the tools answer it, at the time of `timed` (its own, unless said: diary.ts's timedCopy): the day it was
 * finished, else begun, the archive's at that time as media_log takes one (the other, never timed, as kept); never his note, only whether there is one.
 */
export const readFacts = (read: Read, timed: Read = read) => ({
  entry: read.id, kind: "book" as const, title: read.title, authors: read.authors, format: read.format, asin: read.asin,
  started: read.finished === null && read.started !== null ? calendarDayAt(read.started, timed.time) : read.started,
  finished: read.finished === null ? null : calendarDayAt(read.finished, timed.time),
  ...timeFacts(timed), rating: read.rating, note: read.note !== "",
});

/** A reading's day as media_list picks and orders it by: finished, else begun, the archive's at the time of `timed`. */
export const readDay = (read: Read, timed: Read = read): string => calendarDayAt((read.finished ?? read.started)!, timed.time);
