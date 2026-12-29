// The plans module's made-up plans, for its tests, `npm run testing-data` and the demo: one made-up Google account's
// calendars over the days the location history's made-up recorder holds (its fixtures/recorder.ts: days 8 to 10 of the
// ten from today less ten, about the made-up town of Sampletown), so each of the rule's outcomes shows beside it:
//
//   day 8, 18:15–19:30  a picnic at Sampletown Park, a taught place where the recorder has him 18:22–19:28: likely, and
//                       on the calendar then, as his location times it (server/times.ts), not when it was planned
//   day 8, 20:30–21:30  a call, with no place: still a plan by the rule, but he told an agent he had it, till 22:00, so his
//                       word makes it went, from 20:30 as planned (nothing times its start) to 22:00 by his word
//   day 8, 12:00–13:00  a lunch he declined: kept, and off the calendar
//   day 9, 09:15–10:45  groceries at the Market hall, a place Google named, where the recorder has him 09:22–10:38: likely
//   day 9, 14:00–15:00  the dentist, a taught place across town, while the recorder has him at home: elsewhere; its place
//                       long, with the way in, as a calendar's place often is (the calendar's day must wrap it, not run
//                       it past a phone's edge)
//   day 9, all day      a day off, with no time to check
//   tomorrow, 12:30     a lunch still to come
//
// Each plan the rule checks has its check kept as the rule gives it over the location history's made-up days (the
// shipped set's corroboration test holds the rule to them), so the calendar shows where each stands
// (server/standing.ts): the picnic, the call and the groceries confirmed, the dentist missed, the day off and the lunch
// to come unproven, from day 9, when the made-up account's calendar was first read (settings.ts's default).
//
// Made up, as everything in a fixture must be: never a real person, place or number.

import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf, type Clock, Effect, transaction, wallClock } from "life-archive/sdk/server.ts";
import type { PlansEvent, PlansEventEvent } from "../events.ts";
import { applyPlans } from "../server/apply.ts";
import { keepChecks } from "../server/kept.ts";
import { teachPlace } from "../server/places.ts";
import { keepWord } from "../server/words.ts";

/** The made-up account's address. */
export const MADE_UP_ACCOUNT = "riley.self@example.com";

/** The made-up calendar he shares with Ada, and its name, which the made-up settings show only what is backed of (../testing-data/settings.json). */
export const SHARED_CALENDAR = "riley-and-ada@example.com";
export const SHARED_CALENDAR_NAME = "Riley and Ada";

/** The location history's made-up park, and a spot across town from its made-up home (its fixtures/timeline.ts's places). */
const PARK: [number, number] = [50.5321, 10.4712];
const DENTIST: [number, number] = [50.5105, 10.5302];

/** A fixed Effect clock stopped at `ms`, for tests that drive Effect services and tools at a known instant. */
export const stoppedAt = (ms: number): Clock.Clock => ({
  currentTimeMillisUnsafe: () => ms,
  currentTimeMillis: Effect.succeed(ms),
  currentTimeNanosUnsafe: () => BigInt(ms) * 1_000_000n,
  currentTimeNanos: Effect.succeed(BigInt(ms) * 1_000_000n),
  monotonicTimeNanosUnsafe: () => BigInt(ms) * 1_000_000n,
  monotonicTimeNanos: Effect.succeed(BigInt(ms) * 1_000_000n),
  sleep: () => Effect.void,
});

/** The first of the location history's ten made-up days, as its fixtures/timeline.ts counts them. */
export const firstMadeUpDay = (today: string): string => addDays(today, -10);

/** The made-up plans' events, about the day `today`. */
export function madeUpPlanEvents(today: string): PlansEvent[] {
  const first = firstMadeUpDay(today);
  let n = 0;
  const plan = (day: string, from: string, to: string, title: string, location: string, more: Partial<PlansEventEvent> = {}): PlansEventEvent => ({
    kind: "plans-event", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, id: `made-up-${++n}`, status: "confirmed", title, location,
    start: wallClock(day, from), end: wallClock(day, to), allDay: null, answer: "own", others: 0, recurring: false, fromGmail: false, free: false,
    updated: wallClock(first, "08:00"), ...more,
  });
  const day8 = addDays(first, 8);
  const day9 = addDays(first, 9);
  return [
    { kind: "plans-calendar", account: MADE_UP_ACCOUNT, calendar: MADE_UP_ACCOUNT, name: "Riley Self", primary: true },
    plan(day8, "12:00", "13:00", "Team lunch", "Cafe Placeholder, Sample Street", { answer: "declined", others: 6 }),
    plan(day8, "18:15", "19:30", "Picnic with Ada Sample", "Sampletown Park", { answer: "accepted", others: 1 }),
    plan(day8, "20:30", "21:30", "Call with Bruno Example", ""),
    plan(day9, "09:15", "10:45", "Groceries", "Market hall, Sample Street, Sampletown"),
    plan(day9, "14:00", "15:00", "Dentist", "Sample Street Dental, Level 2, 12 Sample Street, Sampletown (enter by the side door beside the pharmacy)", { fromGmail: true }),
    { ...plan(day9, "00:00", "00:00", "Day off", ""), start: wallClock(day9, "00:00"), end: wallClock(addDays(day9, 1), "00:00"), allDay: { startDay: day9, endDay: addDays(day9, 1) }, free: true },
    plan(addDays(today, 1), "12:30", "13:30", "Lunch with Bruno Example", "Cafe Placeholder, Sample Street", { answer: "not-answered", others: 1 }),
  ];
}

/**
 * Writes the made-up plans, the places they are taught by and their checks, into the module's database, about `now`'s
 * day: the archive's day (06:00 to 06:00), as the module reads them and the made-up location history is written, so
 * the two agree in the small hours too.
 */
export function writeMadeUpPlans(db: DatabaseSync, dataDir: string, now = Date.now()): void {
  const today = calendarDayOf(now);
  const day9 = addDays(firstMadeUpDay(today), 9);
  transaction(db, () => {
    // The made-up calendar first read on day 9's morning, so the made-up days lie both sides of when unproven plans begin.
    const read = Math.min(now, wallClock(day9, "08:00"));
    const id = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('google-calendar', 'google-calendar', 'live', 'made up', ?, ?, 'ok')").run(read, read).lastInsertRowid);
    applyPlans(madeUpPlanEvents(today), db, { id, platform: "google-calendar", kind: "live", seenAt: now, folder: dataDir });
    teachPlace(db, { label: "Sampletown Park", lat: PARK[0], lng: PARK[1], radiusM: 300 }, "made up", now);
    teachPlace(db, { label: "Sample Street Dental", lat: DENTIST[0], lng: DENTIST[1], radiusM: 150 }, "made up", now);
    const call = db.prepare("SELECT id, start_at AS start, end_at AS end FROM plan WHERE google_id = 'made-up-3'").get() as { id: number; start: number; end: number };
    keepWord(db, { planId: call.id, went: "yes", start: null, end: call.end + 30 * 60_000, words: "The made-up call with Bruno ran long, we talked till ten.", source: "agent", journalDay: null, saidAt: call.end + 3600_000, keptBy: "made up", keptAt: now });
    const planOf = (googleId: string) => (db.prepare("SELECT id FROM plan WHERE google_id = ?").get(googleId) as { id: number }).id;
    const day8 = addDays(day9, -1);
    const at = (day: string, time: string) => wallClock(day, time);
    keepChecks(db, [
      { planId: planOf("made-up-2"), rule: "likely", why: null, place: "Sampletown Park", evidence: [{ source: "recorder", from: at(day8, "18:22"), to: at(day8, "19:28"), count: null, words: "phone: Sampletown Park 6:22–7:28 pm" }], checkedAt: now },
      { planId: planOf("made-up-3"), rule: "plan", why: "it names no place", place: null, evidence: [], checkedAt: now },
      { planId: planOf("made-up-4"), rule: "likely", why: null, place: "Market hall", evidence: [{ source: "recorder", from: at(day9, "09:22"), to: at(day9, "10:38"), count: null, words: "phone: Market hall 9:22–10:38 am" }], checkedAt: now },
      { planId: planOf("made-up-5"), rule: "elsewhere", why: "his location history has him elsewhere, 2.1 km from Sample Street Dental at the closest", place: "Sample Street Dental", evidence: [], checkedAt: now },
    ]);
  });
}

/**
 * Writes the made-up calendar he shares with Ada beside his own (writeMadeUpPlans first), about `now`'s day, so a
 * calendar shown only once backed (settings.ts's backedOnly) is seen in the testing data and the demo:
 *
 *   day 9, 16:00–17:30  a choir concert nothing backs: off the calendar
 *   day 9, 19:30–21:00  a dinner he told an agent he had: on it
 *   day 9, all day      a fair nothing backs: off it
 *   in two days, 19:00  a games night still to come: off it
 */
export function writeMadeUpSharedCalendar(db: DatabaseSync, dataDir: string, now = Date.now()): void {
  const today = calendarDayOf(now);
  const day9 = addDays(firstMadeUpDay(today), 9);
  const plan = (id: string, day: string, from: string, to: string, title: string, location: string): PlansEventEvent => ({
    kind: "plans-event", account: MADE_UP_ACCOUNT, calendar: SHARED_CALENDAR, id, status: "confirmed", title, location, start: wallClock(day, from), end: wallClock(day, to),
    allDay: null, answer: "own", others: 0, recurring: false, fromGmail: false, free: false, updated: wallClock(day9, "08:00"),
  });
  const dinner = plan("made-up-shared-2", day9, "19:30", "21:00", "Dinner with Ada Sample", "");
  applyPlans([
    { kind: "plans-calendar", account: MADE_UP_ACCOUNT, calendar: SHARED_CALENDAR, name: SHARED_CALENDAR_NAME, primary: false },
    plan("made-up-shared-1", day9, "16:00", "17:30", "Choir concert", "Sampletown Hall, Sample Street, Sampletown"),
    dinner,
    { ...plan("made-up-shared-3", day9, "00:00", "00:00", "Sampletown fair", ""), end: wallClock(addDays(day9, 1), "00:00"), allDay: { startDay: day9, endDay: addDays(day9, 1) }, free: true },
    plan("made-up-shared-4", addDays(today, 2), "19:00", "21:30", "Games night", ""),
  ], db, { id: 1, platform: "google-calendar", kind: "live", seenAt: now, folder: dataDir });
  const { id } = db.prepare("SELECT id FROM plan WHERE google_id = 'made-up-shared-2'").get() as { id: number };
  keepWord(db, { planId: id, went: "yes", start: null, end: null, words: "Dinner with Ada was lovely.", source: "agent", journalDay: null, saidAt: dinner.end + 3600_000, keptBy: "made up", keptAt: now });
}
