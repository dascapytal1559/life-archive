// What both of the day reconcile's halves share: its id, its address, and what its page and its command are told
// (server/http.ts). Neither half imports the other's files: the server half's are no page's to load.
//
// The events it filed or joined, and their sources, are ordinary facts of his days, open to agents too
// (reconcile_day); a photo is named here by its id in Photos, with where the archive's own pages fetch its small picture
// (the photos module's route, which keeps each look in the trail), so the pictures reach his own pages alone.
//
//   GET  RECONCILE_API/days                         -> ReconcileDays: the latest days run and every day with a conflict
//                                                      still open, and whether the nightly job is on
//   GET  RECONCILE_API/day?day=YYYY-MM-DD           -> ReconcileDay: the day's events with their sources, and the
//                                                      conflicts that wait for his answer
//   GET  RECONCILE_API/entry?module=&origin=&native_id= -> EntrySources: the sources of one event (its drawer)
//   POST RECONCILE_API/sources/:id/remove           -> ReconcileDay: a photo taken out of an event, for good
//   POST RECONCILE_API/conflicts/:id/settle {answer} -> ReconcileDay: his answer to a conflict, made so
//   POST RECONCILE_API/run {day, dryRun}            -> DayRunShown, or with dryRun DayPlan: from this Mac alone (the command's)
//   POST RECONCILE_API/gone {force}                 -> GoneAnswer: from this Mac alone
//   POST RECONCILE_API/nightly {on}                 -> NightlyAnswer: the nightly job switched, from this Mac alone

import { moduleApi, type EntryKey } from "life-archive/sdk/wire.ts";

/** The module's id, its folder's name. */
export const RECONCILE = "reconcile";

/** Its name as a person says it. */
export const RECONCILE_NAME = "Reconcile";

export const RECONCILE_API = moduleApi(RECONCILE);

/** The kinds of event the reconcile files or joins photos to: his meals, workouts, plans, hangouts and calls. */
export const EVENT_KINDS = ["meal", "exercise", "plan", "hangout", "call"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Where a piece of evidence came from: `photo` one photo, its ref the photo's id; `photos` his photographs as the plans module counted them at a plan, its ref the plan's. */
export const SOURCE_KINDS = ["photo", "photos", "journal", "words", "location", "device", "sleep"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** What a piece of evidence settles of its event: what it was, when, where, or only that it is attached to it. */
export const ROLES = ["identity", "time", "place", "attached"] as const;
export type Role = (typeof ROLES)[number];

/** What a day's run counted. */
export interface RunCounts {
  /** His photos of the day, every one, looked at or not (none of his Hidden album). */
  photos: number;
  /** Those this machine's models took for meals. */
  meals: number;
  /** The meals he described for the day (his journal, and his logged meals with words of food). */
  described: number;
  /** Meal photos joined to a meal. */
  joined: number;
  /** Meals made from his journal's words. */
  made: number;
  /** Meals made from his photos alone. */
  alone: number;
  /** Meals of photos alone made before his journal told of them, given its words now. */
  worded: number;
  /** Entries given a time, or a new one, from his photos. */
  retimed: number;
  /** Entries whose title his later words corrected. */
  corrected: number;
  /** Photos attached to a workout, a plan, a hangout or a call they were taken during. */
  attached: number;
  /** Plans given a verdict from his journal's words. */
  planWords: number;
  /** Plans the data says he went to or missed, his word aside. */
  inferred: number;
  /** Conflicts left for him to settle. */
  conflicts: number;
  /** Plans folded into a hangout he logged, the same outing (server/outings.ts). */
  folded: number;
  /** Meals it had made of a kind it may no longer log (lunch and dinner alone: server/words.ts's MAY_LOG), erased. */
  erased: number;
  /** Walks his phone was not sure of, confirmed because his journal says he walked (server/walks.ts). */
  walks: number;
  /** Details of his holding list given to an event of the day (server/held.ts), and events made of one. */
  heldJoined: number;
  heldMade: number;
  /** Details no event was found for, left on the list to ask him of. */
  heldAsked: number;
}

export const NO_COUNTS: RunCounts = { photos: 0, meals: 0, described: 0, joined: 0, made: 0, alone: 0, worded: 0, retimed: 0, corrected: 0, attached: 0, planWords: 0, inferred: 0, conflicts: 0, folded: 0, erased: 0, walks: 0, heldJoined: 0, heldMade: 0, heldAsked: 0 };

/** Which journals a run read: none, the day's, the next day's (a morning's that tells of yesterday), or both. */
export type JournalsRead = "none" | "day" | "next" | "both";

/** A day's run as the page and the command are told it. */
export interface DayRunShown extends RunCounts {
  day: string;
  /** When it began, ms, and how long it took, s. */
  at: number;
  seconds: number;
  journals: JournalsRead;
  /** Whether it looked at his photos: false when the library was not loaded within the wait, or the photos module is off. */
  pictures: boolean;
  /** What was missing when the photo models were not on this machine, so his photos were not looked at; null otherwise. */
  unlooked: string | null;
  /** How many questions it asked the archive's AI. */
  calls: number;
  /** Why it did not finish, in plain words; null when it did. */
  error: string | null;
  /** Whether the day is done: a run begun after it closed finished, or a later look found nothing changed. */
  done: boolean;
}

/** A piece of evidence behind an event, as the page shows it. */
export interface SourceShown {
  id: number;
  source: SourceKind;
  role: Role;
  /** How it came to the event: a photo matched, alone, during, inside, added; his words said; the data inferred. */
  how: string;
  /** A photo's: its id in Photos, when it was taken, and where his pages fetch its small picture (null when not loaded now). */
  photo: { id: string; taken: number; thumb: string | null } | null;
  /** In words, for any other source: "his journal of 2026-12-04", "location: near the Larder 12:40 to 13:30". */
  words: string;
}

/** How sure the reconcile is of an event. */
export type Confidence = "agree" | "photos-only" | "inferred" | "words" | "conflict";

/** An event of a day with sources: its key, its kind, its label, when (null for none), and its sources. */
export interface EventShown {
  entry: EntryKey;
  /** `other` for an event of any other kind, here for a detail of his holding list it holds. */
  kind: EventKind | "other";
  label: string;
  at: number | null;
  /** False when the event is no longer on the calendar. */
  there: boolean;
  confidence: Confidence | null;
  sources: SourceShown[];
}

/** A conflict's answer: a meal's `one` (the meal he described) or `two` (a meal of their own); a plan's `went` or `missed`. */
export type ConflictAnswer = "one" | "two" | "went" | "missed";

/** A conflict awaiting his answer, with the evidence on each side. */
export interface ConflictShown {
  id: number;
  kind: "meal" | "plan";
  /**
   * What he said, in a line, in its reader's voice (server/shown.ts's Voice): to him on his page, "Dinner: miso salmon
   * (from your journal)" or "Went to the talk (your journal: …)"; of him to an agent, "(from his journal)".
   */
  said: string;
  /** What the data says, in a line: "2 photos of a dinner at 19:05 that do not look like it" or "his phone 3.2 km away". */
  data: string;
  /** The two answers, in words, in the same voice: "You went", or "He went". */
  answers: Array<{ answer: ConflictAnswer; label: string }>;
  photos: Array<{ id: string; taken: number; thumb: string | null }>;
  event: EntryKey | null;
}

export interface ReconcileDays {
  /** Whether the nightly job is on (it runs only by hand while off). */
  nightly: boolean;
  /** The latest days run and every day with a conflict still open (one a day's plans alone found, with no run), the latest first. */
  days: DayListed[];
}

/** A day the page lists: its run, if it has one, and how many of its conflicts wait for his answer now. */
export interface DayListed {
  day: string;
  run: DayRunShown | null;
  open: number;
}

export interface ReconcileDay {
  day: string;
  run: DayRunShown | null;
  events: EventShown[];
  conflicts: ConflictShown[];
}

export interface EntrySources {
  sources: SourceShown[];
}

/** An event a dry run would file or change: what it is, what it would do, its time and basis, its sources, and how sure. */
export interface PlannedEvent {
  kind: EventKind | "other";
  /** On the calendar already, or null for one it would make. */
  entry: EntryKey | null;
  /** "make", "attach" (photos to it), "retime", "correct" (title), "word" (his journal's word on a plan), "infer" (a plan went or missed by the data), "fold" (a plan into a hangout), "confirm" (a walk his phone recorded, by his journal's words), "hold" (a detail of his holding list). */
  does: Array<"hold" | "make" | "attach" | "retime" | "correct" | "word" | "infer" | "fold" | "confirm">;
  title: string;
  /** Its time as it would be: HH:MM on its day, or null for none. */
  time: string | null;
  /** How that time is known: user_stated, message_received, data_recorded, or null. */
  basis: string | null;
  /** Where a time read from data was read ("photos: first of 4, 18:12"). */
  timeSource: string | null;
  /** Its note as it would be made (his journal's words), or null for one on the calendar. */
  note: string | null;
  confidence: Confidence | null;
  sources: Array<{ source: SourceKind; role: Role; how: string; taken: number | null; words: string }>;
}

/** What a run would do over a day (its dry run): nothing of it done. */
export interface DayPlan {
  day: string;
  counts: Omit<DayRunShown, "day" | "at" | "done">;
  events: PlannedEvent[];
  /** What it would ask him. */
  conflicts: Array<Omit<ConflictShown, "id">>;
  /** The details of his holding list no event is found for, each a question to him. */
  asks: string[];
  /** What it would leave alone, in words: a meal he described no photo would join, a plan with no data. */
  leftAlone: string[];
  /** The plans it would fold into a hangout he logged, the same outing, in words: the plan, the hangout, and why. */
  folded: string[];
  /** The entries it would erase, in words: a meal it made of a kind it may no longer log, or one of photos alone his own meal takes the place of. */
  erased: string[];
}

/** What a run of a day's plans alone did (the command's `plans`, run.ts's runPlansDay): nothing of its meals or photos. */
export interface PlansDayRun {
  day: string;
  /** The day's plans checked and kept, all-day ones among them. */
  plans: number;
  journals: JournalsRead;
  /** Plans no known name placed, asked about; the venues their words were found as near where he was; and how many the map could not be asked about now. */
  placesAsked: number;
  placed: string[];
  unreached: number;
  /** Plans given his journal's word, and plans the data says he went to or missed. */
  planWords: number;
  inferred: number;
  conflicts: number;
  /** Plans folded into a hangout he logged, the same outing. */
  folded: number;
  calls: number;
  seconds: number;
  /** Why it did not finish, in plain words; null when it did. */
  error: string | null;
}

/** What working over a day's holding list alone did (run.ts's runHeldDay): a detail he told after the day ran. */
export interface HeldDayRun extends Pick<RunCounts, "heldJoined" | "heldMade" | "heldAsked"> {
  day: string;
  calls: number;
  seconds: number;
  /** Why it did not finish, in plain words; null when it did. */
  error: string | null;
}

/** What a look for the photos gone from the library did, or null with no library read. */
export type GoneAnswer = { dropped: number; erased: number; kept: number } | { skipped: string } | null;

export interface NightlyAnswer {
  nightly: boolean;
}

export const daysPath = (): string => `${RECONCILE_API}/days`;
export const dayPath = (day: string): string => `${RECONCILE_API}/day?day=${encodeURIComponent(day)}`;
export const entryPath = (entry: EntryKey): string =>
  `${RECONCILE_API}/entry?${new URLSearchParams({ module: entry.module, origin: entry.origin, native_id: entry.nativeId }).toString()}`;
export const removeSourcePath = (id: number): string => `${RECONCILE_API}/sources/${id}/remove`;
export const settleConflictPath = (id: number): string => `${RECONCILE_API}/conflicts/${id}/settle`;
export const runPath = (): string => `${RECONCILE_API}/run`;
export const gonePath = (): string => `${RECONCILE_API}/gone`;
export const nightlyPath = (): string => `${RECONCILE_API}/nightly`;
