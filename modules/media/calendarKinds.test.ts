// The Films and Books kinds' shared half (calendarKinds.ts), as the core's calendar tests held it while they were the
// core's: their places, keys and words, and their tables' icons; a viewing and a reading each a card on its day with no
// time, the film or book, a rewatch or its format, a book begun and the rating; and the same declarations in both of
// the module's halves (module.ts, viewer.tsx), the page half bringing nothing else. How the calendar places, counts and
// draws cards is the core's tests' (viewer/console/calendar/), on made-up kinds standing where these stand.

import { describe, expect, it } from "vitest";
import { cardDay } from "life-archive/sdk/calendar.ts";
import { EVENTS_DAY_BEGINS } from "life-archive/sdk/testing.ts";
import { dayStart } from "life-archive/sdk/wire.ts";
import { BOOKS, FILMS, LISTENING, mediaEvents } from "./calendarKinds.ts";
import media from "./module.ts";
import viewer from "./viewer.tsx";

const MONDAY = "2026-10-26";
const TUESDAY = "2026-10-27";

describe("the Films and Books kinds", () => {
  it("are eighth and ninth among the kinds, under the keys the address and the tables have always had, in their words", () => {
    expect([FILMS, BOOKS].map(({ kind, label, one, many, icon, order }) => ({ kind, label, one, many, icon, order }))).toEqual([
      { kind: "films", label: "Films", one: "film", many: "films", icon: "film", order: 8 },
      { kind: "books", label: "Books", one: "book", many: "books", icon: "book", order: 9 },
    ]);
    expect(FILMS.cards).toMatchObject({ dated: true, year: { measure: "viewings" } });
    expect(BOOKS.cards).toMatchObject({ dated: true, year: { measure: "readings" } });
    for (const kind of [FILMS, BOOKS]) expect([kind.cards!.spanning, kind.total, kind.options, kind.say]).toEqual([undefined, undefined, undefined, undefined]);
    // Their words at the agents' door: a film or book as the day's rows list it, and nothing the door's word of the calendar names.
    expect([FILMS, BOOKS].map(({ says, listedAs, adds }) => ({ says, listedAs, adds }))).toEqual([
      { says: undefined, listedAs: "film watched", adds: undefined },
      { says: undefined, listedAs: "book read", adds: undefined },
    ]);
  });

  it("make each viewing and reading a card on its day with no time: the film or book, a rewatch or its format, a book begun, the rating", () => {
    const [rewatch] = mediaEvents("films", [{ id: "91", at: dayStart(MONDAY), cells: { poster: null, when: "26 Oct 2026", film: "Quiet harbour", year: "2023", rewatch: "Rewatch", rating: "★★★★½" } }]);
    expect(rewatch).toMatchObject({ key: "films:91", kind: "films", title: "Quiet harbour (2023)", detail: "Rewatch · ★★★★½", allDay: true, at: dayStart(MONDAY), until: dayStart(MONDAY), row: { kind: "films", id: "91" } });
    expect(cardDay(rewatch!, EVENTS_DAY_BEGINS)).toBe(MONDAY);
    const [begun] = mediaEvents("books", [{ id: "92", at: dayStart(TUESDAY), cells: { cover: null, when: "Begun 27 Oct 2026", book: "A made-up book", format: "Audiobook", rating: null } }]);
    expect(begun).toMatchObject({ key: "books:92", kind: "books", title: "A made-up book", detail: "Audiobook · Begun", allDay: true, at: dayStart(TUESDAY) });
    // One given a time of day is at it, a book begun too.
    const at = dayStart(TUESDAY) + 21 * 3_600_000;
    const [timed] = mediaEvents("books", [{ id: "95", at, cells: { when: "Begun 27 Oct 2026, 9:00 pm", timed: 1, book: "A made-up book", format: "Audiobook", rating: null } }]);
    expect(timed).toMatchObject({ detail: "Audiobook · Begun", at });
    expect(timed).toMatchObject({ allDay: false });
    // One with no title kept, and nothing more to say.
    expect(mediaEvents("films", [{ id: "93", at: dayStart(MONDAY), cells: { film: null, rewatch: null, rating: null } }])[0]).toMatchObject({ title: "Film", detail: null });
    expect(mediaEvents("books", [{ id: "94", at: dayStart(MONDAY), cells: { when: "27 Oct 2026", book: null, format: null, rating: null } }])[0]).toMatchObject({ title: "Book", detail: null });
    // Each kind's cards are its own table's.
    expect(FILMS.cards!.of([{ id: "91", at: dayStart(MONDAY), cells: { film: "Quiet harbour" } }], {})[0]).toMatchObject({ kind: "films" });
    expect(BOOKS.cards!.of([{ id: "92", at: dayStart(MONDAY), cells: { book: "A made-up book" } }], {})[0]).toMatchObject({ kind: "books" });
  });

  it("make each sitting of an audiobook a card from when it began for as long as was listened", () => {
    const at = dayStart(MONDAY) + 7 * 3_600_000;
    expect(LISTENING.cards!.of([{ id: "96", at, cells: { book: "A made-up book", listened: 41 * 60 } }], {})).toMatchObject([
      { key: "listening:96", title: "A made-up book", detail: "Listened · 41 min", at, until: at + 41 * 60_000, allDay: false },
    ]);
  });

  it("title a film with its release year in brackets, the title alone where none is known, and a book never with one", () => {
    const [known, unknown, empty, noTitle, book] = [
      mediaEvents("films", [{ id: "1", at: dayStart(MONDAY), cells: { film: "The lantern keeper", year: "2019" } }])[0]!,
      mediaEvents("films", [{ id: "2", at: dayStart(MONDAY), cells: { film: "The lantern keeper", year: null } }])[0]!,
      mediaEvents("films", [{ id: "3", at: dayStart(MONDAY), cells: { film: "The lantern keeper", year: "" } }])[0]!,
      mediaEvents("films", [{ id: "4", at: dayStart(MONDAY), cells: { film: null, year: "2019" } }])[0]!,
      mediaEvents("books", [{ id: "5", at: dayStart(MONDAY), cells: { book: "A made-up book", year: "2019" } }])[0]!,
    ];
    expect([known.title, unknown.title, empty.title, noTitle.title, book.title]).toEqual(["The lantern keeper (2019)", "The lantern keeper", "The lantern keeper", "Film (2019)", "A made-up book"]);
  });

  it("are declared by both of the module's halves alike, the page half bringing nothing else, its tables taking the kinds' icons", () => {
    expect(media.calendar).toEqual([FILMS, BOOKS, LISTENING]);
    expect(viewer).toEqual({ aspects: [], views: [], calendar: [FILMS, BOOKS, LISTENING] });
  });
});
