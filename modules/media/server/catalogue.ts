// The catalogue: the films, books and audiobooks the archive has looked up, each once (db.ts's film, book and audiobook),
// with its poster or cover kept (art.ts). A film asked for again by its title (and year) is the catalogue's, with no
// lookup; a title asked for the first time is looked up (lookup/films.ts, lookup/books.ts), its answer kept in the
// lookup table, so even a title no source knows is asked once. A lookup that fails (the web down, a source refusing)
// is said, never kept: the next ask tries again.

import type { DatabaseSync } from "node:sqlite";
import { keepArt } from "./art.ts";
import { audiobookByAsin, audiobookEditions, findBook, type AudiobookFound, type BookFound } from "./lookup/books.ts";
import { findFilm, type FilmFound, type TmdbAccess } from "./lookup/films.ts";
import type { Web } from "./lookup/web.ts";

export interface Film {
  id: number;
  title: string;
  year: number | null;
  directors: string[];
  runtimeMinutes: number | null;
  tmdb: string | null;
  imdb: string | null;
  wikidata: string | null;
  letterboxd: string | null;
  posterFile: string | null;
  source: string;
}

export interface Book {
  id: number;
  title: string;
  authors: string[];
  year: number | null;
  pages: number | null;
  openLibrary: string | null;
  isbn: string | null;
  coverFile: string | null;
}

export interface Audiobook {
  asin: string;
  bookId: number | null;
  title: string;
  authors: string[];
  narrators: string[];
  lengthMinutes: number | null;
  version: string | null;
  publisher: string | null;
  language: string | null;
  released: string | null;
  coverFile: string | null;
}

/** What a lookup came to: what it found (null for nothing), and why it could not look, when it could not. */
export interface Found<T> {
  found: T | null;
  failed: string | null;
}

type Row = Record<string, string | number | null>;

const names = (json: unknown): string[] => (typeof json === "string" ? (JSON.parse(json) as string[]) : []);

const filmOf = (row: Row): Film => ({
  id: Number(row.id), title: String(row.title), year: row.year === null ? null : Number(row.year), directors: names(row.directors),
  runtimeMinutes: row.runtime_minutes === null ? null : Number(row.runtime_minutes), tmdb: row.tmdb as string | null, imdb: row.imdb as string | null,
  wikidata: row.wikidata as string | null, letterboxd: row.letterboxd as string | null, posterFile: row.poster_file as string | null, source: String(row.source),
});

const bookOf = (row: Row): Book => ({
  id: Number(row.id), title: String(row.title), authors: names(row.authors), year: row.year === null ? null : Number(row.year),
  pages: row.pages === null ? null : Number(row.pages), openLibrary: row.open_library as string | null, isbn: row.isbn as string | null, coverFile: row.cover_file as string | null,
});

const audiobookOf = (row: Row): Audiobook => ({
  asin: String(row.asin), bookId: row.book_id === null ? null : Number(row.book_id), title: String(row.title), authors: names(row.authors),
  narrators: names(row.narrators), lengthMinutes: row.length_minutes === null ? null : Number(row.length_minutes), version: row.version as string | null,
  publisher: row.publisher as string | null, language: row.language as string | null, released: row.released as string | null, coverFile: row.cover_file as string | null,
});

/** A title as the catalogue and the lookup table compare it: its letters, whatever their case and spacing. */
export const titleKey = (title: string): string => title.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim();

/** How the catalogue reaches the web: its client, the archive's folder (for the pictures), how TMDB may be asked, when it may, and the clock. */
export interface Looking {
  web: Web;
  folder: string;
  tmdb: TmdbAccess | null;
  now: () => number;
}

export class Catalogue {
  private readonly db: DatabaseSync;
  private readonly looking: Looking;

  constructor(db: DatabaseSync, looking: Looking) {
    this.db = db;
    this.looking = looking;
  }

  film(id: number): Film | null {
    const row = this.db.prepare("SELECT * FROM film WHERE id = ?").get(id) as Row | undefined;
    return row ? filmOf(row) : null;
  }

  filmByTmdb(tmdb: string): Film | null {
    const row = this.db.prepare("SELECT * FROM film WHERE tmdb = ?").get(tmdb) as Row | undefined;
    return row ? filmOf(row) : null;
  }

  book(id: number): Book | null {
    const row = this.db.prepare("SELECT * FROM book WHERE id = ?").get(id) as Row | undefined;
    return row ? bookOf(row) : null;
  }

  audiobook(asin: string): Audiobook | null {
    const row = this.db.prepare("SELECT * FROM audiobook WHERE asin = ?").get(asin) as Row | undefined;
    return row ? audiobookOf(row) : null;
  }

  /** The id on the owner's audiobook server of the book of `asin` or `title`, or null when it holds none (shelf.ts). */
  shelfItem(asin: string | null, title: string): string | null {
    const row = this.db.prepare("SELECT item FROM shelf_book WHERE asin = ? OR title_key = ? ORDER BY asin IS ? DESC, item LIMIT 1").get(asin, titleKey(title), asin) as { item: string } | undefined;
    return row?.item ?? null;
  }

  /** The film of `title` (and `year`): the catalogue's, else looked up and kept with its poster. */
  async findFilm(title: string, year: number | null): Promise<Found<Film>> {
    const known = (this.db.prepare("SELECT * FROM film WHERE source <> 'copy' ORDER BY id").all() as Row[])
      .map(filmOf)
      .find((film) => titleKey(film.title) === titleKey(title) && (year === null || film.year === year));
    if (known) return { found: known, failed: null };
    const source = this.looking.tmdb ? "tmdb" : "wikidata";
    const asked = await this.cached(source, `${titleKey(title)}|${year ?? ""}`, () => findFilm(this.looking.web, title, year, this.looking.tmdb));
    if (asked.found === null) return { found: null, failed: asked.failed };
    return { found: await this.keepFilm(asked.found), failed: null };
  }

  /** The book of `title` (and `author`): the catalogue's, else looked up and kept with its cover. */
  async findBook(title: string, author: string | null): Promise<Found<Book>> {
    const known = (this.db.prepare("SELECT * FROM book WHERE source = 'openlibrary' ORDER BY id").all() as Row[])
      .map(bookOf)
      .find((book) => titleKey(book.title) === titleKey(title) && (author === null || book.authors.some((name) => titleKey(name).includes(titleKey(author)))));
    if (known) return { found: known, failed: null };
    const asked = await this.cached("openlibrary", `${titleKey(title)}|${author === null ? "" : titleKey(author)}`, () => findBook(this.looking.web, title, author));
    if (asked.found === null) return { found: null, failed: asked.failed };
    return { found: await this.keepBook(asked.found), failed: null };
  }

  /** Audible's audiobook editions of a title (looked up, each kept as an edition of `bookId` when given). */
  async findAudiobooks(title: string, author: string | null, bookId: number | null): Promise<Found<Audiobook[]>> {
    const asked = await this.cached("audible", `${titleKey(title)}|${author === null ? "" : titleKey(author)}`, () => audiobookEditions(this.looking.web, title, author));
    if (asked.found === null) return { found: null, failed: asked.failed };
    const kept: Audiobook[] = [];
    for (const edition of asked.found) kept.push(await this.keepAudiobook(edition, bookId));
    return { found: kept, failed: null };
  }

  /** The audiobook of `asin`: the catalogue's, else looked up and kept, as an edition of `bookId` when given. */
  async findAudiobook(asin: string, bookId: number | null): Promise<Found<Audiobook>> {
    const known = this.audiobook(asin);
    if (known) {
      if (known.bookId === null && bookId !== null) this.db.prepare("UPDATE audiobook SET book_id = ? WHERE asin = ?").run(bookId, asin);
      return { found: this.audiobook(asin), failed: null };
    }
    const asked = await this.cached("audible", `asin:${asin}`, () => audiobookByAsin(this.looking.web, asin));
    if (asked.found === null) return { found: null, failed: asked.failed };
    return { found: await this.keepAudiobook(asked.found, bookId), failed: null };
  }

  /**
   * A film a copy names that the catalogue has not looked up (a Letterboxd entry's: its title, year and TMDB id), kept
   * as the copy gave it so the copy's viewing has a film; a lookup later fills it in.
   */
  filmOfCopy(copy: { title: string; year: number | null; tmdb: string | null; letterboxd: string | null }): Film {
    if (copy.tmdb) {
      const known = this.filmByTmdb(copy.tmdb);
      if (known) return known;
    } else {
      // A copy that names no TMDB id (Letterboxd's export) is the film of its title and year the catalogue has, when it has one.
      const known = (this.db.prepare("SELECT * FROM film WHERE year IS ? ORDER BY source = 'copy', id").all(copy.year) as Row[])
        .map(filmOf)
        .find((film) => titleKey(film.title) === titleKey(copy.title));
      if (known) return known;
    }
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO film (title, year, tmdb, letterboxd, source, looked_up_at) VALUES (?, ?, ?, ?, 'copy', ?)")
      .run(copy.title, copy.year, copy.tmdb, copy.letterboxd, this.looking.now());
    return this.film(Number(lastInsertRowid))!;
  }

  /** A lookup's answer, from the lookup table when it was asked before; a failure is said, never kept. */
  private async cached<T>(source: string, query: string, ask: () => Promise<T | null>): Promise<Found<T>> {
    const row = this.db.prepare("SELECT answer FROM lookup WHERE source = ? AND query = ?").get(source, query) as { answer: string | null } | undefined;
    if (row) return { found: row.answer === null ? null : (JSON.parse(row.answer) as T), failed: null };
    let found: T | null;
    try {
      found = await ask();
    } catch (error) {
      return { found: null, failed: (error as Error).message };
    }
    this.db.prepare("INSERT OR REPLACE INTO lookup (source, query, answer, at) VALUES (?, ?, ?, ?)").run(source, query, found === null ? null : JSON.stringify(found), this.looking.now());
    return { found, failed: null };
  }

  private async picture(url: string | null): Promise<string | null> {
    return url === null ? null : (await keepArt(this.looking.web, this.looking.folder, url)).file;
  }

  /** A film found, into the catalogue: one of its TMDB or Wikidata id (a copy's stand-in filled in), else a new row. */
  private async keepFilm(found: FilmFound): Promise<Film> {
    const existing = this.db
      .prepare("SELECT * FROM film WHERE (tmdb IS NOT NULL AND tmdb = ?) OR (wikidata IS NOT NULL AND wikidata = ?) ORDER BY id LIMIT 1")
      .get(found.ids.tmdb, found.ids.wikidata) as Row | undefined;
    if (existing && filmOf(existing).source !== "copy") return filmOf(existing);
    const poster = await this.picture(found.poster);
    const values = [
      found.title, found.year, JSON.stringify(found.directors), found.runtimeMinutes, found.ids.tmdb, found.ids.imdb, found.ids.wikidata, found.ids.letterboxd,
      found.poster, poster, found.source, this.looking.now(),
    ];
    if (existing) {
      this.db
        .prepare("UPDATE film SET title = ?, year = ?, directors = ?, runtime_minutes = ?, tmdb = ?, imdb = ?, wikidata = ?, letterboxd = coalesce(?, letterboxd), poster_url = ?, poster_file = ?, source = ?, looked_up_at = ? WHERE id = ?")
        .run(...values, Number(existing.id));
      return this.film(Number(existing.id))!;
    }
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO film (title, year, directors, runtime_minutes, tmdb, imdb, wikidata, letterboxd, poster_url, poster_file, source, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(...values);
    return this.film(Number(lastInsertRowid))!;
  }

  private async keepBook(found: BookFound): Promise<Book> {
    if (found.ids.openLibrary) {
      const existing = this.db.prepare("SELECT * FROM book WHERE open_library = ?").get(found.ids.openLibrary) as Row | undefined;
      if (existing) return bookOf(existing);
    }
    const cover = await this.picture(found.cover);
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO book (title, authors, year, pages, open_library, isbn, cover_url, cover_file, source, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'openlibrary', ?)")
      .run(found.title, JSON.stringify(found.authors), found.year, found.pages, found.ids.openLibrary, found.ids.isbn, found.cover, cover, this.looking.now());
    return this.book(Number(lastInsertRowid))!;
  }

  private async keepAudiobook(found: AudiobookFound, bookId: number | null): Promise<Audiobook> {
    const existing = this.audiobook(found.asin);
    if (existing) {
      if (existing.bookId === null && bookId !== null) this.db.prepare("UPDATE audiobook SET book_id = ? WHERE asin = ?").run(bookId, found.asin);
      return this.audiobook(found.asin)!;
    }
    const cover = await this.picture(found.cover);
    this.db
      .prepare(
        "INSERT INTO audiobook (asin, book_id, title, authors, narrators, length_minutes, version, publisher, language, released, cover_url, cover_file, looked_up_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(found.asin, bookId, found.title, JSON.stringify(found.authors), JSON.stringify(found.narrators), found.lengthMinutes, found.version, found.publisher, found.language, found.released, found.cover, cover, this.looking.now());
    return this.audiobook(found.asin)!;
  }
}
