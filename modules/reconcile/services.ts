// The services the day reconcile asks for (docs/modules.md, "The seams"), each a tag made by its key with the SDK's
// serviceKey, so it is the same service as the offerer's tag of that key. It offers none. Each is asked for optionally,
// so a run goes on without a module that is off, and says what it could not do:
//
//   JournalDays       the journal module's: a day's journal, which the archive's AI reads for what he says of the day
//                     (his meals, whether he went to his plans), when he recorded it, and each day whose journal is
//                     written from now on (the trigger: the journal filed)
//   LogbookEntries    the logbook's: what he logged (his meals, and the entries waiting for a time); a meal his journal
//                     told of or his photos alone show, kept as an entry of kind meal; an entry retimed to its first
//                     photo while he has not edited it by hand (an agent's edit gives way), or its title corrected by
//                     his later words while nobody else has touched it; a meal made from photos alone erased once every
//                     photo of it has gone; and each of those asked with nothing written, for the dry run
//   ExerciseSessions  the exercise module's: his workouts start to end, which the photos taken during one join, and a
//                     time read from a device's record
//   PhotoPictures     the photos module's: the day's photos (never his Hidden album's), their small pictures from memory
//                     for this machine's own models to look at (never the archive's AI), which the library no longer
//                     holds, and the days a later load gained photos of his own on (a trigger)
//   PhotoPlaces       the photos module's: when and where his own photographs were taken (facts alone, never a picture),
//                     readiness for plan-only checks so start-up does not wake lazy thumbnail loading
//   DayPlans          the plans module's: the day's plans checked by its rule (his location history and photographs
//                     against each), his journal's word on them kept, his answer to a conflict on one, and the plans
//                     whose place it cannot find, and the words the AI took for each one's venue, looked up near where
//                     he was
//   WalksAndRides     the location history's: the walks his phone recorded on the day and how each stands, and one he is
//                     still asked of confirmed as a walk when his journal says he walked; it never makes a walk of its
//                     own
//
// Their shapes are copies of the offerers', since a module imports only the SDK and its own files; the shipped set's
// tests hold them the same (shipped/modules/reconcile/services.test.ts).

import type { Stream } from "effect";
import { serviceKey, type Effect, type TimeBasis } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";

// ---- JournalDays (modules/journal/services.ts) ------------------------------------------------------------------------

/** A source of a day's journal, as its record in raw/<day>/ says it: facts alone. */
export interface JournalSourceFacts {
  readonly id: string;
  readonly schema: string | null;
  readonly channel: string | null;
  readonly provider: string | null;
  readonly sentAt: string | null;
  readonly logicalRitualDate: string | null;
  readonly continuationOf: string | null;
  readonly recordingKind: string | null;
}

/** The journal's days for another module. */
export class JournalDays extends serviceKey<JournalDays, {
  /** The journal of `day` (YYYY-MM-DD) as it is on disk, or null when none is written for it; kept in the trail as `reader`'s. */
  readonly text: (day: string, reader: string) => Effect.Effect<string | null, Error>;
  /** When the journal of `day` was last written (ms), or null when none is; a fact of its file, nothing of it read. */
  readonly writtenAt: (day: string) => Effect.Effect<number | null, Error>;
  /** Each source the raw folder of `day` records, the earliest first (one with no start last); none when it has none. */
  readonly sources: (day: string) => Effect.Effect<readonly JournalSourceFacts[], Error>;
  /**
   * Each day whose journal is written or changed from now on (a voice journal filed, an edit in Obsidian synced in), as
   * a watch on the vault's Journals/ sees it, once or more a write; none while the vault has no Journals/ as it begins.
   */
  readonly changes: Stream.Stream<string>;
}>()("life-archive/JournalDays") {}

// ---- LogbookEntries (modules/logbook/services.ts) ---------------------------------------------------------------------
// Every day it takes and answers is the archive's (from one close to the next: 06:00, or where that morning's sleep closed it): an entry of the small hours is the evening before's
// day, at its own time, its instant (`at`) on the next date.

/** A logbook entry as another module is told of it: its key in the calendar, its kind, its label, its day and time, and his note. */
export interface LoggedEntry {
  readonly key: EntryKey;
  /** What kind of entry it is: a plain one, a coffee or a meal (the logbook's CALENDAR_KINDS). */
  readonly kind: "entry" | "coffee" | "meal";
  readonly what: string;
  /** The archive's day it is on (from one close to the next: 06:00, or where that morning's sleep closed it): one in the small hours is the evening before's. */
  readonly day: string;
  /** Its time (HH:MM), or null for one on its day with no time; before 06:00, the small hours ending `day`. */
  readonly time: string | null;
  /** The instant it begins (ms), its day and time read as one; null for one with no time. */
  readonly at: number | null;
  /** How its time is known (said, when he told it, or read from his recorded data); null with no time. */
  readonly timeBasis: TimeBasis | null;
  /** When he told it (ms): the moment it was logged, or when he said it, as its logger gave. */
  readonly toldAt: number;
  readonly note: string;
}

/**
 * A new entry as another module asks for it: its kind, its archive day and its time (HH:MM) as he said it (before 06:00,
 * the small hours ending the day), or none; or a time read from his own recorded data (a photo's), with where it was
 * read (`timeSource`: which data and which record).
 */
export interface NewLoggedEntry {
  readonly kind: "entry" | "coffee" | "meal";
  readonly what: string;
  readonly day: string;
  readonly time: string | null;
  readonly timeSource?: string;
  /** When he told it, an instant with its offset, kept as such, and whether that is its time too (he said none); left out, he tells it now, and a null `time` is none. */
  readonly told?: { readonly at: string; readonly isTime: boolean };
  readonly note: string;
}

/** A correction another module asks for: only what changes; a time comes with its archive day (as a new entry's) and where it was read. */
export interface LoggedCorrection {
  readonly what?: string;
  readonly note?: string;
  readonly at?: { readonly day: string; readonly time: string; readonly timeSource: string };
}

/** The logbook's entries for another module: read by day, and added as the logbook's tools add them. */
export class LogbookEntries extends serviceKey<LogbookEntries, {
  /** The entries begun on each of `days` (the archive's), oldest first, with their notes for `reader` (a read that answers one kept in the trail as its). */
  readonly onDays: (days: readonly string[], reader: string) => Effect.Effect<readonly LoggedEntry[]>;
  /** Keeps a new entry and puts it on the calendar, logged by `by` for `why`; fails saying why the logbook refused it. */
  readonly add: (entry: NewLoggedEntry, by: { readonly by: string; readonly why: string }) => Effect.Effect<LoggedEntry, Error>;
  /**
   * Erases the entry at `key` for good, as the Events page's Delete does, when it is still as `by` logged it: logged by
   * `by` and never edited since by anyone else. Answers "erased"; "kept" for one logged by another or changed since (his
   * now), or that he keeps off the calendar now (a medical report); "gone" for one there is no longer.
   */
  readonly eraseUnchanged: (key: EntryKey, by: string) => Effect.Effect<"erased" | "kept" | "gone">;
  /** What eraseUnchanged would answer for the same entry and asker now, with nothing erased: the same checks, for a dry run. */
  readonly wouldErase: (key: EntryKey, by: string) => Effect.Effect<"erased" | "kept" | "gone">;
  /**
   * Corrects the entry at `key` as an edit on the Events page does (kept in its record of edits, by `by` for `why`, and
   * undone there): its label, its note, its day and time (a time read from his recorded data, `timeSource` naming
   * where), whichever are given. Its label and note only while nobody but `by` has edited it since `by` last wrote
   * either (for one `by` never did, while nobody has edited it at all), so an edit of his or of another agent's is never
   * written over; what an entry an agent logged first said may be, as by his journal's newer words. Its day and time only while he has not edited it by hand since `by` last wrote them (the Events page,
   * or the archive's command with no agent named): an agent's edit, though made on his word, gives way to a time read
   * from his recorded data (his word of 5 December 2026, a meal timed by an agent moving to its first photo: "yes").
   * Answers "corrected" (one already so, too); "kept" for one an edit since keeps (his now), one he keeps off the calendar
   * now, or a change the logbook refuses; "gone" for one there is no longer.
   */
  readonly correctUnchanged: (key: EntryKey, change: LoggedCorrection, by: { readonly by: string; readonly why: string }) => Effect.Effect<"corrected" | "kept" | "gone">;
  /**
   * What correctUnchanged would answer for the same change by `by` now, with nothing written: the same checks and the
   * same rules, so a dry run says what a run would do.
   */
  readonly wouldCorrect: (key: EntryKey, change: LoggedCorrection, by: string) => Effect.Effect<"corrected" | "kept" | "gone">;
}>()("life-archive/LogbookEntries") {}

// ---- ExerciseSessions (modules/exercise/services.ts) ------------------------------------------------------------------

/**
 * A workout as the exercise module tells of it: one activity (its copies, one from each source that kept it, are one
 * session), by the calendar's keys of its copies, its family of sport, and when it began and ended.
 */
export interface ExerciseSession {
  /** The calendar's key of its first copy, the earliest begun. */
  readonly key: EntryKey;
  /** The calendar's keys of every copy of it, `key` first. */
  readonly copies: readonly EntryKey[];
  /** Its family of sport, which every copy of it shares. */
  readonly family: "run" | "walk" | "ride" | "swim" | "other";
  /** When it began, ms: its copies' earliest start. */
  readonly start: number;
  /** When it ended, ms: its copies' latest end. */
  readonly end: number;
}

/** His workouts as sessions, start to end, which the exercise module offers. */
export class ExerciseSessions extends serviceKey<ExerciseSessions, {
  /**
   * The sessions that overlap `from` to `to` (ms), oldest first: every workout with both a start and an end (one logged
   * in Rituals with no time is none), as the index and its corrections hold it now.
   */
  readonly between: (from: number, to: number) => Effect.Effect<readonly ExerciseSession[]>;
  /** The calendar's keys of every copy of the workout of which `key` is one (`key` first); none when no workout has that key. */
  readonly copiesOf: (key: EntryKey) => Effect.Effect<readonly EntryKey[]>;
}>()("life-archive/ExerciseSessions") {}

// ---- PhotoPictures (modules/photos/services.ts) -----------------------------------------------------------------------

/**
 * A small picture held in memory: its bytes and their type, as the day reconcile's look hands it to the models on the
 * archive's own machine (modules/reconcile/server/look.ts), so no file of one is ever written.
 */
export interface Picture {
  readonly data: Uint8Array;
  readonly type: "image/jpeg" | "image/png" | "image/webp";
}

/** A photo of a span as PhotoPictures tells of it: its facts, and where the archive's own pages fetch its small picture. */
export interface DayPhoto {
  /** Its id in Photos. */
  readonly id: string;
  /** When it was taken, ms since 1970. */
  readonly taken: number;
  /** Its own clock, minutes east of UTC, when it kept one. */
  readonly zone: number | null;
  readonly lat: number | null;
  readonly lng: number | null;
  /** The library's own name for where it was taken, or null. */
  readonly place: string | null;
  readonly kind: "photo" | "video" | "live";
  /** Whether it is one of his own photographs: not a screenshot, nor saved by a chat or social app (its place is where he was). */
  readonly own: boolean;
  /** The app that saved it when it was not the camera (AirDrop, an app's name), or null. */
  readonly savedBy: string | null;
  /** Where the archive's own pages fetch its small picture while this load is shown (the photos module's route, which keeps each look in the trail). */
  readonly thumb: string;
}

/** His camera roll's photos and their small pictures, for another module: never one of his Hidden album. */
export class PhotoPictures extends serviceKey<PhotoPictures, {
  /**
   * Whether a library can ever be loaded on this machine: false off a Mac, which has no Photos to read, unless the
   * made-up library is painted; so an asker need not wait for a load that never comes.
   */
  readonly canLoad: Effect.Effect<boolean>;
  /** The photos taken in [from, to) the server holds, oldest first, none hidden; null while no library is loaded. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly DayPhoto[] | null>;
  /** The small pictures (JPEGs, at most 288 px) of the photos `ids` the server holds, none hidden, by id, none at all while the photos module withholds them (Photos keeps it out, or its last good load is old); their read kept in the trail as `reader`'s. */
  readonly pictures: (ids: readonly string[], reader: string) => Effect.Effect<ReadonlyMap<string, Picture>>;
  /**
   * Which of `ids` the library of the last load no longer holds (deleted, or in Recently Deleted), and how many items it
   * holds; null while no load of a library is held (none since the server started, or the made-up library).
   */
  readonly missing: (ids: readonly string[]) => Effect.Effect<{ readonly held: number; readonly missing: readonly string[] } | null>;
  /**
   * Each later load that changes the library, from now on: the days (the archive's, from one close to the next: 06:00, or where that morning's sleep closed it) it gained photos of
   * his own on (a photo iCloud brought late, or one he unhid; never a screenshot or what an app saved; none for a load
   * that only took some away), and both days of each photo of his own whose date he changed.
   */
  readonly changes: Stream.Stream<readonly string[]>;
}>()("life-archive/PhotoPictures") {}

// ---- PhotoPlaces (modules/photos/services.ts) -------------------------------------------------------------------------

/** One of his own photographs as another module reads it: when it was taken and where, never a picture. */
export interface PlacedPhoto {
  readonly taken: number;
  readonly lat: number;
  readonly lng: number;
  /** The library's own words for where it was taken (its moment's title), or null. */
  readonly place: string | null;
}

/** When and where his own photographs were taken, for another module. */
export class PhotoPlaces extends serviceKey<PhotoPlaces, {
  /**
   * Whether a library can ever be loaded on this machine: false off a Mac, which has no Photos to read, unless the
   * made-up library is painted; so an asker need not wait for a load that never comes.
   */
  readonly canLoad: Effect.Effect<boolean>;
  /** His own photographs taken in [from, to) that have a place, oldest first; null while no library is loaded. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly PlacedPhoto[] | null>;
}>()("life-archive/PhotoPlaces") {}

// ---- DayPlans (modules/plans/services.ts) -----------------------------------------------------------------------------

/** A plan as another module reads it: by its row's key on the calendar, checked by the rule, with his word on it. */
export interface CheckedPlan {
  /** Its row's key on the calendar. */
  readonly key: EntryKey;
  readonly id: number;
  readonly title: string;
  /** Its location as written in his calendar ("" for none). */
  readonly location: string;
  /**
   * When it ran, as best known (the plans module's server/times.ts): each end the time his word gave, else when his
   * location had him arriving at and leaving its place within its window, else the plan's own, and an end none of those
   * gives at or after its start the start's own moment (its end not known); `timesFrom` says which.
   */
  readonly start: number;
  readonly end: number;
  /** Where each end of `start` and `end` came from: his word, his location, the plan itself (the calendar's, unconfirmed), or the start's own moment (an end none gives). */
  readonly timesFrom: { readonly start: "word" | "location" | "plan" | "start"; readonly end: "word" | "location" | "plan" | "start" };
  /** The plan's own times, as his calendar has them: what he meant to do, never what happened. */
  readonly planned: { readonly start: number; readonly end: number };
  readonly allDay: boolean;
  /** The archive days it is on, its first and its last: more than one only when it lasts days. */
  readonly days: { readonly first: string; readonly last: string };
  /** Whether it is all day or longer than 12 hours: no outing with a time, but a thing of its days. */
  readonly lastsDays: boolean;
  /** What became of it: he says he went or missed it; else likely, his phone elsewhere, or still a plan (the rule's). */
  readonly verdict: "went" | "missed" | "likely" | "elsewhere" | "plan";
  /** What his location history and photographs alone say of it, his word aside: likely, his phone elsewhere, or still a plan. */
  readonly rule: "went" | "missed" | "likely" | "elsewhere" | "plan";
  /** Why it is still a plan, elsewhere or missed; null when likely or went. */
  readonly why: string | null;
  /** The plan and what agrees, in one line. */
  readonly line: string;
  /** Where it was found, and how near counts; null for none found. */
  readonly place: { readonly label: string; readonly lat: number; readonly lng: number; readonly radiusM: number; readonly from: "taught" | "named" | "looked-up"; readonly how: string } | null;
  /** What agrees with it: his location's sources and his photographs, each from when to when and in words. */
  readonly evidence: ReadonlyArray<{ readonly source: "recorder" | "google" | "photos"; readonly from: number; readonly to: number; readonly count: number | null; readonly words: string }>;
  /** His word on it, the latest he said (one that only says when it ran says he went); null when he said none. */
  readonly word: {
    readonly went: "yes" | "no";
    readonly start: number | null;
    readonly end: number | null;
    readonly words: string;
    readonly source: "journal" | "agent";
    readonly journalDay: string | null;
    /** Which agent kept it, "page" for what he pressed in the plan's drawer, or who read his journal. */
    readonly keptBy: string;
    readonly saidAt: number;
  } | null;
}

/** What his journal says of a plan, as another module read it: whether he went, the times he gave, his words verbatim, the journal's day and when he said it. */
export interface JournalPlanWord {
  readonly planId: number;
  readonly went: "yes" | "no" | null;
  readonly start: number | null;
  readonly end: number | null;
  readonly words: string;
  readonly journalDay: string;
  readonly saidAt: number;
}

/** A reading of his journals for what they say of some plans. */
export interface JournalReading {
  /** The plans asked about, and the days whose journals were read. */
  readonly planIds: readonly number[];
  readonly journalDays: readonly string[];
  /** What they were found to say. */
  readonly words: readonly JournalPlanWord[];
  /** Whether the journal of `day`, as read now, still holds `quote`. */
  readonly holds: (day: string, quote: string) => boolean;
}

/** A reading of his journals not kept: what it found, as `keptBy` would keep it. */
export interface WouldBeRead {
  readonly read: JournalReading;
  readonly keptBy: string;
}

/** A plan whose place no name the plans module knows says, with his words on it (the latest first): its spots stay there. */
export interface UnplacedPlan {
  readonly id: number;
  readonly title: string;
  readonly location: string;
  readonly start: number;
  readonly end: number;
  /** Whether it is all day or longer than 12 hours, so its words may name an area (a town, a park) and no one venue. */
  readonly lastsDays: boolean;
  readonly words: readonly string[];
}

/** The words the reconcile took for an unplaced plan's venue, from its title, its location or his words ("" for none), and why. */
export interface VenueWords {
  readonly planId: number;
  readonly venue: string;
  readonly why: string;
  readonly words: readonly string[];
}

/** What the plans module found by those words near where he was: the plans placed (the venue, and how in a line), and how many it could not look up now. */
export interface VenuesLooked {
  readonly placed: ReadonlyArray<{ readonly planId: number; readonly label: string; readonly how: string }>;
  readonly unreached: number;
}

/** A plan made part of another event of his, the same outing: the event by its key in the calendar, what it is in a few words ("the hangout at 6:21 pm"), and why it is the same outing, in words. */
export interface PlanPart {
  readonly planId: number;
  readonly event: EntryKey;
  readonly what: string;
  readonly why: string;
}

/** The plans for another module: read checked over a span, his word on them kept, and the plans to place by where he was. */
export class DayPlans extends serviceKey<DayPlans, {
  /**
   * The plans on the archive days [from, to) (ms) reaches, by start, each checked now, with his word on it: those that
   * began in it, and one that lasts days on each of its days. With `would`, as each would stand were that reading of his
   * journals kept (journalWords), nothing kept.
   */
  readonly checked: (from: number, to: number, would?: WouldBeRead) => Effect.Effect<readonly CheckedPlan[]>;
  /** The same, each check kept for the calendar's row of its plan, those that say something new pushed into it. */
  readonly keepChecked: (from: number, to: number) => Effect.Effect<readonly CheckedPlan[]>;
  /**
   * Keeps what a reading of his journals says of the plans it asked about, by `keptBy`, in one go, and pushes the plans
   * changed into the calendar. A word found takes the place of those read from the same journals before; where a plan is
   * said nothing of, a word read before stays while its journal still holds it. Fails saying why for a word of a plan
   * not asked about, or one that says nothing.
   */
  readonly journalWords: (read: JournalReading, keptBy: string) => Effect.Effect<void, Error>;
  /** Keeps his answer to an agent on a plan (whether he went, his words, when he said them), kept by `keptBy`; fails saying why. */
  readonly agentWord: (word: { readonly planId: number; readonly went: "yes" | "no"; readonly words: string; readonly saidAt: number }, keptBy: string) => Effect.Effect<void, Error>;
  /** The plans on the archive days [from, to) reaches that ended, that say something, whose place it cannot find, not looked for before as they read now, with a spot where he was; none while the lookup is off. */
  readonly unplaced: (from: number, to: number) => Effect.Effect<readonly UnplacedPlan[]>;
  /** Looks up the venue the words named for each plan near where he was through it (never a suburb or other area but for a plan that lasts days), each plan looked for kept so with the evidence, and a venue found placing that plan alone. */
  readonly lookUp: (named: readonly VenueWords[], keptBy: string) => Effect.Effect<VenuesLooked, Error>;
  /**
   * Makes the plans `planIds` part of the events `parts` say, each the same outing as that event of his (a hangout he
   * logged), and of no others, kept by `keptBy`, in one go: a plan part of an event is one he went to, and its row on
   * the calendar names the event, so the calendar draws it inside that event's card. The plans changed are pushed into
   * the calendar. Fails saying why for a part of a plan not among them, a plan made part of two events, or a part that
   * says nothing.
   */
  readonly keepParts: (planIds: readonly number[], parts: readonly PlanPart[], keptBy: string) => Effect.Effect<void, Error>;
  /**
   * The archive days to look at again for a source that came late: the first day of each plan that ended with nothing to
   * back it, shown dotted or left out for it, and that he has not said he missed; only those on one of `days`, unless null.
   */
  readonly unbacked: (days: readonly string[] | null) => Effect.Effect<readonly string[]>;
  /** Each time his location history gains something, from now on: the archive days it is of; nothing with it off. */
  readonly located: Stream.Stream<readonly string[]>;
}>()("life-archive/DayPlans") {}

// ---- WalksAndRides (modules/location-history/services.ts) ------------------------------------------------------------

/** What he may say of a walk or ride: that it was a walk, a ride, or neither. */
export type Word = "walk" | "ride" | "neither";

/** A walk his phone's motion shows, as another module is told of it. */
export interface ToldWalk {
  /** Its record, `walk-from-…`. */
  readonly id: string;
  /** When it began and ended, ms. */
  readonly start: number;
  readonly end: number;
  /** How far along the recorder's fixes, in metres (a lower bound on the way taken); null where too few are kept to say. */
  readonly meters: number | null;
  /** How it stands: written as a workout of his, waiting for his yes or no (too few fixes to say it took him anywhere), or said by him to be neither walk nor ride. */
  readonly standing: "written" | "asked" | "neither";
}

/** The captain's walks and rides, which the location history offers. */
export class WalksAndRides extends serviceKey<WalksAndRides, {
  /** The walks of his phone's motion that began in [from, to) (ms), by start, a ride by his word left out; none while the exercise module is off. */
  readonly walks: (from: number, to: number) => Effect.Effect<readonly ToldWalk[]>;
  /** Says the walk `id` was one, while he is still asked of it, and writes it: whether it did. One that stands otherwise is left as it is. */
  readonly confirm: (id: string) => Effect.Effect<boolean>;
  /**
   * Keeps `word` as his word on the walk or ride `id` (null takes his word back) and writes it, or takes it away, at
   * once: his word before and after, or why it cannot be said. Given `unless`, what an undo takes back, it is refused
   * where he has said another since.
   */
  readonly say: (id: string, word: Word | null, unless?: { readonly saidSince: Word | null }) => Effect.Effect<{ readonly before: Word | null; readonly after: Word | null } | { readonly refused: string }>;
}>()("life-archive/WalksAndRides") {}
