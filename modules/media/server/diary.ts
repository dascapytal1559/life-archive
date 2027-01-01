// The diary: each viewing and each reading, as copies (db.ts's film_watch and book_read). The owner's own entries
// (origin media, logged by `npm run module -- media` or an agent's media_log) are one copy; Letterboxd's diary is
// another of a viewing, Jellyfin's plays another (with when it began), Audible's export another of a listening, Audiobookshelf's
// record another (with when it was finished, and each listen of it a sitting). Each copy is kept as its source gave it, and which copies are one viewing is worked out when it is read (sameViewing), and
// which copy's time it is at (timedCopy), never stored, as the exercise module's workouts are.
//
// Unlike Polar and Strava, where the archive reads both after the fact, here the archive is the original and Letterboxd
// downstream: what has been sent there is what has come back. An entry of his with no Letterboxd copy is pending
// (`pending`, the import file letterboxd.ts writes), so no list of what was sent can drift from what is there.

import type { DatabaseSync } from "node:sqlite";
import type { TimeBasis } from "life-archive/sdk/server.ts";
import type { BookReadEvent, BookSittingEvent, FilmWatchEvent } from "../events.ts";
import { titleKey } from "./catalogue.ts";
import { JELLYFIN, OWN } from "./db.ts";

/** A day, ms, between two dates (YYYY-MM-DD, read as UTC's). */
const DAY_MS = 86_400_000;

export interface Watch {
  id: number;
  origin: string;
  nativeId: string;
  filmId: number | null;
  title: string;
  year: number | null;
  tmdb: string | null;
  day: string;
  rating: number | null;
  rewatch: boolean;
  liked: boolean;
  note: string;
  reviewChars: number | null;
  loggedBy: string | null;
  why: string | null;
  loggedAt: number;
  /**
   * Its time of day on its day (HH:MM): his own entry's, with how it is known (db.ts); a source's copy's when the source
   * records when it played (Jellyfin), with no basis, since the source timestamps it itself; null for none.
   */
  time: string | null;
  timeBasis: TimeBasis | null;
  /** Where his own entry's time was read, for one read from his recorded data (which data, which record); null for any other. */
  timeSource: string | null;
}

export type Format = "print" | "ebook" | "audio";
export const FORMATS: readonly Format[] = ["print", "ebook", "audio"];

export interface Read {
  id: number;
  origin: string;
  nativeId: string;
  bookId: number | null;
  asin: string | null;
  title: string;
  authors: string[];
  format: Format;
  started: string | null;
  finished: string | null;
  listenedMinutes: number | null;
  rating: number | null;
  note: string;
  loggedBy: string | null;
  why: string | null;
  loggedAt: number;
  /**
   * Its time of day on the day it is on (finished, else begun): his own entry's, with how it is known and where it was
   * read; a copy's when its source records it (Audiobookshelf), with no basis; null for none.
   */
  time: string | null;
  timeBasis: TimeBasis | null;
  timeSource: string | null;
}

/** One listen of a book, as its source recorded it. */
export interface Sitting {
  id: number;
  origin: string;
  nativeId: string;
  /** The copy it is a listen of (a Read of the same origin), by its native id. */
  book: string;
  title: string;
  day: string;
  time: string;
  minutes: number;
}

type Row = Record<string, string | number | null>;

const sittingOf = (row: Row): Sitting => ({
  id: Number(row.id), origin: String(row.origin), nativeId: String(row.native_id), book: String(row.book),
  title: String(row.title), day: String(row.day), time: String(row.time), minutes: Number(row.minutes),
});

const watchOf = (row: Row): Watch => ({
  id: Number(row.id), origin: String(row.origin), nativeId: String(row.native_id), filmId: row.film_id === null ? null : Number(row.film_id),
  title: String(row.title), year: row.year === null ? null : Number(row.year), tmdb: row.tmdb as string | null, day: String(row.day),
  rating: row.rating === null ? null : Number(row.rating), rewatch: row.rewatch === 1, liked: row.liked === 1, note: String(row.note),
  reviewChars: row.review_chars === null ? null : Number(row.review_chars), loggedBy: row.logged_by as string | null, why: row.why as string | null, loggedAt: Number(row.logged_at),
  time: (row.time ?? null) as string | null, timeBasis: (row.time_basis ?? null) as TimeBasis | null, timeSource: (row.time_source ?? null) as string | null,
});

const readOf = (row: Row): Read => ({
  id: Number(row.id), origin: String(row.origin), nativeId: String(row.native_id), bookId: row.book_id === null ? null : Number(row.book_id),
  asin: row.asin as string | null, title: String(row.title), authors: JSON.parse(String(row.authors)) as string[], format: row.format as Format,
  started: row.started as string | null, finished: row.finished as string | null, listenedMinutes: row.listened_minutes === null ? null : Number(row.listened_minutes),
  rating: row.rating === null ? null : Number(row.rating), note: String(row.note), loggedBy: row.logged_by as string | null, why: row.why as string | null, loggedAt: Number(row.logged_at),
  time: (row.time ?? null) as string | null, timeBasis: (row.time_basis ?? null) as TimeBasis | null, timeSource: (row.time_source ?? null) as string | null,
});

/** When an own entry is kept: the time of day it was placed at, how that is known and where it was read (none, when left out). */
type Timed = { time?: string | null; timeBasis?: TimeBasis | null; timeSource?: string | null };

/** Why an entry was not kept: said to whoever asked, as it is. */
export class EntryRefused extends Error {}

/** What two copies are compared by to tell whether they are of one viewing; `id` and `time` only order the plays a told copy could be of. */
type Viewed = Pick<Watch, "origin" | "day" | "tmdb" | "title" | "year"> & Partial<Pick<Watch, "id" | "time">>;

/** Whether two copies are of the same film: by TMDB's id where both have one, else by title and (where both say) year. */
const sameFilm = (a: Viewed, b: Viewed): boolean =>
  a.tmdb !== null && b.tmdb !== null ? a.tmdb === b.tmdb : titleKey(a.title) === titleKey(b.title) && (a.year === null || b.year === null || a.year === b.year);

/** How many days apart two copies' days are. */
const daysApart = (a: Viewed, b: Viewed): number => Math.abs(Date.parse(a.day) - Date.parse(b.day)) / DAY_MS;

/** Whether the play `a` comes before the play `b`: by day and time, else by number. */
const playedBefore = (a: Viewed, b: Viewed): boolean => {
  const when = `${a.day} ${a.time ?? ""}`.localeCompare(`${b.day} ${b.time ?? ""}`);
  return when !== 0 ? when < 0 : (a.id ?? 0) < (b.id ?? 0);
};

/**
 * Whether two copies are of one viewing, `copies` being every copy there is (the others a copy could be of instead):
 * the same film (sameFilm); then, between two sources that are not Jellyfin, on the same day; between Jellyfin's copy (a
 * play) and another source's (his diary's, Letterboxd's), on the same day or a day apart, since Jellyfin's day is the
 * date its play began and a diary's is the one he gave it (the evening before a film begun after midnight, or the day he
 * logged it). Two plays of Jellyfin's are never one viewing, neither directly nor through a copy of another source's,
 * and a copy of another source's belongs to one play only: where it could be of several, the one on its own day, else
 * the one a day apart, the earlier of two. tabs.ts's SAME_VIEWING says it in SQL over the calendar's rows.
 */
export function sameViewing(a: Viewed, b: Viewed, copies: readonly Viewed[] = [a, b]): boolean {
  if (!sameFilm(a, b)) return false;
  if ((a.origin === JELLYFIN) === (b.origin === JELLYFIN)) return a.origin !== JELLYFIN && a.day === b.day;
  const [play, told] = a.origin === JELLYFIN ? [a, b] : [b, a];
  const gap = daysApart(play, told);
  if (gap > 1) return false;
  const closer = (other: Viewed) => {
    const near = daysApart(other, told);
    return near < gap || (near === gap && playedBefore(other, play));
  };
  return !copies.some((other) => other !== play && other.origin === JELLYFIN && sameFilm(other, told) && daysApart(other, told) <= 1 && closer(other));
}

/**
 * Whether two copies are of one reading: the same edition (ASIN) where both name one, else the same title, and the
 * same day finished (or, for one not finished, begun). tabs.ts's SAME_READING says it in SQL.
 */
export function sameReading(a: Pick<Read, "asin" | "title" | "finished" | "started">, b: Pick<Read, "asin" | "title" | "finished" | "started">): boolean {
  if ((a.finished ?? a.started) !== (b.finished ?? b.started)) return false;
  if (a.asin !== null && b.asin !== null) return a.asin === b.asin;
  return titleKey(a.title) === titleKey(b.title);
}

/**
 * The copies that stand for their viewing (or reading), one each: those none of the same comes before, his own diary's
 * first, then the first kept. `same` says, of two of `copies`, whether they are of one (sameViewing is told all of them).
 * tabs.ts's BEFORE says it in SQL.
 */
export function firstCopies<T extends { id: number; origin: string }>(copies: readonly T[], same: (a: T, b: T) => boolean): T[] {
  const before = (o: T, e: T) => ((o.origin === OWN) !== (e.origin === OWN) ? o.origin === OWN : o.id < e.id);
  return copies.filter((e) => !copies.some((o) => o.id !== e.id && same(o, e) && before(o, e)));
}

/**
 * Which copy's time a viewing is at, best first (tabs.ts's TIME_RANK says it in SQL): a time he gave (stated, or read
 * from his recorded data at his word), then the time a source recorded (Jellyfin's play beginning, Audiobookshelf's finish), then the time
 * he told it, then none.
 */
export function timeRank(copy: Pick<Watch | Read, "origin" | "time" | "timeBasis">): number {
  if (copy.time === null) return 3;
  if (copy.origin === OWN) return gaveTime(copy) ? 0 : 2;
  return 1;
}

/** Whether his own entry's time is one he gave: stated, or read from his recorded data at his word (not the moment he told it). */
export const gaveTime = (copy: Pick<Watch | Read, "origin" | "timeBasis">): boolean =>
  copy.origin === OWN && (copy.timeBasis === "user_stated" || copy.timeBasis === "data_recorded");

/** The copy of a viewing or a reading (`copies`, all of it) whose time it is at, or null when none has a time. */
export function timedCopy<T extends Watch | Read>(copies: readonly T[]): T | null {
  const timed = copies.filter((copy) => copy.time !== null).sort((a, b) => timeRank(a) - timeRank(b) || wallTime(a).localeCompare(wallTime(b)) || a.id - b.id);
  return timed[0] ?? null;
}

const wallTime = (copy: Watch | Read) => `${"day" in copy ? copy.day : (copy.finished ?? copy.started)} ${copy.time}`;

/** The key an own entry is inserted under, in the transaction that keys it by its id (Diary's `inserted`). */
const STAND_IN = "new";

/** What one copy's write did, for the import's counts. */
export type Written = "added" | "updated" | "unchanged";

export class Diary {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  watch(id: number): Watch | null {
    const row = this.db.prepare("SELECT * FROM film_watch WHERE id = ?").get(id) as Row | undefined;
    return row ? watchOf(row) : null;
  }

  read(id: number): Read | null {
    const row = this.db.prepare("SELECT * FROM book_read WHERE id = ?").get(id) as Row | undefined;
    return row ? readOf(row) : null;
  }

  watchByKey(origin: string, nativeId: string): Watch | null {
    const row = this.db.prepare("SELECT * FROM film_watch WHERE origin = ? AND native_id = ?").get(origin, nativeId) as Row | undefined;
    return row ? watchOf(row) : null;
  }

  readByKey(origin: string, nativeId: string): Read | null {
    const row = this.db.prepare("SELECT * FROM book_read WHERE origin = ? AND native_id = ?").get(origin, nativeId) as Row | undefined;
    return row ? readOf(row) : null;
  }

  watches(): Watch[] {
    return (this.db.prepare("SELECT * FROM film_watch ORDER BY day, id").all() as Row[]).map(watchOf);
  }

  reads(): Read[] {
    return (this.db.prepare("SELECT * FROM book_read ORDER BY coalesce(finished, started), id").all() as Row[]).map(readOf);
  }

  /** Keeps one of his own viewings; answers it as kept. */
  addWatch(input: Omit<Watch, "id" | "origin" | "nativeId" | "reviewChars" | "loggedAt" | "time" | "timeBasis" | "timeSource"> & Timed & { now: number }): Watch {
    if (input.title.trim() === "") throw new EntryRefused("say which film");
    return this.inserted("film_watch", "watch", () =>
      this.db
        .prepare("INSERT INTO film_watch (origin, native_id, film_id, title, year, tmdb, day, rating, rewatch, liked, note, logged_by, why, logged_at, time, time_basis, time_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(OWN, STAND_IN, input.filmId, input.title.trim(), input.year, input.tmdb, input.day, input.rating, input.rewatch ? 1 : 0, input.liked ? 1 : 0, input.note, input.loggedBy, input.why, input.now, input.time ?? null, input.timeBasis ?? null, input.timeSource ?? null),
    ) as Watch;
  }

  /** Keeps one of his own readings; answers it as kept. */
  addRead(input: Omit<Read, "id" | "origin" | "nativeId" | "listenedMinutes" | "loggedAt" | "time" | "timeBasis" | "timeSource"> & Timed & { now: number }): Read {
    if (input.title.trim() === "") throw new EntryRefused("say which book");
    if (input.started === null && input.finished === null) throw new EntryRefused("say when it was begun or finished");
    if (input.started !== null && input.finished !== null && input.started > input.finished) throw new EntryRefused("it was finished before it was begun");
    return this.inserted("book_read", "read", () =>
      this.db
        .prepare("INSERT INTO book_read (origin, native_id, book_id, asin, title, authors, format, started, finished, rating, note, logged_by, why, logged_at, time, time_basis, time_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(OWN, STAND_IN, input.bookId, input.asin, input.title.trim(), JSON.stringify(input.authors), input.format, input.started, input.finished, input.rating, input.note, input.loggedBy, input.why, input.now, input.time ?? null, input.timeBasis ?? null, input.timeSource ?? null),
    ) as Read;
  }

  /** An own entry inserted under a stand-in key, then keyed by its id (watch/<id>, read/<id>), in one transaction. */
  private inserted(table: "film_watch" | "book_read", prefix: string, insert: () => { lastInsertRowid: number | bigint }): Watch | Read {
    this.db.exec("BEGIN");
    try {
      const id = Number(insert().lastInsertRowid);
      this.db.prepare(`UPDATE ${table} SET native_id = ? WHERE id = ?`).run(`${prefix}/${id}`, id);
      this.db.exec("COMMIT");
      return table === "film_watch" ? this.watch(id)! : this.read(id)!;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /**
   * Marks a reading of his finished on `day`, at the time of day placed for it (`at`: none, by default); answers it,
   * or null when there is no such reading of his. The time it had was its begun day's, so it goes either way.
   */
  finishRead(id: number, day: string, at: Timed = {}): Read | null {
    const read = this.read(id);
    if (!read || read.origin !== OWN) return null;
    if (read.started !== null && read.started > day) throw new EntryRefused(`it was begun on ${read.started}, after ${day}`);
    this.db.prepare("UPDATE book_read SET finished = ?, time = ?, time_basis = ?, time_source = ? WHERE id = ?").run(day, at.time ?? null, at.timeBasis ?? null, at.timeSource ?? null, id);
    return this.read(id);
  }

  /**
   * Takes one of his own entries, or one of Jellyfin's copies, out for good; answers it, or null when there is neither
   * by that number. Jellyfin's is remembered by its key (removed_watch), since its log gives the play again at every
   * read. Any other source's copy is its source's, never taken out here. In the caller's transaction (removeEntry).
   */
  removeWatch(id: number, now: number): Watch | null {
    const watch = this.watch(id);
    if (!watch || (watch.origin !== OWN && watch.origin !== JELLYFIN)) return null;
    if (watch.origin === JELLYFIN) this.db.prepare("INSERT INTO removed_watch (origin, native_id, removed_at) VALUES (?, ?, ?)").run(watch.origin, watch.nativeId, now);
    this.db.prepare("DELETE FROM film_watch WHERE id = ?").run(id);
    return watch;
  }

  removeRead(id: number): Read | null {
    const read = this.read(id);
    if (!read || read.origin !== OWN) return null;
    this.db.prepare("DELETE FROM book_read WHERE id = ?").run(id);
    return read;
  }

  /** Whether he took this copy of a viewing out (removeWatch): an import leaves it out. */
  tookOut(origin: string, nativeId: string): boolean {
    return this.db.prepare("SELECT 1 FROM removed_watch WHERE origin = ? AND native_id = ?").get(origin, nativeId) !== undefined;
  }

  /** A source's copy of a viewing, kept as it gave it (one already kept from an earlier import brought up to date). */
  copyWatch(origin: string, event: FilmWatchEvent, filmId: number | null, sourceId: number | null, now: number): { watch: Watch; written: Written } {
    const before = this.watchByKey(origin, event.id);
    const values = [filmId ?? before?.filmId ?? null, event.title, event.year ?? null, event.tmdb ?? null, event.day, event.time ?? null, event.rating ?? null, event.rewatch ? 1 : 0, event.liked ? 1 : 0, event.reviewChars ?? null];
    if (before) {
      const same = [before.filmId, before.title, before.year, before.tmdb, before.day, before.time, before.rating, before.rewatch ? 1 : 0, before.liked ? 1 : 0, before.reviewChars].every((v, i) => v === values[i]);
      if (same) return { watch: before, written: "unchanged" };
      this.db
        .prepare("UPDATE film_watch SET film_id = ?, title = ?, year = ?, tmdb = ?, day = ?, time = ?, rating = ?, rewatch = ?, liked = ?, review_chars = ?, last_source_id = ? WHERE id = ?")
        .run(...values, sourceId, before.id);
      return { watch: this.watch(before.id)!, written: "updated" };
    }
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO film_watch (origin, native_id, film_id, title, year, tmdb, day, time, rating, rewatch, liked, review_chars, logged_at, first_source_id, last_source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(origin, event.id, ...values, now, sourceId, sourceId);
    return { watch: this.watch(Number(lastInsertRowid))!, written: "added" };
  }

  /** A source's copy of a reading, kept as it gave it; its edition, when it names none, the one looked up for it (editions.ts). */
  copyRead(origin: string, event: BookReadEvent, bookId: number | null, sourceId: number | null, now: number): { read: Read; written: Written } {
    const before = this.readByKey(origin, event.id);
    const values = [bookId ?? before?.bookId ?? null, event.asin ?? before?.asin ?? null, event.title, JSON.stringify(event.authors ?? []), event.format, event.started ?? null, event.finished ?? null, event.time ?? null, event.listenedMinutes ?? null];
    if (before) {
      const same = [before.bookId, before.asin, before.title, JSON.stringify(before.authors), before.format, before.started, before.finished, before.time, before.listenedMinutes].every((v, i) => v === values[i]);
      if (same) return { read: before, written: "unchanged" };
      this.db
        .prepare("UPDATE book_read SET book_id = ?, asin = ?, title = ?, authors = ?, format = ?, started = ?, finished = ?, time = ?, listened_minutes = ?, last_source_id = ? WHERE id = ?")
        .run(...values, sourceId, before.id);
      return { read: this.read(before.id)!, written: "updated" };
    }
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO book_read (origin, native_id, book_id, asin, title, authors, format, started, finished, time, listened_minutes, logged_at, first_source_id, last_source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(origin, event.id, ...values, now, sourceId, sourceId);
    return { read: this.read(Number(lastInsertRowid))!, written: "added" };
  }

  sittings(): Sitting[] {
    return (this.db.prepare("SELECT * FROM book_sitting ORDER BY day, time, id").all() as Row[]).map(sittingOf);
  }

  /** The sittings of one source's copy of a reading, the earliest first. */
  sittingsOf(read: Pick<Read, "origin" | "nativeId">): Sitting[] {
    return (this.db.prepare("SELECT * FROM book_sitting WHERE origin = ? AND book = ? ORDER BY day, time, id").all(read.origin, read.nativeId) as Row[]).map(sittingOf);
  }

  sittingByKey(origin: string, nativeId: string): Sitting | null {
    const row = this.db.prepare("SELECT * FROM book_sitting WHERE origin = ? AND native_id = ?").get(origin, nativeId) as Row | undefined;
    return row ? sittingOf(row) : null;
  }

  /** One listen, kept as its source gave it. */
  copySitting(origin: string, event: BookSittingEvent, sourceId: number | null, now: number): { sitting: Sitting; written: Written } {
    const before = this.sittingByKey(origin, event.id);
    const values = [event.book, event.title, event.day, event.time, event.minutes];
    if (before && [before.book, before.title, before.day, before.time, before.minutes].every((v, i) => v === values[i])) return { sitting: before, written: "unchanged" };
    if (before) this.db.prepare("UPDATE book_sitting SET book = ?, title = ?, day = ?, time = ?, minutes = ?, last_source_id = ? WHERE id = ?").run(...values, sourceId, before.id);
    else {
      this.db
        .prepare("INSERT INTO book_sitting (origin, native_id, book, title, day, time, minutes, logged_at, first_source_id, last_source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(origin, event.id, ...values, now, sourceId, sourceId);
    }
    return { sitting: this.sittingByKey(origin, event.id)!, written: before ? "updated" : "added" };
  }

  /** The other copies of the viewing `watch` is a copy of. */
  copiesOf(watch: Watch): Watch[] {
    const all = this.watches();
    return all.filter((other) => other.id !== watch.id && sameViewing(other, watch, all));
  }

  /** The other copies of the reading `read` is a copy of. */
  readCopiesOf(read: Read): Read[] {
    return this.reads().filter((other) => other.id !== read.id && sameReading(other, read));
  }

  /** His own viewings with no Letterboxd copy yet, oldest first: what Letterboxd's import file is to bring there. */
  pending(): Watch[] {
    const all = this.watches();
    const copies = all.filter((watch) => watch.origin === "letterboxd");
    return all.filter((watch) => watch.origin === OWN && !copies.some((copy) => sameViewing(copy, watch, all)));
  }
}
