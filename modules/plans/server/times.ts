// When a plan ran, as the archive tells it: the captain (6 December 2026), "the Google calendar is really just a plan and
// the Google calendar events do not give legitimacy to the times. So we want to use our location for that." A plan's
// times on his calendar are what he meant; when it began and ended for him is, in this order:
//
//   1. his word (words.ts): a time he gave, in his journal or to an agent
//   2. his location: when the rule's location evidence (corroborate.ts: his iPhone's recorder and Google's Timeline,
//      each within the plan's window, its time widened by SLACK_MS each side) first and last had him at the place: the
//      earliest arrival and the latest leaving either source saw
//   3. the plan's own time, kept only as the plan's: what the calendar said, never what happened, and said so
//
// Each end is taken apart: he may have said when it ended and nothing of when it began. His photographs never time a
// plan: one taken there says he was there, not when he came or went, so a plan his photographs alone confirm keeps the
// plan's times, marked as the plan's. A plan he says he missed did not run: its times are the plan's.
//
// Every reader of when a plan happened reads it here: its row on the calendar (plans.ts: the Events calendar's card and
// drawer, the Plans table, calendar_day), plans_to_confirm (agents.ts) and the plans another module reads (dayPlans.ts:
// the day reconcile).

import { timeText } from "life-archive/sdk/server.ts";
import type { Evidence } from "./corroborate.ts";
import { lastsDays } from "./days.ts";
import type { Plan } from "./plans.ts";
import type { Word } from "./words.ts";

/**
 * Where an end of a plan's time came from: his word, his location, the plan itself (the calendar's, unconfirmed), or,
 * for an end no source gives at or after the start taken, the start itself (a moment, its end unknown).
 */
export const TIME_SOURCES = ["word", "location", "plan", "start"] as const;
export type TimeSource = (typeof TIME_SOURCES)[number];

/** When a plan ran, as best known, and where each end came from. */
export interface Ran {
  start: number;
  end: number;
  startFrom: TimeSource;
  endFrom: TimeSource;
}

/** When his location had him at the plan's place: the earliest first moment and the latest last of its sources' evidence; null with none. */
export function locationSpan(evidence: readonly Pick<Evidence, "source" | "from" | "to">[]): { from: number; to: number } | null {
  const location = evidence.filter((one) => one.source !== "photos");
  if (location.length === 0) return null;
  return { from: Math.min(...location.map((one) => one.from)), to: Math.max(...location.map((one) => one.to)) };
}

/**
 * When `plan` ran, by his `word` on it, then the rule's `evidence` of his location, then the plan's own time (see the
 * top). An all-day plan, and one he says he missed, keep the plan's; one that lasts days takes none from his location,
 * which says only that he was there on some of them. A start is never after an end he gave, nor an end
 * before the start taken: a time from a source further down that would be is passed over for the next, and with none
 * left the end is the start's own moment.
 */
export function ranOf(plan: Pick<Plan, "start" | "end" | "allDay">, word: Pick<Word, "went" | "start" | "end"> | null, evidence: readonly Pick<Evidence, "source" | "from" | "to">[]): Ran {
  if (plan.allDay !== null || word?.went === "no") return { start: plan.start, end: plan.end, startFrom: "plan", endFrom: "plan" };
  const span = lastsDays(plan) ? null : locationSpan(evidence);
  const latestStart = word?.end ?? Number.POSITIVE_INFINITY;
  const starts: Array<[number | null | undefined, TimeSource]> = [[word?.start, "word"], [span?.from, "location"], [plan.start, "plan"]];
  const [start, startFrom] = (starts.find(([at]) => typeof at === "number" && at <= latestStart) ?? [latestStart, "word"]) as [number, TimeSource];
  const ends: Array<[number | null | undefined, TimeSource]> = [[word?.end, "word"], [span?.to, "location"], [plan.end, "plan"]];
  const [end, endFrom] = (ends.find(([at]) => typeof at === "number" && at >= start) ?? [start, "start"]) as [number, TimeSource];
  return { start, end, startFrom, endFrom };
}

/** Each source of a time in words, as the Plans table and the drawer name it. */
export const TIME_SOURCE_WORDS: Record<TimeSource, string> = { word: "His word", location: "His location", plan: "As planned", start: "Its start" };

/** Where a plan's times came from, in words: "His location", "As planned", "His word, then as planned" (its start's, then its end's). */
export function timesFromWords(ran: Pick<Ran, "startFrom" | "endFrom">): string {
  if (ran.startFrom === ran.endFrom) return TIME_SOURCE_WORDS[ran.startFrom];
  return `${TIME_SOURCE_WORDS[ran.startFrom]}, then ${TIME_SOURCE_WORDS[ran.endFrom].toLowerCase()}`;
}

/** The mark on a confirmed plan's card whose times are partly or wholly the plan's: "Times as planned", "End as planned"; null for none. */
export function asPlannedMark(ran: Pick<Ran, "startFrom" | "endFrom">): string | null {
  if (ran.startFrom === "plan" && ran.endFrom === "plan") return "Times as planned";
  if (ran.startFrom === "plan") return "Start as planned";
  if (ran.endFrom === "plan") return "End as planned";
  return null;
}

const range = (from: number, to: number) => (from === to ? timeText(from) : `${timeText(from)}–${timeText(to)}`);

/**
 * When it ran, in a line, for a plan's drawer: "3:33 pm–5:19 pm, by his location (planned 1:30 pm–6:00 pm)", or, when
 * nothing but the plan times it, "1:30 pm–6:00 pm as planned: neither his word nor his location says when it ran".
 */
export function ranLine(plan: Pick<Plan, "start" | "end">, ran: Ran): string {
  if (ran.startFrom === "plan" && ran.endFrom === "plan") return `${range(ran.start, ran.end)} as planned: neither his word nor his location says when it ran`;
  return `${range(ran.start, ran.end)}, by ${timesFromWords(ran).toLowerCase()} (planned ${range(plan.start, plan.end)})`;
}
