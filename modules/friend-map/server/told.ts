// How a logged call or hangout was told (the archive's one rule for anything logged: server/mcp/entryTime.ts, start_here's
// "Times on anything you log"): how its own time is known, when he told the archive of it, and, for a call, whether it
// has no time (his words put it earlier on its day). The agents' door gives it from what placeEntry made of the call
// (agents.ts); the owner's own entries (friend map's page, the CLI, the Events page's tables) take ownTold.

import { dayKey, timeOfDay, type TimeBasis, wallClock } from "life-archive/sdk/server.ts";
import type { CatchUpInput } from "../contract.ts";

export interface Told {
  /** How its own time is known: user_stated, message_received, data_recorded, or null with none (or not known how). */
  readonly basis: TimeBasis | null;
  /** Where a time read from his recorded data (data_recorded) was read: which data and which record; kept with that basis alone. */
  readonly source?: string | null;
  /** When he told it, ms since the epoch: what each keeps as when it was logged (created_at). */
  readonly at: number;
  /** A call with no time, kept at its date's midnight on its day alone. */
  readonly untimed?: boolean;
}

/**
 * When logged call `row` started: its own `at`, or, for one with no time, its day's midnight read in the archive's zone
 * now (the day it keeps, so another time zone setting moves it to no other date).
 */
export const untimedAt = (row: { at: number; untimed: number; day: string | null }): number => (row.untimed === 1 && row.day !== null ? wallClock(row.day, "00:00") : row.at);

/** Where `told`'s time was read, kept as its time_source: only for a time read from his recorded data. */
export const sourceOf = (told: Told): string | null => (told.basis === "data_recorded" ? (told.source ?? null) : null);

/** The owner's own entry: a time he gives is his stated one; told now. */
export const ownTold = (time: string | null): Told => ({ basis: time === null ? null : "user_stated", at: Date.now() });

/**
 * A logged call made a hangout (People.callToCatchUp): one on the call's day and time keeps how it was known and when he
 * told it, and a call with no time given none or a midnight, on its day or moved to another, stays one with none; else
 * the owner's own, told now. The hangout as it is kept, and how.
 */
export function hangoutOfCall(call: { at: number; time_basis: TimeBasis | null; time_source: string | null; untimed: number; day: string | null; created_at: number }, hangout: CatchUpInput): [CatchUpInput, Told] {
  const untimed = call.untimed === 1;
  if (hangout.trip !== null) return [hangout, ownTold(hangout.time)];
  if (untimed && (hangout.time === null || hangout.time === "00:00")) return [{ ...hangout, time: null }, { basis: null, at: call.created_at }];
  // Its day: the one an untimed call keeps (manualCalls.ts's `day`), else its start's.
  if (hangout.day !== (untimed && call.day !== null ? call.day : dayKey(call.at))) return [hangout, ownTold(hangout.time)];
  if (!untimed && hangout.time === timeOfDay(call.at)) return [hangout, { basis: call.time_basis, source: call.time_source, at: call.created_at }];
  return [hangout, ownTold(hangout.time)];
}

/**
 * A hangout made a logged call (People.catchUpToCall): one on the hangout's day and time keeps how it was known and when
 * he told it, and a hangout with no time made a call at a midnight, on its day or another, is a call with none; else the
 * owner's own, told now.
 */
export function callOfHangout(hangout: { day: string; time: string | null; time_basis: TimeBasis | null; time_source: string | null; created_at: number }, call: { day: string; time: string }): Told {
  if (hangout.time === null && call.time === "00:00") return { basis: null, at: hangout.created_at, untimed: true };
  if (call.day !== hangout.day || hangout.time === null) return ownTold(call.time);
  return call.time === hangout.time ? { basis: hangout.time_basis, source: hangout.time_source, at: hangout.created_at } : ownTold(call.time);
}
