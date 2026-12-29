// His word on a plan (db.ts's plan_word): the captain (5 December 2026), of a talk on his calendar his journal said he
// slept through: "I think the journal parsing also needs to help me correct events." A plan is what he meant to do;
// what he says of it, in his journal (the day reconcile reads it: modules/reconcile/) or to an agent (the plans_word
// tool), is what happened, and it wins over what the archive worked out from his location and photographs
// (corroborate.ts): a plan he says he went to is `went`, one he says he missed is `missed`, whatever his phone says.
//
// Each word keeps his own words, verbatim, where they came from (his journal of a day, or an agent he told) and when he
// said them. The two buttons in a plan's drawer keep one the same way, by BY_PAGE (went.ts). His word on a plan is the latest he said of each thing: whether he went, from the latest word that says
// so (its words, where and when it was said), and when it ran, both its times together from the latest word that gives
// any (one that gives only when it began says nothing of an end an older word gave). A word that gives only a time says
// he went, since a plan he missed did not run, whatever he said before it; after one that says he went itself, that
// one's words stay his word that he did. A start he gives (HH:MM) is the one nearest the plan's start, an end the one
// nearest its end (the SDK's wallClockNear).
// Every word is kept, and an agent's can be taken back (forgetWord), which leaves the one before it his word again.
//
// A word is of the day the plan was on when he said it. When Google moves the plan to another day, the words said of it
// are set aside (moved, below): kept with the day they were of (plan_word's `about_day`) and not read, so the plan is
// judged afresh on its new day, and they are his word again should it move back. A plan given another time on the same
// day keeps its words, but a time he gave outside its new times goes (the captain, 9 December 2026).

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dayKey, timeText } from "life-archive/sdk/server.ts";
import type { Checked } from "./corroborate.ts";

/** Who kept a word he pressed in a plan's drawer: his own hand. */
export const BY_PAGE = "page";

/** Whether he went: yes, no, or he did not say so (a word that only says when it began or ended for him). */
export type Went = "yes" | "no" | null;

/** His word on a plan. */
export interface Word {
  id: number;
  planId: number;
  went: Went;
  /** When it began for him, and when it ended (ms), each null when he did not say. */
  start: number | null;
  end: number | null;
  /** His words, verbatim. */
  words: string;
  source: "journal" | "agent";
  /** The journal's day it was read from; null for one an agent was told. */
  journalDay: string | null;
  /** When he said it: his message's arrival, or when he recorded what his journal tells (when it was written, with no recording). */
  saidAt: number;
  /** Which agent kept it, the day reconcile, which reads his journal, or BY_PAGE. */
  keptBy: string;
  keptAt: number;
}

/** A word to keep. */
export type NewWord = Omit<Word, "id">;

/** His word on a plan as his words together make it (wordOf): it always says whether he went. */
export interface SettledWord extends Word {
  went: "yes" | "no";
}

const COLUMNS = `id, plan_id AS planId, went, start_at AS start, end_at AS end, words, source, journal_day AS journalDay,
  said_at AS saidAt, kept_by AS keptBy, kept_at AS keptAt`;

/** Why a word cannot be kept, or null: it says something, and an end it gives is not before its start. */
export function unkeepable(word: Pick<NewWord, "went" | "start" | "end" | "words">): string | null {
  if (!word.words.trim()) return "his words are the word: give them, verbatim";
  if (word.went === null && word.start === null && word.end === null) return "a word says whether he went, or when it began or ended for him";
  if (word.start !== null && word.end !== null && word.end < word.start) return "it cannot end before it began";
  return null;
}

/** Keeps `word`, answering it with its number. */
export function keepWord(db: DatabaseSync, word: NewWord): Word {
  const id = Number(
    db.prepare("INSERT INTO plan_word (plan_id, went, start_at, end_at, words, source, journal_day, said_at, kept_by, kept_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(word.planId, word.went, word.start, word.end, word.words, word.source, word.journalDay, word.saidAt, word.keptBy, word.keptAt).lastInsertRowid,
  );
  return { id, ...word };
}

/** The word numbered `id`, or null. */
export const wordNumbered = (db: DatabaseSync, id: number): Word | null => (db.prepare(`SELECT ${COLUMNS} FROM plan_word WHERE id = ?`).get(id) as Word | undefined) ?? null;

/** Takes word `id` back, answering it, or null when there is none of that number. */
export function forgetWord(db: DatabaseSync, id: number): Word | null {
  const word = wordNumbered(db, id);
  if (word) db.prepare("DELETE FROM plan_word WHERE id = ?").run(id);
  return word;
}

/** The day a plan is on as his calendar has it: an all-day one's first day, else its start's date. */
export const plannedDay = (plan: { start: number; startDay: string | null }): string => plan.startDay ?? dayKey(plan.start);

/** His words on the plans `ids` that are of the day each is on now (those set aside left out), the earliest said first. */
function inForce(db: DatabaseSync, ids: readonly number[]): Word[] {
  if (ids.length === 0) return [];
  const rows = db.prepare(
    `SELECT w.*, p.start_at AS plannedStart, p.start_day AS startDay
     FROM (SELECT ${COLUMNS}, about_day AS about FROM plan_word WHERE plan_id IN (SELECT value FROM json_each(?))) AS w
     JOIN plan p ON p.id = w.planId ORDER BY w.saidAt, w.id`,
  ).all(JSON.stringify(ids)) as unknown as Array<Word & { about: string | null; plannedStart: number; startDay: string | null }>;
  return rows.flatMap(({ about, plannedStart, startDay, ...word }) => (about === null || about === plannedDay({ start: plannedStart, startDay }) ? [word] : []));
}

/** His word on a plan, of his words on it (the earliest said first, the last kept of two said at once last); null for none. See the top. */
function wordOf(words: readonly Word[]): SettledWord | null {
  let went: SettledWord | null = null;
  let timed: Word | null = null;
  // Whether he said himself that he went, which a later word of only a time never takes the place of.
  let saidWent = false;
  for (const word of words) {
    if (word.went !== null || !saidWent) went = { ...word, went: word.went ?? "yes" };
    if (word.went !== null) saidWent = word.went === "yes";
    if (word.start !== null || word.end !== null) timed = word;
  }
  return went === null ? null : { ...went, start: timed?.start ?? null, end: timed?.end ?? null };
}

/** His words on some plans as a reading of his journals would leave them: those numbered `without` taken back, and `words` kept. */
export interface WouldSay {
  readonly without: ReadonlySet<number>;
  readonly words: readonly NewWord[];
}

/**
 * His word on each of the plans `ids` that has one (wordOf); with `would`, as it would be were its words kept and
 * taken back, so what a dry run shows is what the real run keeps.
 */
export function wordsOn(db: DatabaseSync, ids: readonly number[], would?: WouldSay): Map<number, SettledWord> {
  const kept = inForce(db, ids).filter((word) => !would?.without.has(word.id));
  // Numbered after every word kept, as they would be once kept.
  const added = (would?.words ?? []).filter((word) => ids.includes(word.planId)).map((word, at): Word => ({ id: Number.MAX_SAFE_INTEGER - (would?.words.length ?? 0) + at, ...word }));
  const words = [...kept, ...added].sort((a, b) => a.saidAt - b.saidAt || a.id - b.id);
  return new Map(ids.flatMap((planId) => {
    const word = wordOf(words.filter((one) => one.planId === planId));
    return word === null ? [] : [[planId, word] as const];
  }));
}

/** His words on each of `ids` that are of the day it is on now, each verbatim, the latest first; never a button he pressed, whose words name no venue to look up. */
export function hisWordsOn(db: DatabaseSync, ids: readonly number[]): Map<number, string[]> {
  const words = new Map<number, string[]>();
  for (const word of inForce(db, ids).reverse()) {
    if (word.keptBy !== BY_PAGE && !words.get(word.planId)?.includes(word.words)) words.set(word.planId, [...(words.get(word.planId) ?? []), word.words]);
  }
  return words;
}

/** What his journal said of each of `ids` that is of the day it is on now, those set aside left out. */
export const journalWordsOn = (db: DatabaseSync, ids: readonly number[]): Word[] => inForce(db, ids).filter((word) => word.source === "journal");

/**
 * Google gave plan `planId` other times (`now`, already kept) than it had (`was`): on another day, the words said of the
 * day it was on are set aside; on any day, a time he gave outside its new times goes, a word of nothing else left
 * saying he went. See the top.
 */
export function moved(db: DatabaseSync, planId: number, was: { start: number; startDay: string | null }, now: { start: number; end: number; startDay: string | null }): void {
  const from = plannedDay(was);
  if (from !== plannedDay(now)) db.prepare("UPDATE plan_word SET about_day = ? WHERE plan_id = ? AND about_day IS NULL").run(from, planId);
  const within = (at: number | null) => (at !== null && at >= now.start && at <= now.end ? at : null);
  const retime = db.prepare("UPDATE plan_word SET went = ?, start_at = ?, end_at = ? WHERE id = ?");
  for (const word of inForce(db, [planId])) {
    const start = within(word.start);
    const end = within(word.end);
    if (start !== word.start || end !== word.end) retime.run(word.went ?? "yes", start, end, word.id);
  }
}

/**
 * His words on a plan as one stamp, whatever their order: '' for none, else their SHA-256. A look for a plan's venue
 * that found none is kept with it, so words he says of it later have it looked for again (checks.ts's lookStands).
 */
export const wordsStamp = (words: readonly string[]): string =>
  words.length === 0 ? "" : createHash("sha256").update(JSON.stringify([...new Set(words)].sort())).digest("hex");

/** Where a word came from, in words: "his journal of 2026-12-04", "what he told albert", "what he pressed in its drawer". */
export const sourceWords = (word: Pick<Word, "source" | "journalDay" | "keptBy">): string =>
  word.source === "journal" ? `his journal of ${word.journalDay}` : word.keptBy === BY_PAGE ? "what he pressed in its drawer" : `what he told ${word.keptBy}`;

/** When it began and ended for him, in words ("from 12:10 pm", "11:30 am–12:15 pm"); null when he said neither. */
export function timesWords(word: Pick<Word, "start" | "end">): string | null {
  if (word.start !== null && word.end !== null) return `${timeText(word.start)}–${timeText(word.end)}`;
  if (word.start !== null) return `from ${timeText(word.start)}`;
  if (word.end !== null) return `until ${timeText(word.end)}`;
  return null;
}

/** His word in a line: "his journal of 2026-12-04: missed it, “Slept through the talk.”". */
export function wordLine(word: Word): string {
  const went = word.went === "yes" ? "went" : word.went === "no" ? "missed it" : null;
  const said = [went, timesWords(word)].filter((part) => part !== null).join(", ");
  return `${sourceWords(word)}: ${said}, “${word.words}”`;
}

/**
 * A plan as checked, with his word on it: one he says he went to is `went`, one he says he missed is `missed`, whatever
 * the other sources said (their evidence kept beside it).
 */
export function heard(checked: Checked, word: SettledWord | null): Checked & { word: SettledWord | null; rule: Checked["verdict"]; ruleWhy: Checked["why"] } {
  const rule = checked.verdict;
  const ruleWhy = checked.why;
  if (word === null) return { ...checked, word, rule, ruleWhy };
  const line = `${checked.line}; ${wordLine(word)}`;
  if (word.went === "yes") return { ...checked, verdict: "went", why: null, line, word, rule, ruleWhy };
  return { ...checked, verdict: "missed", why: `he says he did not go (${sourceWords(word)})`, line, word, rule, ruleWhy };
}

