// The services health shares with the other modules (docs/modules.md, "The seams"), each a tag made by its key with
// the SDK's serviceKey, so it is the same service as the other side's tag of that key.
//
//   RunsByHand   health's own, which it offers (module.ts's `services`): the runs transcribed by hand from Polar's
//                sharing pages, kept in its by-hand.json (server/store.ts's runsByHand), which the exercise module's
//                Fitness page shows as copies of their activities
//   Exercise     the exercise module's, which health asks for optionally (server/http.ts): the highest heart rate a
//                trusted recording holds, for the physical assessment. Its shape is a copy of the exercise module's
//                (modules/exercise/services.ts), since a module imports only the SDK and its own files; the shipped
//                set's tests hold the two the same (shipped/modules/health/services.test.ts).

import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/** A run recorded with a chest strap and transcribed by hand from its sharing page, as health's by-hand.json keeps it. */
export interface Run {
  /** When it started, local time, YYYY-MM-DDTHH:MM. */
  start: string;
  sport: string;
  /** The device whose heart rate it is ("Polar H10"); a Polar watch's is never trusted (docs/features.md's "Health"). */
  device: string;
  trusted: boolean;
  duration: string;
  distanceMi: number | null;
  avgHr: number;
  maxHr: number;
  minHr: number;
  /** The recording app's own max heart rate setting, which its zones are worked out from. */
  hrMaxSetting?: number;
  /** Each zone's share of the run, with its time and lower bound where the page gives them. */
  zones?: Array<{ zone: number; share: number; time?: string; from?: number }>;
  source: string;
}

/** The runs transcribed by hand, which health offers (its by-hand.json) and the Fitness page shows as copies. */
export class RunsByHand extends serviceKey<RunsByHand, {
  /** Every run transcribed by hand, read afresh; the error, its message shown on the page, when they cannot be read. */
  readonly runs: Effect.Effect<readonly Run[], Error>;
}>()("life-archive/RunsByHand") {}

// What health asks for: a copy of the exercise module's declaration (modules/exercise/services.ts), held to it by
// the shipped set's tests.

/**
 * The highest heart rate a trusted recording holds: when, on what, from which source, and the Fitness page's activity it
 * was recorded in (the page that links it builds its address, as the console is mounted).
 */
export interface Peak {
  bpm: number;
  /** The day, YYYY-MM-DD. */
  date: string;
  sensor: string | null;
  recorder: string | null;
  source: string;
  activity: string;
}

/** What the Fitness page knows that another part may ask for: the exercise module offers it. */
export class Exercise extends serviceKey<Exercise, {
  /** The highest heart rate a trusted recording holds, or null without one; read afresh each time. */
  readonly peak: Effect.Effect<Peak | null>;
}>()("life-archive/Exercise") {}
