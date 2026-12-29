// The days a plan is on. Most plans are an outing: they have a time, and belong to the day they begin. One that is all day,
// or longer than MAX_PLAN_MS (a festival, a trip away), lasts days: his journal of any of them may tell of it, and where
// he was on any of them says whether he went (corroborate.ts). Days are the archive's, 06:00 to 06:00.

import { addDays, calendarDayOf, calendarDayStart } from "life-archive/sdk/server.ts";
import type { Plan } from "./plans.ts";

/** The longest plan that is an outing, with one time to place it by: twelve hours. A longer one, and an all-day one, lasts days (lastsDays). */
export const MAX_PLAN_MS = 12 * 3600_000;

/** Whether `plan` is all day or longer than an outing (a trip away, a festival): it is asked about on each of its days, and placed by them (corroborate.ts). */
export const lastsDays = (plan: Pick<Plan, "start" | "end" | "allDay">): boolean => plan.allDay !== null || plan.end - plan.start > MAX_PLAN_MS;

/** The archive days (06:00 to 06:00) `plan` is on, its first and its last: an all-day one's own dates, one that lasts days every day it reaches into, any other the day it began. */
export function daysOf(plan: Pick<Plan, "start" | "end" | "allDay">): { first: string; last: string } {
  if (plan.allDay !== null) return { first: plan.allDay.startDay, last: addDays(plan.allDay.endDay, -1) };
  const first = calendarDayOf(plan.start);
  return { first, last: lastsDays(plan) ? calendarDayOf(plan.end - 1) : first };
}

/** The span of the archive days `plan` is on, ms. */
export const daysSpan = (plan: Pick<Plan, "start" | "end" | "allDay">): { from: number; to: number } => {
  const { first, last } = daysOf(plan);
  return { from: calendarDayStart(first), to: calendarDayStart(addDays(last, 1)) };
};
