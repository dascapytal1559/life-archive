// A row of the calendar (db.ts's event table), as the pushers make it and the sink keeps it: one shape for every
// module. A moment is a card at a time (a call, a hangout, a workout, a habit done, an agent session, prompt or reply);
// a day summary is one row a day with counts (whom the captain messaged, how many messages, his messages with the
// agents, how a day's rituals went), which the Events calendar's day answer hands the page as it is, whatever its
// module or kind (server/viewer/calendarDays.ts), for the page's kind that declares it to read. Never content, and
// never a name: the people on it are the owning module's own ids, which its hook names at read time (owners.ts); its
// facts are the metadata its tab reads beyond its columns (a sport, a distance, a project folder), and a summary
// carries counts and rituals' own words for its habits, never anyone's.

import { SHAPES } from "./db.ts";

export type EventShape = (typeof SHAPES)[number];

/** A moment's metadata its tab reads, by key, beyond the row's own columns: plain values only. What a drawer adds, the owner reads from the module. */
export type Facts = Record<string, string | number | boolean | null>;

/** A day summary's counts, and for rituals which habits were done, not done or not yet (rituals' own words for them). */
export type Summary = Record<string, number | string[] | Record<string, string>>;

export interface CalendarRow {
  module: string;
  origin: string;
  nativeId: string;
  shape: EventShape;
  kind: string;
  subkind: string | null;
  at: number;
  atEnd: number | null;
  /** A moment: the local date of `at`; a day summary: its day (the calendar's own, from the day before's close: src/calendarDay.ts). */
  day: string;
  self: boolean;
  direction: "in" | "out" | null;
  size: number | null;
  hasContent: boolean;
  /** The owning module's ids of the people on it, each once, in the order the module gives them. */
  people: number[];
  facts: Facts;
  summary: Summary | null;
  /**
   * For a moment someone told the archive of after the fact (an entry an agent or the owner logged, a habit reported
   * done): when it was told, ms since the epoch, kept always, whether or not its own time (`at`) is known. Left out
   * for what a source timestamps by itself (a message, an imported call, an agent session, a recorded workout).
   */
  toldAt?: number;
  /**
   * For such a moment, how its own time (`at`) is known (server/mcp/entryTime.ts, start_here's "Times on anything you
   * log"): `user_stated`, the time he said ("just now" being when he told it); `message_received`, none said, so when he
   * told it, marked as time told so it is told apart from a stated one; `data_recorded`, read from his own recorded data
   * (his location history, a device's record) when he asked for it, its source in `timeSource`. Left out for a moment
   * with no time of its own (on its day alone), for what a source timestamps by itself, and for one logged before the
   * archive kept how (not known), so its absence alone does not say a moment has no time.
   */
  timeBasis?: TimeBasis;
  /**
   * For a time read from his own recorded data (timeBasis `data_recorded`), and only then: where it was read, which data
   * and which record, by its id ("location history: recorder trip trip-from-<visit id>, 17:12 to 17:40"), so a reader can
   * say where it came from and find the record again.
   */
  timeSource?: string;
}

/**
 * How a told moment's own time is known (CalendarRow's timeBasis): the time he said, his message's arrival (none said),
 * or a time read from his own recorded data, with its source beside it (CalendarRow's timeSource).
 */
export const TIME_BASES = ["user_stated", "message_received", "data_recorded"] as const;
export type TimeBasis = (typeof TIME_BASES)[number];

/** The key a row is kept under: its module, origin and the source's own id. */
export interface RowKey {
  module: string;
  origin: string;
  nativeId: string;
}

export const keyOf = (row: RowKey): string => `${row.module}\u0000${row.origin}\u0000${row.nativeId}`;

/** A row with its facts in one order and its people each once, so two rows that say the same are the same text (the sink compares them so). */
export function canonical(row: CalendarRow): CalendarRow {
  return {
    module: row.module,
    origin: row.origin,
    nativeId: row.nativeId,
    shape: row.shape,
    kind: row.kind,
    subkind: row.subkind,
    at: row.at,
    atEnd: row.atEnd,
    day: row.day,
    self: row.self,
    direction: row.direction,
    size: row.size,
    hasContent: row.hasContent,
    people: [...new Set(row.people)],
    facts: sortedKeys(row.facts) as Facts,
    summary: row.summary === null ? null : (sortedKeys(row.summary) as Summary),
    ...(row.toldAt === undefined ? {} : { toldAt: row.toldAt }),
    ...(row.timeBasis === undefined ? {} : { timeBasis: row.timeBasis }),
    ...(row.timeSource === undefined ? {} : { timeSource: row.timeSource }),
  };
}

/** An object's keys A to Z, its nested objects' too, so JSON of it reads the same however it was built. */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortedKeys(v)]));
}

/** The row as one line of JSON, canonical, for comparing two. */
export const rowText = (row: CalendarRow): string => JSON.stringify(canonical(row));
