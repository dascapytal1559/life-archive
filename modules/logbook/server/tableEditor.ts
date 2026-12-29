// The editors of the Logbook, Coffee and Meals tables (sdk/server.ts's `edits`; the core's server/edits/), one each: the owner
// writing his logbook by hand on the Events page, in the table's cells, a row's drawer (opened from the table or the
// Calendar) and Add, each field as the table declares it (tab.ts's ENTRY_FIELDS, and its kind, KIND_FIELD, in the
// drawer: a change of it moves the entry to that kind's table). Every write goes through the logbook's writes
// (writes.ts), the very ones its tools at the agents' door use, so an entry added or changed here is checked by the
// same rules and keeps the calendar in step the same way; what they refuse is said back as it is.
//
//   an edit    the logbook's own edit of the entry, kept in its record of edits (entry_edit), whose number is the
//              receipt; its undo is the logbook's undo of that edit, refused while a later edit changed the same since
//   Add entry  a new entry of the table's kind, logged by whoever the edit route says (the owner, on the page)
//   Delete     the entry erased for good (Logbook.erase, as logbook_remove, the agents', does), after the drawer has
//              asked once (the tab's `own.erases`): its words and edits gone, a trace kept that it was; so the
//              record's Undo of it has nothing to put back (`final`), and the Undo of an add erases it the same.
//              A delete from before erasing kept the entry aside (`deleted_at`), and its Undo still puts it back,
//              until `npm run archive -- logbook-kept-aside --apply` erases it (keptAside.ts)
//
// A medical report is none of this page's, whatever row or receipt names it: its kind is refused to an edit, and an entry
// that became one since the page wrote it is neither shown, changed, undone nor erased from here.
//
// Every entry is the owner's own record, so any can be deleted (`kept` is never said). The core keeps each of these
// in its record of edits, never a note's words (server/edits/log.ts); an entry erased, however it is, keeps there only
// a mark that each was, its values blanked, as the calendar's forget takes it out of the record too (writes.ts).

import { Effect } from "effect";
import { InvalidInputError, NotFoundError, UnavailableError, type Added, type Applied, type EditFailure, type EditMeta, type EditRow, type EditValue, type FieldState, type ModuleLive, type ModuleStore, type Tab, type TableEditor } from "life-archive/sdk/server.ts";
import { ENTRY_KIND, EntryRefused, EntryUnchanged, isCalendarKind, LOGBOOK, Logbook, onCalendar, OWNER, type CalendarEntryKind, type Entry } from "./logbook.ts";
import { END_NEEDS_SAID_START, LogbookWrites, type EntryAsk, type EntryEdit } from "./writes.ts";

/** Why the record's Undo cannot put back an entry erased: said instead of its Undo. */
const FINAL = "erased for good";

/** The receipt of an entry erased (a delete, or an add undone): the record's Undo of it has nothing to put back. */
const ERASED = (entry: number) => ({ entry, present: false, erased: true });

/** An entry's number from its calendar row's key (`entry/<id>`), or null for a key that is not an entry's. */
const entryOf = (row: Pick<EditRow, "nativeId">): number | null => {
  const match = /^entry\/(\d+)$/.exec(row.nativeId);
  return match ? Number(match[1]) : null;
};

/** An entry's fields as the table shows them to edit: its kind; when a date or a date and time; its end and last day; a note's words never. */
export function entryState(entry: Entry): Record<string, FieldState> {
  const timed = entry.time !== null;
  return {
    kind: { value: entry.kind },
    what: { value: entry.what },
    when: { value: timed ? `${entry.day}T${entry.time}` : entry.day },
    ends: {
      value: entry.endTime === null ? null : `${entry.endDay}T${entry.endTime}`,
      ...(!timed ? { locked: "an end needs the time it began: give When a time first, or give its last day (Until)" } : entry.timeBasis === "message_received" ? { locked: `${END_NEEDS_SAID_START}: give When its time first` } : {}),
    },
    until: { value: entry.endTime === null ? entry.endDay : null, ...(timed ? { locked: "only something over whole days has a last day: clear When's time first, or give when it ended (Ended)" } : {}) },
    note: { value: null, has: entry.note !== "" },
  };
}

/** A date or a date and time as the page writes it ("2026-11-10", "2026-11-10T09:30"), as the tools take a day and time. */
const dayAndTime = (value: string): { day: string; time: string | undefined } => {
  const [day, time] = value.split("T");
  return { day: day!, time };
};

/** A last day as the page writes it: a date alone. Throws EntryRefused for one with a time. */
const lastDay = (value: string): string => {
  const { day, time } = dayAndTime(value);
  if (time !== undefined) throw new EntryRefused("Until is a last day, with no time: for when it ended, use Ended");
  return day;
};

/** Field `field` set to `value` (already read to its kind) as the tools take an edit: an empty value clears. */
export function editOf(field: string, value: EditValue): EntryEdit {
  const text = typeof value === "string" ? value : null;
  switch (field) {
    case "kind":
      if (!isCalendarKind(text)) throw new EntryRefused(`a logbook entry's kind is a plain entry, a coffee or a meal, not ${JSON.stringify(value)}`);
      return { kind: text };
    case "what":
      return { what: text ?? "" };
    case "when": {
      const { day, time } = dayAndTime(text ?? "");
      return { day, time: time ?? "" };
    }
    case "ends":
      return { end: text === null ? "" : text.replace("T", " ") };
    case "until":
      return { until: text === null ? "" : lastDay(text) };
    case "note":
      return { note: text ?? "" };
    default:
      throw new EntryRefused(`a logbook entry has no ${JSON.stringify(field)} to edit`);
  }
}

/** Add entry's values (each already read to its kind) as the tools take a new entry. */
export function askOf(values: Readonly<Record<string, EditValue>>): EntryAsk {
  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : undefined);
  const { day, time } = dayAndTime(text("when") ?? "");
  const end = text("ends");
  const until = text("until");
  const note = text("note");
  return {
    what: text("what") ?? "",
    day,
    ...(time === undefined ? {} : { time }),
    ...(end === undefined ? {} : { end: end.replace("T", " ") }),
    ...(until === undefined ? {} : { until: lastDay(until) }),
    ...(note === undefined ? {} : { note }),
  };
}

/** `work`, which throws EntryRefused for what the logbook will not do, with that as the failure `refused` makes of it. */
const attempt = <T, E>(work: () => T, refused: (error: EntryRefused) => E): Effect.Effect<T, E> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(work());
    } catch (error) {
      if (error instanceof EntryRefused) return Effect.fail(refused(error));
      throw error;
    }
  });

/** What the logbook refused, said back as it is: a value its rules do not take. */
const invalid = (error: EntryRefused) => new InvalidInputError(error.message);

/** `work`, answering "unchanged" for an edit that would change nothing (a note given the words it had). */
const orUnchanged = <T>(work: () => T): T | "unchanged" => {
  try {
    return work();
  } catch (error) {
    if (error instanceof EntryUnchanged) return "unchanged";
    throw error;
  }
};

/**
 * The editor of `tab`, the table of the entries of kind `entry` (tab.ts's ENTRY_TABS), over the logbook's database and
 * the calendar the core lends it.
 */
export function logbookTableEditor({ db, calendar }: ModuleStore & ModuleLive, { tab, entry: kind }: { tab: Tab; entry: CalendarEntryKind }): TableEditor {
  const logbook = new Logbook(db);
  const writes = new LogbookWrites(logbook, calendar);
  // Who writes when the edit route names nobody: the archive's owner, by hand.
  const by = (meta: EditMeta) => ({ by: meta.who ?? OWNER, why: meta.why, now: Date.now() });

  /** The entry `row` names, kept now, of whatever kind the page shows; null for one there is not. */
  const entryNamed = (row: EditRow): Entry | null => {
    const id = entryOf(row);
    const entry = id === null ? null : logbook.get(id);
    return entry !== null && onCalendar(entry) ? entry : null;
  };
  /** The entry `row` names if it is of this table's kind; null for one there is not, or one in the other table. */
  const entryHere = (row: EditRow): Entry | null => {
    const entry = entryNamed(row);
    return entry !== null && entry.kind === kind ? entry : null;
  };
  /** The entry `row` names, found by `find`; NotFoundError for one it does not find. */
  const entryAt = (row: EditRow, find: (row: EditRow) => Entry | null): Effect.Effect<Entry, NotFoundError> => {
    const entry = find(row);
    return entry === null ? Effect.fail(new NotFoundError(`there is no logbook entry ${entryOf(row) ?? row.nativeId} in the ${tab.spec.label} table`)) : Effect.succeed(entry);
  };
  /** Field `field` of an entry as the record keeps it: never a note's words. */
  const valueOf = (entry: Entry, field: string): EditValue => entryState(entry)[field]?.value ?? null;
  const applied = (before: Entry, after: Entry, field: string, edit: number): Applied => ({ before: valueOf(before, field), after: valueOf(after, field), receipt: { edit } });

  return {
    table: tab.spec.kind,
    // An entry whose kind moved it to the other table is no longer this one's, so the drawer says it has gone (with its Undo).
    state: (row) => {
      const entry = entryHere(row);
      return entry === null ? null : entryState(entry);
    },
    apply: (row, field, value, meta): Effect.Effect<Applied, EditFailure> =>
      Effect.gen(function* () {
        const before = yield* entryAt(row, entryHere);
        const done = yield* attempt(() => orUnchanged(() => writes.edit(before.id, editOf(field, value), by(meta))), invalid);
        // Nothing changed (the note given the words it had), so the record keeps nothing.
        if (done === "unchanged") return { before: valueOf(before, field), after: valueOf(before, field), receipt: {}, changed: false };
        if (done === null) return yield* new NotFoundError(`there is no logbook entry ${before.id}`);
        return applied(before, done.entry, field, done.edit);
      }),
    undo: (row, field, receipt, meta): Effect.Effect<Applied, EditFailure> =>
      Effect.gen(function* () {
        // Of whatever kind it is now: the undo of a change of kind finds it in the other table.
        const before = yield* entryAt(row, entryNamed);
        if (typeof receipt.edit !== "number") return yield* new UnavailableError("this edit of the logbook kept no edit of its own to undo");
        const edit = receipt.edit;
        // Refused while a later edit changed the same since: that one is to be undone first.
        const done = yield* attempt(() => writes.undo(edit, by(meta)), (error) => new UnavailableError(error.message));
        if (done === null) return yield* new UnavailableError(`the logbook no longer has its edit ${edit}`);
        return applied(before, done.entry, field, done.edit);
      }),
    note: (row) => {
      const entry = entryHere(row);
      return entry === null || entry.note === "" ? null : entry.note;
    },
    add: (values, meta): Effect.Effect<Added, EditFailure> =>
      attempt(() => writes.add({ ...askOf(values), kind }, by(meta)), invalid).pipe(
        Effect.map((entry) => ({ row: { origin: LOGBOOK, nativeId: `entry/${entry.id}`, kind: ENTRY_KIND }, receipt: { entry: entry.id, present: true } })),
      ),
    remove: (row) =>
      Effect.gen(function* () {
        const entry = yield* entryAt(row, entryHere);
        writes.erase(entry.id, Date.now());
        return { receipt: ERASED(entry.id) };
      }),
    kept: () => null,
    final: (receipt) => (receipt.erased === true ? FINAL : null),
    // An add put back erases the entry; a delete from before erasing put back restores it (and its Undo erases it).
    undoRow: (row, receipt) =>
      Effect.gen(function* () {
        const id = typeof receipt.entry === "number" ? receipt.entry : entryOf(row);
        if (id === null) return yield* new UnavailableError("this add or delete of the logbook names no entry");
        if (receipt.erased === true) return yield* new UnavailableError(`logbook entry ${id} was ${FINAL}: nothing is left to put back`);
        if (receipt.present === true) {
          const entry = logbook.get(id);
          if (entry !== null && !onCalendar(entry)) return yield* new UnavailableError(`logbook entry ${id} is a medical report now, which this page neither shows nor erases: ask an agent to`);
          if (writes.erase(id, Date.now()) === null) return yield* new UnavailableError(`logbook entry ${id} is no longer kept, so it cannot be taken away`);
          return { receipt: ERASED(id) };
        }
        if (writes.restore(id) === null) return yield* new UnavailableError(`logbook entry ${id} is no longer kept aside, so it cannot be put back`);
        return { receipt: { entry: id, present: true } };
      }),
  };
}
