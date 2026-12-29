// A run and a conflict as the page, the command and the agents are told them (wire.ts's DayRunShown, ConflictShown):
// one way of saying each, for the routes (http.ts), the dry run (dryRun.ts) and the tools (agents.ts) alike, in the
// voice of whoever reads it (Voice): his page speaks to him ("from your journal"), a command and an agent of him.

import { timeOfDay, type ModuleCalendar } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { ConflictShown, DayRunShown } from "../wire.ts";
import { rowLabel, rowUntimed } from "./rows.ts";
import { dayDone } from "./schedule.ts";
import type { DayRun, FoundConflict } from "./store.ts";

/** A run as it is shown: its counts and what it read, and whether its day is done. */
export function runShown(run: DayRun): DayRunShown {
  const { fingerprint: _fingerprint, failures: _failures, checkedAt: _checkedAt, ...shown } = run;
  return { ...shown, done: dayDone(run) };
}

/**
 * An event's label and time as the calendar holds it now (rowLabel); `there` false when it is gone. Rows carry no
 * content, so this reads none.
 */
export function eventNow(calendar: Pick<ModuleCalendar, "rowsAt">, entry: EntryKey): { label: string; at: number | null; there: boolean } {
  const row = calendar.rowsAt([{ ...entry }])[0];
  if (!row) return { label: "An event no longer on the calendar", at: null, there: false };
  return { label: rowLabel(row), at: rowUntimed(row) ? null : row.at, there: true };
}

const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/**
 * Whose reader a conflict is worded for: `you`, his own page, which speaks to him throughout ("your journal"); `him`,
 * an agent or the command line, which speak of him ("his journal").
 */
export type Voice = "you" | "him";

/** The words that differ by voice. What a run kept of a plan in words (a conflict's `data`: plans.ts) is of him in both. */
const SAID = {
  you: { journal: "your journal", agent: "your words to an agent", logged: "you logged it as", calendar: "your calendar", went: "You went", missed: "You missed it", described: "you described" },
  him: { journal: "his journal", agent: "his words to an agent", logged: "he logged it as", calendar: "his calendar", went: "He went", missed: "He missed it", described: "he described" },
} as const;

/**
 * A conflict as it is shown, but for its id: what he said, what the data says, the two answers, and its photos, in
 * `voice`. `label` names an event on the calendar now; `thumb` where his pages fetch a photo's small picture (null
 * when not loaded).
 */
export function conflictShown(one: FoundConflict, label: (entry: EntryKey) => string, thumb: (id: string) => string | null, voice: Voice): Omit<ConflictShown, "id"> {
  const photos = one.photos.map((photo) => ({ id: photo.uuid, taken: photo.taken, thumb: thumb(photo.uuid) }));
  const said = SAID[voice];
  if (one.kind === "plan") {
    const where = one.told.source === "journal" ? said.journal : said.agent;
    return {
      kind: "plan",
      said: `${one.told.went === "yes" ? "Went to" : "Missed"} ${label(one.event) || one.title} (${where}: "${one.told.words}")`,
      data: one.data,
      answers: [{ answer: "went", label: said.went }, { answer: "missed", label: said.missed }],
      photos,
      event: one.event,
    };
  }
  const told = one.told;
  const first = Math.min(...one.photos.map((photo) => photo.taken));
  const what = told.dish || told.food || told.meal;
  return {
    kind: "meal",
    said: `${capital(told.meal)}: ${what} (${told.entry === null ? `from ${said.journal}` : `${said.logged} "${label(told.entry)}"`})`,
    data: `${one.photos.length} photo${one.photos.length === 1 ? "" : "s"} of a ${one.meal} from ${timeOfDay(first)} that do not look like it${one.event === null ? "" : ` ("${label(one.event) || one.title}" on ${said.calendar})`}`,
    answers: [{ answer: "one", label: `One meal: the photos are of the ${told.meal} ${said.described}` }, { answer: "two", label: `Two meals: the photos are a ${one.meal} of their own` }],
    photos,
    event: one.event,
  };
}
