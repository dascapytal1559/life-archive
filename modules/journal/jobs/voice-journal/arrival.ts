// Which recordings each of the launchd agent's passes takes (docs/features.md's "Voice journals, transcribed overnight").
// The agent starts a pass at 06:00, whenever Voice Memos' folder changes (live.ts's WatchPaths), and when the captain's
// bedtime routine asks for one (bedtime.ts). The hours from the settings' `journal.transcribeOnArrivalFrom` (18:00 unless
// said) until 06:00 are the night:
//
// - A pass a recording starts by landing at night takes that night's recordings alone, those begun since the night
//   began: the night's journal is transcribed before the captain says good night. The day's, begun between the last
//   06:00 and the night, are left, so a day's recording meant to be deleted before bed is not taken behind his back.
// - The bedtime pass takes every recording still waiting, the day's among them: they are filed at bedtime, with the
//   journal (the captain's call of 3 December 2026).
// - The 06:00 pass takes every recording begun before it: the catch-all, for a night with no bedtime pass.
// - By day a pass takes only what was begun before the last 06:00 (the 06:00 pass itself, and the one launchd runs on
//   waking when the Mac slept through it), and the day's work is not slowed by the transcribers.
//
// A pass started by hand takes every recording, whatever the hour (command.ts gives the window to the agent's passes
// alone).

import { addDays, dayKey, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import { DAY_STARTS_AT } from "../../src/day.ts";

/** When the night begins unless the settings say: from 18:00 until 06:00, a recording is taken as it arrives. */
export const DEFAULT_ARRIVAL_FROM = "18:00";

/** A wall clock, HH:MM: what `journal.transcribeOnArrivalFrom` must be. */
export const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Whether `now` is in the night that begins at `from` and ends at 06:00 (DAY_STARTS_AT), in the archive's zone. A
 * `from` after 06:00 runs through midnight (18:00 to 06:00); one at or before it ends the same morning (00:00 to 06:00),
 * so 06:00 itself is no night at all: every recording waits for the bedtime pass or the 06:00 one.
 */
export function inNight(now: number, from: string): boolean {
  const clock = timeOfDay(now);
  return from > DAY_STARTS_AT ? clock >= from || clock < DAY_STARTS_AT : clock >= from && clock < DAY_STARTS_AT;
}

/** The day of the last 06:00 at or before `now`, YYYY-MM-DD: the journal's day `now` is in. */
function lastMorningDay(now: number): string {
  const today = dayKey(now);
  return timeOfDay(now) >= DAY_STARTS_AT ? today : addDays(today, -1);
}

/** The last 06:00 at or before `now`: what was begun before it is any pass's, and a bedtime request made before it is spent. */
export function lastMorning(now: number): number {
  return wallClock(lastMorningDay(now), DAY_STARTS_AT);
}

/** When the night `now` is in began (the `from` that follows the last 06:00), or null by day. */
export function nightBegan(now: number, from: string): number | null {
  if (!inNight(now, from)) return null;
  const morning = lastMorningDay(now);
  return wallClock(from > DAY_STARTS_AT ? morning : addDays(morning, 1), from);
}

/** Whether a recording begun at `startedAt` was begun in the night `now` is in: false by day, and for one of an earlier night. */
export function sameNight(startedAt: number, now: number, from: string): boolean {
  const night = nightBegan(now, from);
  return night !== null && startedAt >= night && startedAt <= now;
}

/**
 * Whether a recording begun at `startedAt` is the agent's to take at `now`, in a pass nobody asked for as the bedtime
 * one: one begun before the last 06:00 (the 06:00 pass's, and whatever was left from before it), and, at night, one
 * begun since the night began. The day's, begun between the two, wait for the bedtime pass or the next 06:00.
 */
export function due(startedAt: number, now: number, from: string): boolean {
  if (startedAt < lastMorning(now)) return true;
  const night = nightBegan(now, from);
  return night !== null && startedAt >= night;
}
