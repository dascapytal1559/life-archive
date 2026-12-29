// Which of the day's plans were the same outing as a hangout he logged (run.ts), so the plan is folded into the hangout:
// the hangout's time and length stand, and the plan shows as part of it rather than as an entry of its own (the plans
// module's parts.ts; the Events calendar draws it inside the hangout's card). The captain (6 December 2026), of a lanterns
// plan on his calendar and the hangout he logged for the same evening: "these two are if parsed correctly is the same
// event. And what seems correct is the hangout event is correct and the Google Calendar event should be folded in to
// that." Before this nothing joined a plan to a hangout: the run read his hangouts only to attach photos to them
// (attach.ts), so a plan he went to and the hangout of it stood on his calendar as two events.
//
// A plan is part of a hangout when he did not miss it (no word of his that he missed it, and his phone not elsewhere
// through it), the hangout has a time and is one outing (at most MOST_OUTING_MS: never a trip), most of each is the
// other's (they overlap for at least MOST_SHARED of the plan's time, as the plans module says it ran, and of the
// hangout's: the captain, 7 December 2026, so a long plan is never swallowed by a short hangout, nor a dinner by the
// afternoon before it; a plan known only by its start, a moment, when that moment falls within the hangout: the captain,
// 8 December 2026, "ur call", on "Dinner with Ada" known only to start at 7 pm and the hangout with Ada from 6:45 pm), and
// either
//
// - **the same place**: his location had him at the plan's place (the plans module's rule's evidence: each stretch near
//   it, as it was, never the gaps between) for at least MOST_SHARED of the hangout, or, with no stretch of his location
//   near it during the hangout, a photograph of his was taken there during it; or
// - **the same people**: the plan's title or location names someone at the hangout (a word of the name the calendar
//   gives them, whole, of three letters or more).
//
// A plan the same outing as two hangouts is part of the one it overlaps the most, and at a tie (a moment overlaps
// nothing) of the shorter, the closer fit: "Dinner with Ada" at 7 pm joins the dinner with her from 6:45 pm, not the
// afternoon and evening with her and others around it (the captain, 9 December 2026, "ur call"). Plain rules over times,
// places and names; nothing here asks a model, and no name leaves the machine.

import { timeText, type CalendarRow } from "life-archive/sdk/server.ts";
import type { CheckedPlan, PlanPart } from "../services.ts";

/** The kind of a hangout's row in the calendar (friend map's). */
export const HANGOUT_ROW = "hangout";

/**
 * How much of each of a plan and a hangout the other must cover to be one outing: more than either alone (half of the
 * shorter would let an 8-hour plan be folded into the hour's lunch inside it), and no more, as a calendar's times are
 * what he meant, and a hangout's what he logged after.
 */
export const MOST_SHARED = 0.5;

/** The longest a hangout is one outing: a longer one (a trip's days together) holds plans of its own. */
export const MOST_OUTING_MS = 12 * 3_600_000;

/** The shortest word of a name that counts as naming them ("Al" is in too many titles). */
const LEAST_NAME = 3;

/** Whether `plan` is one he went to, or may have: not one he said he missed, nor one his phone was elsewhere through with no word that he went. */
const notMissed = (plan: CheckedPlan): boolean => plan.word?.went !== "no" && (plan.word?.went === "yes" || plan.rule !== "elsewhere");

/** A hangout he logged that is one outing at a time: its span. */
const outing = (row: CalendarRow): { at: number; end: number } | null =>
  row.kind === HANGOUT_ROW && row.atEnd !== null && row.atEnd > row.at && row.atEnd - row.at <= MOST_OUTING_MS ? { at: row.at, end: row.atEnd } : null;

/** How long a span lasts, ms. */
const lengthOf = (span: { at: number; end: number }): number => span.end - span.at;

/** How long [a, b] and [c, d] overlap, ms; 0 when they do not, or only touch. */
const overlap = (a: number, b: number, c: number, d: number): number => Math.max(0, Math.min(b, d) - Math.max(a, c));

/**
 * Whether the plan over [a, b] and the hangout over [c, d] are one span of time: they overlap for at least MOST_SHARED
 * of each, or, for a plan that is a moment (a === b: its end not known), that moment is within the hangout.
 */
const sameTime = (a: number, b: number, c: number, d: number): boolean => {
  if (a === b) return a >= c && a < d;
  const shared = overlap(a, b, c, d);
  return shared > 0 && shared >= MOST_SHARED * (b - a) && shared >= MOST_SHARED * (d - c);
};

/** How long the spans `spans` cover of [at, end], ms, a moment covered by two counted once. */
const covered = (spans: readonly { from: number; to: number }[], at: number, end: number): number => {
  let total = 0;
  let reached = at;
  for (const one of [...spans].sort((x, y) => x.from - y.from)) {
    const from = Math.max(one.from, reached);
    const to = Math.min(one.to, end);
    if (to > from) total += to - from;
    reached = Math.max(reached, to);
  }
  return total;
};

/** The words of some text, lower case: letters and digits, so "Claudia's" is "claudia", "s". */
const wordsOf = (text: string): string[] => (text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** The name of one of `names` that the words `text` say (a word of it, whole, of LEAST_NAME letters or more), or null. */
export function nameSaid(text: string, names: readonly string[]): string | null {
  const said = new Set(wordsOf(text));
  return names.find((name) => wordsOf(name).some((word) => [...word].length >= LEAST_NAME && said.has(word))) ?? null;
}

/** "6:21 pm–9:44 pm": a span as the plans module says one. */
const spanText = (at: number, end: number): string => `${timeText(at)}–${timeText(end)}`;

/** A hangout in a few words: "the hangout with Cleo at 6:21 pm". */
const hangoutWhat = (at: number, names: readonly string[]): string => `the hangout${names.length > 0 ? ` with ${names.join(", ")}` : ""} at ${timeText(at)}`;

/**
 * Why `plan` is the same outing as the hangout over [at, end] with the people `names`, or null when it is not: the
 * same place (his location or photographs at its place during the hangout) first, then the same people.
 */
export function sameOuting(plan: CheckedPlan, at: number, end: number, names: readonly string[]): string | null {
  if (!sameTime(plan.start, plan.end, at, end)) return null;
  if (plan.place !== null) {
    // Where he was: each stretch his location had him near the place; else his photographs, by the first and last
    // taken there (each a moment he was there), never the span between them.
    const near = plan.evidence.filter((one) => one.source !== "photos" && overlap(one.from, one.to, at, end) > 0);
    const photographed = plan.evidence.filter((one) => one.source === "photos" && [one.from, one.to].some((taken) => taken >= at && taken < end));
    const there = near.length > 0 ? (covered(near, at, end) >= MOST_SHARED * (end - at) ? near : []) : photographed;
    if (there.length > 0) return `at ${plan.place.label} through the hangout (${spanText(at, end)}): ${there.map((one) => one.words).join("; ")}`;
  }
  const named = nameSaid(`${plan.title} ${plan.location}`, names);
  return named === null ? null : `its ${nameSaid(plan.title, [named]) === null ? "location" : "title"} names ${named}, who was at the hangout (${spanText(at, end)})`;
}

/**
 * The parts of the day's plans (`plans`, checked) that were the same outing as one of the hangouts among `spans` (the
 * day's hangouts and calls as the calendar holds them), each with the hangout's key, it in a few words, and why;
 * `named` the names of a hangout's people (the calendar's peopleNamed).
 */
export function outingsOf(plans: readonly CheckedPlan[], spans: readonly CalendarRow[], named: (row: CalendarRow) => Record<number, string>): PlanPart[] {
  const hangouts = spans.flatMap((row) => {
    const span = outing(row);
    if (span === null) return [];
    const names = named(row);
    return [{ row, ...span, names: row.people.flatMap((id) => (names[id] === undefined ? [] : [names[id]])) }];
  });
  if (hangouts.length === 0) return [];
  return plans.flatMap((plan) => {
    if (plan.lastsDays || !notMissed(plan)) return [];
    const found = hangouts
      .map((hangout) => ({ hangout, why: sameOuting(plan, hangout.at, hangout.end, hangout.names), shared: overlap(plan.start, plan.end, hangout.at, hangout.end) }))
      .filter((one) => one.why !== null)
      .sort((a, b) => b.shared - a.shared || lengthOf(a.hangout) - lengthOf(b.hangout) || a.hangout.at - b.hangout.at)[0];
    if (found === undefined) return [];
    const { row, at, names } = found.hangout;
    return [{ planId: plan.id, event: { module: row.module, origin: row.origin, nativeId: row.nativeId }, what: hangoutWhat(at, names), why: found.why! }];
  });
}
