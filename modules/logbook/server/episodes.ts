// The episodes of a medical report (logbook.ts's kind medical_reporting): what he felt each time, in the order he told
// them, kept as JSON beside the note that holds his whole report. Each says its symptoms, when it was in his own words,
// and a day or a time only where he gave one, so an episode he put no day on stays without one, never with a guess.
// Nothing here says a cause or a diagnosis: there is no field for one.

import { calendarDayOf, isDay } from "life-archive/sdk/server.ts";

/** One episode as kept: null for what he did not say. */
export interface Episode {
  /** What he felt, each in a plain word or two. */
  readonly symptoms: readonly string[];
  /** When it was, copied from his words in the report's note. */
  readonly when: string | null;
  /** The archive's day it was. */
  readonly day: string | null;
  /** Its time, HH:MM; with no day when he gave a time alone. */
  readonly time: string | null;
}

/** An episode as it is told: what he did not say left out. */
export interface ToldEpisode {
  readonly symptoms: readonly string[];
  readonly when?: string;
  readonly day?: string;
  readonly time?: string;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** `episodes` as the logbook keeps them, in the order given. The same episodes always make the same text, which an edit compares. */
export const episodesText = (episodes: readonly ToldEpisode[]): string =>
  JSON.stringify(episodes.map(({ symptoms, when, day, time }): Episode => ({ symptoms: symptoms.map((one) => one.trim()), when: when ?? null, day: day ?? null, time: time?.padStart(5, "0") ?? null })));

/** The episodes `text` keeps; none for an entry of another kind (null). */
export const episodesOf = (text: string | null): readonly Episode[] => (text === null ? [] : (JSON.parse(text) as Episode[]));

/**
 * Why a medical report of `note` and `episodes` cannot be kept at `now`, or null when it can. It names an episode by its
 * place, never by a word of it: a refusal is kept where the asker's transcript is.
 */
export function reportProblem(note: string, episodes: readonly Episode[], now: number): string | null {
  if (note.trim() === "") return "a medical report keeps his whole words as its note";
  if (episodes.length === 0) return "a medical report has at least one episode, each with its symptoms";
  for (const [i, { symptoms, when, day, time }] of episodes.entries()) {
    const which = `episode ${i + 1}`;
    if (symptoms.length === 0 || symptoms.some((one) => one === "")) return `${which} needs what he felt (symptoms), none of them empty`;
    if (when !== null && (when.trim() === "" || !note.includes(when))) return `${which}'s \`when\` is not in the note: copy it exactly from his words there, or leave it out`;
    if (day !== null && !isDay(day)) return `${which}'s day is no day of the calendar`;
    if (day !== null && day > calendarDayOf(now)) return `${which}'s day is after today`;
    if (time !== null && !CLOCK.test(time)) return `${which}'s time is no time of day`;
  }
  return null;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Whether `text` holds any of `words` (words or phrases), whatever their case, where a word of it begins: "dizz" finds "dizzy", "ache" not "headache". */
export function holdsAny(text: string, words: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return words.some((word) => {
    const sought = word.toLowerCase();
    for (let at = lower.indexOf(sought); at !== -1; at = lower.indexOf(sought, at + 1)) {
      if (at === 0 || !LETTER_OR_DIGIT.test(lower[at - 1]!)) return true;
    }
    return false;
  });
}
