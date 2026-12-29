// The re-file of a day whose close moved (dayCloses.ts queues it in the calendar's day_refile): what began between its
// old close and its new one was filed by the old one, on the wrong day, by each module that files by the days itself
// (the journal's raw folders, rituals' ticks), and each re-files it through its own write path (sdk/server.ts's
// `refileDay`), the captain's "it's a tentative 6 a.m. until a sleep tells us otherwise" (24 December 2026).
//
// The server's work (refileWork) looks at the queue as it starts and each REFILE_LOOK_MS after, so a move a command's
// import made is re-filed within that of its commit, and has each module re-file each day queued, one day at a time,
// in the modules' order. A day leaves the queue once every module has re-filed it; one a module failed on stays,
// tried again RETRY_MS later by the modules that have not done it yet (a module's re-file asked twice does nothing more,
// but the day reconcile it starts would run again). A day that closes again meanwhile is asked of every module from each
// close it had (dayCloses.ts's queueRefile), since what one of them filed by the close before is on the wrong day too.
// `npm run archive -- refile <day>` asks each module what it would re-file (refileThrough with apply false), and with
// --apply queues the day for the server (queueAsked).

import { Effect } from "effect";
import { dayCloseOf, tentativeClose, type DayRefile } from "../../src/dayCloses.ts";
import { transaction } from "../archive/db.ts";
import type { ModuleAnswers } from "../modules/compose.ts";
import type { CalendarDb } from "./db.ts";
import { queuedRefiles, queueRefile, refileDone } from "./dayCloses.ts";

/** How often the server looks at the queue for a day another process moved. */
export const REFILE_LOOK_MS = 60_000;

/** How long after a module failed a day's re-file it is asked again. */
export const RETRY_MS = 15 * 60_000;

/** A module as the re-file asks it: its id and its re-file, when it has one. */
export interface Refiling {
  readonly id: string;
  readonly refileDay?: ModuleAnswers["refileDay"];
}

/** What one day's re-file through the modules came to: each line a module said, and each module that failed and why. */
export interface DayRefiled {
  readonly lines: ReadonlyArray<{ readonly module: string; readonly line: string }>;
  readonly failed: ReadonlyArray<{ readonly module: string; readonly why: string }>;
}

/**
 * `refile` through each of `modules` that re-files, in their order, but those in `done` (whose ids it adds to as each
 * succeeds): written when `apply`, else only said. A module that fails is said in `failed`, and the others go on.
 */
export const refileThrough = (modules: readonly Refiling[], refile: DayRefile, apply: boolean, done: Set<string> = new Set()): Effect.Effect<DayRefiled> =>
  Effect.gen(function* () {
    const lines: Array<{ module: string; line: string }> = [];
    const failed: Array<{ module: string; why: string }> = [];
    for (const module of modules) {
      if (!module.refileDay || done.has(module.id)) continue;
      const said = yield* Effect.suspend(() => module.refileDay!(refile, apply)).pipe(
        Effect.map((said) => ({ said })),
        Effect.catch((error: Error) => Effect.succeed({ why: error.message })),
        Effect.catchDefect((defect) => Effect.succeed({ why: defect instanceof Error ? defect.message : String(defect) })),
      );
      if ("why" in said) failed.push({ module: module.id, why: said.why });
      else {
        for (const line of said.said) lines.push({ module: module.id, line });
        done.add(module.id);
      }
    }
    return { lines, failed };
  });

/** The re-files `day` needs now, to where it closes now: from each close it is queued from, else from its tentative 06:00; none when it is filed by that. */
export function refilesOf(db: CalendarDb, day: string): DayRefile[] {
  const to = dayCloseOf(day).at;
  const queued = queuedRefiles(db).filter((refile) => refile.day === day).map((refile) => refile.from);
  return (queued.length > 0 ? queued : [tentativeClose(day).at]).filter((from) => from !== to).map((from) => ({ day, from, to }));
}

/** Queues `day`'s re-files by hand, as refilesOf says them, seen at `at`: the server re-files the day at its next look. */
export function queueAsked(db: CalendarDb, day: string, at: number): void {
  transaction(db, () => {
    for (const refile of refilesOf(db, day)) queueRefile(db, day, refile.from, refile.to, at);
  });
}

/**
 * The server's re-file (above) over the calendar `db` and the running `modules`, each line and failure said through
 * `log`. Never fails, and runs until the server stops.
 */
export const refileWork = (db: CalendarDb, modules: readonly Refiling[], log: (line: string) => void, everyMs = REFILE_LOOK_MS, retryMs = RETRY_MS): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (!modules.some((module) => module.refileDay)) return;
    // By each queued move (its day, from and to): the modules that re-filed it, and when the rest are asked again.
    const done = new Map<string, Set<string>>();
    const notBefore = new Map<string, number>();
    const keyOf = (refile: DayRefile) => `${refile.day}@${refile.from}>${refile.to}`;
    for (;;) {
      yield* Effect.gen(function* () {
        const queue = queuedRefiles(db);
        const now = Date.now();
        for (const refile of queue) {
          const key = keyOf(refile);
          if ((notBefore.get(key) ?? 0) > now) continue;
          const modulesDone = done.get(key) ?? new Set<string>();
          done.set(key, modulesDone);
          const refiled = yield* refileThrough(modules, refile, true, modulesDone);
          for (const { module, line } of refiled.lines) log(`${refile.day} (${module}): ${line}`);
          for (const { module, why } of refiled.failed) log(`${refile.day} (${module}) could not be re-filed, tried again in ${Math.round(retryMs / 60_000)} minutes: ${why}`);
          if (refiled.failed.length > 0) notBefore.set(key, Date.now() + retryMs);
          else {
            refileDone(db, refile);
            done.delete(key);
            notBefore.delete(key);
          }
        }
        // A move replaced by a newer one is no longer asked for.
        const queued = new Set(queue.map(keyOf));
        for (const key of [...done.keys()]) if (!queued.has(key)) done.delete(key);
      }).pipe(Effect.catchDefect((defect) => Effect.sync(() => log(`the queue of days to re-file could not be read: ${defect instanceof Error ? defect.message : String(defect)}`))));
      yield* Effect.sleep(everyMs);
    }
  });
