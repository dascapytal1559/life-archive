// The plans' rows on the calendar made again when what they are made with has changed: the shape of a row (ROWS_SHAPE,
// raised whenever plans.ts's planRow gives a row other facts), the day plans are shown unproven from, or the
// calendars whose events show only once backed (settings.ts).
// The core builds a module's rows from its store only when the calendar has no built mark for it, and a migration of
// the module's own database takes none away, so without this a row pushed before a change keeps its old facts until
// that plan is pushed again: a plan weeks ahead, with no standing, would be left off the calendar. Run as the server
// starts (module.ts's work), once a change is seen; rows.test.ts holds it.
//
// And the rows the clock alone changes: an event shown dotted until it ends (`backedOnly` with `upcoming: "dotted"`) is
// pushed again once it has ended (pushEnded), as nothing else tells the calendar so.

import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { plansEvents, rowsOf, type PlanRows } from "./plans.ts";
import { backedOnlyOf } from "./standing.ts";

/**
 * The shape of a plan's row: raised with each change to the facts planRow gives (2: its standing and sources, 5 December
 * 2026; 3: at when it ran, by his word or his location, its planned times and where each end came from, 6 December 2026;
 * 4: the event it is part of, the same outing, and that as a source, 6 December 2026; 5: that event by its key alone,
 * never its people's names, 7 December 2026; 6: a word that gives only a time says he went, 9 December 2026).
 */
export const ROWS_SHAPE = 6;

/** What the rows are made with now: the calendars shown only once backed said only when there are any, so an archive that names none keeps its stamp. */
const stampOf = ({ unprovenFrom, backedOnly = [] }: PlanRows): string => JSON.stringify({ shape: ROWS_SHAPE, unprovenFrom: unprovenFrom(), ...(backedOnly.length === 0 ? {} : { backedOnly }) });

/** Makes every plan's row again when the rows were last made with another shape, unproven day or calendars shown only once backed (or never here); whether it did. */
export function keepRowsCurrent(rows: PlanRows, calendar: Pick<ModuleCalendar, "replace">, now: number): boolean {
  const db: DatabaseSync = rows.db;
  const stamp = stampOf(rows);
  const was = (db.prepare("SELECT stamp FROM rows_made WHERE id = 1").get() as { stamp: string } | undefined)?.stamp ?? null;
  if (was === stamp) return false;
  calendar.replace(plansEvents(rows).rows());
  db.prepare("INSERT INTO rows_made (id, stamp, made_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET stamp = excluded.stamp, made_at = excluded.made_at").run(stamp, now);
  return true;
}

/**
 * Pushes again the rows of the events that ended since the rows were last current, of each calendar that shows its
 * upcoming ones dotted until then; how many. Where they are current to is kept (rows_made), so one that ended while the
 * server was off is caught up as it starts.
 */
export function pushEnded(rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, now: number): number {
  const { db, backedOnly = [] } = rows;
  const dotted = backedOnly.filter((one) => one.upcoming === "dotted");
  const since = (db.prepare("SELECT made_at AS at FROM rows_made WHERE id = 1").get() as { at: number } | undefined)?.at;
  if (dotted.length === 0 || since === undefined || now <= since) return 0;
  const ended = (
    db.prepare("SELECT p.id, p.calendar, coalesce(c.name, '') AS name FROM plan p LEFT JOIN calendar c ON c.account = p.account AND c.id = p.calendar WHERE p.gone = 0 AND p.end_at > ? AND p.end_at <= ?").all(since, now) as Array<{ id: number; calendar: string; name: string }>
  ).filter((plan) => backedOnlyOf(dotted, { id: plan.calendar, name: plan.name }) !== null);
  if (ended.length > 0) calendar.push(rowsOf(rows, ended.map(({ id }) => id)));
  db.prepare("UPDATE rows_made SET made_at = ? WHERE id = 1").run(now);
  return ended.length;
}

/** How often the events that ended are looked for, in ms. */
export const ENDED_LOOK_MS = 60_000;

/**
 * Pushes each event shown dotted only until it ends as it ends (pushEnded), until the fiber is interrupted, and says by
 * `log`, once for each, a calendar `backedOnly` names that is none of those read: a name written wrong leaves its events
 * as they were, with nothing else to show for it.
 */
export const rowsByTheClock = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, log: (line: string) => void): Effect.Effect<void> =>
  Effect.gen(function* () {
    if ((rows.backedOnly ?? []).length === 0) return;
    const told = new Set<string>();
    for (;;) {
      pushEnded(rows, calendar, yield* Clock.currentTimeMillis);
      for (const name of unknownCalendars(rows)) {
        if (!told.has(name)) log(`settings.json's plans.backedOnly names "${name}", and no calendar read so far has that name or id: its events show as any other's`);
        told.add(name);
      }
      yield* Effect.sleep(ENDED_LOOK_MS);
    }
  });

/** The calendars `backedOnly` names that are none of those read from Google so far; none while no calendar was read. */
export function unknownCalendars({ db, backedOnly = [] }: PlanRows): string[] {
  const read = db.prepare("SELECT id, name FROM calendar").all() as Array<{ id: string; name: string }>;
  if (read.length === 0) return [];
  return backedOnly.filter((one) => !read.some((calendar) => backedOnlyOf([one], calendar) !== null)).map((one) => one.calendar);
}
