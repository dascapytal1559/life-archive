// When each of the Events calendar's days closes, and so when the next one opens (src/calendarDay.ts reads them): at a
// tentative 06:00 the next morning, until that morning's night is in and settles it (the captain, 24 December 2026:
// "it's not a static 6 a.m. but it's a tentative 6 a.m. until a sleep tells us otherwise"). One rule for the page and
// the server: the server works the closes out from the nights the modules hand it (sdk/server.ts's `nightsSlept`;
// server/calendar/dayCloses.ts keeps them in the calendar), and the page is told them (viewer/wire.ts's PageSettings and
// CalendarDaysAnswer).
//
// A morning's night is the longest night (no nap: a module hands its nights alone) whose main sleep (when he fell asleep
// to when he woke, a doze at either end left out) overlaps that date's 00:00 to 12:00. Once it is in, the day before
// closes at 06:00 when the sleep spans it, when he fell asleep when he was still up at 06:00 (not when he got into bed,
// so what he did in bed is still the evening's), and when he woke when he woke before 06:00. A day whose morning has no
// night keeps 06:00. Every close lies after the next date's midnight and no later than its noon, so a day is never
// shorter than twelve hours, no instant is in two days, and an instant is at most one day from the day 06:00 puts it in.

import { addDays, dayKey, wallClock } from "./time.ts";

/** When a day closes while its morning has no night in: 06:00 the next morning by the archive's clock. */
export const TENTATIVE_CLOSE = "06:00";

/** A morning's night is one whose main sleep overlaps its date from midnight to this time. */
export const MORNING_ENDS = "12:00";

/** A night of the owner's, as a module that keeps them hands it to the core (sdk/server.ts's `nightsSlept`): its main sleep, ms. */
export interface NightSlept {
  /** Its row's key in the calendar's module's own words: where it came from and the source's own id. */
  readonly origin: string;
  readonly nativeId: string;
  /** When he fell asleep and woke, of its main sleep (a doze at either end left out). */
  readonly asleepAt: number;
  readonly wokeAt: number;
  /** How long he slept that night, seconds: the longest of a morning's nights settles it. */
  readonly sleptSeconds: number;
}

/** The night a close was settled by: its row's key in the calendar. */
export interface ClosingNight {
  readonly module: string;
  readonly origin: string;
  readonly nativeId: string;
}

/** When `day` (YYYY-MM-DD) closes, ms, and by what: the night that settled it, or null while it is tentative. */
export interface DayClose {
  readonly day: string;
  readonly at: number;
  readonly night: ClosingNight | null;
}

/**
 * A day whose close moved, as a module is asked to re-file it (sdk/server.ts's `refileDay`): what began from the earlier
 * of `from` and `to` (ms) up to the later was filed by the old close on one of `day` and the next day, and belongs now
 * on the other.
 */
export interface DayRefile {
  readonly day: string;
  /** Where it closed before: a close the module may have last filed by. A day that closed more than once since is asked from each. */
  readonly from: number;
  /** Where it closes now. */
  readonly to: number;
}

/** `day`'s close while its morning has no night in: TENTATIVE_CLOSE on the next date. */
export const tentativeClose = (day: string): DayClose => ({ day, at: wallClock(addDays(day, 1), TENTATIVE_CLOSE), night: null });

/**
 * The closes `nights` settle (each with the module that handed it), oldest day first: for each morning one of them
 * overlaps, the day before's, by the longest of them (the first handed, of two as long). Days no night settles are not
 * among them: they keep their tentative close.
 */
export function closesOf(nights: ReadonlyArray<NightSlept & { readonly module: string }>): DayClose[] {
  const longest = new Map<string, NightSlept & { readonly module: string }>();
  for (const night of nights) {
    if (!(night.wokeAt > night.asleepAt)) continue;
    for (let morning = dayKey(night.asleepAt), last = dayKey(night.wokeAt); morning <= last; morning = addDays(morning, 1)) {
      const overlaps = night.asleepAt < wallClock(morning, MORNING_ENDS) && night.wokeAt > wallClock(morning, "00:00");
      const held = longest.get(morning);
      if (overlaps && (held === undefined || night.sleptSeconds > held.sleptSeconds)) longest.set(morning, night);
    }
  }
  return [...longest]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([morning, night]) => {
      const tentative = wallClock(morning, TENTATIVE_CLOSE);
      // A day still awake at 06:00 holds the instant he fell asleep (one ms past it is the next day's first), so a
      // night whose In bed and Asleep are one instant, as the tracker often has them, is its evening's whole.
      const at = night.asleepAt > tentative ? night.asleepAt + 1 : night.wokeAt < tentative ? night.wokeAt : tentative;
      return { day: addDays(morning, -1), at, night: { module: night.module, origin: night.origin, nativeId: night.nativeId } };
    });
}

/** The settled closes this process knows, by day. */
let settled = new Map<string, DayClose>();

/** What says the closes again when they may have changed elsewhere (watchDayCloses): null while they have not. */
let source: (() => readonly DayClose[] | null) | null = null;

/** The settled closes as they are now, read again first from `source` when it has new ones. */
function current(): ReadonlyMap<string, DayClose> {
  const fresh = source?.();
  if (fresh) setDayCloses(fresh);
  return settled;
}

/** Sets every settled close this process reads (closesOf's, as the calendar keeps them): a day not among them is tentative. */
export function setDayCloses(closes: readonly DayClose[]): void {
  settled = new Map(closes.map((close) => [close.day, close]));
}

/** Sets the settled closes of the days from `from` to before `to` (YYYY-MM-DD) to `closes`, the others as they were: the page's, as each read of days tells it them. */
export function mergeDayCloses(from: string, to: string, closes: readonly DayClose[]): void {
  const kept = [...settled.values()].filter((close) => close.day < from || close.day >= to);
  setDayCloses([...kept, ...closes.filter((close) => close.day >= from && close.day < to)]);
}

/**
 * Reads the settled closes from `read` whenever it says them, before each use: the server's, which a command in
 * another process may have changed (server/calendar/dayCloses.ts). Null for none.
 */
export function watchDayCloses(read: (() => readonly DayClose[] | null) | null): void {
  source = read;
}

/** When `day` closes: its settled close, else its tentative one. */
export const dayCloseOf = (day: string): DayClose => current().get(day) ?? tentativeClose(day);

/** The settled closes of the days from `from` to before `to` (YYYY-MM-DD), oldest first. */
export const settledCloses = (from: string, to: string): DayClose[] =>
  [...current().values()].filter((close) => close.day >= from && close.day < to).toSorted((a, b) => (a.day < b.day ? -1 : 1));

/**
 * Of `closes`, those not at their tentative 06:00: what the page is told (viewer/wire.ts), as a close a night settled
 * at 06:00 parts the days where a tentative one does.
 */
export const movedCloses = (closes: readonly DayClose[]): DayClose[] => closes.filter((close) => close.at !== tentativeClose(close.day).at);

/** Every settled close this process knows, oldest first. */
export const everySettledClose = (): DayClose[] => [...current().values()].toSorted((a, b) => (a.day < b.day ? -1 : 1));
