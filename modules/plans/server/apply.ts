// How the google-calendar connector's imports and live batches land (module.ts's `connectors`): each checked event
// applied to the module's database inside the host's transaction. A calendar's name follows Google's. An event is a plan
// written once and brought up to date when Google changed it, its kept check (kept.ts) and its venue looked up by its
// words near where he was (spots.ts's place_look) and the hangout it was found part of (parts.ts's plan_part)
// forgotten when its title, place or times changed, since each was of
// the plan as it was, and his word on it set aside when it moved to another day (words.ts's moved); one cancelled is kept, marked, and taken off the calendar,
// and comes back should Google bring it back; after a calendar was read whole, each of its plans the read did not give
// is gone too (deleted at Google). The calendar rows of what changed are pushed after; when any plan left the calendar
// (cancelled, deleted, or declined since), every plan's row is pushed in place of the kind's, so the one gone goes.

import type { DatabaseSync } from "node:sqlite";
import { emptyCounts, type AppliedSource, type CalendarRow, type HandedEvent, type ImportCounts } from "life-archive/sdk/server.ts";
import type { PlansEvent, PlansEventEvent } from "../events.ts";
import { planRowsOf } from "../settings.ts";
import { PLAN_ROW_KIND, plansEvents, rowsOf } from "./plans.ts";
import { moved } from "./words.ts";

type Did = "added" | "updated" | "unchanged";

export function applyPlans(events: Iterable<HandedEvent<PlansEvent>>, db: DatabaseSync, source: AppliedSource): { counts: ImportCounts; rows: readonly CalendarRow[]; replace?: { kinds: string[] } } {
  const counts = emptyCounts();
  const calendar = db.prepare(
    `INSERT INTO calendar (account, id, name, is_primary) VALUES (?, ?, ?, ?)
     ON CONFLICT (account, id) DO UPDATE SET name = excluded.name, is_primary = excluded.is_primary WHERE name <> excluded.name OR is_primary <> excluded.is_primary`,
  );
  const find = db.prepare("SELECT id, updated_at AS updated, gone, answer, title, location, start_at AS start, end_at AS end, start_day AS startDay FROM plan WHERE account = ? AND calendar = ? AND google_id = ?");
  const forgetCheck = db.prepare("DELETE FROM plan_check WHERE plan_id = ?");
  const forgetLook = db.prepare("DELETE FROM place_look WHERE plan_id = ?");
  const forgetPart = db.prepare("DELETE FROM plan_part WHERE plan_id = ?");
  const insert = db.prepare(
    `INSERT INTO plan (account, calendar, google_id, status, title, location, start_at, end_at, start_day, end_day, answer, others, recurring, from_gmail, free, updated_at, first_source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const update = db.prepare(
    `UPDATE plan SET status = ?, title = ?, location = ?, start_at = ?, end_at = ?, start_day = ?, end_day = ?, answer = ?, others = ?, recurring = ?, from_gmail = ?, free = ?, updated_at = ?, gone = 0
     WHERE id = ?`,
  );
  const gone = db.prepare("UPDATE plan SET gone = 1 WHERE account = ? AND calendar = ? AND google_id = ? AND gone = 0 RETURNING id");
  const notGiven = db.prepare("UPDATE plan SET gone = 1 WHERE account = ? AND calendar = ? AND gone = 0 AND google_id NOT IN (SELECT value FROM json_each(?))");
  const changed = new Set<number>();
  let left = false;

  const plan = (event: PlansEventEvent): Did => {
    const kept = find.get(event.account, event.calendar, event.id) as { id: number; updated: number; gone: number; answer: string; title: string; location: string; start: number; end: number; startDay: string | null } | undefined;
    const fields = [
      event.status, event.title, event.location, event.start, event.end, event.allDay?.startDay ?? null, event.allDay?.endDay ?? null, event.answer, event.others,
      Number(event.recurring), Number(event.fromGmail), Number(event.free), event.updated,
    ] as const;
    if (!kept) {
      changed.add(Number(insert.run(event.account, event.calendar, event.id, ...fields, source.id).lastInsertRowid));
      return "added";
    }
    // Read again with nothing new: as it was, unless it came back from being cancelled.
    if (event.updated <= kept.updated && kept.gone === 0) return "unchanged";
    update.run(...fields, kept.id);
    if (kept.title !== event.title || kept.location !== event.location || kept.start !== event.start || kept.end !== event.end) {
      forgetCheck.run(kept.id);
      forgetLook.run(kept.id);
      forgetPart.run(kept.id);
    }
    if (kept.start !== event.start || kept.end !== event.end) moved(db, kept.id, kept, { start: event.start, end: event.end, startDay: event.allDay?.startDay ?? null });
    if (kept.answer !== "declined" && event.answer === "declined") left = true;
    changed.add(kept.id);
    return "updated";
  };

  const tell = (kind: string, did: Did) => {
    const told = (counts.events[kind] ??= { added: 0, updated: 0, unchanged: 0 });
    told[did]++;
  };

  for (const event of events) {
    if (event.kind === "plans-calendar") tell(event.kind, Number(calendar.run(event.account, event.calendar, event.name, Number(event.primary)).changes) > 0 ? "updated" : "unchanged");
    else if (event.kind === "plans-event") tell(event.kind, plan(event));
    else if (event.kind === "plans-gone") {
      const was = gone.get(event.account, event.calendar, event.id);
      if (was) left = true;
      tell(event.kind, was ? "updated" : "unchanged");
    } else if (event.kind === "plans-read-whole") {
      const went = Number(notGiven.run(event.account, event.calendar, JSON.stringify(event.ids)).changes) > 0;
      if (went) left = true;
      tell(event.kind, went ? "updated" : "unchanged");
    } else counts.tallies[event.name] = (counts.tallies[event.name] ?? 0) + event.count;
  }
  if (left) return { counts, rows: plansEvents(planRowsOf(db)).rows(), replace: { kinds: [PLAN_ROW_KIND] } };
  return { counts, rows: rowsOf(planRowsOf(db), [...changed]) };
}

/** What the database holds that each connector first brought, for the Sources tab. */
export const broughtPlans = (db: DatabaseSync) =>
  db.prepare("SELECT s.connector, 'plans-event' AS kind, count(*) AS count FROM plan p JOIN source s ON s.id = p.first_source_id GROUP BY s.connector").all() as Array<{ connector: string; kind: string; count: number }>;

export const BROUGHT_NOUNS = { "plans-event": { one: "plan", many: "plans" } } as const;
