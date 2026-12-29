// The workouts the captain logs in rituals, as the Fitness page reads them (the RitualWorkouts service the module
// offers, ../services.ts and service.ts): each day's, as rituals' view shows them (a category, rituals' title for it,
// and what he said of it, which is content, read for his page alone), and the few things worked out of one, each
// never guessed: the minutes it states, the share of it in zone 2 it states, its whole split into zones when it states one, and its sport's family,
// so the Fitness page can lay it beside another source's copy of the same workout, count its zone 2
// (modules/exercise/server/rituals.ts) and show its zones as he logged them.
//
// Rituals keeps a workout's start and end (schema version 13; null when not known), which these pass on, but no
// duration, distance or sets (its HANDOFF.md: "Workouts have no duration/distance/split/sets columns"), only his words,
// so these read the words; with no duration said, its start to its end is its minutes. Its own minutesOf (src/workouts.ts, for its titles)
// takes one stated duration; this takes that, or an hour and minutes said together ("1h 30m"), and nothing when more
// than that is said ("20 min warm-up, 40 min ride"), when the title's one duration ("Bike 15 min") stands for it.
// The zones are read as HANDOFF.md asks them written ("Zones: 10% zone 1, 80% zone 2, 10% zone 3", or "zone 2" alone
// for all of it). Were rituals' view to print the minutes or the zones, these would follow it.

import type { LoggedWorkout, LoggedZoneShare, SportFamily } from "../services.ts";
import { TIME_BASES, type TimeBasis } from "life-archive/sdk/server.ts";
import type { RitualsView } from "../wire.ts";

/** One workout in rituals: its category (gym push, run), rituals' title for it, and what was said of it (content). */
export interface RitualsWorkout {
  type: string;
  title: string;
  details: string;
  /** When it started and ended, as rituals keeps them (with their offset), or null when not known. */
  startedAt: string | null;
  endedAt: string | null;
  /** When he told rituals of it (with its offset), or null for one from before rituals kept it. */
  toldAt: string | null;
  /** How its time is known when it has one: said (user_stated), when he told it (message_received), or read from his recorded data (data_recorded); else null. */
  timeBasis: TimeBasis | null;
  /** Where a data_recorded time was read (which data, which record); else null. */
  timeSource: string | null;
}

/** A day's workouts in rituals, in its order. */
export interface RitualsWorkoutDay {
  day: string;
  workouts: RitualsWorkout[];
}

/** How a workout's time is known, as the calendar says it: said, when he told it, or read from his recorded data; none for one with no time. */
const timeBasisOf = (basis: string | null | undefined): TimeBasis | null => ((TIME_BASES as readonly string[]).includes(basis ?? "") ? (basis as TimeBasis) : null);

/** The days rituals' view shows workouts on, oldest first, each with its workouts in rituals' order. */
export function workoutDays(view: RitualsView): RitualsWorkoutDay[] {
  return view.daily.rows
    .filter((row) => row.workouts.items.length > 0)
    .map((row) => ({
      day: row.date,
      // A day's labels are its workouts' titles (else their categories), in the same order as its items.
      workouts: row.workouts.items.map((item, i) => ({ type: item.type, title: row.workouts.labels[i] ?? item.type, details: item.details, startedAt: item.started_at ?? null, endedAt: item.ended_at ?? null, toldAt: item.received_at ?? null, timeBasis: timeBasisOf(item.basis), timeSource: item.basis === "data_recorded" ? (item.time_source ?? null) : null })),
    }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

const DURATION = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|min|m)\b/gi;

/**
 * The minutes `details` state, or null when they state none or more than one duration: "44 minutes, zone 2" is 44,
 * "1h 30m" and "1 hour 30 minutes" are 90, "Bench press: 20 kg x 8" and "20 min warm-up, 40 min ride" are null.
 */
export function statedMinutes(details: string): number | null {
  const found = [...details.matchAll(DURATION)];
  const minutes = (match: RegExpMatchArray) => (/^h/i.test(match[2]) ? Number(match[1]) * 60 : Number(match[1]));
  if (found.length === 1) return positive(minutes(found[0]));
  // An hour and minutes said together: "1h 30m", "1 hour and 30 minutes".
  if (found.length === 2 && /^h/i.test(found[0][2]) && !/^h/i.test(found[1][2])) {
    const between = details.slice(found[0].index! + found[0][0].length, found[1].index);
    if (/^\s*(?:and\s*)?$/i.test(between)) return positive(minutes(found[0]) + minutes(found[1]));
  }
  return null;
}

const positive = (n: number) => (Number.isFinite(n) && n > 0 ? n : null);

/** The whole minutes from a start to an end rituals keeps, or null without both. */
export function spanMinutes(startedAt: string | null, endedAt: string | null): number | null {
  if (startedAt === null || endedAt === null) return null;
  return positive(Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000));
}

const ZONE_NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const zoneNumber = (said: string): number => ZONE_NUMBER[said.toLowerCase()] ?? Number(said);
/** One zone named, "zone 2", "z2", "zone two", its number captured (a bare "z" takes a digit alone, so "zone" is not z-one). */
const ZONE = "\\b(?:zones?\\s*|z(?=[1-5]))(one|two|three|four|five|[1-5])\\b";
/** The far end of a range of zones, "-3" in "zone 2-3". */
const RANGE_END = "\\s*(?:-|–|to)\\s*(?:zone\\s*|z)?[1-5]\\b";

/** Each heart-rate zone `details` name ("zone 2", "z2", "zone two"; both ends of "zone 2-3", "zones 2 and 3"). */
function zonesNamed(details: string): Set<number> {
  const named = new Set<number>();
  const pattern = new RegExp(`${ZONE}(?:\\s*(?:-|–|to|and)\\s*(?:zone\\s*|z(?=[1-5]))?(one|two|three|four|five|[1-5])\\b)?`, "gi");
  for (const match of details.matchAll(pattern)) for (const said of [match[1], match[2]]) if (said) named.add(zoneNumber(said));
  return named;
}

/** A share, "80%"; never one of something else, "70% of max HR", "65% HRmax", "90% FTP", "80% pace" ("80% of it" is the workout's). */
const PERCENT = "(\\d+(?:\\.\\d+)?)\\s*%(?!\\s*(?:of\\s+(?!it\\b)|max|hr|ftp|pace|threshold))";
/** A share said before its zone, "80% zone 2", "80% in z2"; never of a range of zones ("50% zone 2-3"). */
const SHARE_THEN_ZONE = new RegExp(`${PERCENT}\\s*(?:(?:of it\\s+)?in\\s+)?${ZONE}(?!${RANGE_END})`, "gi");
/** A share said after its zone, "zone 2: 80%", "Z2 80%", "zone 2 (80%)", "zone 2 at 80%". */
const ZONE_THEN_SHARE = new RegExp(`${ZONE}\\s*(?:[:=(]|at)?\\s*${PERCENT}`, "gi");
/** What may stand between two shares of one split: a comma, a slash, a closing bracket, "and", "then". */
const BETWEEN_SHARES = /^[\s,;/&+)]*(?:(?:and|then)\b[\s,]*)?$/i;

interface Share {
  zone: number;
  percent: number;
  start: number;
  end: number;
}

/**
 * Each split of the workout into zones `details` state: a run of shares said one after another, "10% zone 1, 80% zone
 * 2, 10% zone 3". The words are read both ways, the shares all said before their zones and all after, each way's runs
 * its own splits ("Z1 10% Z2 80% Z3 10%" read before is 10% Z2 and 80% Z3, read after the whole of it).
 */
function splitsStated(details: string): Share[][] {
  const read = (pattern: RegExp, percentAt: 1 | 2): Share[][] => {
    const runs: Share[][] = [];
    for (const match of details.matchAll(pattern)) {
      const share = { zone: zoneNumber(match[3 - percentAt]), percent: Number(match[percentAt]), start: match.index!, end: match.index! + match[0].length };
      const run = runs.at(-1);
      if (run && BETWEEN_SHARES.test(details.slice(run.at(-1)!.end, share.start))) run.push(share);
      else runs.push([share]);
    }
    return runs;
  };
  return [...read(SHARE_THEN_ZONE, 1), ...read(ZONE_THEN_SHARE, 2)];
}

/** A split's whole: its percents added. */
const sumOf = (split: readonly Share[]) => split.reduce((sum, share) => sum + share.percent, 0);

/** A split that can be read: each zone named once, adding up to no more than 100% (half a percent spare, for rounding). */
const readable = (split: readonly Share[]) => new Set(split.map((share) => share.zone)).size === split.length && sumOf(split) <= 100.5;

/**
 * The share of the workout `details` say was zone 2, from 0 to 1, or null when they say none, never guessed:
 * - a split into zones, its zone 2 percent ("10% zone 1, 80% zone 2, 10% zone 3" is 0.8; "50% zone 3, 50% zone 4" is 0):
 *   the one split that adds up to 100% when the words hold others too ("about 90% zone 2" said before it), else the one
 *   split said when it adds up to less ("about 90% zone 2" alone is 0.9); a split that names a zone twice or adds up to
 *   more than 100%, or two that disagree, says nothing;
 * - with no shares, 1 when they name zone 2 and no other zone ("44 minutes, zone 2"), else nothing ("zone 2, then zone 4
 *   intervals", "zone 2-3").
 */
export function zone2Share(details: string): number | null {
  const shares = new Set(splitsChosen(details).map((split) => (split.find((share) => share.zone === 2)?.percent ?? 0) / 100));
  return shares.size === 1 ? [...shares][0] : null;
}

/**
 * The whole split of the workout into zones `details` state, by the rules zone2Share reads them by, each zone with its
 * percent, in zone order; null unless it adds up to 100% (half a percent spare) and every split chosen agrees:
 * "Zones: 10% zone 1, 80% zone 2, 10% zone 3" is zones 1, 2 and 3 at 10, 80 and 10; "zone 2" alone, all of it in zone 2
 * (as HANDOFF.md asks a whole workout in zone 2 written); "about 90% zone 2", "zone 2-3" and a split that disagrees with
 * another say nothing.
 */
export function zoneSplit(details: string): LoggedZoneShare[] | null {
  const whole = splitsChosen(details).filter(addsUp);
  const said = new Set(whole.map((split) => JSON.stringify(inOrder(split))));
  return whole.length > 0 && said.size === 1 ? inOrder(whole[0]) : null;
}

const inOrder = (split: readonly Share[]): LoggedZoneShare[] => [...split].sort((a, b) => a.zone - b.zone).map(({ zone, percent }) => ({ zone, percent }));

/** A split adding up to 100%, half a percent spare for rounding. */
const addsUp = (split: readonly Share[]) => Math.abs(sumOf(split) - 100) <= 0.5;

/**
 * The splits the words settle on, the one rule zone2Share and zoneSplit read: the readable splits adding up to 100% when
 * there are any, else the one split said when it is readable; with no shares said, all of it in zone 2 when they name
 * zone 2 and no other zone; else none.
 */
function splitsChosen(details: string): Array<readonly Share[]> {
  const splits = splitsStated(details);
  if (splits.length === 0) {
    const named = zonesNamed(details);
    return named.size === 1 && named.has(2) ? [[{ zone: 2, percent: 100, start: 0, end: 0 }]] : [];
  }
  const whole = splits.filter((split) => readable(split) && addsUp(split));
  return whole.length > 0 ? whole : splits.length === 1 && readable(splits[0]) ? splits : [];
}

/** The family of sport a rituals category is (bike is a ride, gym push none of the others), to match it with another source's copy. */
export function familyOf(type: string): SportFamily {
  const words = type.trim().toLowerCase();
  if (/\b(bike|biking|cycl\w*|ride|riding)\b/.test(words)) return "ride";
  if (/\b(run|running|jog\w*)\b/.test(words)) return "run";
  if (/\b(walk\w*|hike|hiking)\b/.test(words)) return "walk";
  if (/\bswim\w*\b/.test(words)) return "swim";
  return "other";
}

/** Every workout logged in rituals that `view` shows, oldest day first, as the Fitness page reads them: its address is rituals-<day>-<place in the day, from 1>. */
export function loggedWorkouts(view: RitualsView): LoggedWorkout[] {
  return workoutDays(view).flatMap((day) =>
    day.workouts.map((workout, i) => ({
      id: `rituals-${day.day}-${i + 1}`,
      day: day.day,
      family: familyOf(workout.type),
      log: {
        type: workout.type,
        title: workout.title,
        details: workout.details,
        startedAt: workout.startedAt,
        endedAt: workout.endedAt,
        toldAt: workout.toldAt,
        timeBasis: workout.timeBasis,
        timeSource: workout.timeSource,
        // The title states the minutes when the details say more than one duration ("15 minutes; ended 2 minutes before ...").
        minutes: statedMinutes(workout.details) ?? statedMinutes(workout.title) ?? spanMinutes(workout.startedAt, workout.endedAt),
        zone2Share: zone2Share(workout.details),
        zoneSplit: zoneSplit(workout.details),
      },
    })),
  );
}
