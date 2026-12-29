// Where a plan stands on the archive's calendar: the captain (5 December 2026), "by default the archive calendar is a
// record of history and Google calendar is more of like a planning for the future, so we should only include things in
// our archive calendar that we have verified", and "for it to be a confirmed event, it needs at least two of these":
// his journal, his calendar, his photos and his location. "If Google calendar has an event and we're not able to
// confirm it, going forward, show it as the dotted unproven event, but only from now on, let's not litter our history
// with it."
//
// The sources of a plan (its support): the plan itself on his calendar, always; his word that he went (his journal's,
// or what he told an agent: words.ts); his location history, when its latest check found him there through it; his
// photographs, when it found one of his taken there (kept.ts, corroborate.ts); and another event of his it is part of,
// the same outing (parts.ts: a hangout he logged, as the day reconcile found it). Its standing:
//
//   confirmed  two sources or more, so the plan and at least one other, and he did not say he missed it: an event
//   missed     he said he did not go, or, with no word that he went, his location history had him elsewhere all through
//   unproven   neither, on a day from `unprovenFrom` on (the day the archive began showing unproven plans)
//   planned    neither, on a day before it: only a plan, which his history leaves out
//
// A calendar settings.json's `plans.backedOnly` names shows its events only once backed: one nothing supports but the
// calendar is `planned` whatever its day, so it is left out rather than dotted (leftOut), unless that calendar asks for
// its upcoming ones dotted and it has not ended yet.
//
// The calendar shows the confirmed and the unproven unless asked for his whole Google calendar (../calendarKind.ts).

import type { Plan } from "./plans.ts";
import type { KeptCheck } from "./kept.ts";
import { planWords } from "./corroborate.ts";
import type { Part } from "./parts.ts";
import { wordLine, type Word } from "./words.ts";

export const STANDINGS = ["confirmed", "unproven", "missed", "planned"] as const;
export type Standing = (typeof STANDINGS)[number];

/** A source that supports a plan, and what it says. */
export interface Support {
  source: "calendar" | "journal" | "told" | "location" | "photos" | "part";
  words: string;
}

/** Each source in words, as the drawer names it. */
export const SUPPORT_WORDS: Record<Support["source"], string> = { calendar: "His calendar", journal: "His journal", told: "His word", location: "His location", photos: "His photos", part: "Part of" };

/** A calendar whose events show only once backed (settings.ts): its name or Google's id for it, and what one still to end does, left out when unsaid. */
export interface BackedOnly {
  readonly calendar: string;
  readonly upcoming?: "hide" | "dotted";
}

const sameCalendar = (one: string, other: string): boolean => one.trim().toLowerCase() === other.trim().toLowerCase();

/** The rule of `backedOnly` that `calendar` (its name, and Google's id for it) falls under; null for none. */
export const backedOnlyOf = (backedOnly: readonly BackedOnly[], calendar: { readonly id: string; readonly name: string }): BackedOnly | null =>
  backedOnly.find((one) => sameCalendar(one.calendar, calendar.name) || sameCalendar(one.calendar, calendar.id)) ?? null;

/** Whether `plan`, should nothing back it, is left out at `now` rather than shown dotted, by its calendar's rule. */
export function leftOut(backedOnly: readonly BackedOnly[], plan: Pick<Plan, "calendar" | "calendarName" | "end">, now: number): boolean {
  const rule = backedOnlyOf(backedOnly, { id: plan.calendar, name: plan.calendarName });
  return rule !== null && (rule.upcoming !== "dotted" || plan.end <= now);
}

/** The day a plan is on, as the calendar has it: an all-day one's first day, else its start's date. */
export type PlanDay = string;

/** Where `plan`, on day `day`, stands, with his word on it, its latest check and the event it is part of, and what supports it; `out`, whether it is left out should nothing back it (leftOut). */
export function standingOf(plan: Plan, day: PlanDay, word: Word | null, check: KeptCheck | null, part: Part | null, unprovenFrom: string, out = false): { standing: Standing; support: Support[] } {
  const support: Support[] = [{ source: "calendar", words: `calendar: ${planWords(plan, null)}` }];
  if (word?.went === "yes") support.push({ source: word.source === "journal" ? "journal" : "told", words: wordLine(word) });
  const location = check?.evidence.filter((one) => one.source !== "photos") ?? [];
  if (location.length > 0) support.push({ source: "location", words: location.map((one) => one.words).join("; ") });
  for (const photos of check?.evidence.filter((one) => one.source === "photos") ?? []) support.push({ source: "photos", words: photos.words });
  if (part !== null) support.push({ source: "part", words: `${part.what}: ${part.why}` });
  const missed = word?.went === "no" || (word?.went !== "yes" && check?.rule === "elsewhere");
  const standing: Standing = missed ? "missed" : support.length >= 2 ? "confirmed" : !out && day >= unprovenFrom ? "unproven" : "planned";
  return { standing, support };
}
