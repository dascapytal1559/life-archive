// The logbook's writes, one set for every hand that writes it: its tools at the agents' door (agents.ts) and the
// Events page's Logbook table, its Add, its cells and its drawer (edits.ts). Each reads what was asked as the tools take
// it (a day, a time, an end or a last day, a note), keeps it by the logbook's rules (logbook.ts, which throws
// EntryRefused saying why not) and keeps the calendar in step at once, so an entry looks the same on the Events pages
// and in calendar_day whoever wrote it. A medical report (logbook.ts's MEDICAL) is given no calendar row by any of them.

import type { ModuleCalendar, TimeBasis } from "life-archive/sdk/server.ts";
import { episodesText, type ToldEpisode } from "./episodes.ts";
import { endCarried, endOf, ENTRY_KIND, entryKey, entryRow, EntryRefused, MEDICAL, onCalendar, type Entry, type EntryFields, type EntryKind, type BeforeKept, type Logbook } from "./logbook.ts";

/**
 * An entry as asked for: its kind (left out of a new one: a plain entry), what, a day, a 24-hour time if known, its end
 * (`end`) or last day (`until`), a note, and for a medical report its episodes, in the order he told them.
 */
export interface EntryAsk {
  kind?: EntryKind;
  what: string;
  day: string;
  time?: string;
  end?: string;
  until?: string;
  note?: string;
  episodes?: readonly ToldEpisode[];
}

/**
 * A new entry as placed by the one rule (agents.ts, the SDK's placeEntry): how its time is known (left out: said, for
 * one with a time), where a time read from his recorded data was read, and when he told it (left out: the moment it is
 * written).
 */
export interface NewEntry extends EntryAsk {
  timeBasis?: TimeBasis | null;
  timeSource?: string | null;
  toldAt?: number;
}

/**
 * An edit as asked for: only what changes, an empty string clearing `time`, `end`, `until` or `note`. A time given is a
 * time said, or with `timeSource` one read from his recorded data there.
 */
export type EntryEdit = Partial<EntryAsk> & { timeSource?: string };

/** Who writes, why in the owner's words, and when. */
export interface WrittenBy {
  by: string;
  why: string | null;
  now: number;
}

/** An edit kept: the entry now, the edit's number (its undo takes it) and what it changed. */
export interface Edited {
  entry: Entry;
  edit: number;
  changed: Array<keyof EntryFields>;
}

/** Why an end is refused for a start taken from his message's arrival: it would make the length up. */
export const END_NEEDS_SAID_START = "an end needs the time it began, as he said it";

/** "9:05" as the logbook keeps a time: "09:05". */
const clock = (time: string): string => time.padStart(5, "0");

/** A note as kept: a medical report's whole words, the space around them too, since they are kept verbatim; any other's without it. */
const noteOf = (kind: EntryKind | undefined, note: string): string => (kind === MEDICAL ? note : note.trim());

/**
 * An entry as an edit leaves it: what is not given kept, an empty string clearing; its end carried along with its day
 * and time, keeping its length (endCarried), and `end` and `until` each replacing the other; episodes given replace all it
 * had, and a report made another kind of entry has none. Throws EntryRefused.
 */
export function nextFields(before: Entry, edit: EntryEdit): EntryFields {
  const day = edit.day ?? before.day;
  const time = edit.time === undefined ? before.time : edit.time === "" ? null : clock(edit.time);
  const asked = edit.end !== undefined || edit.until !== undefined ? { end: edit.end, until: edit.until } : endCarried(before, day, time);
  const { endDay, endTime } = endOf({ day, ...(time === null ? {} : { time }), ...(asked.end ? { end: asked.end } : {}), ...(asked.until ? { until: asked.until } : {}) });
  // A time an edit gives is said (the owner's, or his words through an agent), or read from his recorded data where its
  // timeSource says; one it leaves is known as it was. An end it gives needs a start known, as one from his message's
  // arrival would make its length up.
  const given = edit.time !== undefined && edit.time !== "";
  const source = edit.timeSource?.trim();
  if (source !== undefined && (!given || source === "")) throw new EntryRefused("a time read from his recorded data comes with that time, and names where it was read: give `time` with `timeSource`");
  const timeBasis = time === null ? null : given ? (source === undefined ? "user_stated" : "data_recorded") : before.timeBasis;
  const timeSource = time === null ? null : given ? (source ?? null) : before.timeSource;
  if (edit.end && timeBasis === "message_received") throw new EntryRefused(END_NEEDS_SAID_START);
  const kind = edit.kind ?? before.kind;
  const episodes = edit.episodes !== undefined ? episodesText(edit.episodes) : kind === MEDICAL ? before.episodes : null;
  return { kind, what: edit.what ?? before.what, day, time, endDay, endTime, timeBasis, timeSource, note: edit.note === undefined ? before.note : noteOf(kind, edit.note), episodes };
}

/** The logbook's writes over its store and the calendar the core lends it. Each throws EntryRefused for what it cannot keep. */
export class LogbookWrites {
  readonly logbook: Logbook;
  private readonly calendar: ModuleCalendar;

  constructor(logbook: Logbook, calendar: ModuleCalendar) {
    this.logbook = logbook;
    this.calendar = calendar;
  }

  /**
   * Takes the row of an entry just made a medical report off the calendar, before the edit is kept (logbook.ts's edit). By
   * `replace`, never `forget`: forget is for good, erasing with the row what other modules keep by its key (its photos,
   * links and place) and its edits in the core's record, which the undo of the move is to find again.
   */
  private readonly takeOut: BeforeKept = (entry, changed) => {
    if (!onCalendar(entry) && changed.includes("kind")) this.calendar.replace(this.logbook.calendarRows(), { kinds: [ENTRY_KIND] });
  };

  /** Puts `entry`, as the logbook has kept it, on the calendar; a medical report never. */
  private show(entry: Entry): void {
    if (onCalendar(entry)) this.calendar.push([entryRow(entry)]);
  }

  /**
   * Keeps a new entry and puts it on the calendar (a medical report never). An end needs a start he stated, as one from his message's arrival
   * would make its length up.
   */
  add(ask: NewEntry, by: WrittenBy): Entry {
    if (ask.end !== undefined && ask.time !== undefined && ask.timeBasis === "message_received") throw new EntryRefused(END_NEEDS_SAID_START);
    const time = ask.time === undefined ? undefined : clock(ask.time);
    const { endDay, endTime } = endOf({ ...ask, time });
    const entry = this.logbook.add({
      kind: ask.kind, what: ask.what, day: ask.day, time: time ?? null, endDay, endTime, timeBasis: ask.timeBasis, timeSource: ask.timeSource, note: noteOf(ask.kind, ask.note ?? ""), episodes: ask.episodes === undefined ? null : episodesText(ask.episodes),
      loggedBy: by.by, why: by.why, now: by.now, loggedAt: ask.toldAt,
    });
    this.show(entry);
    return entry;
  }

  /** Changes entry `id` as asked, keeping its number, and brings its calendar row up to date; null when there is no such entry. */
  edit(id: number, ask: EntryEdit, by: WrittenBy): Edited | null {
    const before = this.logbook.get(id);
    if (before === null) return null;
    const done = this.logbook.edit(id, nextFields(before, ask), { editedBy: by.by, why: by.why, now: by.now }, this.takeOut)!;
    this.show(done.entry);
    return done;
  }

  /** Puts back what edit `edit` changed (logbook.ts's undo), and the calendar with it; null when there is no such edit. */
  undo(edit: number, by: WrittenBy): Edited | null {
    const done = this.logbook.undo(edit, { editedBy: by.by, why: by.why, now: by.now }, this.takeOut);
    if (done !== null) this.show(done.entry);
    return done;
  }

  /**
   * Erases entry `id` for good (logbook.ts's erase: a trace of it kept, never its words) and forgets it from the
   * calendar, which takes it out of the core's record of edits as well, in one transaction of the logbook's: a delete or
   * a forget that throws (a database held past its wait) leaves the entry, its row and its record kept, to be erased by
   * trying again. Null when there is none. With `keptAside`, one a delete from before erasing kept aside (and already off
   * the calendar).
   */
  erase(id: number, now: number, options: { keptAside?: boolean } = {}): Entry | null {
    return this.logbook.erase(id, now, { ...options, forget: () => this.calendar.forget([entryKey(id)]) });
  }

  /** Puts back entry `id`, kept aside by a delete from before erasing, and on the calendar again; null when none of that number is kept aside. */
  restore(id: number): Entry | null {
    const restored = this.logbook.restore(id);
    if (restored !== null) this.show(restored);
    return restored;
  }
}
