// The logbook's one-time repair (module.ts's `events`, as the module is composed with what the archive lends it), each
// step run once, behind its own mark in the logbook's `meta`, and never stopping the module: a step that cannot finish
// is said on standard error and tried again at the next start (a server's, or a command's that opens the archive).
//
//   erased_record_blanked  the calendar's forget of every erased entry's key (erased_entry), which takes what the
//                          core's record of edits still holds of each out of it: an entry added or edited on the
//                          Events page and erased before the forget did so kept its labels there (logbook_remove
//                          never reached the record); for one blanked already it is one look
//   vacuumed               one VACUUM of logbook.sqlite: logbook_remove before 18 November 2026 deleted with
//                          secure_delete off, so what such an entry said stays in the file's free pages, which only a
//                          VACUUM rewrites. It needs no transaction of this connection open (a command's or a
//                          route's), the write lock (another process writing waits for the next start: no wait now,
//                          which would hold the start up), and the WAL checkpointed whole after it (a reader still on
//                          an older snapshot keeps the old pages in the file until then: done at the next start)
//   meals_moved            each plain entry whose label names a meal ("Dinner", "Lunch: noodle soup"; breakfast,
//                          brunch, lunch, dinner, supper or a snack) made a meal, as meals have their own kind since 1
//                          December 2026 (logbook.ts's ENTRY_KINDS): each move is the logbook's own edit, kept in the
//                          entry's record of edits so logbook_undo puts it back, by the logbook for that reason; then
//                          every meal's calendar row is pushed, so a try that moved them and could not push is made
//                          good at the next

import type { DatabaseSync } from "node:sqlite";
import { dayKey, getMeta, setMeta, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { entryKey, Logbook } from "./logbook.ts";

/** The marks of the steps, each the day it was done. */
export const RECORD_BLANKED = "erased_record_blanked";
export const VACUUMED = "vacuumed";
export const MEALS_MOVED = "meals_moved";

/** A label that names a meal, in any of its words. */
const NAMES_A_MEAL = /\b(?:breakfast|brunch|lunch(?:eon)?|dinner|supper|snacks?)\b/i;

/** Who moved the meals, and why, as their records of edits keep it. */
export const MEALS_MOVED_BY = { editedBy: "logbook", why: "Meals have their own kind since 1 December 2026: an entry whose label names a meal is one (the logbook's one-time repair)." };

/** Runs each step of the repair not yet done; what could not be done said through `say`, to be tried again. */
export function repairOnce({ db, calendar }: { db: DatabaseSync; calendar: Pick<ModuleCalendar, "forget" | "push"> }, now = Date.now(), say: (line: string) => void = console.error): void {
  if (getMeta(db, RECORD_BLANKED) === null) {
    try {
      const erased = db.prepare("SELECT id FROM erased_entry ORDER BY id").all() as Array<{ id: number }>;
      if (erased.length > 0) calendar.forget(erased.map((entry) => entryKey(entry.id)));
      setMeta(db, RECORD_BLANKED, dayKey(now));
    } catch (error) {
      say(`The logbook could not blank what the record of edits keeps of its erased entries, and tries again at the next start: ${(error as Error).message}`);
    }
  }
  if (getMeta(db, VACUUMED) === null) {
    const unfinished = vacuum(db);
    if (unfinished === null) setMeta(db, VACUUMED, dayKey(now));
    else say(`The logbook could not rewrite logbook.sqlite (VACUUM) to clear what entries removed before 18 November 2026 left in it, and tries again at the next start: ${unfinished}`);
  }
  if (getMeta(db, MEALS_MOVED) === null) {
    try {
      const logbook = new Logbook(db);
      for (const entry of logbook.all()) {
        if (entry.kind === "entry" && NAMES_A_MEAL.test(entry.what)) logbook.edit(entry.id, { ...entry, kind: "meal" }, { ...MEALS_MOVED_BY, now });
      }
      const meals = logbook.calendarRows().filter((row) => row.subkind === "meal");
      if (meals.length > 0) calendar.push(meals);
      setMeta(db, MEALS_MOVED, dayKey(now));
    } catch (error) {
      say(`The logbook could not move the meals logged as plain entries to their own kind, and tries again at the next start: ${(error as Error).message}`);
    }
  }
}

/** VACUUM, and the WAL checkpointed whole after it; null once done, else why not. */
function vacuum(db: DatabaseSync): string | null {
  if (db.isTransaction) return "a transaction of it is open";
  const { timeout } = db.prepare("PRAGMA busy_timeout").get() as { timeout: number };
  db.exec("PRAGMA busy_timeout = 0");
  try {
    db.exec("VACUUM");
    const { busy, log, checkpointed } = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy: number; log: number; checkpointed: number };
    return busy === 0 && log === checkpointed ? null : "another connection was still reading it, so its WAL could not be checkpointed whole";
  } catch (error) {
    return (error as Error).message;
  } finally {
    db.exec(`PRAGMA busy_timeout = ${timeout}`);
  }
}
