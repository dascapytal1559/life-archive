// Where the Events calendar's days part, as the server and every command keep it: the closes the modules' nights
// settle (src/dayCloses.ts's closesOf, from each module's `nightsSlept`, sdk/server.ts), kept in the calendar's
// day_close (db.ts) so every process reads the same ones, and set as the ones this process reads (src/dayCloses.ts).
// They are worked out again as the archive opens and after each import (archive/index.ts); a process that imports
// nothing still reads the ones another wrote, as it next asks after a commit there (watchedCloses).
//
// A close that moves leaves what began between its old and new instant filed on the wrong day in the modules that file
// by the days themselves (the journal's raw folders, rituals' ticks), so the move is kept in day_refile, in the same
// transaction, until the server has had them re-file it (refile.ts). A day that closes again before then, or while its
// re-file runs, is kept from each close it had, as any of them may be what a module last filed by. An archive's first
// closes (SETTLED_MARK) queue nothing: what was filed before the days followed sleep stays where it is until a re-file
// is asked for by hand (`npm run archive -- refile`). The closes are also written to day-closes.json in the archive's
// folder (CLOSES_FILE), for what reckons the days outside the archive's own processes: rituals' store, which ritualctl
// runs, and the modules' jobs (followClosesFile).

import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { closesOf, setDayCloses, tentativeClose, watchDayCloses, type DayClose, type DayRefile, type NightSlept } from "../../src/dayCloses.ts";
import { transaction } from "../archive/db.ts";
import type { CalendarDb } from "./db.ts";

/** A module on, as the closes are worked out from it: its id and its nights, when it hands any. */
export interface NightsOf {
  readonly id: string;
  readonly nightsSlept?: () => readonly NightSlept[];
}

/** The closes the calendar keeps, oldest day first. */
export function keptCloses(db: CalendarDb): DayClose[] {
  const rows = db.prepare("SELECT day, at, module, origin, native_id FROM day_close ORDER BY day").all() as Array<{ day: string; at: number; module: string; origin: string; native_id: string }>;
  return rows.map((row) => ({ day: row.day, at: row.at, night: { module: row.module, origin: row.origin, nativeId: row.native_id } }));
}

const sameClose = (a: DayClose, b: DayClose | undefined): boolean =>
  b !== undefined && a.at === b.at && a.night?.module === b.night?.module && a.night?.origin === b.night?.origin && a.night?.nativeId === b.night?.nativeId;

/** What working the closes out again changed: the days whose close or its night changed, and of them those whose instant moved. */
export interface ClosesSettled {
  readonly changed: readonly string[];
  readonly moved: readonly string[];
}

/** The calendar's meta key that says its closes were worked out before, its value when first (ms). */
export const SETTLED_MARK = "day_closes_settled";

/**
 * Works the closes out again from `modules`' nights and keeps them in place of the calendar's, then sets them as this
 * process's, answering which days changed (a close settled, moved, settled by another night or tentative again) and
 * which of them now part at another instant: none when they are as they were. Each that moved is queued for its
 * re-file, seen at `now`, unless these are the archive's first closes (SETTLED_MARK is not in the calendar's meta yet). A
 * module whose nights cannot be read leaves every close as kept (said through `warn`), so one broken read never
 * makes the days tentative again, and so does a module whose night settled a kept close that is neither among
 * `modules` nor switched off (in `off`): one broken as it started, or not in this checkout, keeps the closes it
 * settled, as only a sleep moves a close. With no module that hands nights and none held so, every day is tentative.
 */
export function settleDayCloses(db: CalendarDb, modules: readonly NightsOf[], warn: (line: string) => void = console.error, now: number = Date.now(), off: ReadonlySet<string> = new Set()): ClosesSettled {
  const kept = keptCloses(db);
  // An archive's first closes queue nothing (above): the calendar keeps that it settled them once, whether any close was
  // settled or none, from its first settle on, so closes lost later are never taken for an archive's first.
  const settledBefore = kept.length > 0 || db.prepare("SELECT 1 FROM meta WHERE key = ?").get(SETTLED_MARK) !== undefined;
  const present = new Set(modules.map((module) => module.id));
  const held = kept.filter((close) => close.night !== null && !present.has(close.night.module) && !off.has(close.night.module));
  const nights: Array<NightSlept & { readonly module: string }> = [];
  for (const module of modules) {
    if (!module.nightsSlept) continue;
    try {
      nights.push(...module.nightsSlept().map((night) => ({ ...night, module: module.id })));
    } catch (error) {
      warn(`The ${module.id} module's nights could not be read, so the days close as they did: ${(error as Error).message}`);
      setDayCloses(kept);
      return { changed: [], moved: [] };
    }
  }
  // Only once every module's nights have been read: marked by a failed first settle, the next would take the archive's
  // first closes for moves and re-file every late morning.
  db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)").run(SETTLED_MARK, String(now));
  const settled = closesOf(nights);
  const settledDays = new Set(settled.map((close) => close.day));
  const closes = [...settled, ...held.filter((close) => !settledDays.has(close.day))].toSorted((a, b) => a.day.localeCompare(b.day));
  const before = new Map(kept.map((close) => [close.day, close]));
  const after = new Map(closes.map((close) => [close.day, close]));
  const days = [...new Set([...before.keys(), ...after.keys()])].toSorted();
  const changed = days.filter((day) => !(after.has(day) && sameClose(after.get(day)!, before.get(day))));
  const instant = (close: DayClose | undefined, day: string) => (close ?? tentativeClose(day)).at;
  const moved = changed.filter((day) => instant(after.get(day), day) !== instant(before.get(day), day));
  if (changed.length > 0) {
    transaction(db, () => {
      db.exec("DELETE FROM day_close");
      const insert = db.prepare("INSERT INTO day_close (day, at, module, origin, native_id) VALUES (?, ?, ?, ?, ?)");
      for (const close of closes) insert.run(close.day, close.at, close.night!.module, close.night!.origin, close.night!.nativeId);
      if (settledBefore) for (const day of moved) queueRefile(db, day, instant(before.get(day), day), instant(after.get(day), day), now);
    });
  }
  setDayCloses(closes);
  return { changed, moved };
}

/**
 * Reads the calendar's closes again when another connection has committed to it since the last read (SQLite's
 * data_version), for src/dayCloses.ts's watchDayCloses: null while none has. Asked before every calendar read of a
 * day, so it asks SQLite at most once each `everyMs`: a command's import lands within that of the server's next read.
 * A data_version read is some microseconds (3.3 on the captain's machine, 24 December 2026), but a day's answers ask
 * thousands of times.
 */
export function watchedCloses(db: CalendarDb, now: () => number = Date.now, everyMs = 1000): () => readonly DayClose[] | null {
  const version = db.prepare("PRAGMA data_version");
  let seen = (version.get() as { data_version: number }).data_version;
  let askedAt = now();
  return () => {
    const at = now();
    if (at - askedAt < everyMs) return null;
    askedAt = at;
    const current = (version.get() as { data_version: number }).data_version;
    if (current === seen) return null;
    seen = current;
    return keptCloses(db);
  };
}

/**
 * Queues `day`'s re-file: its close moved from `from` to `to` (ms), seen at `at`, in the caller's transaction. A day
 * still queued is asked from each close it had since every module last filed it, `from` too: one module may have
 * re-filed it to `from` already while another has not, and what came in since was filed by it.
 */
export function queueRefile(db: CalendarDb, day: string, from: number, to: number, at: number): void {
  db.prepare("INSERT OR REPLACE INTO day_refile (day, from_at, to_at, moved_at) VALUES (?, ?, ?, ?)").run(day, from, to, at);
  db.prepare("UPDATE day_refile SET to_at = ?, moved_at = ? WHERE day = ?").run(to, at, day);
  db.prepare("DELETE FROM day_refile WHERE day = ? AND from_at = to_at").run(day);
}

/** The re-files queued, oldest day first: one for each close a day had since it was last filed. */
export function queuedRefiles(db: CalendarDb): DayRefile[] {
  const rows = db.prepare("SELECT day, from_at, to_at FROM day_refile ORDER BY day, from_at").all() as Array<{ day: string; from_at: number; to_at: number }>;
  return rows.map((row) => ({ day: row.day, from: row.from_at, to: row.to_at }));
}

/** Takes `refile` off the queue once it is done, unless the day's close moved again meanwhile (its row says another). */
export function refileDone(db: CalendarDb, refile: DayRefile): void {
  db.prepare("DELETE FROM day_refile WHERE day = ? AND from_at = ? AND to_at = ?").run(refile.day, refile.from, refile.to);
}

/** The closes' file in the archive's folder, for what reckons the days outside the archive's own processes. */
export const CLOSES_FILE = "day-closes.json";

/** The closes as CLOSES_FILE keeps them: format 1, each settled close by its day, instant (ms) and the night that settled it. */
interface ClosesFile {
  readonly format: 1;
  readonly about: string;
  readonly closes: ReadonlyArray<{ readonly day: string; readonly at: number; readonly night: DayClose["night"] }>;
}

const ABOUT =
  "When each day of the archive closes where a night settled it, written by the archive as it works them out (server/calendar/dayCloses.ts): " +
  "a day not here closes at 06:00 the next morning. `at` is ms since the epoch; the next day opens at the same instant; `night` is the sleep's row in the calendar.";

/**
 * Writes `closes` to CLOSES_FILE in the archive's folder `folder` when it holds others, whole (a file beside it renamed
 * over it, so a reader never sees half of one). What fails is said through `warn`: the readers keep the closes they read last.
 */
export function writeClosesFile(folder: string, closes: readonly DayClose[], warn: (line: string) => void = console.error): void {
  const file = join(folder, CLOSES_FILE);
  const text = `${JSON.stringify({ format: 1, about: ABOUT, closes: closes.map((close) => ({ day: close.day, at: close.at, night: close.night })) } satisfies ClosesFile, null, 1)}\n`;
  try {
    let held: string | null = null;
    try {
      held = readFileSync(file, "utf8");
    } catch {
      // None yet.
    }
    if (held === text) return;
    writeFileSync(`${file}.writing`, text, { mode: 0o600 });
    renameSync(`${file}.writing`, file);
  } catch (error) {
    warn(`The days' closes could not be written to ${file}: ${(error as Error).message}`);
  }
}

/** The settled closes CLOSES_FILE in `folder` holds, or null when there is none or it does not read. */
export function readClosesFile(folder: string): DayClose[] | null {
  try {
    const kept = JSON.parse(readFileSync(join(folder, CLOSES_FILE), "utf8")) as Partial<ClosesFile>;
    if (kept.format !== 1 || !Array.isArray(kept.closes)) return null;
    return kept.closes
      .filter((close) => typeof close?.day === "string" && Number.isFinite(close?.at) && typeof close?.night?.module === "string")
      .map((close) => ({ day: close.day, at: close.at, night: { module: close.night!.module, origin: close.night!.origin, nativeId: close.night!.nativeId } }));
  } catch {
    return null;
  }
}

/**
 * Has this process read the days' closes from CLOSES_FILE in the archive's folder `folder` (src/dayCloses.ts's
 * watchDayCloses), again whenever the file changes, looked at most once each `everyMs`: for a module's job, a process
 * that opens no archive, so it files by the days the server settled. A day closes at its tentative 06:00 while there
 * is no file.
 */
export function followClosesFile(folder: string, now: () => number = Date.now, everyMs = 1000): void {
  let seen: number | null = null;
  let lookedAt = -Infinity;
  watchDayCloses(() => {
    const at = now();
    if (at - lookedAt < everyMs) return null;
    lookedAt = at;
    let changed: number | null;
    try {
      changed = statSync(join(folder, CLOSES_FILE)).mtimeMs;
    } catch {
      changed = null;
    }
    if (changed === seen) return null;
    seen = changed;
    return changed === null ? [] : (readClosesFile(folder) ?? null);
  });
}
