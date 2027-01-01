// What the owner's Audiobookshelf says he listened to, as the media module's events: pure. A listen (an Audiobookshelf
// session) of a minute or more is a `book-sitting` at the time Audiobookshelf says it began, with the minutes listened;
// a shorter one, the app opened and closed, is counted and left. Each book with a listen is a `book-read` copy, keyed by
// its Audiobookshelf item: begun at its first listen, its minutes every listen's, and finished when Audiobookshelf says,
// unless that is before the first listen here: a book marked finished as it was brought over from another app was
// finished there, and one with no listen at all was never listened to here. The books the server holds are one
// `book-shelf`, for the Listen links.

import { dayKey, timeOfDay } from "life-archive/sdk/server.ts";
import { BOOK_READ, BOOK_SHELF, BOOK_SITTING, type BookReadEvent, type BookShelfEvent, type BookSittingEvent, type ShelfBook } from "../../events.ts";
import type { LibraryItem, ListeningSession, MediaProgress } from "./api.ts";

/** The shortest listen that is a sitting, in seconds. */
export const SHORTEST_SITTING_S = 60;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/** Names written as one ("Ada Sample, Bruno Example"), each. */
const namesOf = (joined: unknown): string[] => (text(joined) ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");

/** A library's audiobook as the shelf keeps it; null for one with no title. */
export function shelfBookOf(item: LibraryItem): ShelfBook | null {
  const title = text(item.media.metadata.title);
  if (title === null) return null;
  const asin = text(item.media.metadata.asin);
  const minutes = Math.round((item.media.duration ?? 0) / 60);
  return { id: item.id, title, authors: namesOf(item.media.metadata.authorName), ...(asin === null ? {} : { asin: asin.toUpperCase() }), ...(minutes > 0 ? { minutes } : {}) };
}

/** The shelf of `items`, in one order however the server lists them. */
export const shelfOf = (items: readonly LibraryItem[]): BookShelfEvent => ({
  kind: BOOK_SHELF,
  books: items.map(shelfBookOf).filter((book): book is ShelfBook => book !== null).sort((a, b) => (a.id < b.id ? -1 : 1)),
});

/** What `sessions` and `progress` come to, the books' names and ASINs from `shelf` (a book since taken off it: from its listens). */
export function listeningOf(
  sessions: readonly ListeningSession[],
  progress: readonly MediaProgress[],
  shelf: readonly ShelfBook[],
): { books: BookReadEvent[]; sittings: BookSittingEvent[]; tooShort: number; podcasts: number } {
  const onShelf = new Map(shelf.map((book) => [book.id, book]));
  const finishedAt = new Map(progress.filter((p) => p.mediaItemType === "book" && p.isFinished && p.finishedAt !== null).map((p) => [p.libraryItemId, p.finishedAt!]));
  const byBook = new Map<string, ListeningSession[]>();
  let tooShort = 0;
  let podcasts = 0;
  for (const session of [...sessions].sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))) {
    if (session.mediaType !== "book" || session.libraryItemId === null) {
      podcasts++;
      continue;
    }
    if (session.timeListening < SHORTEST_SITTING_S) {
      tooShort++;
      continue;
    }
    byBook.set(session.libraryItemId, [...(byBook.get(session.libraryItemId) ?? []), session]);
  }
  const books: BookReadEvent[] = [];
  const sittings: BookSittingEvent[] = [];
  for (const [id, listens] of byBook) {
    const first = listens[0]!;
    const last = listens.at(-1)!;
    const book = onShelf.get(id);
    const title = book?.title ?? text(last.displayTitle) ?? "An audiobook";
    const authors = book?.authors ?? namesOf(last.displayAuthor);
    const ended = finishedAt.get(id);
    const finished = ended !== undefined && ended >= first.startedAt ? ended : null;
    books.push({
      kind: BOOK_READ, id, title, ...(authors.length > 0 ? { authors } : {}), format: "audio", ...(book?.asin === undefined ? {} : { asin: book.asin }),
      started: dayKey(first.startedAt), ...(finished === null ? {} : { finished: dayKey(finished) }), time: timeOfDay(finished ?? first.startedAt),
      listenedMinutes: Math.round(listens.reduce((sum, listen) => sum + listen.timeListening, 0) / 60),
    });
    for (const listen of listens) {
      sittings.push({ kind: BOOK_SITTING, id: listen.id, book: id, title, day: dayKey(listen.startedAt), time: timeOfDay(listen.startedAt), minutes: Math.round(listen.timeListening / 60) });
    }
  }
  return { books, sittings, tooShort, podcasts };
}
