// The rule's latest check of each plan (db.ts's plan_check): what his location history and his photographs said of it
// the last time it was checked (corroborate.ts), kept so the calendar's row of the plan can say what agreed
// (standing.ts) without asking the other modules each time the calendar is built. Worked out afresh whenever a plan is
// checked (checks.ts's checkAndKeep): by the day reconcile, by plans_to_confirm, and when a place it names is taught; so
// a source imported later counts from the next check.

import type { DatabaseSync } from "node:sqlite";
import { transaction } from "life-archive/sdk/server.ts";
import type { Checked, Evidence } from "./corroborate.ts";

/** A plan's latest check, as kept. */
export interface KeptCheck {
  planId: number;
  /** What the rule said, his word aside: likely, his phone elsewhere, or still a plan. */
  rule: "likely" | "elsewhere" | "plan";
  why: string | null;
  /** The label of the place it was found at; null for none. */
  place: string | null;
  evidence: Evidence[];
  checkedAt: number;
}

interface CheckRow {
  planId: number;
  rule: KeptCheck["rule"];
  why: string | null;
  place: string | null;
  evidence: string;
  checkedAt: number;
}

const COLUMNS = "plan_id AS planId, rule, why, place, evidence, checked_at AS checkedAt";

const checkOf = (row: CheckRow): KeptCheck => ({ ...row, evidence: JSON.parse(row.evidence) as Evidence[] });

/** What a check says, its time aside, to tell a change. */
const said = (check: Pick<KeptCheck, "rule" | "why" | "place" | "evidence">): string => JSON.stringify([check.rule, check.why, check.place, check.evidence]);

/** A check as the rule gave it (its verdict and why before his word: `rule`, `ruleWhy`), to keep. */
export const keptOf = (checked: Checked & { rule: Checked["verdict"]; ruleWhy: Checked["why"] }, now: number): KeptCheck => ({
  planId: checked.plan.id,
  rule: checked.rule === "likely" || checked.rule === "elsewhere" ? checked.rule : "plan",
  why: checked.rule === "likely" ? null : checked.ruleWhy,
  place: checked.place?.label ?? null,
  evidence: checked.evidence.map(({ source, from, to, count, words }) => ({ source, from, to, count, words })),
  checkedAt: now,
});

/** Keeps each of `checks`, in one transaction; answers the plans whose check says something new. */
export function keepChecks(db: DatabaseSync, checks: readonly KeptCheck[]): number[] {
  if (checks.length === 0) return [];
  return transaction(db, () => {
    const before = checksOn(db, checks.map((check) => check.planId));
    const keep = db.prepare(
      `INSERT INTO plan_check (plan_id, rule, why, place, evidence, checked_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (plan_id) DO UPDATE SET rule = excluded.rule, why = excluded.why, place = excluded.place, evidence = excluded.evidence, checked_at = excluded.checked_at`,
    );
    const changed: number[] = [];
    for (const check of checks) {
      keep.run(check.planId, check.rule, check.why, check.place, JSON.stringify(check.evidence), check.checkedAt);
      const was = before.get(check.planId);
      if (!was || said(was) !== said(check)) changed.push(check.planId);
    }
    return changed;
  });
}

/** The latest check of each of the plans `ids` that was checked. */
export function checksOn(db: DatabaseSync, ids: readonly number[]): Map<number, KeptCheck> {
  const checks = new Map<number, KeptCheck>();
  if (ids.length === 0) return checks;
  const rows = db.prepare(`SELECT ${COLUMNS} FROM plan_check WHERE plan_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as unknown as CheckRow[];
  for (const row of rows) checks.set(row.planId, checkOf(row));
  return checks;
}

/** Every plan's latest check. */
export const allChecks = (db: DatabaseSync): Map<number, KeptCheck> =>
  new Map((db.prepare(`SELECT ${COLUMNS} FROM plan_check`).all() as unknown as CheckRow[]).map((row) => [row.planId, checkOf(row)]));
