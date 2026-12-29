// Whether he went to a plan, as he says it in the plan's drawer (../viewer/Went.tsx): each press kept as his word
// (words.ts) by BY_PAGE, the latest he said winning as any word does. Undo takes his last press back, so what he said
// before it, in his journal or to an agent, is his word again. Nothing is asked of a plan yet to begin.

import type { DatabaseSync } from "node:sqlite";
import type { WentAnswer } from "../wire.ts";
import { onCalendar, planNumbered } from "./plans.ts";
import { BY_PAGE, forgetWord, keepWord, wordsOn } from "./words.ts";

const PRESSED = { yes: "I went", no: "Did not go" } as const;

/** Whether he says he went to the plan numbered `id`, and where he said so, at `now`. */
export function wentOf(db: DatabaseSync, id: number, now: number): WentAnswer {
  const plan = planNumbered(db, id);
  if (plan === null || plan.gone || !onCalendar(plan) || plan.start > now) return { said: null };
  const word = wordsOn(db, [id]).get(id);
  if (word === undefined) return { said: { went: null, by: null, journalDay: null } };
  return { said: { went: word.went, by: word.source === "journal" ? "journal" : word.keptBy === BY_PAGE ? "page" : "agent", journalDay: word.journalDay } };
}

/** Keeps that he went to the plan numbered `id`, or did not, as he pressed it at `now`; whether there was a plan to say it of. */
export function press(db: DatabaseSync, id: number, went: "yes" | "no", now: number): boolean {
  const { said } = wentOf(db, id, now);
  if (said === null) return false;
  if (said.by !== "page" || said.went !== went) keepWord(db, { planId: id, went, start: null, end: null, words: PRESSED[went], source: "agent", journalDay: null, saidAt: now, keptBy: BY_PAGE, keptAt: now });
  return true;
}

/** Takes back his last press on the plan numbered `id`, while it is his word on it; whether it was. */
export function takeBack(db: DatabaseSync, id: number): boolean {
  const word = wordsOn(db, [id]).get(id);
  if (word === undefined || word.keptBy !== BY_PAGE) return false;
  forgetWord(db, word.id);
  return true;
}
