// The Films, Books and Listening kinds on the Events calendar, the half both of the module's halves read (sdk/calendar.ts;
// docs/console.md's "The calendar's kinds are a list"): its diary, each film watched and each book read or listened
// to, a card at its time when his own entry has one, else on its day with no time. Their cards are the Films and Books tables' rows (server/tabs.ts). Eighth and
// ninth among the kinds (`order`), where they stood while they were the core's; then Listening, each sitting of an
// audiobook Audiobookshelf recorded, from when it began for as long as was listened (the Listening table's rows). module.ts declares them (`calendar`,
// what the agents' door's calendar_day lists a day's films and books by), and viewer.tsx with their look
// (viewer/calendar.css).

import { cardOf, lengthText, secondsCell, textCell, type CalendarEvent, type CalendarKind, type IconDrawing, type Row } from "life-archive/sdk/calendar.ts";

/**
 * Every viewing (the Films tab, server/tabs.ts) and reading (the Books tab) as a card: at its time when the row was
 * given a time of day (its `timed` cell: his own entry with one, a book begun and not finished too), else on its day
 * with no time; the film or book, and its rating, a rewatch, its format, or that it is begun and not finished yet. A
 * film's title carries its release year in brackets, "Legend (2015)", as the Films table's Year cell has it (the
 * catalogue's, never looked up here), the title alone where none is known.
 */
export function mediaEvents(kind: "films" | "books", rows: readonly Row[]): CalendarEvent[] {
  return rows.map((row) => {
    const at = row.at ?? 0;
    const name = textCell(kind === "films" ? row.cells.film : row.cells.book) ?? (kind === "films" ? "Film" : "Book");
    const year = kind === "films" ? textCell(row.cells.year) : null;
    const title = year === null ? name : `${name} (${year})`;
    const begun = kind === "books" && (textCell(row.cells.when) ?? "").startsWith("Begun");
    const card = cardOf(kind, row, at, 0, null, title, [textCell(kind === "films" ? row.cells.rewatch : row.cells.format), begun ? "Begun" : null, textCell(row.cells.rating)]);
    return row.cells.timed === 1 ? card : { ...card, allDay: true, until: at };
  });
}

export const FILMS: CalendarKind = {
  kind: "films",
  label: "Films",
  one: "film",
  many: "films",
  icon: "film",
  // After the logbook's Logbook (7), as when it was the core's.
  order: 8,
  cards: { of: (rows) => mediaEvents("films", rows), dated: true, year: { measure: "viewings" } },
  listedAs: "film watched",
};

export const BOOKS: CalendarKind = {
  kind: "books",
  label: "Books",
  one: "book",
  many: "books",
  icon: "book",
  order: 9,
  cards: { of: (rows) => mediaEvents("books", rows), dated: true, year: { measure: "readings" } },
  listedAs: "book read",
};

/** A pair of headphones: a sitting of an audiobook. */
const HEADPHONES: IconDrawing = { path: "M4 18v-5a8 8 0 0 1 16 0v5M4 14h3v6H5.5A1.5 1.5 0 0 1 4 18.5zM20 14h-3v6h1.5a1.5 1.5 0 0 0 1.5-1.5z" };

/** Each sitting of an audiobook (the Listening tab, server/tabs.ts) as a card: the book, and how long was listened. */
export const LISTENING: CalendarKind = {
  kind: "listening",
  label: "Listening",
  one: "sitting",
  many: "sittings",
  icon: HEADPHONES,
  order: 9.5,
  cards: {
    of: (rows) =>
      rows.map((row) => {
        const length = secondsCell(row.cells.listened);
        return cardOf("listening", row, row.at ?? 0, length, null, textCell(row.cells.book) ?? "Audiobook", ["Listened", lengthText(length)]);
      }),
    year: { measure: "minutes" },
  },
  listedAs: "audiobook sitting",
};
