// An entry logged, finished or taken out, as the agents' tools (agents.ts) and the module's write routes (http.ts, which
// `npm run module -- media` asks: cli.ts) both do it: one path, so an entry from the terminal and one from an agent are kept, looked
// up and put on the calendar alike. What each answers is the same JSON: the entry's facts, what was found, never a note.
//
// Its time of day follows the one rule for anything logged (start_here's "Times on anything you log"; sdk/server.ts's
// placeEntry), on the day the entry is on (a film's day watched, a book's finished, else begun): the time he stated;
// none stated, when he told it (`told`, else now), as time told; none at all when his words put it earlier (`untimed`)
// or it is logged for another day than the one he told it on. Marking a reading finished is told as it is asked: its
// time is when, if that is on the day finished, else none.

import type { DatabaseSync } from "node:sqlite";
import { calendarDayOf, InvalidInputError, isDay, placeEntry, toldAtOf, transaction, type CalendarRow, type Placed } from "life-archive/sdk/server.ts";
import { readingCatalogue, readRow } from "./calendar.ts";
import { Catalogue, type Looking } from "./catalogue.ts";
import { Diary, EntryRefused, FORMATS, type Format } from "./diary.ts";
import { audiobookFacts, bookFacts, filmFacts, logBook, logFilm, readFacts, watchFacts } from "./log.ts";

/** What logging asks, as the tool and the route take it. */
export interface LogInput {
  kind: "film" | "book";
  title: string;
  year?: number;
  author?: string;
  day?: string;
  started?: string;
  format?: string;
  asin?: string;
  rating?: number;
  rewatch?: boolean;
  liked?: boolean;
  note?: string;
  why?: string;
  /**
   * The time he stated, 24-hour HH:MM (with `timeSource`, read from his recorded data there); `untimed` when his words
   * put it earlier; `told`, when his message arrived.
   */
  time?: string;
  untimed?: boolean;
  told?: string;
  timeSource?: string;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Where the rule places an entry on `day` (sdk/server.ts's placeEntry), its refusals as EntryRefused. */
function placed(day: string, at: FinishedAt, now: number): Placed {
  if (at.time !== undefined && !TIME.test(at.time)) throw new EntryRefused(`a time is 24-hour HH:MM, not ${JSON.stringify(at.time)}`);
  try {
    return placeEntry({ day, ...at }, now);
  } catch (error) {
    if (error instanceof InvalidInputError) throw new EntryRefused(error.message);
    throw error;
  }
}

/**
 * The day an entry is on when none is given: the archive's day his message arrived in (`told`: 06:00 to 06:00, so one in
 * the small hours is the evening before's), else `today`. Throws EntryRefused.
 */
function dayTold(told: string | undefined, today: string, now: number): string {
  if (told === undefined) return today;
  try {
    return calendarDayOf(toldAtOf(told, now));
  } catch (error) {
    if (error instanceof InvalidInputError) throw new EntryRefused(error.message);
    throw error;
  }
}

/**
 * The day an entry's time is placed on: the day given (a film's, a book's finished), else the date his message arrived
 * on, else `today`; a book begun and not finished, the day it was begun. Throws EntryRefused for a `told` that is wrong.
 */
export function loggedDay(input: Pick<LogInput, "kind" | "day" | "started" | "told">, today: string, now: number): string {
  if (input.kind === "book" && input.started !== undefined && input.day === undefined) return input.started;
  return input.day ?? dayTold(input.told, today, now);
}

/** A placed entry's time as the diary keeps it. */
const told = (at: Placed) => ({ time: at.time, timeBasis: at.basis, timeSource: at.timeSource, toldAt: at.toldAt });

const FILM_ONLY = ["year", "rewatch", "liked"] as const;
const BOOK_ONLY = ["started", "format", "asin", "author"] as const;

/** Logs a film or a book: the answer, and the calendar row for the caller to push. Throws EntryRefused for what was asked wrong. */
export async function logEntry(db: DatabaseSync, looking: Looking, input: LogInput, by: string, today: string): Promise<{ answer: Record<string, unknown>; row: CalendarRow }> {
  const common = { rating: input.rating ?? null, note: input.note ?? "", loggedBy: by, why: input.why ?? null };
  const when = { ...(input.time === undefined ? {} : { time: input.time }), ...(input.untimed === undefined ? {} : { untimed: input.untimed }), ...(input.told === undefined ? {} : { told: input.told }), ...(input.timeSource === undefined ? {} : { timeSource: input.timeSource }) };
  const day = loggedDay(input, today, looking.now());
  if (input.kind === "film") {
    if (BOOK_ONLY.some((key) => input[key] !== undefined)) throw new EntryRefused("started, format, asin and author are a book's; a film takes title, year, day, time, rating, rewatch, liked and note");
    // A film's day may become the next date, at the small hours he told it in (the day before's, by the 06:00 rule).
    const at = placed(day, when, looking.now());
    const done = await logFilm(db, looking, { ...common, ...told(at), title: input.title, year: input.year ?? null, day: at.day, rewatch: input.rewatch ?? false, liked: input.liked ?? false });
    return {
      row: done.row,
      answer: {
        logged: watchFacts(done.watch),
        film: done.film ? filmFacts(done.film) : null,
        ...(done.film ? {} : { notFound: done.failed ? `the lookup failed (${done.failed}): logged by its title alone` : "no source knows that film: logged by its title alone" }),
        undo: `media_remove with kind film and entry ${done.watch.id} (npm run module -- media remove film ${done.watch.id})`,
      },
    };
  }
  if (input.kind !== "book") throw new EntryRefused("kind is film or book");
  if (FILM_ONLY.some((key) => input[key] !== undefined)) throw new EntryRefused("year, rewatch and liked are a film's; a book takes title, author, format, asin, started, day (finished), rating and note");
  const format = (input.format ?? (input.asin ? "audio" : "print")) as Format;
  if (!FORMATS.includes(format)) throw new EntryRefused(`format is print, ebook or audio, not ${input.format}`);
  const finished = input.started === undefined || input.day !== undefined ? day : null;
  const started = input.started ?? null;
  // Its time is on the day it is on: finished, else begun.
  const at = placed(day, when, looking.now());
  const done = await logBook(db, looking, {
    ...common, ...told(at), title: input.title, author: input.author ?? null, format, asin: input.asin ?? null,
    started: finished === null ? at.day : started, finished: finished === null ? null : at.day,
  });
  return {
    row: done.row,
    answer: {
      logged: readFacts(done.read),
      book: done.book ? bookFacts(done.book) : null,
      ...(done.edition ? { edition: audiobookFacts(done.edition) } : {}),
      ...(done.editions.length > 1 ? { otherEditions: done.editions.slice(1).map(audiobookFacts), chosen: "the most relevant edition; remove it and log again with its asin if he listened to another" } : {}),
      ...(done.failed.length > 0 ? { lookupFailed: done.failed } : {}),
      undo: `media_remove with kind book and entry ${done.read.id} (npm run module -- media remove book ${done.read.id})`,
    },
  };
}

/** Looks a film or a book (and its audiobook editions) up, logging nothing. Throws EntryRefused when no lookup could be made. */
export async function lookupEntry(db: DatabaseSync, looking: Looking, input: { kind: "film" | "book"; title: string; year?: number; author?: string }): Promise<Record<string, unknown>> {
  if (input.title.trim() === "") throw new EntryRefused("name the film or book");
  const catalogue = new Catalogue(db, looking);
  if (input.kind === "film") {
    const film = await catalogue.findFilm(input.title.trim(), input.year ?? null);
    if (film.failed) throw new EntryRefused(`the lookup failed: ${film.failed}`);
    return { film: film.found ? filmFacts(film.found) : null };
  }
  const author = input.author ?? null;
  const book = await catalogue.findBook(input.title.trim(), author);
  const editions = await catalogue.findAudiobooks(book.found?.title ?? input.title.trim(), author ?? book.found?.authors[0] ?? null, book.found?.id ?? null);
  const failed = [book.failed, editions.failed].filter((f): f is string => f !== null);
  if (failed.length === 2) throw new EntryRefused(`the lookup failed: ${failed.join("; ")}`);
  return { book: book.found ? bookFacts(book.found) : null, audiobookEditions: (editions.found ?? []).map(audiobookFacts), ...(failed.length > 0 ? { lookupFailed: failed } : {}) };
}

/**
 * Takes one of his own entries, or one of Jellyfin's copies of a viewing, out, with `forget` of its calendar key in the
 * same transaction, after the delete and before it is kept: the write lock is taken first, so a delete or a forget that
 * throws leaves the entry and its row kept. What was taken out; null when there is none by that number to take out.
 */
export function removeEntry(db: DatabaseSync, kind: "film" | "book", entry: number, now: number, forget: (key: { origin: string; nativeId: string }) => void): Record<string, unknown> | null {
  return transaction(db, () => {
    const diary = new Diary(db);
    const removed = kind === "film" ? diary.removeWatch(entry, now) : diary.removeRead(entry);
    if (removed === null) return null;
    forget({ origin: removed.origin, nativeId: removed.nativeId });
    return "format" in removed ? readFacts(removed) : watchFacts(removed);
  });
}

/** When a reading was finished, as logging takes an entry's time (start_here's "Times on anything you log"). */
export interface FinishedAt {
  /**
   * The time he stated, 24-hour HH:MM (with `timeSource`, read from his recorded data there); `untimed` when his words
   * put it earlier ("finished it this morning"); `told`, when his message arrived.
   */
  time?: string;
  untimed?: boolean;
  told?: string;
  timeSource?: string;
}

/**
 * Marks his reading `entry` finished on `day` by the one rule, as logging places a time (`at`: the time he stated, else
 * none when his words put it earlier, else his message's arrival, `told` or `now`, when that is on that day, else none):
 * its facts and its row to push; null when there is no such reading of his. Throws EntryRefused.
 */
export function finishEntry(db: DatabaseSync, entry: number, day: string, at: FinishedAt, today: string, now: number): { finished: Record<string, unknown>; row: CalendarRow } | null {
  if (!isDay(day)) throw new EntryRefused(`the day finished is a day of the calendar, YYYY-MM-DD, not ${JSON.stringify(day)}`);
  if (day > today) throw new EntryRefused(`${day} is after today: the diary keeps what happened`);
  const placedAt = placed(day, at, now);
  const read = new Diary(db).finishRead(entry, placedAt.day, { time: placedAt.time, timeBasis: placedAt.basis, timeSource: placedAt.timeSource });
  return read === null ? null : { finished: readFacts(read), row: readRow(read, readingCatalogue(db)) };
}
