// The services the plans module asks for and offers (docs/modules.md, "The seams"), each a tag made by its key with the
// SDK's serviceKey, so it is the same service as the other side's tag of that key. It asks for four, each optionally, to
// say whether a plan on his calendar happened where it said (server/corroborate.ts); with one off, that source says
// nothing:
//
//   LocationNear  the location history's (modules/location-history/services.ts, server/near.ts): when he was near a
//                 place over a span, from Google's Timeline and his iPhone's recorder kept apart, and where a place he
//                 named is (home, work, or a place Google named a visit)
//   PhotoPlaces   the photos module's (modules/photos/services.ts, server/places.ts): when and where each of his own
//                 photographs was taken, facts alone, never a picture
//   PlacesByName  the places' (modules/places/services.ts, server/byName.ts): the places of the open list kept on this
//                 Mac that some words name near a point, where a plan's venue is looked up first (server/spots.ts)
//   WorkoutEnds   the exercise module's (modules/exercise/services.ts, server/workoutEnds.ts): where each workout's route
//                 ended, which with the location history's stays says where he was through a plan whose place no name
//                 it knows says (server/spots.ts)
//
// It offers one:
//
//   DayPlans      the plans over a span, checked by the rule with his word on each (server/dayPlans.ts), and his word on
//                 a plan kept for another module: what his journal says of some plans, and his answer to a question
//                 about one, which the day reconcile reads and keeps (modules/reconcile/); and the plans whose place no
//                 name it knows says, and the words another module took for each one's venue, looked up near where he
//                 was through it (server/spots.ts, server/lookup.ts, server/venues.ts), and the days whose plans a late
//                 source may back (server/unbacked.ts): the reconcile asks the archive's
//                 AI which words of a plan name its venue, and the module checks them against a map
//
// The shapes of those it asks for are copies of the offerers', since a module imports only the SDK and its own files;
// the shipped set's tests hold each the same as its original (shipped/modules/plans/services.test.ts), and the day
// reconcile's copy of DayPlans to this one (shipped/modules/reconcile/services.test.ts).

import type { Stream } from "effect";
import { serviceKey, type Effect } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";

/** A place asked about by its coordinates, and how near counts, in metres. */
export interface NearSpot {
  readonly lat: number;
  readonly lng: number;
  readonly radiusM: number;
  /** A moment near it counts only when it is no farther from it than from this point: his time at home, not at a place a block away (modules/plans/server/homes.ts). */
  readonly nearerThan?: { readonly lat: number; readonly lng: number };
  /** The box the place fills, for an area rather than a spot: how near counts is then from the box's edge, 0 anywhere inside it. */
  readonly box?: { readonly south: number; readonly north: number; readonly west: number; readonly east: number };
}

/** A run of moments one source says he was near a place: its first and last, and the moments either side of it (null at the span's edge), ms. */
export interface NearStretch {
  readonly source: "google" | "recorder";
  readonly first: number;
  readonly last: number;
  readonly before: number | null;
  readonly after: number | null;
}

/** A span his location history covers, ms: a moment when its ends are one. */
export interface CoveredSpan {
  readonly first: number;
  readonly last: number;
}

/** When he was near a place over a span. */
export interface NearAnswer {
  /**
   * When either source has him somewhere, near or not, over the span, in time order, none touching the next (whole, so
   * past the span when a record is): a stay, a trip Google recorded, and the moment of each point. Time between two of
   * these is time nothing was recorded.
   */
  readonly covered: readonly CoveredSpan[];
  readonly stretches: readonly NearStretch[];
  /** How close the nearest moment came, in metres; null with none. */
  readonly closestM: number | null;
}

/** A place he named, where the location history finds it: home or work as Google marked them, or a place Google named a visit. */
export interface NamedSpot {
  readonly label: string;
  readonly lat: number;
  readonly lng: number;
  readonly from: "home" | "work" | "google-place";
}

/**
 * Where he stayed over a span, as one source of his location history says: a visit (from its start to its end), or where
 * a trip ended (at its end), with where, ms and degrees: what the plans module asks to find the place a plan named when no
 * name it knows says where that is (modules/plans/server/places.ts).
 */
export interface Stay {
  readonly source: "google" | "recorder";
  readonly what: "visit" | "trip end";
  readonly from: number;
  readonly to: number;
  readonly lat: number;
  readonly lng: number;
  /** The place's own name, where its source gave one (a place Google named a visit); null for none. */
  readonly name: string | null;
}

/** Where he was near a place, which the location history offers. */
export class LocationNear extends serviceKey<LocationNear, {
  /** When he was near `spot` over [from, to), each source's stretches apart. */
  readonly near: (spot: NearSpot, from: number, to: number) => Effect.Effect<NearAnswer>;
  /** Where `name` is, as he visited it before `before`; null when the history knows no one such place. */
  readonly named: (name: string, before: number) => Effect.Effect<NamedSpot | null>;
  /** Where he stayed over [from, to): each source's visits and trips' ends that overlap it, by when each began. */
  readonly stays: (from: number, to: number) => Effect.Effect<readonly Stay[]>;
  /** Each time it gains something, from now on: the archive days (06:00 to 06:00) it is of, however old (an export imported, what a phone sent late). */
  readonly changes: Stream.Stream<readonly string[]>;
}>()("life-archive/LocationNear") {}

/** One of his own photographs as another module reads it: when it was taken and where, never a picture. */
export interface PlacedPhoto {
  readonly taken: number;
  readonly lat: number;
  readonly lng: number;
  /** The library's own words for where it was taken (its moment's title), or null. */
  readonly place: string | null;
}

/** When and where his own photographs were taken, which the photos module offers. */
export class PhotoPlaces extends serviceKey<PhotoPlaces, {
  /**
   * Whether a library can ever be loaded on this machine: false off a Mac, which has no Photos to read, unless the
   * made-up library is painted; so an asker need not wait for a load that never comes.
   */
  readonly canLoad: Effect.Effect<boolean>;
  /** His own photographs taken in [from, to) that have a place, oldest first; null while no library is loaded. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly PlacedPhoto[] | null>;
}>()("life-archive/PhotoPlaces") {}

/** Where a workout ended, which its route says: its session's key, its family, when it began and ended, and its route's last point. */
export interface WorkoutEnd {
  readonly key: EntryKey;
  readonly family: "run" | "walk" | "ride" | "swim" | "other";
  readonly start: number;
  readonly end: number;
  readonly lat: number;
  readonly lng: number;
}

/** Where his workouts ended, which the exercise module offers. */
export class WorkoutEnds extends serviceKey<WorkoutEnds, {
  /** The sessions that ended in [from, to) whose copies hold a route (the first copy that does), oldest first. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly WorkoutEnd[]>;
}>()("life-archive/WorkoutEnds") {}

/** A place of the open places list that some words name. */
export interface ListedPlace {
  /** The list's own id for it. */
  readonly id: string;
  readonly name: string;
  /** What it is, in the list's words ("government office"); null when it says none. */
  readonly what: string | null;
  readonly lat: number;
  readonly lng: number;
  /** Whether the words are its whole name. */
  readonly exact: boolean;
}

/** What the open places list kept on this Mac calls by some words, which the places module offers. */
export class PlacesByName extends serviceKey<PlacesByName, {
  /**
   * The places within `withinM` metres of a point that `words` name, the nearest first, one closed for good since among
   * them. None when the words are the name of a suburb or town, or when no list is kept.
   */
  readonly near: (words: string, at: { readonly lat: number; readonly lng: number }, withinM: number) => Effect.Effect<readonly ListedPlace[]>;
}>()("life-archive/PlacesByName") {}

/** A plan whose place is known by no name it knows, and that has a spot where he was through its window. */
export interface UnplacedPlan {
  readonly id: number;
  readonly title: string;
  /** Its location as written in his calendar ("" for none). */
  readonly location: string;
  readonly start: number;
  readonly end: number;
  /** Whether it is all day or longer than 12 hours (server/days.ts), so it may be a trip and its words may name an area: a town, a park, a region. */
  readonly lastsDays: boolean;
  /** His words on it (his journal's, or what he told an agent), each verbatim, the latest first. */
  readonly words: readonly string[];
}

/** The words another module took for an unplaced plan's venue. */
export interface VenueWords {
  readonly planId: number;
  /** The words of its title, its location or his words on it that name the one place it is at ("Market Hall"); "" for none. */
  readonly venue: string;
  /** Why, in a line. */
  readonly why: string;
  /** His words on it as they were asked about (UnplacedPlan's): only those of them are taken as looked at. */
  readonly words: readonly string[];
}

/** What the plans module found of some unplaced plans' places, by the words named for each, near where he was. */
export interface VenuesLooked {
  /** The plans placed: each with the venue it was found at, and how, in a line. */
  readonly placed: ReadonlyArray<{ readonly planId: number; readonly label: string; readonly how: string }>;
  /** How many could not be looked up now (the map unreachable), so are asked of again. */
  readonly unreached: number;
}

/** A plan on his calendar as another module reads it: checked by the plans' rule, with his word on it. */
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
  /** Whether it is all day or longer than 12 hours: no outing with a time, but a thing of its days (server/days.ts). */
  readonly lastsDays: boolean;
  /** What became of it: he says he went or missed it; else likely, his phone elsewhere, or still a plan (the rule's). */
  readonly verdict: "went" | "missed" | "likely" | "elsewhere" | "plan";
  /** What his location history and photographs alone say of it, his word aside: likely, his phone elsewhere, or still a plan. */
  readonly rule: "went" | "missed" | "likely" | "elsewhere" | "plan";
  /** Why it is still a plan, elsewhere or missed; null when likely or went. */
  readonly why: string | null;
  /** The plan and what agrees, in one line. */
  readonly line: string;
  /**
   * Where it was found, how near counts, and how it was found: a place taught by name, one his location history named,
   * or the venue its words were looked up as near where he was, with how in a line; null for none found.
   */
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

/** A plan made part of another event of his, the same outing: the event by its key in the calendar, what it is in a few words ("the hangout at 6:21 pm"), and why it is the same outing, in words. */
export interface PlanPart {
  readonly planId: number;
  readonly event: EntryKey;
  readonly what: string;
  readonly why: string;
}

/** The plans for another module: read checked over a span, and his word on them kept. */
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
   * changed into the calendar. A word found takes the place of those read from the same journals before. Where a plan is
   * said nothing of, a word read before stays while its journal still holds it, since the same journal asked twice may
   * be answered once; one its journal no longer holds, or of a journal outside the plan's days, is taken back. Fails
   * saying why for a word of a plan not asked about, or one that says nothing.
   */
  readonly journalWords: (read: JournalReading, keptBy: string) => Effect.Effect<void, Error>;
  /** Keeps his answer to an agent on a plan (whether he went, his words, when he said them), kept by `keptBy`; fails saying why. */
  readonly agentWord: (word: { readonly planId: number; readonly went: "yes" | "no"; readonly words: string; readonly saidAt: number }, keptBy: string) => Effect.Effect<void, Error>;
  /**
   * The plans on the archive days [from, to) reaches that ended, not declined, that say something (a title or a location
   * that is no call) whose place no name it knows says, not looked for before as they read now, and that have a spot
   * where he was through their window; none while the lookup is off (the plans module's `placeLookup`).
   */
  readonly unplaced: (from: number, to: number) => Effect.Effect<readonly UnplacedPlan[]>;
  /**
   * Looks up the venue each of `named` names by its words, near where he was through its plan (server/venues.ts): a
   * real venue of that name within reach of a spot of his, or a spot whose own name is those words, never a suburb or
   * any other area; or, for a plan that lasts days, the area of that name he was in, unless it holds his home. The open
   * places list kept on the Mac is asked first (PlacesByName). Each plan looked for is kept so (found or not, with the evidence or why not), so it is not asked
   * again while it reads the same; a venue found places that plan alone, checked again at once. Words its plan does
   * not say as whole words find nothing; a plan placed since, or with no spot, is left; one the map could not be asked
   * for now is left to be asked again, and one gone from his calendar since is passed over. Fails saying why for a plan
   * there never was.
   */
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
   * The archive days to look at again for a source that came late (server/unbacked.ts): the first day of each plan that
   * ended with nothing to back it, shown dotted or left out for it, and that he has not said he missed; only those on
   * one of `days`, unless null.
   */
  readonly unbacked: (days: readonly string[] | null) => Effect.Effect<readonly string[]>;
  /** Each time his location history gains something, from now on: the archive days it is of; nothing with it off. */
  readonly located: Stream.Stream<readonly string[]>;
}>()("life-archive/DayPlans") {}
