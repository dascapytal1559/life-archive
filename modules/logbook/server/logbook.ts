// The logbook's store (docs/agents.md; README.md): one-off things the owner did or that happened to him, reported by
// hand, that no other module keeps (a dentist's appointment, a flight, a haircut, a day out alone, a thing to remember
// about a day), each an entry in modules/logbook/logbook.sqlite of the archive's folder: what it was in a few words
// (`what`, a label like a calendar's title, facts, shown on the Events pages), a day and its time, an end
// (a time, or a last day for something over several days), his note on it (content, his words: never on the
// calendar), and who logged it and when, with his words asking for it.
//
// A medical report (kind medical_reporting: symptoms he told of) is kept here and never on the calendar, by his word of
// 28 December 2026 ("for medical reporting we don't show on calendar"): it has no row there, so nothing that reads the
// calendar shows it, and a day's read (onDay) leaves it out; `find` reads it by its kind, its days and its words. One
// report is one entry: his whole words as its note, and the episodes he told of (episodes.ts) in the order he told them.
//
// Every other entry is a moment of the core's calendar (kind logbook_entry, keyed entry/<id>), pushed as it is added and
// forgotten as it is erased, so the Events pages, its table (tab.ts) and calendar_day show it; `rows` makes them all
// again for the calendar's rebuild. An entry with no time is kept at its day's midnight, marked untimed, as a hangout
// with no time is. Its time follows the archive's one rule for anything logged (start_here's "Times on anything you
// log", the SDK's placeEntry): an entry keeps how its time is known (time_basis: user_stated, said; message_received, none
// said, so when he told it; data_recorded, read from his recorded data, where in time_source), and when he told it as
// logged_at.
//
// Erasing an entry (the Events page's Delete, logbook_remove, and the record's Undo of an add) takes it out for good:
// its words (what it was, his note, why it was logged) and its record of edits (each with the entry as it was before,
// his note among it) are deleted with SQLite's secure_delete on and the WAL checkpointed, so no byte of them is left in
// the file. What stays is a trace that an entry was (erased_entry, as Fitness's Delete leaves its tombstone): its
// number, when it was, who logged it and when, and when it was erased; nothing he wrote. Its number is never given to
// another entry, so the core's record of edits, which names an entry by it, never comes to name another. However it is
// erased, the calendar's forget (writes.ts) takes it out of that record too: each add, edit and delete of it made on
// the Events page stays there only as a mark that it was, erased, its values blanked and overwritten (the core's
// server/edits/log.ts). An entry a delete from before erasing kept aside (deleted_at) is erased the same, on the
// owner's word, by `npm run archive -- logbook-kept-aside --apply` (keptAside.ts).

import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayAt, calendarDayOf, daysBetween, dayKey, dayStart, isDay, overwriting, timeOfDay, transaction, wallClock, type CalendarRow, type ModuleDatabase, type ModuleEvents, type TimeBasis } from "life-archive/sdk/server.ts";
import { noteUrl } from "../wire.ts";
import { episodesOf, holdsAny, reportProblem } from "./episodes.ts";

export const LOGBOOK = "logbook";

/** The calendar's kind for an entry. */
export const ENTRY_KIND = "logbook_entry";

export const LOGBOOK_DATABASE: ModuleDatabase = {
  file: "logbook.sqlite",
  migrations: [
    `CREATE TABLE entry (
      id INTEGER PRIMARY KEY,
      what TEXT NOT NULL CHECK (length(trim(what)) > 0),
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      time TEXT CHECK (time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]'),
      end_day TEXT CHECK (end_day IS NULL OR (end_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND end_day >= day)),
      end_time TEXT CHECK (end_time IS NULL OR (end_day IS NOT NULL AND end_time GLOB '[0-2][0-9]:[0-5][0-9]')),
      note TEXT NOT NULL DEFAULT '',
      logged_by TEXT NOT NULL,
      why TEXT,
      logged_at INTEGER NOT NULL
    )`,
    // Each edit of an entry, with the entry as it was before (its note among it: content), so an edit can be undone.
    `CREATE TABLE entry_edit (
      id INTEGER PRIMARY KEY,
      entry INTEGER NOT NULL REFERENCES entry (id) ON DELETE CASCADE,
      before_json TEXT NOT NULL,
      edited_by TEXT NOT NULL,
      why TEXT,
      edited_at INTEGER NOT NULL
    )`,
    // An entry deleted on the Events page before 18 November 2026 was kept aside here, out of every read and off the
    // calendar, so the record of edits' Undo could put it back (Logbook.restore); a delete since erases it (erase), and
    // `npm run archive -- logbook-kept-aside --apply` erases those still kept aside (keptAside.ts).
    `ALTER TABLE entry ADD COLUMN deleted_at INTEGER`,
    // The trace of each entry erased (Logbook.erase): that it was, never what it said.
    `CREATE TABLE erased_entry (
      id INTEGER PRIMARY KEY,
      day TEXT NOT NULL,
      time TEXT,
      end_day TEXT,
      end_time TEXT,
      logged_by TEXT NOT NULL,
      logged_at INTEGER NOT NULL,
      erased_at INTEGER NOT NULL
    )`,
    // How an entry's time is known (start_here's "Times on anything you log"): user_stated, the time he said;
    // message_received, none said, so when he told it (logged_at). Null for one with no time, and for every entry from
    // before 19 November 2026, whose basis was never kept (not claimed either way).
    `ALTER TABLE entry ADD COLUMN time_basis TEXT CHECK (time_basis IS NULL OR time_basis IN ('user_stated', 'message_received'))`,
    // What kind of entry it is (ENTRY_KINDS): a plain entry, or one of the kinds the calendar shows as its own (coffee,
    // since 27 November 2026). Every entry from before is a plain one.
    `ALTER TABLE entry ADD COLUMN kind TEXT NOT NULL DEFAULT 'entry' CHECK (kind IN ('entry', 'coffee'))`,
    // Each edit kept before then was of a plain entry, and says so, so an undo puts back the kind it had.
    `UPDATE entry_edit SET before_json = json_insert(before_json, '$.kind', 'entry')`,
    // Meals (meal), since 1 December 2026: SQLite changes no CHECK in place, so the kind moves to a column whose CHECK
    // knows them, keeping each entry's. The meals logged before as plain entries move to it in the one-time repair
    // (repair.ts's meals_moved), which keeps the move in each one's record of edits and its calendar row in step.
    `ALTER TABLE entry ADD COLUMN kind_next TEXT NOT NULL DEFAULT 'entry' CHECK (kind_next IN ('entry', 'coffee', 'meal'))`,
    `UPDATE entry SET kind_next = kind`,
    `ALTER TABLE entry DROP COLUMN kind`,
    `ALTER TABLE entry RENAME COLUMN kind_next TO kind`,
    // A time read from his own recorded data (data_recorded, since 3 December 2026: his location history, a device's
    // record), with where it was read beside it (time_source: which data and which record), and only then. SQLite
    // changes no CHECK in place, so the basis moves to a column whose CHECK knows it, keeping each entry's.
    `ALTER TABLE entry ADD COLUMN time_basis_next TEXT CHECK (time_basis_next IS NULL OR time_basis_next IN ('user_stated', 'message_received', 'data_recorded'))`,
    `UPDATE entry SET time_basis_next = time_basis`,
    `ALTER TABLE entry DROP COLUMN time_basis`,
    `ALTER TABLE entry RENAME COLUMN time_basis_next TO time_basis`,
    `ALTER TABLE entry ADD COLUMN time_source TEXT CHECK (CASE WHEN time_basis IS 'data_recorded' THEN length(trim(coalesce(time_source, ''))) > 0 ELSE time_source IS NULL END)`,
    // Medical reports (medical_reporting, since 28 December 2026), the kind moved to a column whose CHECK knows them as
    // meals' coming did, and their episodes (episodes.ts). No CHECK ties the two columns: SQLite refuses to drop a
    // column another's CHECK names, which the next kind's move will do to this one.
    `ALTER TABLE entry ADD COLUMN kind_next TEXT NOT NULL DEFAULT 'entry' CHECK (kind_next IN ('entry', 'coffee', 'meal', 'medical_reporting'))`,
    `UPDATE entry SET kind_next = kind`,
    `ALTER TABLE entry DROP COLUMN kind`,
    `ALTER TABLE entry RENAME COLUMN kind_next TO kind`,
    `ALTER TABLE entry ADD COLUMN episodes TEXT CHECK (episodes IS NULL OR json_valid(episodes))`,
  ],
};

/**
 * The kinds of entry the calendar shows: `entry`, a plain one (the Logbook kind on the calendar), and each kind the calendar shows as its
 * own, with its own chip, icon and table (calendarKind.ts): `coffee`, a coffee he had; `meal`, a meal he had
 * (breakfast, lunch, dinner or a snack). The calendar row carries a kind that is not `entry` as its subkind, which each
 * table reads.
 */
export const CALENDAR_KINDS = ["entry", "coffee", "meal"] as const;
export type CalendarEntryKind = (typeof CALENDAR_KINDS)[number];

/** The kind of a medical report, which is never on the calendar. */
export const MEDICAL = "medical_reporting";

/** Every kind of entry the logbook keeps. */
export const ENTRY_KINDS = [...CALENDAR_KINDS, MEDICAL] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** Whether `value` is a kind of entry the calendar shows, the only ones the Events page and other modules take. */
export const isCalendarKind = (value: unknown): value is CalendarEntryKind => (CALENDAR_KINDS as readonly unknown[]).includes(value);

/** An entry the calendar has a row of. */
export type CalendarEntry = Entry & { readonly kind: CalendarEntryKind };

/** Whether `entry` is one the calendar has a row of: any but a medical report. */
export const onCalendar = (entry: Entry): entry is CalendarEntry => isCalendarKind(entry.kind);

export interface Entry {
  id: number;
  kind: EntryKind;
  what: string;
  day: string;
  time: string | null;
  /** Its last day, for one that ends: the day of its end time, or the last day of something over several days. */
  endDay: string | null;
  /** When it ended on endDay; null for one with no end, or one over whole days. */
  endTime: string | null;
  /** How its time is known: said, when he told it, or read from his recorded data; null with no time, or for one from before the logbook kept it. */
  timeBasis: TimeBasis | null;
  /** Where a time read from his recorded data was read (which data, which record); null for any other. */
  timeSource: string | null;
  note: string;
  /** A medical report's episodes, as episodesText keeps them; null for every other kind. */
  episodes: string | null;
  loggedBy: string;
  why: string | null;
  loggedAt: number;
}

interface EntryRow {
  id: number;
  kind: EntryKind;
  what: string;
  day: string;
  time: string | null;
  end_day: string | null;
  end_time: string | null;
  time_basis: TimeBasis | null;
  time_source: string | null;
  note: string;
  episodes: string | null;
  logged_by: string;
  why: string | null;
  logged_at: number;
  deleted_at: number | null;
}

const entryOf = (row: EntryRow): Entry => ({
  id: row.id, kind: row.kind, what: row.what, day: row.day, time: row.time, endDay: row.end_day, endTime: row.end_time, timeBasis: row.time_basis, timeSource: row.time_source, note: row.note, episodes: row.episodes, loggedBy: row.logged_by, why: row.why, loggedAt: row.logged_at,
});

/**
 * Who wrote an entry or an edit of it when it is the owner himself, by hand: the Events page's tables, drawer and Add,
 * and the archive's `edits` command run with no reader named ($LIFE_ARCHIVE_READER). An agent writes under its own
 * name (its key's at the agents' door, its reader's on the command line), a job or a module under its own.
 */
export const OWNER = "owner";

/** Why an entry was not kept: said to whoever asked, as it is. */
export class EntryRefused extends Error {}

/** An edit refused as it would change nothing: the entry is that already. */
export class EntryUnchanged extends EntryRefused {
  constructor() {
    super("that is how it is already");
  }
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Why an entry cannot be when it says, thrown as EntryRefused: a real day after none to come, and an end after its start. */
function checkWhen(entry: Pick<Entry, "day" | "time" | "endDay" | "endTime">, now: number): void {
  if (!isDay(entry.day)) throw new EntryRefused(`${entry.day} is no day of the calendar`);
  if (entry.day > dayKey(now)) throw new EntryRefused(`${entry.day} is after today: the logbook keeps what happened`);
  if (entry.time !== null && !CLOCK.test(entry.time)) throw new EntryRefused(`${entry.time} is no time of day`);
  if (entry.endDay !== null && entry.endTime === null && entry.time !== null) throw new EntryRefused("something over whole days (until) has no time: give when it ended (end) instead, or no time");
  if (entry.endTime !== null && entry.time === null) throw new EntryRefused("an end needs the time it started");
  const { at, atEnd } = entrySpan(entry);
  if (atEnd !== null && atEnd <= at) throw new EntryRefused("it ends before it starts");
}

/** Why an entry of `kind` cannot have these words, thrown as EntryRefused: a medical report's rules (reportProblem), and no episodes on any other kind. */
function checkEpisodes(entry: Pick<Entry, "kind" | "note" | "episodes">, now: number): void {
  if (entry.kind !== MEDICAL) {
    if (entry.episodes !== null) throw new EntryRefused(`only an entry of kind ${MEDICAL} has episodes`);
    return;
  }
  const problem = reportProblem(entry.note, episodesOf(entry.episodes), now);
  if (problem !== null) throw new EntryRefused(problem);
}

/** When an entry starts and ends, ms: at its time (or its day's midnight), to its end time, or the end of its last day. */
export function entrySpan(entry: Pick<Entry, "day" | "time" | "endDay" | "endTime">): { at: number; atEnd: number | null } {
  const at = wallClock(entry.day, entry.time ?? "00:00");
  if (entry.endDay === null) return { at, atEnd: null };
  return { at, atEnd: entry.endTime === null ? wallClock(addDays(entry.endDay, 1), "00:00") : wallClock(entry.endDay, entry.endTime) };
}

/**
 * An entry's end as it was asked: `end` a time ("18:00", the next day when not after the start; needs a time) or a day
 * and time ("2026-11-12 01:00"), or `until`, the last day of something over several whole days. Throws EntryRefused.
 */
export function endOf(input: { day: string; time?: string; end?: string; until?: string }): { endDay: string | null; endTime: string | null } {
  if (input.end !== undefined && input.until !== undefined) throw new EntryRefused("give when it ended (end) or its last day (until), not both");
  if (input.until !== undefined) {
    if (!isDay(input.until)) throw new EntryRefused(`until is a day of the calendar, YYYY-MM-DD, not ${JSON.stringify(input.until)}`);
    if (input.until <= input.day) throw new EntryRefused(`until is its last day, after ${input.day}`);
    return { endDay: input.until, endTime: null };
  }
  if (input.end === undefined) return { endDay: null, endTime: null };
  const at = /^(?:(\d{4}-\d{2}-\d{2}) )?(\d{1,2}:\d{2})$/.exec(input.end.trim());
  const endTime = at?.[2]!.padStart(5, "0");
  if (!at || endTime === undefined || !CLOCK.test(endTime) || (at[1] !== undefined && !isDay(at[1]))) {
    throw new EntryRefused(`end is a time ("18:00") or a day and a time ("2026-11-12 01:00"), not ${JSON.stringify(input.end)}`);
  }
  if (input.time === undefined) throw new EntryRefused("an end needs the time it started");
  const endDay = at[1] ?? (endTime > input.time ? input.day : addDays(input.day, 1));
  if (wallClock(endDay, endTime) <= wallClock(input.day, input.time)) throw new EntryRefused("it ends before it starts");
  return { endDay, endTime };
}

/** The logbook over its database. */
export class Logbook {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /**
   * Keeps an entry; answers it as kept. `kind` is what kind of entry it is (left out: a plain one); `timeBasis` is how its time is known (left out: said, for one with a time), `timeSource` where a time read from his recorded data was read;
   * `episodes`, a medical report's (episodesText); `loggedAt`, when he told it (left out: `now`).
   */
  add(input: { kind?: EntryKind; what: string; day: string; time: string | null; endDay: string | null; endTime: string | null; timeBasis?: TimeBasis | null; timeSource?: string | null; note: string; episodes?: string | null; loggedBy: string; why: string | null; now: number; loggedAt?: number }): Entry {
    const what = input.what.trim();
    if (what === "") throw new EntryRefused("say what it was");
    checkWhen(input, input.now);
    const kind = input.kind ?? "entry";
    const episodes = input.episodes ?? null;
    checkEpisodes({ kind, note: input.note, episodes }, input.now);
    const timeBasis = input.time === null ? null : (input.timeBasis ?? "user_stated");
    const timeSource = timeBasis === "data_recorded" ? (input.timeSource?.trim() ?? null) : null;
    if (timeBasis === "data_recorded" && !timeSource) throw new EntryRefused("a time read from his recorded data names where: which data and which record");
    // Numbered after every entry kept or erased: SQLite would give an erased last entry's number again.
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO entry (id, kind, what, day, time, end_day, end_time, time_basis, time_source, note, episodes, logged_by, why, logged_at)
         VALUES ((SELECT coalesce(max(id), 0) + 1 FROM (SELECT max(id) AS id FROM entry UNION ALL SELECT max(id) FROM erased_entry)), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(kind, what, input.day, input.time, input.endDay, input.endTime, timeBasis, timeSource, input.note, episodes, input.loggedBy, input.why, input.loggedAt ?? input.now);
    return this.get(Number(lastInsertRowid))!;
  }

  /** Entry `id`, or null for none (or one deleted on the page, kept aside for its undo). */
  get(id: number): Entry | null {
    const row = this.db.prepare("SELECT * FROM entry WHERE id = ? AND deleted_at IS NULL").get(id) as EntryRow | undefined;
    return row ? entryOf(row) : null;
  }

  /** Whether entry `id` was ever edited (an edit kept in its record of edits, undone or not). */
  edited(id: number): boolean {
    return this.db.prepare("SELECT 1 FROM entry_edit WHERE entry = ? LIMIT 1").get(id) !== undefined;
  }

  /** Whether entry `id` was ever edited by anyone but `by` (an edit kept in its record of edits, undone or not). */
  editedByOther(id: number, by: string): boolean {
    return this.db.prepare("SELECT 1 FROM entry_edit WHERE entry = ? AND edited_by <> ? LIMIT 1").get(id, by) !== undefined;
  }

  /**
   * Whether entry `id`'s `fields` are as `by` last left them, as far as the edits `against` counts go: no such edit since
   * `by`'s last edit that changed any of `fields` (for one `by` never so edited, since it was logged). `against` counts
   * the edits of anyone but `by` ("others"), or only his own by hand ("owner", OWNER's). An entry he logged himself by
   * hand (logged by OWNER) is his own write, as an edit of his is: never untouched for another who has not written those
   * fields since. An edit of `by`'s that changed other fields moves nothing, so a write past an agent's edit of one field
   * (a time read from his photos) never clears that edit's hold on the rest. True for no such entry.
   */
  untouchedSince(id: number, by: string, fields: ReadonlyArray<keyof EntryFields>, against: "others" | "owner"): boolean {
    const current = this.get(id);
    if (current === null) return true;
    const { chain, changedAt } = this.history(id, 0, current);
    const own = chain.findLastIndex((edit, i) => edit.editedBy === by && changedAt(i).some((field) => fields.includes(field)));
    if (own === -1 && current.loggedBy === OWNER && by !== OWNER) return false;
    return !chain.slice(own + 1).some((edit) => edit.editedBy !== by && (against === "others" || edit.editedBy === OWNER));
  }

  /**
   * Entry `id`'s edits from edit `from` on, oldest first, by number and who made it, with `current` (the entry now):
   * its states (before each edit, and `current` last) and what each edit changed.
   */
  private history(id: number, from: number, current: Entry) {
    const chain = (this.db.prepare("SELECT id, before_json, edited_by FROM entry_edit WHERE entry = ? AND id >= ? ORDER BY id").all(id, from) as Array<{ id: number; before_json: string; edited_by: string }>).map(
      (row) => ({ id: row.id, editedBy: row.edited_by, before: row.before_json }),
    );
    // An edit kept before the logbook kept how a time is known says none: as it was, not known; one kept before it kept
    // where a recorded time was read, none, as no time then was; one kept before medical reports, no episodes.
    const states = [...chain.map((c) => ({ timeBasis: null, timeSource: null, episodes: null, ...(JSON.parse(c.before) as Partial<EntryFields>) }) as EntryFields), fieldsOf(current)];
    const changedAt = (i: number) => FIELDS.filter((field) => states[i]![field] !== states[i + 1]![field]);
    return { chain, states, changedAt };
  }

  /** Every calendar row of the logbook's: one for each entry kept but a medical report. */
  calendarRows(): CalendarRow[] {
    return this.all().filter(onCalendar).map(entryRow);
  }

  /** Every entry but those deleted on the page. */
  all(): Entry[] {
    return (this.db.prepare("SELECT * FROM entry WHERE deleted_at IS NULL ORDER BY id").all() as unknown as EntryRow[]).map(entryOf);
  }

  /**
   * The entries of `day`, the archive's (06:00 to 06:00, the Events calendar's), as an agent asks for a day: begun on it
   * (the small hours after its evening among them: one kept as the next date's 00:20 is this day's) or running over it,
   * oldest first; never a medical report, which only `find` and its number answer. A day is kept as its date and clock
   * time (placeEntry), so it reads the dates the day spans and keeps those whose start, or end, put them on it
   * (calendarDayAt).
   */
  onDay(day: string): CalendarEntry[] {
    const spanning = this.db.prepare("SELECT * FROM entry WHERE deleted_at IS NULL AND day <= ? AND coalesce(end_day, day) >= ? ORDER BY day, coalesce(time, ''), id").all(addDays(day, 1), day) as unknown as EntryRow[];
    return spanning.map(entryOf).filter(onCalendar).filter((entry) => calendarDayAt(entry.day, entry.time) <= day && (entry.endDay === null ? calendarDayAt(entry.day, entry.time) : calendarDayAt(entry.endDay, entry.endTime)) >= day);
  }

  /**
   * The medical reports of the archive's days `from` to `to` (either null: no bound), the last told first: those he told
   * on one of those days and those with an episode he gave one as its day, so an episode he put no day on is found by the
   * day he told it. The entry's own day is not asked: an entry made a report later keeps the day of what it was. With
   * `words`, only those whose label, note or symptoms hold any of them (holdsAny).
   */
  find({ from, to, words }: { from: string | null; to: string | null; words: readonly string[] }): Entry[] {
    const within = (day: string) => (to === null || day <= to) && (from === null || day >= from);
    return (this.db.prepare("SELECT * FROM entry WHERE deleted_at IS NULL AND kind = ? ORDER BY logged_at DESC, id DESC").all(MEDICAL) as unknown as EntryRow[]).map(entryOf).filter((entry) => {
      const episodes = episodesOf(entry.episodes);
      const dated = within(calendarDayOf(entry.loggedAt)) || episodes.some((one) => one.day !== null && within(one.day));
      return dated && (words.length === 0 || holdsAny([entry.what, entry.note, ...episodes.flatMap((one) => one.symptoms)].join("\n"), words));
    });
  }

  /**
   * What an edit of `before` to `next` at `now` would change, written or not: the checks `edit` makes before it writes.
   * Throws EntryRefused, and EntryUnchanged for one that would change nothing.
   */
  checkEdit(before: Entry, next: EntryFields, now: number): Array<keyof EntryFields> {
    const what = next.what.trim();
    if (what === "") throw new EntryRefused("say what it was");
    checkWhen(next, now);
    checkEpisodes(next, now);
    const changed = FIELDS.filter((field) => before[field] !== (field === "what" ? what : next[field]));
    if (changed.length === 0) throw new EntryUnchanged();
    return changed;
  }

  /**
   * Changes entry `id` to `next` (its facts and note; its id, who logged it and when stay), keeping it as it was in its
   * record of edits; answers it as kept and the edit's number, or null when there is no such entry. Throws EntryRefused.
   * `beforeKept` runs in the same transaction, before the edit is kept: one that throws leaves the entry as it was, to be
   * edited by trying again. The calendar is another file, whose write stands when this one's commit then fails, so only
   * what takes a row out belongs there (writes.ts): a row put in would show an entry that is a medical report still.
   */
  edit(id: number, next: EntryFields, by: { editedBy: string; why: string | null; now: number }, beforeKept?: BeforeKept): { entry: Entry; edit: number; changed: Array<keyof EntryFields> } | null {
    const before = this.get(id);
    if (!before) return null;
    const what = next.what.trim();
    const changed = this.checkEdit(before, next, by.now);
    return transaction(this.db, () => {
      const { lastInsertRowid } = this.db
        .prepare("INSERT INTO entry_edit (entry, before_json, edited_by, why, edited_at) VALUES (?, ?, ?, ?, ?)")
        .run(id, JSON.stringify(fieldsOf(before)), by.editedBy, by.why, by.now);
      this.db
        .prepare("UPDATE entry SET kind = ?, what = ?, day = ?, time = ?, end_day = ?, end_time = ?, time_basis = ?, time_source = ?, note = ?, episodes = ? WHERE id = ?")
        .run(next.kind, what, next.day, next.time, next.endDay, next.endTime, next.time === null ? null : next.timeBasis, next.time === null ? null : next.timeSource, next.note, next.episodes, id);
      const entry = this.get(id)!;
      beforeKept?.(entry, changed);
      return { entry, edit: Number(lastInsertRowid), changed };
    });
  }

  /**
   * Undoes edit `edit`: what it changed of its entry put back as it was before it, the rest left as later edits made it;
   * itself an edit (so it can be undone in turn). Its day, time and end are one: an edit that changed any of them puts
   * back all of them, so an end set since cannot be stretched over a day. Refused while a later edit has changed any of
   * the same since: that one is to be undone first. Where the entry was a medical report on one side of the edit, or is
   * one now, and not throughout, it is refused while a later edit has changed anything of it: words written of a report
   * would otherwise reach the calendar and the pages beside what is put back. Null when there is no such edit (or its
   * entry was erased, which takes its edits with it, or kept aside by a delete from before erasing, which keeps them
   * aside with it). Throws EntryRefused.
   */
  undo(edit: number, by: { editedBy: string; why: string | null; now: number }, beforeKept?: BeforeKept): { entry: Entry; edit: number; changed: Array<keyof EntryFields> } | null {
    const row = this.db.prepare("SELECT entry FROM entry_edit WHERE id = ?").get(edit) as { entry: number } | undefined;
    if (!row) return null;
    const current = this.get(row.entry);
    if (current === null) return null;
    const { chain, states, changedAt } = this.history(row.entry, edit, current);
    const undone = changedAt(0);
    if (undone.some((field) => WHEN.includes(field))) undone.push(...WHEN.filter((field) => !undone.includes(field)));
    const reports = [states[0]!, states[1]!, states.at(-1)!].filter((state) => state.kind === MEDICAL).length;
    const held = reports === 0 || reports === 3 ? undone : FIELDS;
    const since = held.filter((field) => states[1]![field] !== states.at(-1)![field]);
    if (since.length > 0) {
      const later = chain.findLastIndex((_, i) => i > 0 && changedAt(i).some((field) => since.includes(field)));
      throw new EntryRefused(`edit ${chain[later]!.id} changed its ${changedWords(since).join(", ")} since: undo that first`);
    }
    const next = { ...fieldsOf(current), ...Object.fromEntries(undone.map((field) => [field, states[0]![field]])) } as EntryFields;
    return this.edit(row.entry, next, { ...by, why: by.why ?? `undo of edit ${edit}` }, beforeKept);
  }

  /**
   * Erases entry `id` for good (the top): its words and its record of edits deleted, their bytes overwritten, and a
   * trace kept that it was; answers it as it was, or null when there is none. With `keptAside`, the entry is one a
   * delete from before erasing kept aside (keptAside's), and only such a one. `forget` (the calendar's, which blanks the
   * core's record of edits too) runs in the same transaction, after the deletes and before they are kept: the write lock
   * is taken first, so a delete or a forget that throws leaves the entry, its row and its record as they were.
   */
  erase(id: number, now: number, { keptAside = false, forget }: { keptAside?: boolean; forget?: () => void } = {}): Entry | null {
    const entry = keptAside ? this.aside(id) : this.get(id);
    if (!entry) return null;
    overwriting(this.db, () =>
      transaction(this.db, () => {
        this.db
          .prepare("INSERT INTO erased_entry (id, day, time, end_day, end_time, logged_by, logged_at, erased_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .run(entry.id, entry.day, entry.time, entry.endDay, entry.endTime, entry.loggedBy, entry.loggedAt, now);
        this.db.prepare("DELETE FROM entry_edit WHERE entry = ?").run(id);
        this.db.prepare("DELETE FROM entry WHERE id = ?").run(id);
        forget?.();
      }),
    );
    return entry;
  }

  /**
   * Puts back entry `id`, kept aside by a delete on the page from before erasing, as it was (the record's Undo of that
   * delete); answers it, or null when no entry of that number is kept aside.
   */
  restore(id: number): Entry | null {
    const { changes } = this.db.prepare("UPDATE entry SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL").run(id);
    return changes === 0 ? null : this.get(id);
  }

  /** The entries a delete from before erasing kept aside, by number: what of each may be said, never its words. */
  keptAside(): KeptAside[] {
    return this.db.prepare("SELECT id, day, time, deleted_at AS deletedAt FROM entry WHERE deleted_at IS NOT NULL ORDER BY id").all() as unknown as KeptAside[];
  }

  /** Entry `id` if a delete from before erasing kept it aside, else null. */
  aside(id: number): Entry | null {
    const row = this.db.prepare("SELECT * FROM entry WHERE id = ? AND deleted_at IS NOT NULL").get(id) as EntryRow | undefined;
    return row ? entryOf(row) : null;
  }
}

/** An entry a delete from before erasing kept aside, as it may be listed: its number, day and time, and when it was deleted (ms). */
export interface KeptAside {
  id: number;
  day: string;
  time: string | null;
  deletedAt: number;
}

/** What an edit does before it is kept: given the entry as edited and what changed of it. */
export type BeforeKept = (entry: Entry, changed: ReadonlyArray<keyof EntryFields>) => void;

/** What an edit can change of an entry: all but its id and who logged it when. */
export type EntryFields = Pick<Entry, "kind" | "what" | "day" | "time" | "endDay" | "endTime" | "timeBasis" | "timeSource" | "note" | "episodes">;

const FIELDS = ["kind", "what", "day", "time", "endDay", "endTime", "timeBasis", "timeSource", "note", "episodes"] as const satisfies ReadonlyArray<keyof EntryFields>;

/** When an entry was, and how its time is known, which an undo puts back whole. */
export const WHEN: ReadonlyArray<keyof EntryFields> = ["day", "time", "endDay", "endTime", "timeBasis", "timeSource"];

/** What an entry says it was, in words: its label and his note. */
export const WORDS: ReadonlyArray<keyof EntryFields> = ["what", "note"];

const fieldsOf = (entry: Entry): EntryFields => ({ kind: entry.kind, what: entry.what, day: entry.day, time: entry.time, endDay: entry.endDay, endTime: entry.endTime, timeBasis: entry.timeBasis, timeSource: entry.timeSource, note: entry.note, episodes: entry.episodes });

/**
 * An entry's end as an edit that moves its day or time and gives none carries it along (endOf's `end` or `until`): one
 * with an end time keeps its length, one over whole days its number of days. Answers the end it had for one whose time
 * is cleared, which endOf refuses.
 */
export function endCarried(before: Pick<Entry, "day" | "time" | "endDay" | "endTime">, day: string, time: string | null): { end?: string; until?: string } {
  if (before.endDay === null) return {};
  if (before.endTime === null) return { until: addDays(before.endDay, daysBetween(dayStart(before.day), dayStart(day))) };
  if (time === null) return { end: `${before.endDay} ${before.endTime}` };
  const { at, atEnd } = entrySpan(before);
  const end = wallClock(day, time) + (atEnd! - at);
  return { end: `${dayKey(end)} ${timeOfDay(end)}` };
}

/** The fields an edit changed, as the tools name them: its end once, whether its day or its time moved; how its time is known as its time. */
export const changedWords = (fields: ReadonlyArray<keyof EntryFields>): string[] => [
  ...new Set(fields.map((field) => (field === "endDay" || field === "endTime" ? "end" : field === "timeBasis" || field === "timeSource" ? "time" : field))),
];

/** The key of an entry's row in the calendar. */
export const entryKey = (id: number) => ({ origin: LOGBOOK, nativeId: `entry/${id}` });

/**
 * An entry as a moment of the calendar: its kind when it is not a plain entry (its subkind, which the tables read), its label, whether it has a time and a note (never the note), when it was told
 * (logged), and how its time is known when it has one.
 */
export function entryRow(entry: CalendarEntry): CalendarRow {
  const { at, atEnd } = entrySpan(entry);
  return {
    module: LOGBOOK, ...entryKey(entry.id), shape: "moment", kind: ENTRY_KIND, subkind: entry.kind === "entry" ? null : entry.kind, at, atEnd, day: dayKey(at),
    self: true, direction: null, size: null, hasContent: entry.note !== "", people: [],
    facts: { what: entry.what, timed: entry.time !== null, until: entry.endTime === null ? entry.endDay : null },
    summary: null,
    toldAt: entry.loggedAt,
    ...(entry.time === null || entry.timeBasis === null ? {} : { timeBasis: entry.timeBasis }),
    ...(entry.time === null || entry.timeSource === null ? {} : { timeSource: entry.timeSource }),
  };
}

/** The logbook's answers for its calendar rows (sdk/server.ts's `events`): nobody is on an entry, its drawer says who logged it and offers its note to read (server/http.ts), and every row for the calendar's rebuild. */
export function logbookEvents(db: DatabaseSync): ModuleEvents {
  const logbook = new Logbook(db);
  return {
    // Nobody is on an entry: a hangout or a call with people is friend map's.
    labelPeople: () => ({}),
    detail: (_kind, _origin, nativeId) => {
      const entry = logbook.get(Number(nativeId.replace(/^entry\//, "")));
      if (!entry) return null;
      return {
        // Whether it has a note is the table's Note column.
        more: [{ label: "Logged by", kind: "text", value: entry.loggedBy }],
        views: [],
        // Its note, read only when he asks (server/http.ts keeps each read in the trail).
        ...(entry.note === "" ? {} : { read: { label: "Show the note", url: noteUrl(entry.id) } }),
      };
    },
    rows: () => logbook.calendarRows(),
  };
}
