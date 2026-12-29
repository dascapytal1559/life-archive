// Letterboxd, both ways. Out: the import file of his viewings Letterboxd has no copy of yet (diary.ts's pending), in the
// columns letterboxd.com/import reads (Title, Year, tmdbID, imdbID, WatchedDate, Rating, Rewatch, Review), which he
// uploads himself, signed in: there is no open API to write with, and nothing signs in for him. A note goes in as the
// Review only when he asks (`--with-notes`), since a review on Letterboxd is public. In: a copy of each diary entry, from
// his public profile's feed (letterboxd.com/<username>/rss/, the latest 50: watched date, rewatch, rating, like, title,
// year and TMDB id) or from his account's export (diary.csv, with reviews.csv for how long each review is), as
// film-watch events; a review's words are never kept, only its length. Once a viewing's copy comes back, it is no
// longer pending.

import { decodeEntities } from "life-archive/sdk/server.ts";
import type { FilmWatchEvent } from "../events.ts";
import type { Catalogue } from "./catalogue.ts";
import { writeCsv } from "./csv.ts";
import type { Watch } from "./diary.ts";

/** The import file's columns, as letterboxd.com/about/importing-data/ names them. */
export const IMPORT_COLUMNS = ["Title", "Year", "tmdbID", "imdbID", "WatchedDate", "Rating", "Rewatch", "Review"] as const;

/** The import file of `pending`, oldest first; with `notes`, his note on each as its Review. */
export function importCsv(pending: readonly Watch[], catalogue: Catalogue, { notes = false }: { notes?: boolean } = {}): string {
  return writeCsv(
    IMPORT_COLUMNS,
    pending.map((watch) => {
      const film = watch.filmId === null ? null : catalogue.film(watch.filmId);
      return {
        Title: film?.title ?? watch.title,
        Year: watch.year ?? film?.year ?? null,
        tmdbID: watch.tmdb ?? film?.tmdb ?? null,
        imdbID: film?.imdb ?? null,
        WatchedDate: watch.day,
        Rating: watch.rating,
        Rewatch: watch.rewatch ? "true" : "false",
        Review: notes && watch.note !== "" ? watch.note : null,
      };
    }),
  );
}

/** The text of one tag `name` (namespaced: letterboxd:watchedDate) in an item, or null. */
function tag(item: string, name: string): string | null {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(item);
  if (!match) return null;
  const inner = match[1]!.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(inner);
  return cdata ? cdata[1]! : decodeEntities(inner);
}

/** How many characters a feed item's review has: its description's paragraphs but the poster and the "Watched on" line. */
export function reviewLength(description: string | null): number {
  if (!description) return 0;
  const paragraphs = [...description.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1]!);
  const words = paragraphs
    .filter((p) => !/<img\s/i.test(p))
    .map((p) => decodeEntities(p.replace(/<[^>]+>/g, "")).trim())
    .filter((p) => p !== "" && !/^Watched on \w+ \w+ \d{1,2}, \d{4}\.?$/.test(p) && !/^This review may contain spoilers\.?$/i.test(p));
  return words.join("\n").length;
}

const yes = (value: string | null) => value !== null && /^(yes|true)$/i.test(value.trim());

/** Letterboxd's slug for a film, from a link to it or to an entry of it (…/film/past-lives/…). */
export const slugOf = (link: string | null): string | null => (link ? (/\/film\/([^/]+)\//.exec(link)?.[1] ?? null) : null);

/** The diary entries of a profile's feed (a list or anything else in it left out), as copies. */
export function feedEntries(xml: string): FilmWatchEvent[] {
  const events: FilmWatchEvent[] = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const day = tag(item!, "letterboxd:watchedDate");
    const id = tag(item!, "guid");
    const title = tag(item!, "letterboxd:filmTitle");
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !id || !title) continue;
    const year = Number(tag(item!, "letterboxd:filmYear"));
    const rating = Number(tag(item!, "letterboxd:memberRating"));
    const tmdb = tag(item!, "tmdb:movieId");
    const slug = slugOf(tag(item!, "link"));
    const review = reviewLength(tag(item!, "description"));
    events.push({
      kind: "film-watch", id, title, day, rewatch: yes(tag(item!, "letterboxd:rewatch")), liked: yes(tag(item!, "letterboxd:memberLike")),
      ...(Number.isInteger(year) && year > 0 ? { year } : {}),
      ...(rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2) ? { rating } : {}),
      ...(tmdb ? { tmdb } : {}),
      ...(slug ? { letterboxd: slug } : {}),
      ...(review > 0 ? { reviewChars: review } : {}),
    });
  }
  return events;
}

/**
 * The diary of an account's export (diary.csv: Date, Name, Year, Letterboxd URI, Rating, Rewatch, Tags, Watched Date),
 * as copies keyed on each entry's Letterboxd URI, with each review's length from reviews.csv (the same URI) when it is
 * there. The export names no TMDB id, so its copies join his entries by title, year and day. Rows it cannot read
 * (no URI, name or watched date) are counted, never guessed at.
 */
export function exportEntries(diary: ReadonlyArray<Record<string, string>>, reviews: ReadonlyArray<Record<string, string>> = []): { events: FilmWatchEvent[]; unread: number } {
  const reviewed = new Map(reviews.map((row) => [row["Letterboxd URI"] ?? "", (row.Review ?? "").length]));
  const events: FilmWatchEvent[] = [];
  let unread = 0;
  for (const row of diary) {
    const id = row["Letterboxd URI"]?.trim();
    const title = row.Name?.trim();
    const day = (row["Watched Date"] || row.Date || "").trim();
    if (!id || !title || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      unread++;
      continue;
    }
    const year = Number(row.Year);
    const rating = Number(row.Rating);
    const review = reviewed.get(id) ?? 0;
    events.push({
      kind: "film-watch", id, title, day, rewatch: yes(row.Rewatch ?? null),
      ...(Number.isInteger(year) && year > 0 ? { year } : {}),
      ...(row.Rating && rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2) ? { rating } : {}),
      ...(review > 0 ? { reviewChars: review } : {}),
    });
  }
  return { events, unread };
}
