// The plans as the module keeps them (db.ts's plan), each one on the core's calendar as a moment of its own kind,
// PLAN_ROW_KIND, with where it stands (standing.ts): confirmed by two sources, missed, unproven, or only planned, and
// which sources support it. A row is at when the plan ran (times.ts: his word, else his location, else the plan's own
// time, marked as the plan's), the plan's own times kept beside it as the plan. The Plans kind on the Events calendar
// draws a confirmed one as an event and an unproven one dotted, and the rest only when asked for his whole Google
// calendar (../calendarKind.ts); the Plans table lists them all (table.ts); a plan's drawer says when it ran and what
// supports it, source by source (plansEvents' detail). A plan that is part of another event of his, the same outing (a
// hangout he logged: parts.ts), names it in its row (`partModule`, `partOrigin`, `partNativeId`), so the calendar draws it inside that event's card
// rather than as an entry of its own. A plan cancelled or
// deleted in Google Calendar is kept here, marked, and leaves the calendar; one he declined stays here and is not put on
// it.

import type { DatabaseSync } from "node:sqlite";
import { dayKey, type CalendarRow, type ModuleEvents, type OwnerDetail } from "life-archive/sdk/server.ts";
import type { Answer } from "../events.ts";
import { PLANS } from "../wire.ts";
import { daysSpan, lastsDays } from "./days.ts";
import { allChecks, checksOn, type KeptCheck } from "./kept.ts";
import { allParts, partsOn, type Part } from "./parts.ts";
import { leftOut, standingOf, SUPPORT_WORDS, type BackedOnly } from "./standing.ts";
import { ranLine, ranOf } from "./times.ts";
import { wordsOn, type Word } from "./words.ts";

/** The kind of a plan's row in the calendar, which the table reads its rows by. */
export const PLAN_ROW_KIND = "plans_event";

/** A plan as the module reads it. */
export interface Plan {
  id: number;
  account: string;
  calendar: string;
  /** Its calendar's name, as Google gave it ("" with none). */
  calendarName: string;
  googleId: string;
  status: "confirmed" | "tentative";
  title: string;
  location: string;
  start: number;
  end: number;
  allDay: { startDay: string; endDay: string } | null;
  answer: Answer;
  others: number;
  recurring: boolean;
  fromGmail: boolean;
  free: boolean;
}

const COLUMNS = `p.id, p.account, p.calendar, coalesce(c.name, '') AS calendarName, p.google_id AS googleId, p.status, p.title, p.location,
  p.start_at AS start, p.end_at AS end, p.start_day AS startDay, p.end_day AS endDay, p.answer, p.others, p.recurring, p.from_gmail AS fromGmail, p.free`;

const FROM = "FROM plan p LEFT JOIN calendar c ON c.account = p.account AND c.id = p.calendar";

type PlanRow = Omit<Plan, "allDay" | "recurring" | "fromGmail" | "free"> & { startDay: string | null; endDay: string | null; recurring: number; fromGmail: number; free: number };

const planOf = ({ startDay, endDay, recurring, fromGmail, free, ...row }: PlanRow): Plan => ({
  ...row,
  allDay: startDay !== null && endDay !== null ? { startDay, endDay } : null,
  recurring: recurring === 1,
  fromGmail: fromGmail === 1,
  free: free === 1,
});

/** Whether a plan is on the calendar: not cancelled (none such is read here) and not declined. */
export const onCalendar = (plan: Pick<Plan, "answer">): boolean => plan.answer !== "declined";

/** Every plan not cancelled that overlaps [from, to), by start; one planned for a moment (no length) when it is in it. */
export const plansBetween = (db: DatabaseSync, from: number, to: number): Plan[] =>
  (db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE p.gone = 0 AND p.start_at < ? AND (p.end_at > ? OR (p.end_at = p.start_at AND p.start_at >= ?)) ORDER BY p.start_at, p.id`).all(to, from, from) as unknown as PlanRow[]).map(planOf);

/** The plan numbered `id` (cancelled ones too), or null. */
export const planNumbered = (db: DatabaseSync, id: number): (Plan & { gone: boolean }) | null => {
  const row = db.prepare(`SELECT ${COLUMNS}, p.gone ${FROM} WHERE p.id = ?`).get(id) as (PlanRow & { gone: number }) | undefined;
  return row ? { ...planOf(row), gone: row.gone === 1 } : null;
};

/** Every plan on the calendar now. */
export const plansOnCalendar = (db: DatabaseSync): Plan[] => (db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE p.gone = 0 AND p.answer <> 'declined' ORDER BY p.start_at, p.id`).all() as unknown as PlanRow[]).map(planOf);

/**
 * Every plan not cancelled that is on the archive days [from, to) reaches, by start: one that began in it, and one that
 * lasts days when any of its days does. An all-day plan is kept from midnight to midnight, so by its times alone it would
 * be on the archive day before its own, which ends at 06:00.
 */
export const plansOn = (db: DatabaseSync, from: number, to: number): Plan[] =>
  plansBetween(db, from - 86_400_000, to).filter((plan) => {
    if (!lastsDays(plan)) return plan.start >= from;
    const days = daysSpan(plan);
    return days.from < to && days.to > from;
  });

/** The day a plan is on, as the calendar has it: an all-day one's first day, else the date it began for him (times.ts). */
const dayOf = (plan: Plan, start: number): string => plan.allDay?.startDay ?? dayKey(start);

/**
 * A plan as a moment of the calendar: from when it began for him to when it ended (times.ts's ranOf: his word, else his
 * location, else the plan's own time), its facts what the table and its card read: the plan's own times
 * (`plannedAt`, `plannedEnd`) and where each end of the row's came from (`startFrom`, `endFrom`); his word on it
 * (words.ts: whether he went, and his words), where he gave one; the event it is part of (parts.ts: its key in the calendar
 * alone, `partModule`, `partOrigin` and `partNativeId`, its people named where it is read, never kept here), where it is one's; where it stands, by its word, its latest check,
 * its part, `unprovenFrom` and whether it is left out with nothing to back it (`out`) (standing.ts), and which sources support it.
 */
export function planRow(plan: Plan, word: Word | null, check: KeptCheck | null, part: Part | null, unprovenFrom: string, out = false): CalendarRow {
  const ran = ranOf(plan, word, check?.evidence ?? []);
  const day = dayOf(plan, ran.start);
  const { standing, support } = standingOf(plan, day, word, check, part, unprovenFrom, out);
  return {
    module: PLANS, origin: PLANS, nativeId: `plan/${plan.id}`, shape: "moment", kind: PLAN_ROW_KIND, subkind: plan.allDay ? "all-day" : "timed",
    at: ran.start, atEnd: ran.end, day,
    self: false, direction: null, size: null, hasContent: false, people: [],
    facts: {
      title: plan.title, location: plan.location, calendar: plan.calendarName, answer: plan.answer, others: plan.others,
      tentative: plan.status === "tentative", allDay: plan.allDay !== null, fromGmail: plan.fromGmail, free: plan.free,
      plannedAt: plan.start, plannedEnd: plan.end, startFrom: ran.startFrom, endFrom: ran.endFrom,
      standing, sources: support.map((one) => one.source).join(","),
      ...(word === null ? {} : { went: word.went, heard: word.words }),
      ...(part === null ? {} : { partModule: part.event.module, partOrigin: part.event.origin, partNativeId: part.event.nativeId }),
    },
    summary: null,
  };
}

/** What reads the plans as calendar rows: the module's database, the day from which a plan not confirmed is shown unproven (YYYY-MM-DD), and the calendars whose events show only once backed (none unless given). */
export interface PlanRows {
  readonly db: DatabaseSync;
  readonly unprovenFrom: () => string;
  readonly backedOnly?: readonly BackedOnly[];
  /** The clock an event of such a calendar has ended by (Date.now, unless given). */
  readonly now?: () => number;
}

/** Whether a plan of `rows` is left out, as the clock stands, should nothing back it (standing.ts's leftOut). */
const outOf = ({ backedOnly = [], now = Date.now }: PlanRows): ((plan: Plan) => boolean) => {
  const at = now();
  return (plan) => leftOut(backedOnly, plan, at);
};

/** The rows of the plans numbered `ids` that are on the calendar. */
export function rowsOf(rows: PlanRows, ids: readonly number[]): CalendarRow[] {
  const { db, unprovenFrom } = rows;
  const words = wordsOn(db, ids);
  const checks = checksOn(db, ids);
  const parts = partsOn(db, ids);
  const from = unprovenFrom();
  const out = outOf(rows);
  return ids.flatMap((id) => {
    const plan = planNumbered(db, id);
    return plan && !plan.gone && onCalendar(plan) ? [planRow(plan, words.get(id) ?? null, checks.get(id) ?? null, parts.get(id) ?? null, from, out(plan))] : [];
  });
}

/** A plan's drawer: when it ran and how that is known, each source that supports it, in its words; or why it is missed or unproven. */
export function planDetail(rows: PlanRows, id: number): OwnerDetail | null {
  const { db, unprovenFrom } = rows;
  const plan = planNumbered(db, id);
  if (!plan || plan.gone) return null;
  const word = wordsOn(db, [id]).get(id) ?? null;
  const check = checksOn(db, [id]).get(id) ?? null;
  const part = partsOn(db, [id]).get(id) ?? null;
  const ran = ranOf(plan, word, check?.evidence ?? []);
  const out = outOf(rows)(plan);
  const { standing, support } = standingOf(plan, dayOf(plan, ran.start), word, check, part, unprovenFrom(), out);
  // Where it stands, its sources in a line and his word are its row's cells, which the drawer shows above these.
  const more: OwnerDetail["more"] = [];
  if (plan.allDay === null && standing !== "missed") more.push({ label: "When it ran", kind: "text", value: ranLine(plan, ran) });
  more.push(...support.map((one) => ({ label: SUPPORT_WORDS[one.source], kind: "text" as const, value: one.words })));
  if (out && standing === "planned") more.push({ label: "Left out", kind: "text", value: "This calendar's events show only once his journal, photos, location or word backs them" });
  if (check === null) more.push({ label: "Checked", kind: "text", value: "Not yet against his location and photos" });
  else if (check.rule !== "likely" && check.why) more.push({ label: "Not confirmed by his data", kind: "text", value: check.why });
  return { more, views: [] };
}

/** Its answers for its calendar rows: nobody is named on a plan, its drawer says what supports it, and every row for the calendar's rebuild. */
export function plansEvents(rows: PlanRows): ModuleEvents {
  return {
    labelPeople: () => ({}),
    detail: (_kind, _origin, nativeId) => {
      const id = Number(nativeId.replace(/^plan\//, ""));
      return Number.isInteger(id) ? planDetail(rows, id) : null;
    },
    rows: () => {
      const plans = plansOnCalendar(rows.db);
      const words = wordsOn(rows.db, plans.map((plan) => plan.id));
      const checks = allChecks(rows.db);
      const parts = allParts(rows.db);
      const from = rows.unprovenFrom();
      const out = outOf(rows);
      return plans.map((plan) => planRow(plan, words.get(plan.id) ?? null, checks.get(plan.id) ?? null, parts.get(plan.id) ?? null, from, out(plan)));
    },
  };
}
