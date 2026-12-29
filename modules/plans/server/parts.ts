// A plan that is part of another event of his (db.ts's plan_part): the same outing as a hangout he logged. The captain
// (6 December 2026), of an evening plan on his calendar and the hangout logged for the same evening, at the same park:
// "these two are if parsed correctly is the same event. And what seems correct is the hangout event is correct and the
// Google Calendar event should be folded in to that." The day reconcile finds which plans are (modules/reconcile/'s
// server/outings.ts: their times overlap, and his phone was at the plan's place through the hangout, or the plan's
// title names someone who was at it) and keeps them here through the module's service (DayPlans' keepParts), the
// plans of a span made those and no others, so a day run again finds them afresh.
//
// A plan that is part of an event is one he went to, the event its second source (standing.ts's `part`), and its row
// on the calendar names the event (plans.ts's planRow: its key, `partModule`, `partOrigin` and `partNativeId`), so the Events calendar draws the plan inside the
// event's card, the event's time and length standing, rather than as an entry of its own.

import type { DatabaseSync } from "node:sqlite";
import { transaction } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";

/** A plan made part of an event: the event by its key in the calendar, what it is in a few words, and why it is the same outing. */
export interface NewPart {
  readonly planId: number;
  readonly event: EntryKey;
  /** The event in a few words: "the hangout at 6:21 pm". */
  readonly what: string;
  /** Why the plan is part of it, in words. */
  readonly why: string;
}

/** A part as kept. */
export interface Part extends NewPart {
  readonly keptBy: string;
  readonly keptAt: number;
}

interface PartRow {
  planId: number;
  module: string;
  origin: string;
  nativeId: string;
  what: string;
  why: string;
  keptBy: string;
  keptAt: number;
}

const COLUMNS = "plan_id AS planId, module, origin, native_id AS nativeId, what, why, kept_by AS keptBy, kept_at AS keptAt";

const partOf = ({ module, origin, nativeId, ...row }: PartRow): Part => ({ ...row, event: { module, origin, nativeId } });

/** What a part says, when it was kept aside, to tell a change. */
const said = (part: NewPart): string => JSON.stringify([part.event.module, part.event.origin, part.event.nativeId, part.what, part.why]);

/** Why a part cannot be kept, or null: it names an event, and says what it is and why. */
export function unkeepablePart(part: NewPart): string | null {
  if (!part.event.module || !part.event.origin || !part.event.nativeId) return `plan ${part.planId}'s event has no key in the calendar`;
  if (!part.what.trim() || !part.why.trim()) return `plan ${part.planId}'s part says neither what the event is nor why`;
  return null;
}

/** The part of each of the plans `ids` that is part of an event. */
export function partsOn(db: DatabaseSync, ids: readonly number[]): Map<number, Part> {
  const parts = new Map<number, Part>();
  if (ids.length === 0) return parts;
  const rows = db.prepare(`SELECT ${COLUMNS} FROM plan_part WHERE plan_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as unknown as PartRow[];
  for (const row of rows) parts.set(row.planId, partOf(row));
  return parts;
}

/** Every plan's part. */
export const allParts = (db: DatabaseSync): Map<number, Part> =>
  new Map((db.prepare(`SELECT ${COLUMNS} FROM plan_part`).all() as unknown as PartRow[]).map((row) => [row.planId, partOf(row)]));

/**
 * Makes the plans `planIds` part of the events `parts` say and of no others, kept by `keptBy` at `now`, in one
 * transaction; answers the plans whose part changed (made, moved to another event, said otherwise, or taken away).
 * Each of `parts` must be of a plan among `planIds`, and a plan is part of one event at most.
 */
export function keepParts(db: DatabaseSync, planIds: readonly number[], parts: readonly NewPart[], keptBy: string, now: number): number[] {
  const asked = new Set(planIds);
  const seen = new Set<number>();
  for (const part of parts) {
    if (!asked.has(part.planId)) throw new Error(`plan ${part.planId} was not among those whose parts are made these`);
    if (seen.has(part.planId)) throw new Error(`plan ${part.planId} was made part of two events`);
    seen.add(part.planId);
    const refused = unkeepablePart(part);
    if (refused !== null) throw new Error(refused);
  }
  return transaction(db, () => {
    const before = partsOn(db, [...asked]);
    const keep = db.prepare(
      `INSERT INTO plan_part (plan_id, module, origin, native_id, what, why, kept_by, kept_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (plan_id) DO UPDATE SET module = excluded.module, origin = excluded.origin, native_id = excluded.native_id,
         what = excluded.what, why = excluded.why, kept_by = excluded.kept_by, kept_at = excluded.kept_at`,
    );
    const drop = db.prepare("DELETE FROM plan_part WHERE plan_id = ?");
    const changed: number[] = [];
    for (const id of asked) {
      const part = parts.find((one) => one.planId === id);
      const was = before.get(id);
      if (part === undefined) {
        if (was !== undefined) {
          drop.run(id);
          changed.push(id);
        }
        continue;
      }
      if (was !== undefined && said(was) === said(part)) continue;
      keep.run(id, part.event.module, part.event.origin, part.event.nativeId, part.what.trim(), part.why.trim(), keptBy, now);
      changed.push(id);
    }
    return changed;
  });
}
