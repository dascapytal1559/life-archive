// The page half of a kind of event on the Events calendar (kind.ts is the half both sides read): what needs drawing.
// A module's viewer.tsx declares its kinds with these (sdk/viewer.ts's `calendar`); the calendar's views draw them and
// name none. Two places on the calendar are a kind's to fill: its row over the week's lanes, and a panel beside the
// day's list, which a phone's week opens from a chip among the kinds' (the calendar draws each one's box and the chip,
// the kind what is in them). Neither knows whose people a day row names:
// the calendar hands on, for a module's id, where a person of that module's leads (`personLink`, what the module's page
// half says: sdk/viewer.ts's `person`), or nothing, and then a name is plain words.

import type { ReactNode } from "react";
import type { PersonLink } from "../../VirtualTable.tsx";
import type { IconDrawing, IconName } from "../icons.tsx";
import type { DayRow } from "../../wire.ts";
import type { CalendarEvent, CalendarKind, DayNames } from "./kind.ts";

/** Where a person of module `module` leads (their own place, in its words), or undefined where no module says: their name then plain words. */
export type PersonLinkOf = (module: string) => PersonLink | undefined;

/** What a cell of a kind's week row is given: one day of the week shown. */
export interface WeekCellAt {
  day: string;
  /** While the week is still read: its rows and cards are none yet. */
  loading: boolean;
  /** The day's rows in the calendar (the kind's own module's alone: kinds.ts's calendarKinds), and the names of the people they name. */
  rows: readonly DayRow[];
  names: DayNames;
  /** The people each module hides, by module, whom a list of people leaves out unless they are shown. */
  hidden: Readonly<Record<string, ReadonlySet<number>>>;
  showHidden: boolean;
  /** The kind's own cards on the day, of those shown, in the day's order (a kind whose cards go to its row: `shown: "row"`). */
  cards: readonly CalendarEvent[];
  /** Where a person a day row names leads, by the row's `module`. */
  personLink: PersonLinkOf;
  /** Opens the day's own view (on a phone, where the day picked is shown under its week already, opens its panel). */
  openDay: () => void;
}

/**
 * A kind's row over the week's lanes, under the days' heads: a day's total, said once a day. The calendar draws the
 * row's boxes (its label's at the left, a cell's under each day's head: `cal-wrow-label--<kind>`, `cal-wrow--<kind>`,
 * sticky under the rows before it, in the kinds' order) and the kind what is in them.
 */
export interface KindWeekRow {
  /** What its label at the left says ("Agents"), and its title. */
  label: ReactNode;
  title: string;
  /** Its height, px, on a desk (on a phone, a line of the day picked, it is as tall as what it holds). */
  height: number;
  /** What its cell on a day holds: nothing, on a day it has nothing to say. */
  cell: (at: WeekCellAt) => ReactNode;
}

/** What a kind's panel beside the day is given: the day, as the day's view read it. */
export interface DayPanelAt {
  day: string;
  /** While the day is still read: its rows and cards are none yet. */
  loading: boolean;
  /** A day still to come. */
  isFuture: boolean;
  /**
   * Every card read for the day, of every kind the calendar shows whose cards it draws (a kind toggled off among them:
   * the panel is the day's, not the chips'), and the names of the people they name (their tables' answers).
   */
  cards: readonly CalendarEvent[];
  people: Readonly<Record<number, string>>;
  /** The day's rows in the calendar (the kind's own module's alone: kinds.ts's calendarKinds), and the names of the people they name, by module. */
  rows: readonly DayRow[];
  names: DayNames;
  /** The people each module hides, by module, whom a list of people leaves out unless they are shown. */
  hidden: Readonly<Record<string, ReadonlySet<number>>>;
  /** Whether the hidden are shown (the address's hidden=show), and how to show them or leave them out again. */
  showHidden: boolean;
  onShowHidden: (show: boolean) => void;
  /** Where a person a day row names leads, by the row's `module` (a card's people are its kind's module's). */
  personLink: PersonLinkOf;
}

/**
 * What a panel's chip shows on a phone's week, among the kinds' chips (the captain: "condense them to like a people icon
 * and show them up the top in the icon summaries, similar to like messages and other icons"): its icon, and its count
 * on the day picked after it, drawn as a kind's chip is.
 */
export interface DayPanelChip {
  /** Its name ("People"), which a screen reader says for it. */
  name: string;
  icon: IconName | IconDrawing;
  /** What it counts on the day (everyone on it, of those shown). */
  count: (at: DayPanelAt) => number;
}

/**
 * A panel beside the day's list: the calendar draws its box (`cal-dayv__side--<kind>`, named by `label`) while the kind
 * is among those the calendar shows, on or off, and the kind what is in it. On a desk's day it is an aside at the right
 * of the list (`cal-dayv__side`); on a phone's week a chip among the kinds' opens it under them, a popover of the
 * screen's width (`cal-panel-pop`). The first kind in the kinds' order that brings one has it; with none, the day has no
 * panel and its list takes the room.
 */
export interface KindDayPanel {
  /** Its box's name for a screen reader ("Everyone on the day"). */
  label: string;
  /** Its chip on a phone's week; without one, the chip is named by `label` and drawn with its kind's icon, and counts nothing. */
  chip?: DayPanelChip;
  /** What is in it on the day. */
  content: (at: DayPanelAt) => ReactNode;
}

/** A kind as the page draws it. */
export interface CalendarKindView extends CalendarKind {
  /** Its row over the week's lanes, while the kind is on. */
  weekRow?: KindWeekRow;
  /** Its panel beside the day's list. */
  dayPanel?: KindDayPanel;
}
