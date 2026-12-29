// The services rituals offers the other modules (docs/modules.md, "The seams"), and the one it asks for, each a tag made
// by its key with the SDK's serviceKey, so it is the same service as another module's tag of that key. Rituals offers
// two through its `services` Layer (server/service.ts, read from its store at each ask):
//
//   RitualWorkouts  the workouts the captain logged in Rituals, each read from rituals' view (server/workouts.ts),
//                   which the exercise module's Fitness page lays on the activity each is
//   RitualHabits    how each day's habits stood (done, not done, not asked, not reported), statuses alone, of which the
//                   exercise module's Bryan Johnson tab counts the habit its exercise.json names as mobility
//
// The exercise module keeps a copy of both (modules/exercise/services.ts), held to these by the shipped set's tests
// (shipped/modules/exercise/services.test.ts): a change here is a change there.
//
// And it asks, optionally, for:
//
//   JournalDays     the journal module's: the facts of each day's sources and each day whose journal is filed, from
//                   which the journal habit is ticked by the day's first evening entry (server/journalTick.ts); a copy
//                   of the journal's shape, held to it by shipped/modules/rituals/services.test.ts

import type { Stream } from "effect";
import { serviceKey, type Effect, type TimeBasis } from "life-archive/sdk/server.ts";
import type { CELL_STATUSES } from "./wire.ts";

/**
 * The family of sport a logged workout's category falls in (server/workouts.ts's familyOf), in the words the exercise
 * module matches its copies of one activity by: rituals' own copy of the exercise module's words (its events.ts), held
 * equal to them with the rest of the services' shapes.
 */
export type SportFamily = "run" | "walk" | "ride" | "swim" | "other";

/** A workout as the captain logged it in Rituals: its category, Rituals' title, what he said of it and what that states. */
export interface RitualsLog {
  /** Rituals' category ("gym push", "bike"). */
  type: string;
  /** Rituals' title for it ("Gym Push", "Bike 44 min"), else its category. */
  title: string;
  /** His words about it (sets, a duration, the zone): content, shown to him alone. */
  details: string;
  /** When it started, as he said it: an instant with its offset ("2026-11-11T23:15:00+11:00"), or null when not known. */
  startedAt: string | null;
  /** When it ended, the same way, or null when not known. */
  endedAt: string | null;
  /** When he told Rituals of it, the same way; null (or left out) for one from before Rituals kept it. */
  toldAt?: string | null;
  /** How its time is known when it has one: said (user_stated), when he told it (message_received), or read from his recorded data (data_recorded); null (or left out) otherwise. */
  timeBasis?: TimeBasis | null;
  /** Where a data_recorded time was read (which data, which record); null (or left out) otherwise. */
  timeSource?: string | null;
  /** The minutes it states, when it states one; null otherwise. */
  minutes: number | null;
  /** The share of it in zone 2 it states, 0 to 1 ("80% zone 2" is 0.8, "zone 2" alone 1); null when it says none. */
  zone2Share: number | null;
  /** Its whole split into zones as stated, adding up to 100% ("10% zone 1, 80% zone 2, 10% zone 3"; "zone 2" alone is all of it), in zone order; null when it states none whole. */
  zoneSplit: LoggedZoneShare[] | null;
}

/** One zone of a logged workout's stated split: the zone and the percent of the workout he said was in it. */
export interface LoggedZoneShare {
  zone: number;
  percent: number;
}

/** A workout logged in Rituals, as the Fitness page reads it. */
export interface LoggedWorkout {
  /** Its address, rituals-<day>-<place in the day, from 1>. */
  id: string;
  day: string;
  family: SportFamily;
  log: RitualsLog;
}

/** The workouts the captain logged in Rituals, oldest first, which rituals offers. */
export class RitualWorkouts extends serviceKey<RitualWorkouts, {
  /** Every workout logged there, each read from rituals' store; read afresh each time. None while there is no store; fails when it cannot be read. */
  readonly logged: Effect.Effect<readonly LoggedWorkout[], Error>;
}>()("life-archive/RitualWorkouts") {}

/** How a habit stood on a day in Rituals, as its view's cell says it: done, not done, not asked that day, or not reported yet (the day still open). */
export type HabitStatus = (typeof CELL_STATUSES)[number];

/** One ritual day's habits: its date (an evening's, YYYY-MM-DD) and each habit's status, by the habit's id on the owner's list. */
export interface HabitDay {
  day: string;
  habits: Readonly<Record<string, HabitStatus>>;
}

/** How each day's habits stood in Rituals, oldest first, which rituals offers: statuses alone, never a time, a time held or a note. */
export class RitualHabits extends serviceKey<RitualHabits, {
  /** Every day Rituals' view shows, read afresh each time; none while there is no store, or it cannot be read. */
  readonly days: Effect.Effect<readonly HabitDay[]>;
}>()("life-archive/RitualHabits") {}

// ---- JournalDays (modules/journal/services.ts) ------------------------------------------------------------------------

/** A source of a day's journal, as its record in raw/<day>/ says it: facts alone, null for what the record does not give. */
export interface JournalSourceFacts {
  readonly id: string;
  readonly schema: string | null;
  readonly channel: string | null;
  readonly provider: string | null;
  /** When its words began (a recording's start), an instant with its offset. */
  readonly sentAt: string | null;
  readonly logicalRitualDate: string | null;
  readonly continuationOf: string | null;
  /** What a recording was taken for: "conversation" or "monologue". */
  readonly recordingKind: string | null;
}

/** The journal's days, which rituals asks for. */
export class JournalDays extends serviceKey<JournalDays, {
  /** The journal of `day` as it is on disk, kept in the trail as `reader`'s; rituals reads none. */
  readonly text: (day: string, reader: string) => Effect.Effect<string | null, Error>;
  /** When the journal of `day` was last written (ms), or null. */
  readonly writtenAt: (day: string) => Effect.Effect<number | null, Error>;
  /** Each source the raw folder of `day` records, the earliest first; none when it has none. */
  readonly sources: (day: string) => Effect.Effect<readonly JournalSourceFacts[], Error>;
  /** Each day whose journal is written or changed from now on, once or more a write. */
  readonly changes: Stream.Stream<string>;
}>()("life-archive/JournalDays") {}
