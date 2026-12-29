// The plans a source that came late may back (DayPlans' unbacked): a photo iCloud brought weeks after, an export of his
// Timeline, a hangout logged late. Each ended with nothing to back it, so it is shown dotted, or left out where its
// calendar shows its events only once backed (standing.ts), and the day reconcile looks at its day again. One he says he
// missed is settled, and so is one of days before any unproven plan was shown (settings.ts's unprovenFrom) of a calendar
// that is not so named: his history leaves it out whatever comes.

import { daysOf } from "./days.ts";
import { checksOn } from "./kept.ts";
import { partsOn } from "./parts.ts";
import { plansOnCalendar, type PlanRows } from "./plans.ts";
import { leftOut, standingOf } from "./standing.ts";
import { wordsOn } from "./words.ts";

/** The first archive day of each such plan that ended by `now`, the earliest first: those on one of `days`, or every one with null. */
export function unbackedDays({ db, unprovenFrom, backedOnly = [] }: PlanRows, now: number, days: readonly string[] | null): string[] {
  const from = unprovenFrom();
  const on = days === null ? null : [...days].sort();
  const plans = plansOnCalendar(db).filter((plan) => {
    const { first, last } = daysOf(plan);
    return plan.end <= now && (first >= from || leftOut(backedOnly, plan, now)) && (on === null || on.some((day) => day >= first && day <= last));
  });
  const ids = plans.map((plan) => plan.id);
  const [words, checks, parts] = [wordsOn(db, ids), checksOn(db, ids), partsOn(db, ids)];
  return [...new Set(plans.flatMap((plan) => {
    const word = words.get(plan.id) ?? null;
    const { first } = daysOf(plan);
    const { standing } = standingOf(plan, first, word, checks.get(plan.id) ?? null, parts.get(plan.id) ?? null, from);
    return standing === "confirmed" || word?.went === "no" ? [] : [first];
  }))].sort();
}
