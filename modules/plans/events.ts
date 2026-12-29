// The kinds of event the google-calendar connector writes, the module's own (sdk/server.ts's ModuleConnectors `kinds`),
// each with its check, which the core's host runs on every one and which names a field wrong and never quotes its value:
//
//   plans-calendar  one of his calendars the connector reads: whose account, Google's id for it, its name, whether it is
//                   the account's own (primary) calendar
//   plans-event     one event of one of those calendars, as a plan: when it is planned for, what and where it says, his
//                   answer to it, and how many others it names; never its description or who the others are
//   plans-gone      an event cancelled or deleted in Google Calendar: no longer a plan, so it leaves the archive's calendar
//   plans-read-whole  one of those calendars read whole from the top, every page: Google's ids for every event it gave,
//                   so each plan of that calendar kept here and not among them, deleted since, is gone

import { bool, count, day, oneOf, ordered, text, time } from "life-archive/sdk/server.ts";

/**
 * His answer to an event, as Google keeps it: `own` (no one else is on it, or he made it), `accepted`, `tentative`
 * (maybe), `declined`, or `not-answered` (invited, no answer yet).
 */
export const ANSWERS = ["own", "accepted", "tentative", "declined", "not-answered"] as const;
export type Answer = (typeof ANSWERS)[number];

export interface PlansCalendarEvent {
  kind: "plans-calendar";
  /** The Google account's address. */
  account: string;
  /** Google's id for the calendar in that account (the primary one's is the account's address). */
  calendar: string;
  name: string;
  primary: boolean;
}

export interface PlansEventEvent {
  kind: "plans-event";
  account: string;
  calendar: string;
  /** Google's id for the event; one of a repeating event's days has an id of its own. */
  id: string;
  /** Tentative: the event's own status, Google's "tentatively confirmed", not his answer. */
  status: "confirmed" | "tentative";
  /** Its title, as Google gives it ("" with none). */
  title: string;
  /** Where it says it is, as typed or picked ("" with none): a place's name, a suburb, a street address. */
  location: string;
  /** When it is planned for, ms since the epoch: an all-day one from its first day's start to its last's end, in the archive's zone. */
  start: number;
  end: number;
  /** For an all-day one, its first day and the day after its last, as Google gives them; null both for a timed one. */
  allDay: { startDay: string; endDay: string } | null;
  answer: Answer;
  /** How many people besides him it names (rooms and other resources not counted). */
  others: number;
  /** One day of a repeating event. */
  recurring: boolean;
  /** Made by Gmail from an email (a booking, a flight, a reservation). */
  fromGmail: boolean;
  /** Marked free rather than busy. */
  free: boolean;
  /** When Google last changed it, ms. */
  updated: number;
}

export interface PlansGoneEvent {
  kind: "plans-gone";
  account: string;
  calendar: string;
  id: string;
}

export interface PlansReadWholeEvent {
  kind: "plans-read-whole";
  account: string;
  calendar: string;
  /** Google's ids for every event the read gave, plans or not. */
  ids: string[];
}

export type PlansEvent = PlansCalendarEvent | PlansEventEvent | PlansGoneEvent | PlansReadWholeEvent;

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const where = (e: Fields) => text(e, "account") ?? text(e, "calendar");
const ids = (e: Fields): string | null => (Array.isArray(e.ids) && e.ids.every((id) => typeof id === "string" && id !== "") ? null : "ids must be a list of Google's ids");
const allDay = (e: Fields): string | null => {
  if (e.allDay === null) return null;
  if (!isObject(e.allDay)) return "allDay must be its days or null";
  return day(e.allDay, "startDay") ?? day(e.allDay, "endDay") ?? ((e.allDay.startDay as string) < (e.allDay.endDay as string) ? null : "allDay's endDay must be after its startDay");
};

/** The module's kinds of event, each with its check: module.ts's `connectors.kinds`. */
export const PLANS_KINDS = {
  "plans-calendar": (e: Fields) => where(e) ?? text(e, "name", { empty: true }) ?? bool(e, "primary"),
  "plans-event": (e: Fields) =>
    where(e) ?? text(e, "id") ?? oneOf(e, "status", ["confirmed", "tentative"]) ?? text(e, "title", { empty: true }) ?? text(e, "location", { empty: true }) ??
    time(e, "start") ?? time(e, "end") ?? ordered(e, "start", "end") ?? allDay(e) ?? oneOf(e, "answer", ANSWERS) ?? count(e, "others") ??
    bool(e, "recurring") ?? bool(e, "fromGmail") ?? bool(e, "free") ?? time(e, "updated"),
  "plans-gone": (e: Fields) => where(e) ?? text(e, "id"),
  "plans-read-whole": (e: Fields) => where(e) ?? ids(e),
} as const;
