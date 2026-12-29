// What a kind of event on the Events calendar is, as its owner declares it: its chip's words and icon, how its
// table's rows become cards and where those are drawn, and what it counts of the calendar's day rows. The calendar
// itself (calendar.ts, day.ts, year.ts, load.ts and the views) knows no kind and declares none: it reads the list of
// these (kinds.ts), each loaded module's (sdk/viewer.ts's `calendar`), so adding a kind is one declaration.
//
// This file is the half both sides read: plain values and pure functions, with no drawing, so a module's server half
// declares the same kinds (sdk/server.ts's `calendar`) and the agents' door's day tool (server/mcp/calendarDay.ts)
// places a day's cards and says its totals exactly as the page does; the door's words for what the calendar holds are
// each kind's own phrases (`says`, `listedAs`, `adds`), so they name only what is on. What needs drawing (a kind's row
// over the week's lanes) is the page half's, kindView.ts. Beside the types, the few helpers a kind's `cards.of` is
// written with.

import type { DayRow, PeopleCell, Row } from "../../wire.ts";
import type { IconDrawing, IconName } from "../icons.tsx";

/** A card on the calendar. */
export interface CalendarEvent {
  /** Unique on the calendar: the row's tab and id. */
  key: string;
  /** Its kind (CalendarKind's `kind`): its class on the page, cal-card--<kind>. */
  kind: string;
  /** When it began, ms. */
  at: number;
  /** When it ended, ms: `at` itself for a point in time (a call never answered). */
  until: number;
  /** How long it lasted, seconds (0 when the app says none): a hangout with no time keeps its hours here alone. */
  length: number;
  /** On its day alone, with no time: a hangout the captain gave no time. */
  allDay: boolean;
  /** Who or what: the people, the project, the sport. */
  title: string;
  /** A few words under the time, its details joined (" · "): the app and the length, the model, the distance. */
  detail: string | null;
  /**
   * Its details part by part, which `detail` joins: the app and how it went ("WhatsApp", "5 min"), the distance and the
   * length ("5.8 km", "56 min"), how long a ritual was held ("1:14"). The day and the week draw one part beside its
   * title and two or more on a line of their own under it (day.ts's rowWords). Left out, `detail` is one part (detailParts).
   * `detail` is to go at contract 6, leaving these alone.
   */
  details?: readonly string[];
  /** The people in it, by id (names in the answer's people), and how many more the app did not name. */
  people: number[];
  others: number;
  /** The row behind it, for its drawer: its tab and its id there. */
  row: { kind: string; id: string };
  /**
   * Which of the several events a kind draws of one row this card is (cardPart: a night's In bed and Out of bed, beside
   * its sleep): each its own event (calendar.ts's eventOf), marked and lit apart, while every one of them opens the
   * row's drawer and the row is counted once. Left out, the row's own event.
   */
  eventPart?: string;
  /**
   * What it says on a day after the one it began, in place of its title and words, drawn there at when it ended (a
   * night's sleep, at the top of the next morning: "Wake after 9.5hrs"; day.ts's drawnAt). Left out, its title, until when.
   */
  endTitle?: string;
  /**
   * Its own icon, its dot on the day's and the week's timeline, in place of its kind's (a night's In bed and Out of bed
   * a bed, its sleep a Z, under the Sleep kind's moon). Left out, its kind's (eventIcon).
   */
  dotIcon?: IconName | IconDrawing;
  /**
   * A look of its own among its kind's cards, its class on the day's and the week's card (`is-<cardLook>`, lookClass), which
   * its kind's sheet draws: a plan confirmed, unproven, or only planned (the plans module's). Left out, its kind's look.
   */
  cardLook?: string;
  /**
   * Kept off the day's and the week's timeline (a call of a few minutes), while its kind's count, the day's panel, the
   * month, the year and the agents' door's day tool have it as any other. Left out, drawn.
   */
  offTimeline?: boolean;
  /**
   * The row of another card it is part of, by the calendar's own id (that card's `row.id`, a row of a table over the
   * calendar): the same outing as that event of his, drawn inside its card rather than as an entry of its own while that
   * card is drawn, and on its own while it is not (its kind off, or the event gone). A plan he went to that was a
   * hangout he logged (the plans module's). Left out, an entry of its own.
   */
  foldedInto?: string;
  /** The cards drawn inside it, each folded into it (their `foldedInto`; calendar.ts's foldParts), in the order they began: the calendar's, never a kind's. */
  foldedIn?: readonly CalendarEvent[];
}

/** An event's own look as a class for its card (CalendarEvent's `cardLook`), with its leading space; "" for none. */
export const lookClass = (event: Pick<CalendarEvent, "cardLook">): string => (event.cardLook ? ` is-${event.cardLook}` : "");

/** The icon an event is drawn with on the timeline: its own, else its kind's. */
export const eventIcon = (event: Pick<CalendarEvent, "dotIcon">, kind: Pick<CalendarKind, "icon">): IconName | IconDrawing => event.dotIcon ?? kind.icon;

/** The names of the people the calendar's day rows name, by the module that owns them, then by its id (viewer/wire.ts's CalendarDaysAnswer.people). */
export type DayNames = Readonly<Record<string, Readonly<Record<number, string>>>>;

/** A tick in a kind's chip's menu, off at first, kept in the calendar's address under the kind's key (`calls=unknown`). */
export interface KindOption {
  key: string;
  label: string;
}

/** A kind's chip's menu: its name ("Which calls"), and its ticks, in the order the menu and the address list them. */
export interface KindOptions {
  label: string;
  ticks: readonly KindOption[];
}

/** A kind's cards: the rows of its table (the server's tab of the kind's key), each a card. */
export interface KindCards {
  /** The cards of its table's rows, with the names of the people they name (the rows answer's). */
  of(rows: readonly Row[], people: Readonly<Record<number, string>>): CalendarEvent[];
  /**
   * What its table, and its chart for the year, are asked for beyond the days read, given the ticks of its chip's menu
   * (`options`) that are on: a table's sessions alone, not their turns; the calls its menu shows.
   */
  choices?(ticked: ReadonlySet<string>): Record<string, string[]>;
  /** Its cards may have no time, each kept at its date's midnight and on its date alone: read from the first date's midnight. */
  dated?: boolean;
  /** Its cards may run over several whole days, each on every date from its first to its last: read from a month before. */
  spanning?: boolean;
  /**
   * Its cards may run past their day's end into the next, drawn on each (a night's sleep: on the evening it began, and
   * at the top of the next morning until he woke): read from the day before's date, so the first day shown draws one
   * begun the evening before it.
   */
  overnight?: boolean;
  /**
   * Where its cards are drawn: "moments", at their time on the day's list and in the week's lanes (the default); "row",
   * on the day's list, and in the week handed to its own row over the lanes (its view's `weekRow`); "none", never
   * drawn, and so never read by the page (load.ts), while its `total` counts: a card of it opens all the same from an
   * address's open=, its drawer reading its own row, and the agents' door's day tool lists its table's rows.
   */
  shown?: "moments" | "row" | "none";
  /**
   * A routine moment (a ritual done, a sleep time, a coffee): the day and the week draw each as one short, quiet line,
   * its title and its words together ("Wall sit 1:15"), muted, with no card behind it, no length and no height of its
   * own (day.css and week.css, `is-line`). Left out, each is a card.
   */
  line?: boolean;
  /**
   * The line under its count in its chip's title, over the cards counted; `daysBegin` (HH:MM) when they are of several
   * days. Left out, how long they took in all ("25 min in all", "No calls").
   */
  note?(events: readonly CalendarEvent[], daysBegin: string | null): string;
  /** After its count's words in a month's day's title ("2 hangouts: Ada Sample · Bruno Example"). */
  who?(events: readonly CalendarEvent[]): string;
  /** How the year counts it by the day, when it has no `total`: its table's chart, by this measure. */
  year?: { measure: string };
}

/** A kind's total of a day, read from the calendar's day rows: what its chip, a month's day and the year count in place of its cards. */
export interface KindTotal {
  /** Its name over a count ("Agent messages"), and one and many of what it counts ("agent message", "agent messages"). */
  label: string;
  one: string;
  many: string;
  /** A day's total, of the day's rows (its module's own: kinds.ts's calendarKinds hands it no other's). */
  of(rows: readonly DayRow[]): number;
  /** The line under its count in its chip's title, over the days counted (each day's rows). */
  note?(days: ReadonlyArray<readonly DayRow[]>): string;
  /**
   * How a total is written as a figure, in a chip, a month's day, the year and a day's line, when whole numbers with
   * thousands separators are not short or readable enough ("2.54B" for 2,540,000,000 tokens). Left out, the count as
   * the calendar writes any: whole, with its separators (and a month's day abbreviates from a thousand).
   */
  format?(n: number): string;
  /** The month tints each of its days by this total, a quarter of the month's busiest a step (the first kind on that asks). */
  shades?: boolean;
}

/** A kind of event on the Events calendar. */
export interface CalendarKind {
  /** Its key: the table its cards are rows of (the server's tab kind), what the address's show= names, and its class on the page (cal-card--<kind>). */
  kind: string;
  /** Its name on its chip ("Agents"), and one and many of what it is ("call", "calls"; "person", "people"). */
  label: string;
  one: string;
  many: string;
  icon: IconName | IconDrawing;
  /**
   * Where it sits among the calendar's kinds (its chip, its row over the week, its count on a month's day and in the
   * year, its place in show= and in the day tool's answer): the smaller first, and a kind with none after every kind
   * that has one, in the order they were declared (each module's, in the modules' order), as a view's `order` places
   * its tab among its page's (registry.ts's View.order). It is how a module's kind keeps the place it had while it was
   * the core's: friend map's hold 1 to 3, the AI usage module's 4, and exercise's, rituals', the logbook's and media's
   * 5 to 9; a kind new to the calendar takes a place between (sleep's Sleep, 5.5).
   */
  order?: number;
  /**
   * Its cards. A kind with none is a day's total alone (the people messaged), shown whenever it is declared: a module's
   * kinds are declared only while the module is on, so its chip, its row over the week and its shading go with it.
   */
  cards?: KindCards;
  /** Its day total. A kind with both counts its total, and its cards are for the day's list and its drawer. */
  total?: KindTotal;
  /** Its chip's menu of ticks (the Calls chip's unknown and missed calls). */
  options?: KindOptions;
  /** What the agents' door's day tool says of the day's rows under this kind's own keys, with the names of the people they name. */
  say?(rows: readonly DayRow[], names: DayNames): Record<string, unknown>;
  /**
   * What `say` says, in words, for the day tool's description, which lists each kind's in the kinds' order ("how many
   * messages and with whom"; server/mcp/calendarDay.ts's dayToolDescription). A kind with none says nothing there.
   */
  says?: string;
  /**
   * For a kind with cards: what one row of its table is called in the day tool's description, which lists the day's
   * rows of each kind ("habit done", "film watched"). Left out, its `one`.
   */
  listedAs?: string;
  /**
   * What it adds to the calendar, as the agents' door's word of the calendar names it among the rest ("calls",
   * "conversations with agents"; server/mcp/door.ts's coreAbout). A kind with none is not named there.
   */
  adds?: string;
}

/** Whether a cell is the people a row names. */
export const isPeopleCell = (cell: unknown): cell is PeopleCell => typeof cell === "object" && cell !== null && "ids" in cell;

/** A cell's seconds: a positive number, else 0. */
export const secondsCell = (cell: unknown): number => (typeof cell === "number" && cell > 0 ? cell : 0);

/** A cell's text: a string with something in it, else null. */
export const textCell = (cell: unknown): string | null => (typeof cell === "string" && cell !== "" ? cell : null);

/** An event's details part by part: its own (`details`), else its `detail` as one part, else none. */
export const detailParts = (event: Pick<CalendarEvent, "detail" | "details">): readonly string[] => event.details ?? (event.detail ? [event.detail] : []);

/**
 * A row's own card, of the kind `kind`: its key, its time and length, who it names (a people cell, or none), what it
 * is, and its details: part by part (those with nothing in them left out; `detail` their join), or as one line.
 */
export function cardOf(kind: string, row: Row, at: number, length: number, who: unknown, title: string, detail: string | null | readonly (string | null)[]): CalendarEvent {
  const people = isPeopleCell(who) ? who : { ids: [], others: 0 };
  const card: CalendarEvent = { key: `${kind}:${row.id}`, kind, at, until: at + length * 1000, length, allDay: false, title, detail: null, people: people.ids, others: people.others, row: { kind, id: row.id } };
  if (typeof detail === "string" || detail === null) return { ...card, detail };
  const details = detail.filter((part): part is string => typeof part === "string" && part !== "");
  return { ...card, detail: details.length === 0 ? null : details.join(" · "), details };
}

/** `card` as one of the several events its kind draws of its row (CalendarEvent's `eventPart`): its own key and its own event. */
export const cardPart = (card: CalendarEvent, part: string): CalendarEvent => ({ ...card, key: `${card.key}:${part}`, eventPart: part });

/** The rows of a day of `kind`, of those a kind is handed: its own module's alone (kinds.ts's calendarKinds). */
export const rowsOfKind = (rows: readonly DayRow[], kind: string): DayRow[] => rows.filter((row) => row.kind === kind);

/** A number in a day row's summary, else 0. */
export const summaryNumber = (row: DayRow | undefined, key: string): number => {
  const value = row?.summary[key];
  return typeof value === "number" ? value : 0;
};
