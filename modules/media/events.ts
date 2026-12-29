// The media module's own kinds of event (module.ts's `connectors`, its `kinds`; sdk/server.ts's ModuleConnectors): what
// its connectors write and its writer reads (server/apply.ts). A viewing's copy (letterboxd-rss and letterboxd-export,
// origin `letterboxd`; jellyfin, origin `jellyfin`, with the time of day it began) is a `film-watch`; a reading's
// (audible-export, origin `audible`) a `book-read`: the title and ids, the day, the rating, never a review's or a note's
// words. Each with its check, which the host runs on every event of the kind one of the module's connectors writes,
// written with the core's field checkers the SDK hands on, and the ones it does not, the rating and the time of day,
// the module's own. Both moved here from the core's contract (server/connectors/contract.ts) on 18 November 2026, word
// for word: the same fields, the same checks in the same order, the same refusals, which reach an import's log
// (events.test.ts holds each check to its words); a film-watch's `time` came after, with Jellyfin's connector.
// Imported by the connectors' processes and the server half alike.

import { bool, contentFree, count, day, oneOf, optional, text, type EventCheck } from "life-archive/sdk/server.ts";

/** The `film-watch` kind: one source's copy of a film watched on a day. */
export const FILM_WATCH = "film-watch";

/** The `book-read` kind: one source's copy of a book read or listened to. */
export const BOOK_READ = "book-read";

/**
 * One source's copy of a film watched on a day (a Letterboxd diary entry): the film as the copy names it (its title,
 * year and ids), the day, the rating and flags, and how long its review is, never the review's words.
 */
export interface FilmWatchEvent {
  kind: typeof FILM_WATCH;
  /** The source's own id for the entry, the same every import. */
  id: string;
  title: string;
  year?: number;
  /** TMDB's movie id, the key a copy is joined to the archive's own entry by (with the day). */
  tmdb?: string;
  /** The film's slug on Letterboxd (past-lives), when the copy names it. */
  letterboxd?: string;
  /** The local day it was watched, YYYY-MM-DD. */
  day: string;
  /**
   * The local time of day it began on `day`, HH:MM, for a source that records when it played (Jellyfin); none from
   * Letterboxd, whose diary keeps the day alone.
   */
  time?: string;
  /** 0.5 to 5 in halves, when rated. */
  rating?: number;
  rewatch: boolean;
  liked?: boolean;
  /** How many characters its review has, when it has one. */
  reviewChars?: number;
}

/** The forms a book is read in. */
export const BOOK_FORMATS = ["print", "ebook", "audio"] as const;

/** One source's copy of a book read or listened to (Audible's account export): the book, its format, when, never notes. */
export interface BookReadEvent {
  kind: typeof BOOK_READ;
  id: string;
  title: string;
  authors?: string[];
  format: (typeof BOOK_FORMATS)[number];
  /** Audible's id of the audiobook edition, for one listened to. */
  asin?: string;
  /** The local days it was begun and finished, YYYY-MM-DD; at least one. */
  started?: string;
  finished?: string;
  /** How many minutes of it were listened to, when the source says. */
  listenedMinutes?: number;
}

/** The module's own events, which its `apply` reads beside the envelope's. */
export type MediaEvent = FilmWatchEvent | BookReadEvent;

/** A rating on Letterboxd's scale: 0.5 to 5, in halves. */
function rating(e: Record<string, unknown>, key: string): string | null {
  const value = e[key];
  return typeof value === "number" && value >= 0.5 && value <= 5 && Number.isInteger(value * 2) ? null : `${key} must be 0.5 to 5 in halves`;
}

/** A time of day, 24-hour HH:MM. */
function clock(e: Record<string, unknown>, key: string): string | null {
  return typeof e[key] === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(e[key]) ? null : `${key} must be a time of day, HH:MM`;
}

/** Each kind's check: what is wrong with the event as the connector wrote it, naming fields and never quoting a value, or null. */
export const MEDIA_KINDS: { readonly [K in MediaEvent["kind"]]: EventCheck } = {
  [FILM_WATCH]: (e) =>
    contentFree(e) ?? text(e, "id") ?? text(e, "title") ?? optional(e, "year", count) ?? optional(e, "tmdb", text) ?? optional(e, "letterboxd", text) ??
    day(e, "day") ?? optional(e, "time", clock) ?? optional(e, "rating", rating) ?? bool(e, "rewatch") ?? optional(e, "liked", bool) ?? optional(e, "reviewChars", count),
  [BOOK_READ]: (e) =>
    contentFree(e) ?? text(e, "id") ?? text(e, "title") ??
    optional(e, "authors", (e, k) => (Array.isArray(e[k]) && (e[k] as unknown[]).every((a) => typeof a === "string" && a !== "") ? null : `${k} must be a list of names`)) ??
    oneOf(e, "format", BOOK_FORMATS) ?? optional(e, "asin", text) ?? optional(e, "started", day) ?? optional(e, "finished", day) ??
    (e.started === undefined && e.finished === undefined ? "started or finished is missing" : null) ??
    (typeof e.started === "string" && typeof e.finished === "string" && e.started > e.finished ? "started must not be after finished" : null) ??
    optional(e, "listenedMinutes", count),
};
