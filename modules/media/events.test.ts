// The module's own checks of a film-watch, a book-read, a book-sitting and a book-shelf (events.ts), as the core's host runs them on what one of its
// connectors writes (validateEvent, given the module's kinds): each good one taken, each bad one refused in its words,
// the first problem of several the one said. The words reach an import's log; they are those the core's contract said
// of the first two before they moved here. Made-up events alone.

import { describe, expect, it } from "vitest";
import { validateEvent } from "life-archive/sdk/testing.ts";
import { BOOK_READ, BOOK_SHELF, BOOK_SITTING, FILM_WATCH, MEDIA_KINDS } from "./events.ts";

const WATCH = { kind: FILM_WATCH, id: "letterboxd-watch-9101", title: "Quiet harbour", day: "2026-11-10", rewatch: false };
const FULL_WATCH = { ...WATCH, year: 2023, tmdb: "900001", letterboxd: "quiet-harbour", time: "21:05", rating: 4.5, liked: true, reviewChars: 120 };

const READ = { kind: BOOK_READ, id: "audible/B0MADEUP09", title: "The long way to the lighthouse", format: "audio", started: "2026-10-01" };
const FULL_READ = { ...READ, authors: ["Ada Lovelace"], asin: "B0MADEUP09", finished: "2026-10-20", listenedMinutes: 600 };

const SITTING = { kind: BOOK_SITTING, id: "play-1", book: "item-1", title: "The long way to the lighthouse", day: "2026-11-10", time: "07:40", minutes: 48 };
const ON_SHELF = { id: "item-1", title: "The long way to the lighthouse", authors: ["Selma Hand"], asin: "B0MADEUP01", minutes: 812 };

const GOOD: Array<Record<string, unknown>> = [
  WATCH,
  FULL_WATCH,
  { ...WATCH, rating: 0.5 },
  { ...WATCH, rating: 5 },
  { ...WATCH, year: 0, reviewChars: 0 },
  { ...WATCH, time: "00:20" },
  READ,
  FULL_READ,
  { ...READ, started: undefined, finished: "2026-10-20" },
  { ...READ, finished: "2026-10-01" },
  { ...READ, format: "print", authors: [] },
  { ...READ, format: "ebook", listenedMinutes: 0 },
  { ...FULL_READ, time: "19:53" },
  SITTING,
  { kind: BOOK_SHELF, books: [ON_SHELF, { id: "item-2", title: "Quiet harbour", authors: [] }] },
];

const BAD: Array<[Record<string, unknown>, string]> = [
  // A film-watch, wrong in each way its check refuses.
  [{ ...WATCH, text: "made-up words" }, "(film-watch) must carry no text or raw record, only where the content is"],
  [{ ...WATCH, raw: {} }, "(film-watch) must carry no text or raw record, only where the content is"],
  [{ ...WATCH, id: undefined }, "(film-watch) id must be a non-empty string"],
  [{ ...WATCH, id: "" }, "(film-watch) id must be a non-empty string"],
  [{ ...WATCH, title: 7 }, "(film-watch) title must be a non-empty string"],
  [{ ...WATCH, title: "" }, "(film-watch) title must be a non-empty string"],
  [{ ...WATCH, year: 2023.5 }, "(film-watch) year must be a whole number"],
  [{ ...WATCH, year: -1 }, "(film-watch) year must be a whole number"],
  [{ ...WATCH, year: "2023" }, "(film-watch) year must be a whole number"],
  [{ ...WATCH, tmdb: 900001 }, "(film-watch) tmdb must be a non-empty string"],
  [{ ...WATCH, tmdb: "" }, "(film-watch) tmdb must be a non-empty string"],
  [{ ...WATCH, letterboxd: "" }, "(film-watch) letterboxd must be a non-empty string"],
  [{ ...WATCH, day: undefined }, "(film-watch) day must be a day, YYYY-MM-DD"],
  [{ ...WATCH, day: "10/11/2026" }, "(film-watch) day must be a day, YYYY-MM-DD"],
  [{ ...WATCH, day: 20261110 }, "(film-watch) day must be a day, YYYY-MM-DD"],
  [{ ...WATCH, time: "9:05" }, "(film-watch) time must be a time of day, HH:MM"],
  [{ ...WATCH, time: "24:00" }, "(film-watch) time must be a time of day, HH:MM"],
  [{ ...WATCH, time: 2105 }, "(film-watch) time must be a time of day, HH:MM"],
  [{ ...WATCH, rating: 4.2 }, "(film-watch) rating must be 0.5 to 5 in halves"],
  [{ ...WATCH, rating: 0 }, "(film-watch) rating must be 0.5 to 5 in halves"],
  [{ ...WATCH, rating: 5.5 }, "(film-watch) rating must be 0.5 to 5 in halves"],
  [{ ...WATCH, rating: "4" }, "(film-watch) rating must be 0.5 to 5 in halves"],
  [{ ...WATCH, rating: null }, "(film-watch) rating must be 0.5 to 5 in halves"],
  [{ ...WATCH, rewatch: undefined }, "(film-watch) rewatch must be true or false"],
  [{ ...WATCH, rewatch: "no" }, "(film-watch) rewatch must be true or false"],
  [{ ...WATCH, liked: 1 }, "(film-watch) liked must be true or false"],
  [{ ...WATCH, reviewChars: -1 }, "(film-watch) reviewChars must be a whole number"],
  [{ ...WATCH, reviewChars: 1.5 }, "(film-watch) reviewChars must be a whole number"],
  // Each two checks side by side wrong at once: the first in the check's order is the one said.
  [{ ...FULL_WATCH, text: "made-up words", id: "" }, "(film-watch) must carry no text or raw record, only where the content is"],
  [{ ...FULL_WATCH, id: "", title: "" }, "(film-watch) id must be a non-empty string"],
  [{ ...FULL_WATCH, title: "", year: -1 }, "(film-watch) title must be a non-empty string"],
  [{ ...FULL_WATCH, year: -1, tmdb: "" }, "(film-watch) year must be a whole number"],
  [{ ...FULL_WATCH, tmdb: "", letterboxd: "" }, "(film-watch) tmdb must be a non-empty string"],
  [{ ...FULL_WATCH, letterboxd: "", day: "soon" }, "(film-watch) letterboxd must be a non-empty string"],
  [{ ...FULL_WATCH, day: "soon", rating: 9 }, "(film-watch) day must be a day, YYYY-MM-DD"],
  [{ ...FULL_WATCH, rating: 9, rewatch: "yes" }, "(film-watch) rating must be 0.5 to 5 in halves"],
  [{ ...FULL_WATCH, rewatch: "yes", liked: "yes" }, "(film-watch) rewatch must be true or false"],
  [{ ...FULL_WATCH, liked: "yes", reviewChars: -2 }, "(film-watch) liked must be true or false"],
  // A book-read, wrong in each way its check refuses.
  [{ ...READ, text: "made-up words" }, "(book-read) must carry no text or raw record, only where the content is"],
  [{ ...READ, raw: "a record" }, "(book-read) must carry no text or raw record, only where the content is"],
  [{ ...READ, id: undefined }, "(book-read) id must be a non-empty string"],
  [{ ...READ, title: "" }, "(book-read) title must be a non-empty string"],
  [{ ...READ, authors: "Ada Lovelace" }, "(book-read) authors must be a list of names"],
  [{ ...READ, authors: ["Ada Lovelace", ""] }, "(book-read) authors must be a list of names"],
  [{ ...READ, authors: [7] }, "(book-read) authors must be a list of names"],
  [{ ...READ, format: undefined }, "(book-read) format must be one of print, ebook, audio"],
  [{ ...READ, format: "scroll" }, "(book-read) format must be one of print, ebook, audio"],
  [{ ...READ, asin: "" }, "(book-read) asin must be a non-empty string"],
  [{ ...READ, started: "2026-10" }, "(book-read) started must be a day, YYYY-MM-DD"],
  [{ ...READ, finished: "yesterday" }, "(book-read) finished must be a day, YYYY-MM-DD"],
  [{ ...READ, started: undefined }, "(book-read) started or finished is missing"],
  [{ ...READ, started: "2026-11-02", finished: "2026-11-01" }, "(book-read) started must not be after finished"],
  [{ ...READ, listenedMinutes: 1.5 }, "(book-read) listenedMinutes must be a whole number"],
  [{ ...READ, listenedMinutes: -10 }, "(book-read) listenedMinutes must be a whole number"],
  // Each two checks side by side wrong at once.
  [{ ...FULL_READ, raw: "a record", id: "" }, "(book-read) must carry no text or raw record, only where the content is"],
  [{ ...FULL_READ, id: "", title: "" }, "(book-read) id must be a non-empty string"],
  [{ ...FULL_READ, title: "", authors: [""] }, "(book-read) title must be a non-empty string"],
  [{ ...FULL_READ, authors: [""], format: "scroll" }, "(book-read) authors must be a list of names"],
  [{ ...FULL_READ, format: "scroll", asin: "" }, "(book-read) format must be one of print, ebook, audio"],
  [{ ...FULL_READ, asin: "", started: "2026-10" }, "(book-read) asin must be a non-empty string"],
  [{ ...FULL_READ, started: "2026-10", finished: "yesterday" }, "(book-read) started must be a day, YYYY-MM-DD"],
  [{ ...FULL_READ, started: "2026-10", finished: "2026-09-01" }, "(book-read) started must be a day, YYYY-MM-DD"],
  [{ ...FULL_READ, finished: "yesterday", started: "2026-12-01" }, "(book-read) finished must be a day, YYYY-MM-DD"],
  [{ ...FULL_READ, started: undefined, finished: undefined, listenedMinutes: -1 }, "(book-read) started or finished is missing"],
  [{ ...FULL_READ, started: "2026-11-02", finished: "2026-11-01", listenedMinutes: -1 }, "(book-read) started must not be after finished"],
  [{ ...READ, time: "7:40" }, "(book-read) time must be a time of day, HH:MM"],
  // A sitting and a shelf.
  [{ ...SITTING, text: "made-up words" }, "(book-sitting) must carry no text or raw record, only where the content is"],
  [{ ...SITTING, book: undefined }, "(book-sitting) book must be a non-empty string"],
  [{ ...SITTING, time: undefined }, "(book-sitting) time must be a time of day, HH:MM"],
  [{ ...SITTING, minutes: 0.5 }, "(book-sitting) minutes must be a whole number"],
  [{ kind: BOOK_SHELF }, "(book-shelf) books must be a list of books"],
  [{ kind: BOOK_SHELF, books: [ON_SHELF, { ...ON_SHELF, id: "" }] }, "(book-shelf) a book's id must be a non-empty string"],
];

/** As the connector's process writes it: a JSON line, so a field left undefined above is not there at all. */
const written = (event: Record<string, unknown>) => JSON.parse(JSON.stringify(event)) as Record<string, unknown>;

describe("the module's checks of its kinds of event", () => {
  it("take each good one", () => {
    for (const event of GOOD.map(written)) expect(validateEvent(event, MEDIA_KINDS), JSON.stringify(event)).toEqual({ event });
  });

  it("refuse each bad one in its words, the first problem of several the one said", () => {
    for (const [event, words] of BAD) expect(validateEvent(written(event), MEDIA_KINDS), JSON.stringify(event)).toEqual({ error: words });
  });

  it("are the kinds the module's connectors write, and no other", () => {
    expect(Object.keys(MEDIA_KINDS).sort()).toEqual([BOOK_READ, BOOK_SHELF, BOOK_SITTING, FILM_WATCH]);
  });
});
