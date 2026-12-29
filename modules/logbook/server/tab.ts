// The Logbook, Coffee and Meals tables of events, the module's (sdk/server.ts's `tabs`), among the tables the Events
// page's Tables lists, each the cards of its kind on the calendar (calendarKind.ts): the entries of its kind the owner
// logged by hand (the calendar's logbook_entry rows, this module's, logbook.ts: Logbook those of no subkind, the plain
// entries; Coffee those of subkind coffee; Meals those of subkind meal), one row each:
// when, what it was (its label), when it ended, and whether he left a note on it (never the note). An entry with no time
// is a row at its day's midnight, its When its date alone, as a hangout with no time is: the day is said once, in one
// way of writing a date, and so is the last day of something over whole days (Until). A row also carries its day and
// its last day as dates (`day`, `lastDay`: no column's), which the calendar's cards are placed by (calendarKind.ts).
//
// Every entry is the owner's own record, so each table is where he writes the logbook by hand (tableEditor.ts, through
// the same writes as the agents' tools): Add asks what it was, when, its end or its last day and his note, and keeps an
// entry of the table's kind; each of those is edited in its cell or the drawer, and its kind in the drawer (which moves
// it to that kind's table); and any entry can be deleted. A medical report has no row here, and its kind is not one the
// drawer offers: an entry given it would leave the page with no way back.

import { dateText, dayStart, sourceTab, type EditField, type SourceRow, type Tab } from "life-archive/sdk/server.ts";
import { ENTRY_KIND, LOGBOOK, type CalendarEntryKind } from "./logbook.ts";

/**
 * What the table lets be written of an entry, as the tools take it: what it was; when (a date, and the time it began if
 * known); when it ended (`end`: a date and a time; it needs a time to start from) or, for something over several whole
 * days, its last day (`until`: a date alone); and his note.
 */
export const ENTRY_FIELDS = [
  { key: "what", label: "What", input: "text" },
  { key: "when", label: "When", input: "datetime", dateOnly: true },
  { key: "ends", label: "Ended", input: "datetime", clearable: true },
  { key: "until", label: "Until", input: "datetime", dateOnly: true, clearable: true },
  { key: "note", label: "Note", input: "note", clearable: true },
] as const satisfies readonly EditField[];

/** What kind of entry it is, edited in the drawer: a plain entry, a coffee or a meal, which moves it to that kind's table. */
export const KIND_FIELD = {
  key: "kind",
  label: "Kind",
  input: "choice",
  choices: [
    { value: "entry", label: "Logbook entry" },
    { value: "coffee", label: "Coffee" },
    { value: "meal", label: "Meal" },
  ],
} as const satisfies EditField;

/** The table of the entries of `entry` kind: `kind`, its key (the calendar kind's, calendarKind.ts), its label and nouns. */
function entryTab(entry: CalendarEntryKind, kind: string, label: string, noun: [string, string]): Tab {
  return sourceTab({
    kind,
    label,
    noun,
    module: LOGBOOK,
    columns: [
      { key: "when", label: "When", kind: "time", width: 175, sortable: true },
      { key: "what", label: "What", kind: "text", width: 260 },
      { key: "ends", label: "Ended", kind: "time", width: 175, sortable: true },
      { key: "until", label: "Until", kind: "text", width: 120 },
      { key: "note", label: "Note", kind: "text", width: 90 },
    ],
    sort: "when",
    edits: [...ENTRY_FIELDS, KIND_FIELD],
    own: { add: [...ENTRY_FIELDS], deletes: `any ${noun[0]}`, erases: true },
    undated: { when: "timed = 0", day: "day" },
    splits: [],
    sorts: { when: "at", ends: "at_end" },
    source: `
      SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.at_end, e.day, e.has_content,
        e.facts ->> '$.what' AS what, e.facts ->> '$.timed' AS timed, e.facts ->> '$.until' AS until
      FROM event e
      WHERE e.kind = '${ENTRY_KIND}' AND ${entry === "entry" ? "e.subkind IS NULL" : `e.subkind = '${entry}'`}`,
    filters: [],
    measures: [{ key: "entries", label: `${noun[1][0]!.toUpperCase()}${noun[1].slice(1)}`, unit: "count", expr: "count(r.id)" }],
    row: (raw: SourceRow) => ({
      id: String(raw.id),
      cells: {
        // An entry with no time is on its date alone.
        when: Number(raw.timed) === 1 ? raw.at : dateText(dayStart(String(raw.day))),
        day: String(raw.day),
        what: String(raw.what),
        // Over whole days, its last day says when it ended; else its end, when it has one.
        ends: raw.until === null && Number(raw.timed) === 1 ? raw.at_end : null,
        until: raw.until === null ? null : dateText(dayStart(String(raw.until))),
        lastDay: raw.until === null ? null : String(raw.until),
        note: Number(raw.has_content) === 1 ? "Yes" : null,
      },
    }),
  });
}

/** The plain entries: the Logbook kind's cards. */
export const LOGBOOK_TAB = entryTab("entry", "logbook", "Logbook", ["entry", "entries"]);

/** The coffees: the Coffee kind's cards. */
export const COFFEE_TAB = entryTab("coffee", "coffee", "Coffee", ["coffee", "coffees"]);

/** The meals: the Meal kind's cards. */
export const MEAL_TAB = entryTab("meal", "meal", "Meals", ["meal", "meals"]);

/** The logbook's tables, each with the kind of entry it holds (what its Add keeps). */
export const ENTRY_TABS = [
  { tab: LOGBOOK_TAB, entry: "entry" },
  { tab: COFFEE_TAB, entry: "coffee" },
  { tab: MEAL_TAB, entry: "meal" },
] as const satisfies ReadonlyArray<{ tab: Tab; entry: CalendarEntryKind }>;
