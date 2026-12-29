// The logbook's service for the other modules (../services.ts's LogbookEntries), over its store and the calendar the core
// lends it: a day's entries (the archive's day, as its tools read one, each told of with its day, time and instant), a new one kept through the same writes as its tools
// (writes.ts), placed by the archive's one rule for anything logged (the SDK's placeEntry: a time he said, or one read
// from his recorded data with where, else none on its day), so an entry another module adds is one like any other, read and changed by agents and on the Events page;
// one corrected through the same writes, its words (label and note) while nobody but its asker has edited it since the
// asker last wrote them, its time (one read from his recorded data) while he has not edited it by hand since the asker
// last wrote that (an agent's edit, though made on his word, gives way to his recorded data: his word of 5 December
// 2026); and one its asker logged erased again, only while it is as its asker logged it (never edited by anyone else).
// What each of those would answer is asked too with nothing written (wouldCorrect, wouldErase), by the same checks, for
// a dry run that says what a run would do. A medical report is no entry to another module: none is answered. One another
// module knows the key of was an entry of the calendar's before, and is his now: "kept", never "gone", which is for one
// erased, since it may be put back as it was.

import type { DatabaseSync } from "node:sqlite";
import { calendarDateOf, calendarDayAt, Clock, Effect, InvalidInputError, Layer, placeEntry, wallClock, type ModuleLive } from "life-archive/sdk/server.ts";
import { LogbookEntries, type LoggedCorrection, type LoggedEntry } from "../services.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { EntryRefused, EntryUnchanged, entryKey, Logbook, LOGBOOK, onCalendar, WHEN, WORDS, type CalendarEntry, type Entry } from "./logbook.ts";
import { LogbookWrites, nextFields, type EntryEdit } from "./writes.ts";

/** The entry of the logbook's at `key` and the logbook, or null for a key that is not the logbook's or names none now. */
function entryAt(db: DatabaseSync, key: EntryKey): { logbook: Logbook; entry: Entry } | null {
  const id = key.module === LOGBOOK && key.origin === LOGBOOK ? /^entry\/(\d+)$/.exec(key.nativeId)?.[1] : undefined;
  const logbook = new Logbook(db);
  const entry = id === undefined ? null : logbook.get(Number(id));
  return entry === null ? null : { logbook, entry };
}

/** What erasing the entry at `key` for `by` comes to: "gone", "kept" (logged by another, edited since, or a medical report now), else the entry. */
function erasing(db: DatabaseSync, key: EntryKey, by: string): "gone" | "kept" | { logbook: Logbook; entry: Entry } {
  const at = entryAt(db, key);
  if (at === null) return "gone";
  return !onCalendar(at.entry) || at.entry.loggedBy !== by || at.logbook.editedByOther(at.entry.id, by) ? "kept" : at;
}

/**
 * What correcting the entry at `key` by `change` for `by` at `now` comes to: "gone"; "kept" for one whose words or time
 * an edit since keeps (LogbookEntries' correctUnchanged says whose), a medical report, or a change the logbook refuses;
 * "unchanged" for one so already; else the edit to write. Nothing is written.
 */
function correcting(db: DatabaseSync, key: EntryKey, change: LoggedCorrection, by: string, now: number): "gone" | "kept" | "unchanged" | { logbook: Logbook; id: number; edit: EntryEdit } {
  const at = entryAt(db, key);
  if (at === null) return "gone";
  const { logbook, entry } = at;
  if (!onCalendar(entry)) return "kept";
  const words = change.what !== undefined || change.note !== undefined;
  if (words && !logbook.untouchedSince(entry.id, by, WORDS, "others")) return "kept";
  if (change.at !== undefined && !logbook.untouchedSince(entry.id, by, WHEN, "owner")) return "kept";
  const edit: EntryEdit = {
    ...(change.what === undefined ? {} : { what: change.what }),
    ...(change.note === undefined ? {} : { note: change.note }),
    // Its archive day placed as the logbook keeps it: the small hours on the next date.
    ...(change.at === undefined ? {} : { day: calendarDateOf(change.at.day, change.at.time), time: change.at.time, timeSource: change.at.timeSource }),
  };
  try {
    logbook.checkEdit(entry, nextFields(entry, edit), now);
  } catch (error) {
    if (error instanceof EntryUnchanged) return "unchanged";
    if (error instanceof EntryRefused || error instanceof InvalidInputError) return "kept";
    throw error;
  }
  return { logbook, id: entry.id, edit };
}

/** An entry as another module is told of it: its day the archive's, its time, and the instant they make. */
const told = (entry: CalendarEntry): LoggedEntry => ({
  key: { module: LOGBOOK, ...entryKey(entry.id) },
  kind: entry.kind,
  what: entry.what,
  day: calendarDayAt(entry.day, entry.time),
  time: entry.time,
  at: entry.time === null ? null : wallClock(entry.day, entry.time),
  timeBasis: entry.timeBasis,
  toldAt: entry.loggedAt,
  note: entry.note,
});

/** The service over the logbook's database `db`, the calendar `calendar` and the trail `trail`. */
export const logbookEntriesLayer = (db: DatabaseSync, calendar: ModuleLive["calendar"], trail: ModuleLive["contentLog"]): Layer.Layer<LogbookEntries> =>
  Layer.succeed(LogbookEntries, {
    onDays: (days, reader) =>
      Effect.sync(() => {
        const logbook = new Logbook(db);
        const wanted = new Set(days);
        const seen = new Set<number>();
        const entries: CalendarEntry[] = [];
        for (const day of [...wanted].sort()) {
          for (const entry of logbook.onDay(day)) {
            if (wanted.has(calendarDayAt(entry.day, entry.time)) && !seen.has(entry.id)) {
              seen.add(entry.id);
              entries.push(entry);
            }
          }
        }
        // His notes are his words: each read that answers one is kept in the trail, by the entries whose notes it answered.
        const noted = entries.filter((entry) => entry.note !== "").map((entry) => entry.id);
        if (noted.length > 0) trail.record({ surface: "job", reader, what: "logbook-note", scope: { entries: noted.join(",") } });
        return entries.map(told);
      }),
    add: (entry, by) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        return yield* Effect.try({
          try: () => {
            const placed = placeEntry({
              day: entry.day, time: entry.time, untimed: entry.time === null && entry.told?.isTime !== true,
              ...(entry.told === undefined ? {} : { told: entry.told.at }), ...(entry.timeSource === undefined ? {} : { timeSource: entry.timeSource }),
            }, now);
            const kept = new LogbookWrites(new Logbook(db), calendar).add(
              { kind: entry.kind, what: entry.what, day: placed.day, ...(placed.time === null ? {} : { time: placed.time }), note: entry.note, timeBasis: placed.basis, timeSource: placed.timeSource, toldAt: placed.toldAt },
              { by: by.by, why: by.why, now },
            );
            // Its kind is one the calendar shows (NewLoggedEntry), so it is kept as one.
            return told(kept as CalendarEntry);
          },
          catch: (error) => {
            if (error instanceof EntryRefused || error instanceof InvalidInputError) return new Error(`the logbook kept no entry: ${error.message}`);
            throw error;
          },
        });
      }),
    eraseUnchanged: (key, by) =>
      Effect.gen(function* () {
        const at = erasing(db, key, by);
        if (typeof at === "string") return at;
        const now = yield* Clock.currentTimeMillis;
        new LogbookWrites(at.logbook, calendar).erase(at.entry.id, now);
        return "erased" as const;
      }),
    wouldErase: (key, by) => Effect.sync(() => {
      const at = erasing(db, key, by);
      return typeof at === "string" ? at : ("erased" as const);
    }),
    correctUnchanged: (key, change, by) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const at = correcting(db, key, change, by.by, now);
        if (at === "unchanged") return "corrected" as const;
        if (typeof at === "string") return at;
        new LogbookWrites(at.logbook, calendar).edit(at.id, at.edit, { by: by.by, why: by.why, now });
        return "corrected" as const;
      }),
    wouldCorrect: (key, change, by) =>
      Effect.gen(function* () {
        const at = correcting(db, key, change, by, yield* Clock.currentTimeMillis);
        return at === "unchanged" || typeof at !== "string" ? ("corrected" as const) : at;
      }),
  });
