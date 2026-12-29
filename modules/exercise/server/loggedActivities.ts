// The workouts logged in Rituals that are activities of their own, on the calendar: this module answers for every
// workout row there (calendar.ts), so a workout the captain logged in Rituals is its row too, laid on its activity as the
// Fitness page lays it (activities.ts, by rituals.ts's matchLogs): a log that is another source's activity is that
// activity's row, not a second one; a log of none is a row of its own, at its time and to its end when he gave them (facts.timed), else on its day with no time,
// keyed on the log's address (rituals-<day>-<place>), its sport family as its subkind, and in its facts the sport in
// the word the page gives it and the minutes it states; when he told Rituals of it is its told-at, and how its time is
// known its time basis (with where it was read, for one read from his recorded data). Nothing of his words: the log's title and details stay in
// rituals.
//
// Which logs are activities of their own needs every activity worked out, their copies read from their files (a moving
// time), with the logs from the rituals module and the runs from the health module: work the server does, not the
// calendar's synchronous rebuild in a process of its own. So the module keeps the answer (db.ts's logged_activity) as
// of its last look: the watch (exerciseWatch, module.ts's `work`) works the activities out every LOOK_EVERY_MS and,
// when the logs of their own have changed, pushes the module's rows whole (calendar.replace) and keeps them; `rows`
// (calendar.ts) reads them back, so the rebuild and the drift check give what the watch pushed.

import type { DatabaseSync } from "node:sqlite";
import { countsText, dayKey, dayStart, Effect, type CalendarRow, type ModuleLive, type TimeBasis } from "life-archive/sdk/server.ts";
import type { SportFamily } from "../events.ts";
import { loggedSpan, type Built } from "./activities.ts";
import { EXERCISE } from "./db.ts";
import { TRIP_ORIGIN } from "../services.ts";
import { ExerciseReads } from "./service.ts";

/** The origin of a logged workout's row: Rituals, where it was logged. */
export const LOGGED_ORIGIN = "rituals";

/** A workout logged in Rituals that no other source has: what its calendar row says of it. */
export interface LoggedActivity {
  /** The log's address, rituals-<day>-<place in the day, from 1>. */
  id: string;
  day: string;
  family: SportFamily;
  /** The sport in the page's word for it ("Cycling", "Gym push"). */
  sport: string;
  /** The minutes it states, or null. */
  minutes: number | null;
  /** When it started and ended (ms), as he said it (activities.ts's loggedSpan); null when not known. */
  at: number | null;
  atEnd: number | null;
  /** When he told Rituals of it (ms), or null for one from before Rituals kept it. */
  toldAt: number | null;
  /** How its time is known when it has one: said, when he told it, or read from his recorded data; null otherwise. */
  timeBasis: TimeBasis | null;
  /** Where a data_recorded time was read (which data, which record); null otherwise. */
  timeSource: string | null;
}

/**
 * The logs among `built` (the Fitness page's activities) that are activities of their own, by day and address: those
 * laid on no copy with a row of the calendar (an index copy, or a walk or ride kept from his location history; a run transcribed by hand has none).
 * One whose time is read from his recorded data that does not say where is left out, its address handed to `refuse`.
 */
export function loggedActivities(built: readonly Built[], refuse: (id: string) => void = () => {}): LoggedActivity[] {
  const onCalendar = (c: Built["copies"][number]) => c.event !== null || c.copy.origin === TRIP_ORIGIN;
  const unsourced = (b: Built) => {
    if (b.logged?.log.timeBasis !== "data_recorded" || (b.logged.log.timeSource ?? "").trim() !== "") return false;
    refuse(b.logged.id);
    return true;
  };
  return built
    .flatMap((b) => (b.logged && !b.copies.some(onCalendar) && !unsourced(b) ? [{ id: b.logged.id, day: b.logged.day, family: b.logged.family, sport: b.detail.sport, minutes: b.logged.log.minutes, ...loggedSpan(b.logged), toldAt: b.logged.log.toldAt ? Date.parse(b.logged.log.toldAt) : null, timeBasis: b.logged.log.timeBasis ?? null, timeSource: b.logged.log.timeBasis === "data_recorded" ? (b.logged.log.timeSource ?? null) : null }] : []))
    .sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
}

/** The logs of their own as the module last kept them. */
export function keptLogged(db: DatabaseSync): LoggedActivity[] {
  return db.prepare("SELECT id, day, family, sport, minutes, at, at_end AS atEnd, told_at AS toldAt, time_basis AS timeBasis, time_source AS timeSource FROM logged_activity ORDER BY day, id").all() as unknown as LoggedActivity[];
}

/**
 * Keeps `logged` as the logs of their own, in place of those kept, once `push` (run as they are kept, before they are
 * committed) has laid them on the calendar; whether that changed them. A push that fails keeps the old ones, so the next
 * look pushes again.
 */
export function keepLogged(db: DatabaseSync, logged: readonly LoggedActivity[], push: () => void = () => {}): boolean {
  if (JSON.stringify(keptLogged(db)) === JSON.stringify(logged)) return false;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM logged_activity");
    const insert = db.prepare("INSERT INTO logged_activity (id, day, family, sport, minutes, at, at_end, told_at, time_basis, time_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const a of logged) insert.run(a.id, a.day, a.family, a.sport, a.minutes, a.at, a.atEnd, a.toldAt, a.timeBasis, a.timeSource);
    push();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return true;
}

/**
 * A log of its own as a row of the calendar: at its time with its end when he gave them (facts.timed), else on its day
 * with no time (at its midnight, as a habit with no time is), no end.
 */
export function loggedRow({ id, day, family, sport, minutes, at: started, atEnd, toldAt, timeBasis, timeSource }: LoggedActivity): CalendarRow {
  const when = started ?? atEnd;
  const at = when ?? dayStart(day);
  return {
    module: EXERCISE, origin: LOGGED_ORIGIN, nativeId: id, shape: "moment", kind: "workout", subkind: family, at, atEnd: started !== null ? atEnd : null, day: dayKey(at),
    self: true, direction: null, size: null, hasContent: false, people: [], facts: { sport, distance_m: null, recorder: null, minutes, ...(when !== null ? { timed: true } : {}) }, summary: null,
    ...(toldAt === null ? {} : { toldAt }),
    ...(when === null || timeBasis === null ? {} : { timeBasis }),
    ...(when === null || timeBasis !== "data_recorded" || timeSource === null ? {} : { timeSource }),
  };
}

/** How often the watch works the activities out again: the logs change as he logs, and an import may now hold one. */
export const LOOK_EVERY_MS = 60_000;

/**
 * One look of the watch: works the activities out (`activities`, failing while the workouts logged in Rituals cannot be
 * read), and when the logs of their own changed pushes the module's rows whole (`rows`, calendar.ts's) and keeps them. A
 * look that fails says so once and leaves the calendar as it was.
 */
export function loggedSync(db: DatabaseSync, { calendar }: Pick<ModuleLive, "calendar">, activities: Effect.Effect<readonly Built[], Error>, rows: () => CalendarRow[], log: (line: string) => void = (line) => console.log(`[exercise] ${line}`)) {
  let said: string | null = null;
  let refusedSaid = "";
  return Effect.gen(function* () {
    const built = yield* activities;
    const refused: string[] = [];
    const logged = loggedActivities(built, (id) => refused.push(id));
    if (refused.join() !== refusedSaid && refused.length > 0) log(`the workouts logged in Rituals ${refused.join(", ")} are left off the calendar: each time is read from his recorded data, and none says where`);
    refusedSaid = refused.join();
    keepLogged(db, logged, () => {
      const counts = calendar.replace(rows());
      if (counts.added + counts.updated + counts.forgotten > 0) log(`the calendar's workout rows: ${countsText(counts)}`);
    });
  }).pipe(
    Effect.tap(() => Effect.sync(() => (said = null))),
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        const line = `the workouts logged in Rituals could not be laid on the calendar: ${String(cause)}`;
        if (line !== said) log(line);
        said = line;
      }),
    ),
  );
}

/** The watch as the server runs it (module.ts's `work`): a look now, then one every LOOK_EVERY_MS, until the fiber is interrupted. */
export function exerciseWatch(db: DatabaseSync, live: Pick<ModuleLive, "calendar">, rows: () => CalendarRow[]): Effect.Effect<void, never, ExerciseReads> {
  return Effect.gen(function* () {
    const reads = yield* ExerciseReads;
    const look = loggedSync(db, live, reads.activitiesWithLogs, rows);
    while (true) {
      yield* look;
      yield* Effect.sleep(LOOK_EVERY_MS);
    }
  });
}
