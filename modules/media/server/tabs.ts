// The Films, Books and Listening tables, the module's (sdk/server.ts's `tabs`), which the Events page's Tables lists and opens as
// it keeps them, over the calendar's rows (calendar.ts): one row for each viewing and each reading, however many sources
// have a copy of it, with the poster or cover the archive keeps.
//
// Copies are one viewing when they are of the same film on the same day, or a day apart between Jellyfin's and
// another's where it is the play the other is of, never two plays of Jellyfin's (diary.ts's sameViewing, said here in
// SQL: TMDB's id where both have one, else the title and, where both say, the year), and one reading when they are of
// the same edition (or title) finished (or begun) on the same day (sameReading). A row is its first copy, his own
// diary's before a source's, and says which sources keep it: "Your diary, Letterboxd", or his diary alone while Letterboxd has
// no copy yet (the Letterboxd filter's Pending: what the import file holds). A viewing is at the best time any of its
// copies has (TIME_RANK): a time he stated, else the time Jellyfin's play began, else the time he told it, else none; a reading likewise,
// Audiobookshelf's the time a source recorded. An audiobook his server holds has a Listen link that opens it there
// (shelf.ts). The Listening table is the sittings Audiobookshelf recorded, one row each.

import { dateText, sourceTab, timeText, type SourceRow } from "life-archive/sdk/server.ts";
import { FORMAT_NAMES, ORIGIN_NAMES } from "./calendar.ts";
import { BOOK_KIND, FILM_KIND, JELLYFIN, MEDIA, OWN, SITTING_KIND } from "./db.ts";
import { listenCell } from "./shelf.ts";

const fact = (row: string, key: string) => `${row}.facts ->> '$.${key}'`;

/** Two calendar rows `a` and `b` are of the same film (diary.ts's sameFilm): TMDB's id where both have one, else the title and, where both say, the year. */
const sameFilm = (a: string, b: string) => `(CASE WHEN ${fact(a, "tmdb")} IS NOT NULL AND ${fact(b, "tmdb")} IS NOT NULL THEN ${fact(a, "tmdb")} = ${fact(b, "tmdb")}
  ELSE ${fact(a, "title_key")} = ${fact(b, "title_key")} AND (${fact(a, "year")} IS NULL OR ${fact(b, "year")} IS NULL OR ${fact(a, "year")} = ${fact(b, "year")}) END)`;

/** How many days apart two calendar rows' days are. */
const daysApart = (a: string, b: string) => `abs(julianday(${a}.day) - julianday(${b}.day))`;

/**
 * The calendar row `play` of Jellyfin's is the one play the row `told` of another source's is a copy of (diary.ts's
 * sameViewing): of the same film, within a day of it, and no other play `x` of that film is nearer (the same day before
 * a day apart), nor an earlier one as near. (The cheap tests come first: this is asked of every pair of rows.)
 */
const playOf = (play: string, told: string) => `(${play}.origin = '${JELLYFIN}' AND ${told}.origin <> '${JELLYFIN}' AND ${daysApart(play, told)} <= 1 AND ${sameFilm(play, told)} AND NOT EXISTS (
  SELECT 1 FROM event x WHERE x.kind = ${play}.kind AND x.origin = '${JELLYFIN}' AND x.id <> ${play}.id AND ${daysApart("x", told)} <= 1 AND ${sameFilm("x", told)}
    AND (${daysApart("x", told)} < ${daysApart(play, told)} OR (${daysApart("x", told)} = ${daysApart(play, told)} AND (x.at < ${play}.at OR (x.at = ${play}.at AND x.id < ${play}.id))))))`;

/**
 * Two calendar rows `o` and `e` of viewings are copies of one (diary.ts's sameViewing): of the same film; between two
 * sources that are not Jellyfin, on the same day; between a play of Jellyfin's and another source's copy, the play it
 * is of (playOf). Two plays of Jellyfin's never are.
 */
const SAME_VIEWING = `((o.origin <> '${JELLYFIN}' AND e.origin <> '${JELLYFIN}' AND o.day = e.day AND ${sameFilm("o", "e")}) OR ${playOf("o", "e")} OR ${playOf("e", "o")})`;

/** Two calendar rows of readings are copies of one (diary.ts's sameReading): the row's day is when it was finished, else begun. */
const SAME_READING = `o.day = e.day AND (CASE WHEN ${fact("o", "asin")} IS NOT NULL AND ${fact("e", "asin")} IS NOT NULL THEN ${fact("o", "asin")} = ${fact("e", "asin")}
  ELSE ${fact("o", "title_key")} = ${fact("e", "title_key")} END)`;

/** `o` comes before `e` as the copy a row shows: his own diary's first, then the first kept. */
const BEFORE = `((o.origin <> '${OWN}') < (e.origin <> '${OWN}') OR ((o.origin <> '${OWN}') = (e.origin <> '${OWN}') AND o.id < e.id))`;

/**
 * Which copy's time a viewing is at, best first (diary.ts's timeRank): a time he gave (his own entry's, user_stated, or
 * read from his recorded data at his word, data_recorded), then the time a source recorded its play beginning
 * (Jellyfin's; for a reading, Audiobookshelf's finish), then the time he told it (message_received), then none. So a time he gave is never put aside for
 * Jellyfin's, and Jellyfin's is put before the moment he happened to tell the archive.
 */
const TIME_RANK = `CASE WHEN o.origin = '${OWN}' AND o.time_basis IN ('user_stated', 'data_recorded') THEN 0 WHEN o.origin <> '${OWN}' AND ${fact("o", "timed")} = 1 THEN 1
  WHEN ${fact("o", "timed")} = 1 THEN 2 ELSE 3 END`;

/** A column of the copy of the viewing `e` stands for whose time is best (TIME_RANK). */
const bestTimed = (kind: string, same: string, column: string) =>
  `(SELECT ${column} FROM event o WHERE o.kind = '${kind}' AND (o.id = e.id OR (${same})) ORDER BY ${TIME_RANK}, o.at, o.id LIMIT 1)`;

/** One row a viewing (or a reading): its first copy, with every source that keeps a copy of it; `at`, its moment (the first copy's unless said). */
const sourceOf = (kind: string, same: string, columns: string, at = "e.at") => `
  SELECT e.id, e.origin, e.native_id, e.kind, e.subkind, ${at} AS at, e.day, e.has_content, ${columns},
    (SELECT group_concat(origin) FROM (SELECT DISTINCT o.origin FROM event o WHERE o.kind = '${kind}' AND (o.id = e.id OR (${same})) ORDER BY o.origin <> '${OWN}', o.origin)) AS origins
  FROM event e
  WHERE e.kind = '${kind}' AND NOT EXISTS (SELECT 1 FROM event o WHERE o.kind = '${kind}' AND o.id <> e.id AND ${same} AND ${BEFORE})`;

/** A rating, as Letterboxd draws it: ★★★½. */
export function stars(rating: number | null): string | null {
  if (rating === null) return null;
  return `${"★".repeat(Math.floor(rating))}${rating % 1 === 0.5 ? "½" : ""}`;
}

const keptIn = (origins: unknown) => String(origins ?? "").split(",").filter(Boolean).map((origin) => ORIGIN_NAMES[origin] ?? origin).join(", ");

/**
 * Whether his diary and Letterboxd both keep a viewing, his diary and not Letterboxd (pending), Letterboxd and not his
 * diary, or neither (Jellyfin alone: a play no diary has, which the import file does not hold).
 */
const LETTERBOXD = `CASE WHEN instr(origins, 'letterboxd') > 0 THEN (CASE WHEN instr(origins, '${OWN}') > 0 THEN 'both' ELSE 'only' END)
  WHEN instr(origins, '${OWN}') > 0 THEN 'pending' ELSE 'neither' END`;
const LETTERBOXD_NAMES: Record<string, string> = { both: "On Letterboxd", pending: "Pending", only: "Letterboxd, not your diary", neither: "Jellyfin alone" };

const number = (value: unknown) => (value === null || value === undefined ? null : Number(value));

/** A row with no time of day: every copy but his own entries that have one (calendar.ts's `timed`). */
const UNTIMED = "coalesce(timed, 0) = 0";

/** Whether a row was given a time of day: 1, else null (the calendar's cards read it, never shown as a column). */
const timedOf = (raw: SourceRow) => (Number(raw.timed) === 1 ? 1 : null);

/** When a row was, as its When cell says it: the moment, for one with a time of day; else its date. */
const whenOf = (raw: SourceRow) => (timedOf(raw) ? Number(raw.at) : dateText(Number(raw.at)));

/** A reading not finished, on the day it was begun, and at its time when it has one. */
const begunOf = (raw: SourceRow) => `Begun ${dateText(Number(raw.at))}${timedOf(raw) ? `, ${timeText(Number(raw.at))}` : ""}`;

export const FILMS_TAB = sourceTab({
  kind: "films",
  label: "Films",
  noun: ["viewing", "viewings"],
  module: MEDIA,
  columns: [
    { key: "poster", label: "Poster", kind: "image", width: 64 },
    { key: "when", label: "Watched", kind: "time", width: 180, sortable: true },
    { key: "film", label: "Film", kind: "text", width: 220 },
    { key: "year", label: "Year", kind: "text", width: 70, numeric: true, sortable: true },
    { key: "directors", label: "Director", kind: "text", width: 160 },
    { key: "rating", label: "Rating", kind: "text", width: 100, sortable: true },
    { key: "rewatch", label: "Rewatch", kind: "text", width: 90 },
    { key: "kept", label: "Kept in", kind: "text", width: 230 },
  ],
  sort: "when",
  splits: ["letterboxd"],
  sorts: { when: "at", year: "year", rating: "rating" },
  source: sourceOf(
    FILM_KIND,
    SAME_VIEWING,
    `${fact("e", "title")} AS title, ${fact("e", "year")} AS year, ${fact("e", "directors")} AS directors, ${fact("e", "rating")} AS rating,
     ${fact("e", "liked")} AS liked, ${fact("e", "poster")} AS poster, ${fact("e", "runtime")} AS runtime,
     ${bestTimed(FILM_KIND, SAME_VIEWING, fact("o", "timed"))} AS timed`,
    bestTimed(FILM_KIND, SAME_VIEWING, "o.at"),
  ),
  undated: { when: UNTIMED, day: "day" },
  filters: [
    { key: "letterboxd", label: "Letterboxd", kind: "choice", expr: LETTERBOXD, name: (value) => LETTERBOXD_NAMES[value] ?? value, order: Object.keys(LETTERBOXD_NAMES) },
    { key: "rewatch", label: "Rewatch", kind: "choice", expr: "subkind", name: (value) => (value === "rewatch" ? "Rewatch" : "First time"), order: ["first", "rewatch"] },
  ],
  measures: [
    { key: "viewings", label: "Viewings", unit: "count", expr: "count(r.id)" },
    { key: "minutes", label: "Hours watched", unit: "minutes", expr: "coalesce(sum(r.runtime), 0)" },
  ],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    at: Number(raw.at),
    cells: {
      poster: raw.poster,
      when: whenOf(raw),
      timed: timedOf(raw),
      film: String(raw.title),
      year: raw.year === null ? null : String(raw.year),
      directors: raw.directors,
      rating: stars(number(raw.rating)),
      rewatch: raw.subkind === "rewatch" ? "Rewatch" : null,
      kept: keptIn(raw.origins),
    },
  }),
});

/** The reading's book on his audiobook server: whichever copy's is known (calendar.ts's `shelf_item`). */
const SHELF_ITEM = `(SELECT ${fact("o", "shelf_item")} FROM event o WHERE o.kind = '${BOOK_KIND}' AND (o.id = e.id OR (${SAME_READING})) AND ${fact("o", "shelf_item")} IS NOT NULL ORDER BY o.id <> e.id, o.id LIMIT 1)`;

export const BOOKS_TAB = sourceTab({
  kind: "books",
  label: "Books",
  noun: ["reading", "readings"],
  module: MEDIA,
  columns: [
    { key: "cover", label: "Cover", kind: "image", width: 64 },
    { key: "when", label: "Finished", kind: "time", width: 215, sortable: true },
    { key: "book", label: "Book", kind: "text", width: 220 },
    { key: "listen", label: "Listen", kind: "page", width: 90 },
    { key: "authors", label: "Author", kind: "text", width: 140 },
    { key: "format", label: "Format", kind: "text", width: 100 },
    { key: "narrators", label: "Narrator", kind: "text", width: 130 },
    { key: "length", label: "Length", kind: "duration", width: 100, numeric: true, sortable: true },
    { key: "rating", label: "Rating", kind: "text", width: 100, sortable: true },
    { key: "kept", label: "Kept in", kind: "text", width: 150 },
  ],
  sort: "when",
  splits: ["format"],
  sorts: { when: "at", length: "length_minutes", rating: "rating" },
  source: sourceOf(
    BOOK_KIND,
    SAME_READING,
    `${fact("e", "title")} AS title, ${fact("e", "authors")} AS authors, ${fact("e", "narrators")} AS narrators, ${fact("e", "length_minutes")} AS length_minutes,
     ${fact("e", "rating")} AS rating, ${fact("e", "cover")} AS cover, ${fact("e", "finished")} AS finished, ${fact("e", "started")} AS started,
     ${bestTimed(BOOK_KIND, SAME_READING, fact("o", "timed"))} AS timed, ${SHELF_ITEM} AS shelf_item`,
    bestTimed(BOOK_KIND, SAME_READING, "o.at"),
  ),
  undated: { when: UNTIMED, day: "day" },
  filters: [{ key: "format", label: "Format", kind: "choice", expr: "subkind", name: (value) => FORMAT_NAMES[value] ?? value, order: Object.keys(FORMAT_NAMES) }],
  measures: [
    { key: "readings", label: "Readings", unit: "count", expr: "count(r.id)" },
    { key: "minutes", label: "Hours listened", unit: "minutes", noun: ["audiobook", "audiobooks"], expr: "coalesce(sum(CASE WHEN r.subkind = 'audio' THEN r.length_minutes END), 0)" },
  ],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    at: Number(raw.at),
    cells: {
      cover: raw.cover,
      when: raw.finished === null ? begunOf(raw) : whenOf(raw),
      timed: timedOf(raw),
      book: String(raw.title),
      listen: listenCell(raw.shelf_item),
      authors: raw.authors,
      format: FORMAT_NAMES[String(raw.subkind)] ?? String(raw.subkind),
      narrators: raw.narrators,
      length: raw.length_minutes === null ? null : Number(raw.length_minutes) * 60,
      rating: stars(number(raw.rating)),
      kept: keptIn(raw.origins),
    },
  }),
});

export const LISTENING_TAB = sourceTab({
  kind: "listening",
  label: "Listening",
  noun: ["sitting", "sittings"],
  module: MEDIA,
  columns: [
    { key: "cover", label: "Cover", kind: "image", width: 64 },
    { key: "when", label: "Began", kind: "time", width: 180, sortable: true },
    { key: "book", label: "Book", kind: "text", width: 260 },
    { key: "listened", label: "Listened", kind: "duration", width: 110, numeric: true, sortable: true },
    { key: "listen", label: "Listen", kind: "page", width: 90 },
    { key: "authors", label: "Author", kind: "text", width: 200 },
  ],
  sort: "when",
  splits: [],
  sorts: { when: "at", listened: "minutes" },
  source: `SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, e.has_content, ${fact("e", "title")} AS title, ${fact("e", "authors")} AS authors,
    ${fact("e", "cover")} AS cover, ${fact("e", "minutes")} AS minutes, ${fact("e", "shelf_item")} AS shelf_item FROM event e WHERE e.kind = '${SITTING_KIND}'`,
  filters: [],
  measures: [
    { key: "minutes", label: "Hours listened", unit: "minutes", noun: ["audiobook", "audiobooks"], expr: "coalesce(sum(r.minutes), 0)" },
    { key: "sittings", label: "Sittings", unit: "count", expr: "count(r.id)" },
  ],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    at: Number(raw.at),
    cells: { cover: raw.cover, when: Number(raw.at), book: String(raw.title), listened: Number(raw.minutes) * 60, listen: listenCell(raw.shelf_item), authors: raw.authors },
  }),
});
