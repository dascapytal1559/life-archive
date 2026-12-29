// What kind of recording a voice memo is: a conversation (a class, a meeting, a GP visit, a call), transcribed with
// each turn given its speaker, or a monologue (a journal), transcribed as before. Every memo gets one kind, never
// "unclear": a title the captain gives it on his phone that names a kind of conversation, a person, or a journal
// decides it outright; otherwise it is a score, the sum of the evidence of each signal (above zero, a conversation):
//
// - the speaker check: the diarizer's stretches over the whole recording, and how long voices other than the main one
//   talk. Not their share: a teacher talks nearly all of a two-hour class, and the far side of a call on the Mac's
//   speakers is barely heard, so the second voice can have a few percent of the talk. The seconds of other voices, on
//   a log scale: none at all is the full weight toward a monologue (a journal has not a second of another voice), a
//   few seconds says nothing either way, a minute or more is the full weight toward a conversation;
// - its length: over an hour leans conversation as strongly as clear other voices do (journals run shorter; classes
//   and calls longer); shorter leans monologue a little;
// - its weekday, for a long one: a long recording on a day something is held (a weekly class) leans conversation;
// - the place its title names: Voice Memos names a memo for where it was made ("Example Park 4"), so a clinic leans
//   conversation and the owner's usual walking places lean monologue.
//
// The words, places, weekdays and weights are the owner's own (settings.json's `journal.recordingKinds`, the module's
// README); their defaults name no one's places and no one's days. Pure, so tests hold it; nothing here reads a word
// of a recording, only its title, start, length and the diarizer's stretches (speaker numbers and times).

import { Schema, type SpeakerSegment as Stretch, type Speakers, TIME_ZONE } from "life-archive/sdk/server.ts";

export type Kind = "conversation" | "monologue";

/** One signal's evidence: its points (above zero, toward a conversation; null when it said nothing) and why, in words. */
export interface Signal {
  signal: "title" | "speakers" | "length" | "weekday" | "place";
  points: number | null;
  said: string;
}

/** A recording's kind as decided: by its title outright, or by the score of its signals. */
export interface KindCall {
  kind: Kind;
  /** The sum of the signals' points, to two places; null when the title decided it. */
  score: number | null;
  decidedBy: "title" | "score";
  signals: Signal[];
}

const Weekday = Schema.Literals(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
const Weight = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 }));
const Words = Schema.Array(Schema.String.check(Schema.isMinLength(1)));

/** settings.json's `journal.recordingKinds`: every key optional, each at its default (DEFAULT_KINDS) when left out. */
export const KindSettingsSchema = Schema.Struct({
  conversationWords: Schema.optionalKey(Words),
  monologueWords: Schema.optionalKey(Words),
  people: Schema.optionalKey(Words),
  conversationPlaces: Schema.optionalKey(Words),
  monologuePlaces: Schema.optionalKey(Words),
  longWeekdays: Schema.optionalKey(Schema.Array(Schema.Struct({ day: Weekday, why: Schema.optionalKey(Schema.String) }))),
  longSeconds: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0))),
  otherVoiceSeconds: Schema.optionalKey(Schema.Struct({
    neutral: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0))),
    full: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0))),
  })),
  weights: Schema.optionalKey(Schema.Struct({
    speakers: Schema.optionalKey(Weight),
    long: Schema.optionalKey(Weight),
    short: Schema.optionalKey(Weight),
    longWeekday: Schema.optionalKey(Weight),
    place: Schema.optionalKey(Weight),
  })),
});

export interface KindSettings {
  /** A title with one of these words is a conversation, outright: a kind he typed ("call", "meeting", "class"). */
  conversationWords: readonly string[];
  /** A title with one of these words is a monologue, outright. */
  monologueWords: readonly string[];
  /** A title naming one of these people is a conversation, outright. */
  people: readonly string[];
  /** Places whose name in a title leans conversation (a clinic, a hospital). */
  conversationPlaces: readonly string[];
  /** Places whose name in a title leans monologue (where he walks and journals). */
  monologuePlaces: readonly string[];
  /** Weekdays a long recording leans conversation on (a weekly class), each with why. */
  longWeekdays: ReadonlyArray<{ day: string; why?: string }>;
  /** Longer than this, in seconds, is long. */
  longSeconds: number;
  /**
   * The speaker check, in seconds of talk by voices other than the main one: `neutral` says nothing either way, `full`
   * or more is its full weight toward a conversation; none at all is its full weight toward a monologue.
   */
  otherVoiceSeconds: { neutral: number; full: number };
  weights: { speakers: number; long: number; short: number; longWeekday: number; place: number };
}

/**
 * The defaults: words anyone might type for a kind, and no places, people or weekdays (those are the owner's to
 * name). The weights were set against the owner's own past recordings (calibrated 13 November 2026, the README's
 * "Conversations and monologues"): no other voice at all, or a minute of them, is as strong as a recording over an
 * hour; a place he names is weaker, and the weekday a nudge.
 */
export const DEFAULT_KINDS: KindSettings = {
  conversationWords: ["call", "meeting", "class", "appointment", "interview", "conversation", "consult", "lesson", "lecture"],
  monologueWords: ["journal", "diary", "monologue"],
  people: [],
  conversationPlaces: [],
  monologuePlaces: [],
  longWeekdays: [],
  longSeconds: 3600,
  otherVoiceSeconds: { neutral: 5, full: 60 },
  weights: { speakers: 3, long: 3, short: 0.5, longWeekday: 1, place: 1.5 },
};

/** The settings as written over the defaults: a key left out keeps its default. */
export function kindSettings(written: typeof KindSettingsSchema.Type | undefined): KindSettings {
  if (!written) return DEFAULT_KINDS;
  const { weights, otherVoiceSeconds, ...words } = written;
  return { ...DEFAULT_KINDS, ...words, otherVoiceSeconds: { ...DEFAULT_KINDS.otherVoiceSeconds, ...otherVoiceSeconds }, weights: { ...DEFAULT_KINDS.weights, ...weights } };
}

/** The first of `names` the title holds as a whole word or words, ignoring case; null when none. */
export function named(title: string, names: readonly string[]): string | null {
  for (const name of names) {
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    if (escaped && new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(title)) return name;
  }
  return null;
}

/** Each speaker's seconds of talk, the most first. */
export function talk(stretches: readonly Stretch[]): Array<{ speaker: number; seconds: number }> {
  const by = new Map<number, number>();
  for (const s of stretches) by.set(s.speaker, (by.get(s.speaker) ?? 0) + Math.max(0, s.end - s.start));
  return [...by].map(([speaker, seconds]) => ({ speaker, seconds })).sort((a, b) => b.seconds - a.seconds || a.speaker - b.speaker);
}

/** The speaker check: how many voices, and the seconds of talk by every voice but the main one (0 for one voice). */
export function speakerCheck(stretches: readonly Stretch[]): { speakers: number; otherSeconds: number; talkSeconds: number } {
  const each = talk(stretches);
  const total = each.reduce((sum, s) => sum + s.seconds, 0);
  return { speakers: each.length, otherSeconds: total - (each[0]?.seconds ?? 0), talkSeconds: total };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const hours = (seconds: number) => (seconds >= 3600 ? `${round2(seconds / 3600)} h` : `${Math.round(seconds / 60)} min`);
const weekdayOf = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, weekday: "long" });

/**
 * The speaker check's points from the seconds other voices talk, on a log scale: none at all, the full weight toward a
 * monologue; `neutral` seconds, nothing; `full` seconds or more, the full weight toward a conversation.
 */
export function speakerPoints(otherSeconds: number, settings: KindSettings): number {
  const { neutral, full } = settings.otherVoiceSeconds;
  const toward = otherSeconds <= 0 ? -1 : Math.log(otherSeconds / neutral) / Math.log(Math.max(full, neutral * 1.01) / neutral);
  return Math.max(-1, Math.min(1, toward)) * settings.weights.speakers;
}

/**
 * The recording's kind, from its title (Voice Memos'; null when it has none), when it began, its length and the
 * diarizer's stretches over it.
 */
export function recordingKind(input: { title: string | null; startedAt: number; seconds: number; speakers: Speakers }, settings: KindSettings = DEFAULT_KINDS): KindCall {
  const title = input.title?.trim() ?? "";
  const person = title ? named(title, settings.people) : null;
  const conversationWord = title ? named(title, settings.conversationWords) : null;
  if (person || conversationWord) {
    const said = person ? `the title names ${person}, so a conversation` : `the title says "${conversationWord}", so a conversation`;
    return { kind: "conversation", score: null, decidedBy: "title", signals: [{ signal: "title", points: null, said }] };
  }
  const monologueWord = title ? named(title, settings.monologueWords) : null;
  if (monologueWord) {
    return { kind: "monologue", score: null, decidedBy: "title", signals: [{ signal: "title", points: null, said: `the title says "${monologueWord}", so a monologue` }] };
  }

  const signals: Signal[] = [];
  if ("none" in input.speakers) {
    signals.push({ signal: "speakers", points: null, said: `no speaker check: ${input.speakers.none}` });
  } else {
    const check = speakerCheck(input.speakers);
    const { neutral, full } = settings.otherVoiceSeconds;
    signals.push(check.speakers === 0
      ? { signal: "speakers", points: null, said: "no speaker check: the diarizer heard no one" }
      : {
        signal: "speakers",
        points: round2(speakerPoints(check.otherSeconds, settings)),
        said: check.speakers === 1
          ? "one voice, no other at all"
          : `${check.speakers} voices; ${Math.round(check.otherSeconds)} s of talk by voices other than the main one (${neutral} s says nothing either way, ${full} s or more is a conversation)`,
      });
  }
  const long = input.seconds > settings.longSeconds;
  signals.push({
    signal: "length",
    points: long ? settings.weights.long : -settings.weights.short,
    said: `${hours(input.seconds)}, ${long ? "over" : "not over"} ${hours(settings.longSeconds)}`,
  });
  if (long) {
    const day = weekdayOf.format(input.startedAt);
    const held = settings.longWeekdays.find((w) => w.day === day);
    if (held) signals.push({ signal: "weekday", points: settings.weights.longWeekday, said: `a long one on a ${day}${held.why ? ` (${held.why})` : ""}` });
  }
  const conversationPlace = title ? named(title, settings.conversationPlaces) : null;
  const monologuePlace = title ? named(title, settings.monologuePlaces) : null;
  if (conversationPlace) signals.push({ signal: "place", points: settings.weights.place, said: `recorded at ${conversationPlace}, a place of conversations` });
  else if (monologuePlace) signals.push({ signal: "place", points: -settings.weights.place, said: `recorded at ${monologuePlace}, a place he journals` });

  const score = round2(signals.reduce((sum, s) => sum + (s.points ?? 0), 0));
  return { kind: score > 0 ? "conversation" : "monologue", score, decidedBy: "score", signals };
}

/** The call in a few words, naming no title: "conversation, score 2.75 (speakers +3, length -0.5, place +2)". */
export function kindSaid(call: KindCall): string {
  if (call.decidedBy === "title") return `${call.kind}, by its title`;
  const parts = call.signals.filter((s) => s.points !== null).map((s) => `${s.signal} ${s.points! > 0 ? "+" : ""}${s.points}`);
  const none = call.signals.find((s) => s.signal === "speakers" && s.points === null);
  return `${call.kind}, score ${call.score} (${parts.join(", ")}${none ? ", no speaker check" : ""})`;
}

/** The record's `recording_kind`: what was decided and from what, so a wrong call is plain to see. */
export function kindRecord(call: KindCall) {
  return { kind: call.kind, score: call.score, decided_by: call.decidedBy, signals: call.signals };
}
