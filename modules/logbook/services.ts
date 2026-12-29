// The service the logbook offers the other modules (docs/modules.md, "The seams"), a tag made by its key with the SDK's
// serviceKey, so another module's tag of the same key is the same service:
//
//   LogbookEntries   the entries of some days, a new one kept as any other, one corrected (its label and note while
//                    nobody but its asker has touched it since the asker last wrote them; its day and time, read from
//                    his recorded data, while he has not edited it by hand since), and one its asker logged erased
//                    again while nobody has changed it, each also asked with nothing written (for a dry run): what the
//                    day reconcile reads to find what he logged (his meals among it, and the entries waiting for a
//                    time), writes a meal his journal told of or his photos alone show when no entry has it yet,
//                    retimes an entry to its first photo, and erases a meal it made from photos alone once every photo
//                    of it is gone (modules/reconcile/). Each entry is answered with its note, his words, so each read
//                    that answers a note is kept in the trail of content reads by the reader named (logbook-note), as
//                    Show the note keeps its reads.
//
// A medical report (the logbook's kind medical_reporting) is not among them: it is never answered, and its kind is none a
// new entry of another module's may have. An entry made one since another module filed it is "kept" to that module, never
// "gone": its words are there still, and it may be put back on the calendar.
//
// Every day it takes and answers is the archive's (06:00 to 06:00, the Events calendar's), as the logbook's tools take
// one: an entry at 00:20 after the evening of 9 December is the day 2026-12-09's, at 00:20, its instant (`at`) on the
// 10th. So an asker never works a date out of a day and a time itself.
//
// The asker keeps its own copy of the shape (modules/reconcile/services.ts), held to this one by the shipped set's tests
// (shipped/modules/reconcile/services.test.ts).

import { serviceKey, type Effect, type TimeBasis } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { CalendarEntryKind } from "./server/logbook.ts";

/** A logbook entry as another module is told of it: its key in the calendar, its kind, its label, its day and time, and his note. */
export interface LoggedEntry {
  readonly key: EntryKey;
  /** What kind of entry it is: a plain one, a coffee or a meal (the logbook's CALENDAR_KINDS). */
  readonly kind: CalendarEntryKind;
  readonly what: string;
  /** The archive's day it is on (06:00 to 06:00): one in the small hours is the evening before's. */
  readonly day: string;
  /** Its time (HH:MM), or null for one on its day with no time; before 06:00, the small hours ending `day`. */
  readonly time: string | null;
  /** The instant it begins (ms), its day and time read as one; null for one with no time. */
  readonly at: number | null;
  /** How its time is known (said, when he told it, or read from his recorded data); null with no time. */
  readonly timeBasis: TimeBasis | null;
  /** When he told it (ms): the moment it was logged, or when he said it, as its logger gave. */
  readonly toldAt: number;
  readonly note: string;
}

/**
 * A new entry as another module asks for it: its kind, its archive day and its time (HH:MM) as he said it (before 06:00,
 * the small hours ending the day), or none; or a time read from his own recorded data (a photo's), with where it was
 * read (`timeSource`: which data and which record).
 */
export interface NewLoggedEntry {
  readonly kind: CalendarEntryKind;
  readonly what: string;
  readonly day: string;
  readonly time: string | null;
  readonly timeSource?: string;
  /** When he told it, an instant with its offset, kept as such, and whether that is its time too (he said none); left out, he tells it now, and a null `time` is none. */
  readonly told?: { readonly at: string; readonly isTime: boolean };
  readonly note: string;
}

/** A correction another module asks for: only what changes; a time comes with its archive day (as a new entry's) and where it was read. */
export interface LoggedCorrection {
  readonly what?: string;
  readonly note?: string;
  readonly at?: { readonly day: string; readonly time: string; readonly timeSource: string };
}

/** The logbook's entries for another module: read by day, and added as the logbook's tools add them. */
export class LogbookEntries extends serviceKey<LogbookEntries, {
  /** The entries begun on each of `days` (the archive's), oldest first, with their notes for `reader` (a read that answers one kept in the trail as its). */
  readonly onDays: (days: readonly string[], reader: string) => Effect.Effect<readonly LoggedEntry[]>;
  /** Keeps a new entry and puts it on the calendar, logged by `by` for `why`; fails saying why the logbook refused it. */
  readonly add: (entry: NewLoggedEntry, by: { readonly by: string; readonly why: string }) => Effect.Effect<LoggedEntry, Error>;
  /**
   * Erases the entry at `key` for good, as the Events page's Delete does, when it is still as `by` logged it: logged by
   * `by` and never edited since by anyone else. Answers "erased"; "kept" for one logged by another or changed since (his
   * now), or that he keeps off the calendar now (a medical report); "gone" for one there is no longer.
   */
  readonly eraseUnchanged: (key: EntryKey, by: string) => Effect.Effect<"erased" | "kept" | "gone">;
  /** What eraseUnchanged would answer for the same entry and asker now, with nothing erased: the same checks, for a dry run. */
  readonly wouldErase: (key: EntryKey, by: string) => Effect.Effect<"erased" | "kept" | "gone">;
  /**
   * Corrects the entry at `key` as an edit on the Events page does (kept in its record of edits, by `by` for `why`, and
   * undone there): its label, its note, its day and time (a time read from his recorded data, `timeSource` naming
   * where), whichever are given. Its label and note only while nobody but `by` has edited it since `by` last wrote
   * either (for one `by` never did, while nobody has edited it at all), so an edit of his or of another agent's is never
   * written over; what an entry an agent logged first said may be, as by his journal's newer words. Its day and time only while he has not edited it by hand since `by` last wrote them (the Events page,
   * or the archive's command with no agent named): an agent's edit, though made on his word, gives way to a time read
   * from his recorded data (his word of 5 December 2026, a meal timed by an agent moving to its first photo: "yes"). An
   * entry he logged himself by hand is his own write, as an edit of his is: neither its words nor its time are corrected.
   * Answers "corrected" (one already so, too); "kept" for one an edit since keeps (his now), one he keeps off the calendar
   * now, or a change the logbook refuses; "gone" for one there is no longer.
   */
  readonly correctUnchanged: (key: EntryKey, change: LoggedCorrection, by: { readonly by: string; readonly why: string }) => Effect.Effect<"corrected" | "kept" | "gone">;
  /**
   * What correctUnchanged would answer for the same change by `by` now, with nothing written: the same checks and the
   * same rules, so a dry run says what a run would do.
   */
  readonly wouldCorrect: (key: EntryKey, change: LoggedCorrection, by: string) => Effect.Effect<"corrected" | "kept" | "gone">;
}>()("life-archive/LogbookEntries") {}
