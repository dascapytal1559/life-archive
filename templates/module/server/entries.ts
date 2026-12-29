// Sample's entries: what each was in a few words, its day, its time when one was said, and how many. Its database
// keeps them (one table, one migration); each is a moment of the core's calendar (its rows, keyed entry/<id>), which the
// Sample table on the Events page's Tables lists, and which its kind on the Events calendar (../calendarKind.ts) draws
// as cards. Every name here that another module could meet starts with the module's id: its database's file, its
// rows' kind and its table's kind, so a module copied from this one, its id changed, claims none of this one's names
// (of two that claim the same, the later is refused).

import type { DatabaseSync } from "node:sqlite";
import { dayKey, sourceTab, wallClock, type CalendarRow, type ModuleDatabase, type ModuleEvents, type SourceRow } from "life-archive/sdk/server.ts";
import { SAMPLE, SAMPLE_NAME } from "../wire.ts";

/** The kind of an entry's row in the calendar, which the table reads its rows by. */
export const ENTRY_KIND = "sample_entry";

/** Its database, in modules/<id>/ of the archive's folder: each migration is one step, run once, in order; add one at the end, never change one. */
export const SAMPLE_DATABASE: ModuleDatabase = {
  file: `${SAMPLE}.sqlite`,
  migrations: [
    `CREATE TABLE entry (
      id INTEGER PRIMARY KEY,
      what TEXT NOT NULL,
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      time TEXT CHECK (time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]'),
      amount REAL
    )`,
  ],
};

export interface Entry {
  id: number;
  what: string;
  day: string;
  time: string | null;
  amount: number | null;
}

/** Keeps an entry; answers it as kept. */
export function addEntry(db: DatabaseSync, input: Omit<Entry, "id">): Entry {
  const { lastInsertRowid } = db.prepare("INSERT INTO entry (what, day, time, amount) VALUES (?, ?, ?, ?)").run(input.what, input.day, input.time, input.amount);
  return { id: Number(lastInsertRowid), ...input };
}

/** Every entry, in the order they were kept. */
export const entries = (db: DatabaseSync): Entry[] => db.prepare("SELECT id, what, day, time, amount FROM entry ORDER BY id").all() as unknown as Entry[];

/** An entry as a moment of the calendar: one with no time at its day's start, saying so in its facts. */
export function entryRow(entry: Entry): CalendarRow {
  const at = wallClock(entry.day, entry.time ?? "00:00");
  return {
    module: SAMPLE, origin: SAMPLE, nativeId: `entry/${entry.id}`, shape: "moment", kind: ENTRY_KIND, subkind: null, at, atEnd: null, day: dayKey(at),
    self: true, direction: null, size: null, hasContent: false, people: [],
    facts: { timed: entry.time !== null, what: entry.what, amount: entry.amount },
    summary: null,
  };
}

/** Its answers for its calendar rows: nobody is named in an entry, its drawer adds nothing, and every row for the calendar's rebuild. */
export function sampleEvents(db: DatabaseSync): ModuleEvents {
  return {
    labelPeople: () => ({}),
    detail: () => null,
    rows: () => entries(db).map(entryRow),
  };
}

/** The Sample table: each entry, when (none for one with no time, its Day saying which), what and how many. */
export const SAMPLE_TAB = sourceTab({
  kind: SAMPLE,
  label: SAMPLE_NAME,
  noun: ["entry", "entries"],
  module: SAMPLE,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "day", label: "Day", kind: "text", width: 120, sortable: true },
    { key: "what", label: "What", kind: "text", width: 240 },
    { key: "amount", label: "Amount", kind: "text", width: 90, numeric: true },
  ],
  sort: "when",
  undated: { when: "timed = 0", day: "day" },
  splits: [],
  sorts: { when: "at", day: "at" },
  source: `
    SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, e.facts ->> '$.timed' AS timed, e.facts ->> '$.what' AS what, e.facts ->> '$.amount' AS amount
    FROM event e
    WHERE e.kind = '${ENTRY_KIND}'`,
  filters: [],
  measures: [{ key: "entries", label: "Entries", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    cells: {
      when: Number(raw.timed) === 1 ? raw.at : null,
      day: String(raw.day),
      what: String(raw.what),
      amount: raw.amount === null ? null : String(raw.amount),
    },
  }),
});
