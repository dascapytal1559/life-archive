// The one rule for the time of anything an agent logs (the captain, 19 November 2026: "I think the four first four rules
// is general enough to handle everything"), as start_here says it once (guide.ts's "Times on anything you log") and
// every module's write tool takes it, through the same fields (`time`, `untimed`, `told`) and this one placement:
//
//   1. Every entry keeps when he told it (his message's arrival), always: `told`, else the moment of the call.
//   2. Its own time: the time he states ("just now" is the arrival time), basis user_stated; no time given, the
//      arrival time, basis message_received, marked as time told so it is told apart from a stated one.
//   3. When his words put it earlier ("this morning", "today we had the scan"), it stays untimed on its day: `untimed`,
//      or, with no word of it, a day that is not the arrival's (logged for yesterday, it is on yesterday with no time).
//   4. Days: the archive's day runs 06:00 to 06:00 until his night's sleep is in, then to when that night ends it
//      (src/dayCloses.ts), so what he tells after midnight belongs to the day before, and a time he states before
//      the day's close is the small hours that end the day it is logged for ("weighed at 00:15", logged for the 19th,
//      is at 00:15 on the 20th). While that night is not in, a time from 06:00 to noon already past, stated for the day
//      before the arrival's, is its small hours too: he is still up, and the night settles it (stillUpDate).
//
// A time read from his own recorded data, when he asks for it to be used (his location history's pins for a ride, a
// device's record), is a third way its time is known (the captain, 3 December 2026: "find the locations, location pins,
// to find the timestamps and log a ride"): basis data_recorded, with where it was read beside it (`timeSource`: which
// data and which record, the record by the id its tool answers it by, such as a recorder trip's of location_history_range,
// so a reader can find it again), so the calendar and every reader can say where the time came from.
//
// Something with a length (a call's minutes, a hangout's hours) whose time is the arrival ended when he told it: the
// arrival is its end, and it began that long before (the captain, 20 November 2026: "the end. But sometimes (most of
// time) the duration is near instant that start time is the same"). `endingAt` places it so.
//
// Rituals keeps the same rule in its own requests (modules/rituals/HANDOFF.md's "Habit times": a receipt in
// source_text, basis message_received), and the calendar shows how each told moment's time is known
// (server/calendar/rows.ts's timeBasis) in every drawer alike.

import { Schema } from "effect";
import { calendarDateOf, calendarDayAt, calendarDayOf, EVENTS_DAY_BEGINS } from "../../src/calendarDay.ts";
import { dayCloseOf, MORNING_ENDS } from "../../src/dayCloses.ts";
import { addDays, dayKey, timeOfDay, wallClock } from "../../src/time.ts";
import type { TimeBasis } from "../calendar/rows.ts";
import { InvalidInputError } from "../errors.ts";

export type { TimeBasis };

/** start_here's words for the rule (guide.ts), each a line of its list. */
export const TIME_RULE: readonly string[] = [
  "1. Every entry keeps when the owner told it (his message's arrival), always.",
  '2. Its own time: the time he states; "just now" is the arrival time; no time given → the arrival time, marked as "time told" so it can be told apart from a stated one.',
  '3. Exception: if his words put it earlier ("this morning", "today we had the scan"), it stays untimed on its day.',
  "4. Days: the archive's day runs 06:00 to 06:00 until his night's sleep is in, then to when he fell asleep, if he was still up at 06:00, or woke, if before it; recordings after midnight belong to the previous day. The evening check-in time is the first evening journal's start.",
  '5. Something with a length (a call, a hangout) that takes the arrival time ended then: the arrival is its end, so it began that long before.',
  '6. A time he states before the day closes (06:00 until its night is in) is the small hours ending the day you log it for: "weighed at 00:15", told at 00:40 on the 20th, is logged for the 19th with time 00:15 (and is at 00:15 on the 20th). While the night after the day you log it for is not in yet, a time from 06:00 to before 12:00, already past, stated for the day before the arrival\'s is its small hours too, as he is still up: "bed at 07:10", told at 07:20 on the 20th, logged for the 19th, is at 07:10 on the 20th, and on the 19th once that night shows he fell asleep after it. Every tool answers a day and a time the same way, so what you read you can give back as it is: an entry answered as day the 19th, time 00:15, is at 00:15 on the 20th, and a read of the 19th lists it.',
  "7. When he asks for a time to be read from his own recorded data (his location history, a device's record) rather than saying it: that time, marked as recorded, with where it was read (which data and which record, by the record's id where its tool gives one: a ride's trip as the tool that read it names it, not the two visits it lies between), placed on its day as a stated one is.",
];

/** How a write tool takes the rule: start_here's words for its fields, the same for every module. */
export const TIME_FIELDS =
  'A tool that logs something takes this the same way: `time` when he states one ("just now": the arrival\'s), nothing for none said (it takes the arrival, as time told), `untimed` for 3 (a day that is not the arrival\'s is untimed by itself), `timeSource` beside `time` for 7 (which data and which record it was read from, the record by its id), and `told`, his message\'s arrival (left out: the moment of your call). A module whose requests take fields of their own says the same in them (its help tool has them).';

/** An instant with its offset: 2026-11-11T21:52:00+11:00. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Leeway for an arrival a little ahead of this machine's clock (a phone's stamp, say). */
const CLOCK_SKEW_MS = 5 * 60_000;

/** The fields every write tool that logs a moment takes beside its own `day` and `time`, in start_here's words. */
export const entryTimeFields = {
  untimed: Schema.optionalKey(
    Schema.Boolean.annotate({
      description: 'True when his words put it earlier than his message without saying when ("this morning", "today we had the scan"): it stays on its day with no time (start_here\'s "Times on anything you log", 3). Never with `time`.',
    }),
  ),
  told: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(INSTANT)).annotate({
      description: "When his message arrived, an instant with its offset (2026-11-11T21:52:00+11:00); left out, the moment of this call. Kept as when he told it, and its time when he states none.",
    }),
  ),
  timeSource: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1)).annotate({
      description: 'Only when he asked for the time to be read from his own recorded data rather than saying it (start_here\'s "Times on anything you log", 7): where `time` was read, which data and which record, the record by the id its tool gives it ("location history: recorder trip trip-from-<visit id>, 17:12 to 17:40", a trip as location_history_range answers it). Needs `time`; kept beside it, so the calendar says where it came from.',
    }),
  ),
};

/** A tool's `time` field, the same words for every module: `pattern` is its own form of a 24-hour HH:MM. */
export const statedTime = (pattern: RegExp, what = "When it was (or began)") =>
  Schema.String.check(Schema.isPattern(pattern)).annotate({
    description: `${what}, 24-hour HH:MM in the archive's time zone, when he states it ("just now": his message's arrival), or as read from his recorded data with \`timeSource\`; before \`day\` closes (06:00 until its night is in) it is the small hours ending \`day\`, the next date. Leave it out when he states none: it takes the arrival, as time told, unless untimed.`,
  });

/**
 * What an entry is placed at by the rule: its day, its time (null: on its day alone), how that is known, where a time
 * read from his recorded data was read (null for any other), and when it was told.
 */
export interface Placed {
  readonly day: string;
  readonly time: string | null;
  readonly basis: TimeBasis | null;
  readonly timeSource: string | null;
  readonly toldAt: number;
}

/** What an entry is placed from: its day, and its time as the rule takes it (`time`, `untimed`, `told`, `timeSource`). */
export interface EntryTime {
  readonly day: string;
  readonly time?: string | null;
  readonly untimed?: boolean;
  readonly told?: string;
  readonly timeSource?: string;
}

/** When he told it: `told`, checked, else `now`. Throws InvalidInputError for one that is no instant or still to come. */
export function toldAtOf(told: string | undefined, now: number): number {
  if (told === undefined) return now;
  const at = INSTANT.test(told) ? Date.parse(told) : Number.NaN;
  if (Number.isNaN(at)) throw new InvalidInputError(`told ${told} is not an instant with its offset (2026-11-11T21:52:00+11:00)`);
  if (at > now + CLOCK_SKEW_MS) throw new InvalidInputError(`told ${told} is still to come: give when his message arrived`);
  return at;
}

/**
 * The next date, for `time` stated for `day` the day before the arrival's (`toldAt`) while `day`'s close is still
 * tentative, from 06:00 to before MORNING_ENDS and already past at `now`: he is still up from `day`, so it is that
 * day's small hours (rule 4), and his night, once in, settles where it falls. Null for any other.
 */
function stillUpDate(day: string, time: string, toldAt: number, now: number): string | null {
  const next = addDays(day, 1);
  if (dayCloseOf(day).night !== null || calendarDayOf(toldAt) !== next) return null;
  const at = wallClock(next, time);
  return at >= wallClock(next, EVENTS_DAY_BEGINS) && at < wallClock(next, MORNING_ENDS) && at <= now + CLOCK_SKEW_MS ? next : null;
}

/**
 * Places an entry logged for `day`, the archive's day, by the rule: a stated `time` is its time (user_stated; with
 * `timeSource`, read from his recorded data there: data_recorded), on
 * `day`'s date, or the next one for a time before `day` closes (06:00 until its night is in: the small hours ending
 * `day`), or from 06:00 to noon while it is tentative and he told it the next day (stillUpDate); `untimed`, none; none given, the arrival (`told`, else `now`) when it falls on `day` (its date, or the
 * archive's day it is in, for one told after midnight or while he is still up from it), as time told (message_received), its day then the
 * arrival's date; a day that is not the arrival's, none. `day` in what it answers is always the date of its moment, as
 * a store keeps it; what an agent is told reads it back as the archive's day (calendarDayAt), as placedOnDay does. Throws InvalidInputError for a stated time with `untimed`, a small-hours time that would be still to come (a
 * `day` given as the small hours' own date), a `told` that is no instant or still to come, or a `timeSource` with no time
 * or an empty one.
 */
export function placeEntry(input: EntryTime, now: number): Placed {
  const toldAt = toldAtOf(input.told, now);
  const time = input.time === undefined || input.time === null || input.time === "" ? null : input.time;
  if (time !== null && input.untimed === true) throw new InvalidInputError("give a stated time or untimed, not both");
  const source = input.timeSource === undefined ? null : input.timeSource.trim();
  if (source === "") throw new InvalidInputError("timeSource names where the time was read: which data and which record");
  if (source !== null && time === null) throw new InvalidInputError("a time read from his recorded data needs that time: give `time` with `timeSource`");
  if (time !== null) {
    const known = source === null ? { basis: "user_stated" as const, timeSource: null } : { basis: "data_recorded" as const, timeSource: source };
    const date = stillUpDate(input.day, time, toldAt, now) ?? calendarDateOf(input.day, time);
    if (date === input.day) return { day: input.day, time, ...known, toldAt };
    if (wallClock(date, time) > now + CLOCK_SKEW_MS) {
      throw new InvalidInputError(`${time} logged for ${input.day} is the small hours after its evening, ${date} ${time}, still to come: the archive's day closes at ${EVENTS_DAY_BEGINS} until its night is in, so log a time after midnight for the day before`);
    }
    return { day: date, time, ...known, toldAt };
  }
  if (input.untimed === true) return { day: input.day, time: null, basis: null, timeSource: null, toldAt };
  const onDay = dayKey(toldAt) === input.day || calendarDayOf(toldAt) === input.day || stillUpDate(input.day, timeOfDay(toldAt), toldAt, now) !== null;
  return onDay
    ? { day: dayKey(toldAt), time: timeOfDay(toldAt), basis: "message_received", timeSource: null, toldAt }
    : { day: input.day, time: null, basis: null, timeSource: null, toldAt };
}

/**
 * `place` for something that lasted `ms`: when its time is the arrival (time told), it ended then, so it begins `ms`
 * before, its day that moment's date; else as placed (a stated start, or none).
 */
export function endingAt(place: Placed, ms: number): Placed {
  if (place.basis !== "message_received" || ms <= 0) return place;
  const start = place.toldAt - ms;
  return { ...place, day: dayKey(start), time: timeOfDay(start) };
}

/** Where an entry logged at the door went: as `placeEntry` places it at `now`, its day read by `dayOf`; as asked (its day the archive's) when that is refused. */
function placedAs(input: EntryTime, now: number, dayOf: (place: Placed) => string): { day: string; time?: string; untimed?: true } {
  try {
    const place = placeEntry(input, now);
    return { day: dayOf(place), ...(place.time === null ? { untimed: true as const } : { time: place.time }) };
  } catch {
    return { day: input.day, ...(input.time ? { time: input.time } : {}), ...(input.untimed ? { untimed: true as const } : {}) };
  }
}

/**
 * Where an entry logged at the door went, for its line in the call log: its day and start as `placeEntry` places it at
 * `now` (the call's own instant), or as asked when that is refused. Its day is the date of its moment, which a reader
 * of the archive's days takes for the next day's small hours: on its way out (5.34.0), for placedOnDay.
 */
export function placedScope(input: EntryTime, now: number): { day: string; time?: string; untimed?: true } {
  return placedAs(input, now, (place) => place.day);
}

/**
 * Where an entry logged at the door went, for its line in the call log: its start as `placeEntry` places it at `now`
 * (the call's own instant), its day the archive's as every tool takes and answers one (calendarDayAt: a time before
 * its close is the small hours ending it), or as asked when that is refused.
 */
export function placedOnDay(input: EntryTime, now: number): { day: string; time?: string; untimed?: true } {
  return placedAs(input, now, (place) => calendarDayAt(place.day, place.time));
}
