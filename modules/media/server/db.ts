// The media module's own database, media.sqlite in modules/media/ of the archive's folder, which the core opens for it
// (sdk/server.ts's ModuleDatabase; server/modules/store.ts runs the migrations):
//
//   film           the catalogue of films: each film looked up once (TMDB's, or Wikidata's and Wikipedia's without a
//                  key; lookup/films.ts), its title, year, directors and length, its ids at TMDB, IMDb, Wikidata and
//                  Letterboxd, and its poster: where it came from and the archive's own copy (art.ts)
//   book           the catalogue of books: each work from Open Library (lookup/books.ts), its authors, year, pages, ids
//                  and cover
//   audiobook      an audiobook edition of a book, from Audible's catalog, keyed on its ASIN: its narrators, length,
//                  abridged or not, publisher, language and cover. "I listened to it" means something only with the ASIN
//   film_watch     one row for each copy of a viewing: the owner's own entry (origin media, keyed watch/<id>) and each
//                  source's copy (origin letterboxd, keyed on Letterboxd's id; origin jellyfin, keyed jellyfin/<the id
//                  of the play that began it in Jellyfin's activity log>), each as it was given. Which copies are
//                  one viewing (the same film by its TMDB id, else its title and year, on the same day) is worked out
//                  at read time, never stored (diary.ts, tabs.ts), as the exercise module's workouts are
//   removed_watch  the key of each of Jellyfin's copies the owner took out (diary.ts's removeWatch), so no later read of
//                  Jellyfin brings it back: nothing of the film
//   book_read      one row for each copy of a reading: his own entry (origin media, read/<id>) and each source's copy
//                  (origin audible, from Amazon's export), its format (print, ebook or audio), the edition (ASIN) for
//                  an audiobook, and the days it was begun and finished
//                  (each of his own entries also keeps its time of day and how it is known, when it has one, and a
//                  Jellyfin copy the time of day its play began). An Audiobookshelf copy (origin audiobookshelf, keyed
//                  on its item there) keeps the time of day it was finished or begun too
//   book_sitting   one row for each listen of a book Audiobookshelf recorded (keyed on its session's id): the copy it is
//                  a listen of, when it began and how many minutes were listened
//   shelf_book     every audiobook the owner's Audiobookshelf holds, as it last said: what a Listen link opens
//   lookup         each answer a lookup source gave for a query, kept so a title is asked of the web once
//   source, connector_state   the host's record of the module's connectors' runs (sdk/server.ts's CONNECTOR_TABLES)
//
// His own entries hold his note (content: his words, read only by its drawer and media_read); a copy holds no review's
// words, only how long it is.

import { CONNECTOR_TABLES, type ModuleDatabase } from "life-archive/sdk/server.ts";

/** The module's id, which names its folder in modules/ of both the checkout and the archive's folder, and its rows in the calendar. */
export const MEDIA = "media";

/** The origin of the owner's own entries, logged by hand (by a command or an agent): the module's own. */
export const OWN = MEDIA;

/** The origin of Jellyfin's copies (connectors/jellyfin), its platform's: the one source of viewings whose copies keep a time of day. */
export const JELLYFIN = "jellyfin";

/** The origin of Audiobookshelf's copies and sittings (connectors/audiobookshelf), its platform's. */
export const AUDIOBOOKSHELF = "audiobookshelf";

/** The calendar's kinds: a viewing, a reading or a listening, and one sitting of a listening. */
export const FILM_KIND = "film_watch";
export const BOOK_KIND = "book_read";
export const SITTING_KIND = "book_sitting";

/** The folder in modules/media/ of the archive's folder that keeps the posters and covers (art.ts). */
export const ART_FOLDER = "art";

const DAY = (column: string) => `${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`;
const RATING = (column: string) => `${column} IS NULL OR (${column} >= 0.5 AND ${column} <= 5 AND ${column} * 2 = round(${column} * 2))`;
const NAMES = (column: string) => `json_valid(${column}) AND json_type(${column}) = 'array'`;

const MIGRATIONS: readonly string[] = [
  `
  ${CONNECTOR_TABLES}
  CREATE TABLE film (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL CHECK (title <> ''),
    year INTEGER,
    directors TEXT NOT NULL DEFAULT '[]' CHECK (${NAMES("directors")}),
    runtime_minutes INTEGER CHECK (runtime_minutes > 0),
    tmdb TEXT UNIQUE,
    imdb TEXT,
    wikidata TEXT UNIQUE,
    letterboxd TEXT,                           -- its slug on Letterboxd (past-lives)
    poster_url TEXT,                           -- where its poster came from
    poster_file TEXT,                          -- the archive's copy, in art/ (art.ts)
    source TEXT NOT NULL CHECK (source IN ('tmdb', 'wikidata', 'copy')),
    looked_up_at INTEGER NOT NULL
  );
  CREATE TABLE book (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL CHECK (title <> ''),
    authors TEXT NOT NULL DEFAULT '[]' CHECK (${NAMES("authors")}),
    year INTEGER,
    pages INTEGER CHECK (pages > 0),
    open_library TEXT UNIQUE,                  -- the work, /works/OL...W
    isbn TEXT,
    cover_url TEXT,
    cover_file TEXT,
    source TEXT NOT NULL CHECK (source IN ('openlibrary', 'audible', 'copy')),
    looked_up_at INTEGER NOT NULL
  );
  CREATE TABLE audiobook (
    asin TEXT PRIMARY KEY CHECK (asin <> ''),
    book_id INTEGER REFERENCES book (id),
    title TEXT NOT NULL CHECK (title <> ''),
    authors TEXT NOT NULL DEFAULT '[]' CHECK (${NAMES("authors")}),
    narrators TEXT NOT NULL DEFAULT '[]' CHECK (${NAMES("narrators")}),
    length_minutes INTEGER CHECK (length_minutes > 0),
    version TEXT,                              -- unabridged, abridged
    publisher TEXT,
    language TEXT,
    released TEXT,
    cover_url TEXT,
    cover_file TEXT,
    looked_up_at INTEGER NOT NULL
  );
  CREATE TABLE film_watch (
    id INTEGER PRIMARY KEY,
    origin TEXT NOT NULL CHECK (origin <> ''),  -- media (his own), letterboxd
    native_id TEXT NOT NULL CHECK (native_id <> ''),
    film_id INTEGER REFERENCES film (id),       -- the catalogue's film, once known
    title TEXT NOT NULL CHECK (title <> ''),    -- the film as the copy names it
    year INTEGER,
    tmdb TEXT,
    day TEXT NOT NULL CHECK (${DAY("day")}),
    rating REAL CHECK (${RATING("rating")}),
    rewatch INTEGER NOT NULL CHECK (rewatch IN (0, 1)),
    liked INTEGER NOT NULL DEFAULT 0 CHECK (liked IN (0, 1)),
    note TEXT NOT NULL DEFAULT '',              -- his own entry's note: his words
    review_chars INTEGER CHECK (review_chars >= 0),  -- a copy's review, its length alone
    logged_by TEXT,
    why TEXT,                                   -- his words asking for it, for an entry an agent logged
    logged_at INTEGER NOT NULL,
    first_source_id INTEGER REFERENCES source (id),
    last_source_id INTEGER REFERENCES source (id),
    UNIQUE (origin, native_id)
  );
  CREATE INDEX film_watch_day ON film_watch (day);
  CREATE TABLE book_read (
    id INTEGER PRIMARY KEY,
    origin TEXT NOT NULL CHECK (origin <> ''),  -- media (his own), audible
    native_id TEXT NOT NULL CHECK (native_id <> ''),
    book_id INTEGER REFERENCES book (id),
    asin TEXT,                                  -- the audiobook edition, for one listened to
    title TEXT NOT NULL CHECK (title <> ''),
    authors TEXT NOT NULL DEFAULT '[]' CHECK (${NAMES("authors")}),
    format TEXT NOT NULL CHECK (format IN ('print', 'ebook', 'audio')),
    started TEXT CHECK (started IS NULL OR ${DAY("started")}),
    finished TEXT CHECK (finished IS NULL OR (${DAY("finished")} AND (started IS NULL OR finished >= started))),
    listened_minutes INTEGER CHECK (listened_minutes >= 0),
    rating REAL CHECK (${RATING("rating")}),
    note TEXT NOT NULL DEFAULT '',
    logged_by TEXT,
    why TEXT,
    logged_at INTEGER NOT NULL,
    first_source_id INTEGER REFERENCES source (id),
    last_source_id INTEGER REFERENCES source (id),
    CHECK (started IS NOT NULL OR finished IS NOT NULL),
    UNIQUE (origin, native_id)
  );
  CREATE TABLE lookup (
    source TEXT NOT NULL,                       -- tmdb, wikidata, openlibrary, audible
    query TEXT NOT NULL,                        -- what was asked, as lookup/cache.ts keys it
    answer TEXT CHECK (answer IS NULL OR json_valid(answer)),  -- what it gave; NULL for nothing found
    at INTEGER NOT NULL,
    PRIMARY KEY (source, query)
  );
  `,
  // His own entry's time of day (start_here's "Times on anything you log"; sdk/server.ts's placeEntry): the time he
  // stated (user_stated), or, none stated, when he told it (message_received, time told); none for one his words put
  // earlier, and for every entry from before the diary kept times. A film's is on its day watched, a book's on its day
  // finished (else begun). A source's copy keeps none, but for a source that records when it played (Jellyfin, from
  // the connector of 28 November 2026): its time, with no basis, since the source timestamps it itself.
  `
  ALTER TABLE film_watch ADD COLUMN time TEXT CHECK (time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]');
  ALTER TABLE film_watch ADD COLUMN time_basis TEXT CHECK (time_basis IS NULL OR (time IS NOT NULL AND time_basis IN ('user_stated', 'message_received')));
  ALTER TABLE book_read ADD COLUMN time TEXT CHECK (time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]');
  ALTER TABLE book_read ADD COLUMN time_basis TEXT CHECK (time_basis IS NULL OR (time IS NOT NULL AND time_basis IN ('user_stated', 'message_received')));
  `,
  // His own entry's time may be read from his own recorded data (data_recorded, since 3 December 2026: his location
  // history, a device's record), with where it was read beside it (time_source: which data and which record), and only
  // then. SQLite changes no CHECK in place, so the basis moves to a column whose CHECK knows it, keeping each entry's.
  `
  ALTER TABLE film_watch ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IS NULL OR (time IS NOT NULL AND time_basis_next IN ('user_stated', 'message_received', 'data_recorded')));
  UPDATE film_watch SET time_basis_next = time_basis;
  ALTER TABLE film_watch DROP COLUMN time_basis;
  ALTER TABLE film_watch RENAME COLUMN time_basis_next TO time_basis;
  ALTER TABLE film_watch ADD COLUMN time_source TEXT CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END);
  ALTER TABLE book_read ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IS NULL OR (time IS NOT NULL AND time_basis_next IN ('user_stated', 'message_received', 'data_recorded')));
  UPDATE book_read SET time_basis_next = time_basis;
  ALTER TABLE book_read DROP COLUMN time_basis;
  ALTER TABLE book_read RENAME COLUMN time_basis_next TO time_basis;
  ALTER TABLE book_read ADD COLUMN time_source TEXT CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END);
  `,
  // Jellyfin's copies he took out: Jellyfin's log still holds the play, and every read of it gives the copy again.
  `
  CREATE TABLE removed_watch (
    origin TEXT NOT NULL CHECK (origin <> ''),
    native_id TEXT NOT NULL CHECK (native_id <> ''),
    removed_at INTEGER NOT NULL,
    PRIMARY KEY (origin, native_id)
  );
  `,
  // Audiobookshelf's listens and the books it holds (the connector of 1 January 2027).
  `
  CREATE TABLE book_sitting (
    id INTEGER PRIMARY KEY,
    origin TEXT NOT NULL CHECK (origin <> ''),
    native_id TEXT NOT NULL CHECK (native_id <> ''),
    book TEXT NOT NULL CHECK (book <> ''),      -- its book_read copy's native_id, of the same origin
    title TEXT NOT NULL CHECK (title <> ''),
    day TEXT NOT NULL CHECK (${DAY("day")}),
    time TEXT NOT NULL CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
    minutes INTEGER NOT NULL CHECK (minutes >= 0),
    logged_at INTEGER NOT NULL,
    first_source_id INTEGER REFERENCES source (id),
    last_source_id INTEGER REFERENCES source (id),
    UNIQUE (origin, native_id)
  );
  CREATE INDEX book_sitting_book ON book_sitting (origin, book);
  CREATE TABLE shelf_book (
    item TEXT PRIMARY KEY CHECK (item <> ''),   -- its id on the server, which its page is opened by
    title TEXT NOT NULL CHECK (title <> ''),
    title_key TEXT NOT NULL,                    -- the title as titles are compared (catalogue.ts's titleKey)
    authors TEXT NOT NULL DEFAULT '[]' CHECK (${NAMES("authors")}),
    asin TEXT,
    minutes INTEGER
  );
  `,
];

/** The database as the module declares it (module.ts). */
export const MEDIA_DATABASE: ModuleDatabase = { file: "media.sqlite", migrations: MIGRATIONS };
