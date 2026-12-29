// The captain's walks and rides, as his phone shows them and as he says: which are written as workouts of his, which he
// is asked of, and his word on each (the captain, 3 December 2026: "I think walking and biking is the only types of
// exercise that I don't log ... with a device"; and 13 December 2026, to walks that write themselves: "go and build it").
//
// A walk is the phone's (outings.ts). It is written with no question when two signals that do not lean on each other
// agree: the phone's motion says he walked, and his fixes say it took him over ground at a walk's pace (ground.ts). Where
// his fixes say he stayed where he was (pacing indoors) it is nothing at all. Only where there are too few fixes to say
// either is he asked, by a card on his calendar, and his yes or no settles it.
//
// A ride is his word alone (13 December 2026: "Like, just detect that it's not a walk ... And then so assume it's like
// in some sort of a vehicle. ... So I'm gonna tell you about the bikes."): a recorder trip (recorderTrips.ts) he says he
// rode, however short. Every other trip too fast for a walk is a vehicle, kept in the location data and asked about
// never.
//
// His word on either is kept here (db.ts's `said`), by the record it was said of: a walk, a ride, or neither (a walk he
// dismissed). It wins over the rule, and follows the record should a late batch from the phone give the same time
// another id: it holds for any record of its kind that it covers at least half of, until he says otherwise of that one or
// takes it back there. A workout a device or Rituals logged wins over both: what it covers is neither walk nor ride of
// these, so nothing is ever kept twice.
//
// The exercise module keeps what is written, as workouts of his (writer.ts); this module only says which they are. So
// with the exercise module off there are none: nothing would keep one, and nothing says what a device logged.

import type { DatabaseSync } from "node:sqlite";
import { Effect, NotFoundError, Option, timeOfDay, transaction, UnavailableError, type CalendarRow } from "life-archive/sdk/server.ts";
import { ExerciseSessions, TRIP_ORIGIN, type TripFamily } from "../services.ts";
import { namedNear, type LatLng, type NamedPlace, type PhoneSaid } from "../wire.ts";
import { isWalkId, outingsIn, REACH_MS, walkBegan, type Outing, type Taken } from "./outings.ts";
import { coveringWorkout, recorderTrips, tripSpans, type TripSpan, type TripWorkout } from "./recorderTrips.ts";
import { stopNamer, type NamedStop } from "./stopNames.ts";
import { namedPlaces, snapshots } from "./timeline.ts";

/** What he may say of a record: a walk, a ride, or neither. */
export const WORDS = ["walk", "ride", "neither"] as const;
export type Word = (typeof WORDS)[number];
/** Each in words, as the drawers say it. */
export const WORD_WORDS: Record<Word, string> = { walk: "A walk", ride: "A ride", neither: "Neither" };

/** How a walk or ride stands: written as a workout of his, waiting for his yes or no, or said by him to be neither. */
export const STANDINGS = ["written", "asked", "neither"] as const;
export type Standing = (typeof STANDINGS)[number];

/** A walk or ride of his, as the table, the calendar, the agents and the exercise module are told of it. */
export interface WalkOrRide {
  /** Its record: a walk of the phone's motion (`walk-from-…`) or a recorder trip (`trip-from-…`). */
  id: string;
  family: TripFamily;
  standing: Standing;
  /** What he said of it, and when; null when the phone's two signals alone tell. */
  word: Word | null;
  saidAt: number | null;
  start: number;
  end: number;
  /** Its length along the recorder's fixes, in metres (a lower bound; null when not known), and how many fixes. */
  meters: number | null;
  points: number;
  /** Its stops of four minutes or more, each named when its place is known (stopNames.ts); none kept of a trip's. */
  stops: NamedStop[];
  from: LatLng | null;
  to: LatLng | null;
  /** Home or work, where it began and ended there. */
  fromNamed: NamedPlace["label"] | null;
  toNamed: NamedPlace["label"] | null;
  /** How long the phone said walking in a walk, ms; null of a trip, whose `phone` says what it called it. */
  walkingMs: number | null;
  phone: PhoneSaid | null;
}

/** His word on a record, as kept (null: he took it back): with the span it had when he said it (its end null while it had none yet), and when he said it. */
interface Said {
  record: string;
  word: Word | null;
  start: number | null;
  end: number | null;
  at: number;
}

/** His word as it holds of a record, and when he said it. */
interface Spoken {
  word: Word;
  at: number;
}

const isTripId = (id: string): boolean => id.startsWith("trip-from-");

/** The workouts a device or Rituals logged, which neither a walk nor a ride here is made over. */
export type Logged = readonly TripWorkout[];

/** The home and work places by which an end or a stop is named: the newest export's (none without one). */
export function namedNow(db: DatabaseSync): NamedPlace[] {
  const kept = snapshots(db);
  return kept.length > 0 ? namedPlaces(db, kept[0].id) : [];
}

const saidOf = (db: DatabaseSync): Said[] => db.prepare("SELECT record, word, start_at AS start, end_at AS end, said_at AS at FROM said ORDER BY said_at, record").all() as unknown as Said[];

/** His word on a record, among what he `said`: on its own id, else the latest on one of its kind that covers at least half of it; null for none, or one taken back. */
function saidOn(said: readonly Said[], { id, start, end }: { id: string; start: number; end: number | null }): Spoken | null {
  const found =
    said.find((one) => one.record === id) ??
    said.findLast(
      (one) => end !== null && isTripId(one.record) === isTripId(id) && one.start !== null && one.end !== null && (Math.min(one.end, end) - Math.max(one.start, start)) * 2 >= end - start,
    );
  return found === undefined || found.word === null ? null : { word: found.word, at: found.at };
}

const named = (place: LatLng | null, places: readonly NamedPlace[]) => (place === null ? null : namedNear(place, places));

/** The trips at `now` about [from, to) he says he rode or walked, that have ended and no workout logged covers, each with his word on it. */
function tripsSaid(db: DatabaseSync, now: number, from: number, to: number, said: readonly Said[], logged: Logged): Array<{ span: TripSpan; word: Spoken }> {
  return tripSpans(db, now, from, to).flatMap((span) => {
    const word = span.toVisit === null ? null : saidOn(said, span);
    return word === null || word.word === "neither" || coveringWorkout(logged, span.start, span.end) !== null ? [] : [{ span, word }];
  });
}

/** How a walk of the phone's stands, given his word on it; null for one that is nothing: still under way, or that never left where he was. */
function standingOf(walk: Outing, word: Word | null): Standing | null {
  if (walk.open) return null;
  if (word !== null) return word === "neither" ? "neither" : "written";
  return walk.ground === "went" ? "written" : walk.ground === "untold" ? "asked" : null;
}

/** The span the workouts logged are read over, for the walks and rides that began in [start, end). */
export const loggedSpan = (start: number, end: number): { from: number; to: number } => ({ from: Math.max(0, start - REACH_MS), to: Math.min(Number.MAX_SAFE_INTEGER, end + REACH_MS) });

/** His walks and rides at `now` that began in [start, end), by start, given the workouts logged over loggedSpan's span. */
export function walksAndRides(db: DatabaseSync, now: number, start: number, end: number, logged: Logged): WalkOrRide[] {
  const said = saidOf(db);
  const places = namedNow(db);
  const nameStop = stopNamer(db);
  const reach = loggedSpan(start, end);
  const trips = tripsSaid(db, now, reach.from, reach.to, said, logged);
  const taken: Taken[] = [
    ...logged.map((workout) => ({ from: workout.start, to: workout.end, walk: workout.family === "walk" })),
    ...trips.map(({ span, word }) => ({ from: span.start, to: span.end, walk: word.word === "walk" })),
  ].sort((a, b) => a.from - b.from);
  const walks = outingsIn(db, now, start, end, taken, places).flatMap((walk): WalkOrRide[] => {
    const spoken = saidOn(said, walk);
    const word = spoken?.word ?? null;
    const standing = standingOf(walk, word);
    if (standing === null) return [];
    return [{
      id: walk.id, family: word === "ride" ? "ride" : "walk", standing, word, saidAt: spoken?.at ?? null, start: walk.start, end: walk.end, meters: walk.meters, points: walk.points, stops: walk.stops.map(nameStop),
      from: walk.from, to: walk.to, fromNamed: named(walk.from, places), toNamed: named(walk.to, places), walkingMs: walk.walkingMs, phone: null,
    }];
  });
  const begun = trips.filter(({ span }) => span.start >= start && span.start < end);
  const read = begun.length === 0 ? [] : recorderTrips(db, now, start, end, logged);
  const rides = begun.flatMap(({ span, word }): WalkOrRide[] => {
    const trip = read.find((one) => one.id === span.id);
    if (!trip) return [];
    return [{
      id: trip.id, family: word.word === "walk" ? "walk" : "ride", standing: "written", word: word.word, saidAt: word.at, start: trip.start, end: trip.end, meters: trip.meters, points: trip.points, stops: [],
      from: trip.from, to: trip.to, fromNamed: named(trip.from, places), toNamed: named(trip.to, places), walkingMs: null, phone: trip.phone,
    }];
  });
  return [...walks, ...rides].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}

/** The module whose workouts the calendar holds: the exercise module. */
export const EXERCISE_MODULE = "exercise";

/** Why there is nothing with the exercise module off. */
export const EXERCISE_OFF = "the exercise module is off: it keeps his walks and rides as workouts and says which a device logged, so there are none until it is on";

/** The workouts a device or Rituals logged over [from, to), from the exercise module's sessions (one its sessions match to a walk or ride of this module's among them); refused with the module off. */
export const loggedOver = ({ from, to }: { from: number; to: number }): Effect.Effect<Logged, UnavailableError> =>
  Effect.gen(function* () {
    const sessions = yield* Effect.serviceOption(ExerciseSessions);
    if (Option.isNone(sessions)) return yield* new UnavailableError(EXERCISE_OFF);
    return (yield* sessions.value.between(from, to)).flatMap((session) => {
      const key = session.copies.find((copy) => copy.origin !== TRIP_ORIGIN);
      return key === undefined ? [] : [{ key, family: session.family, start: session.start, end: session.end }];
    });
  });

/** The workouts a device or Rituals logged among the calendar's `rows`: for the table and its editor, which read no service. */
export const loggedAmong = (rows: ReadonlyArray<Pick<CalendarRow, "module" | "origin" | "nativeId" | "subkind" | "at" | "atEnd">>): Logged =>
  rows.flatMap(({ module, origin, nativeId, subkind, at, atEnd }) =>
    module !== EXERCISE_MODULE || origin === TRIP_ORIGIN || atEnd === null ? [] : [{ key: { module, origin, nativeId }, family: subkind as TripWorkout["family"], start: at, end: atEnd }],
  );

/** The same over a span, from the calendar's database as the table reads it. */
export const loggedInCalendar = (calendar: DatabaseSync, { from, to }: { from: number; to: number }): Logged =>
  loggedAmong(
    calendar.prepare("SELECT module, origin, native_id AS nativeId, subkind, at, at_end AS atEnd FROM main.event WHERE kind = 'workout' AND at_end IS NOT NULL AND at < ? AND at_end > ?").all(to, from) as unknown as Parameters<typeof loggedAmong>[0],
  );

/** When the record `id` began, ms; null for one there is none of. */
export function recordBegan(db: DatabaseSync, now: number, id: string): number | null {
  if (isWalkId(id)) return walkBegan(db, id);
  return tripSpans(db, now, 0, Number.MAX_SAFE_INTEGER).find((span) => span.id === id)?.start ?? null;
}

/** How near a record's start its read looks for it, ms: a walk cut part way through a change is named to the second. */
const NEAR_MS = 1000;

/** The walk or ride of record `id` at `now`, as the workouts logged leave it (`loggedIn` reads them over a span); null when it is none (a trip he said nothing of, a walk a device logged). */
export function recordAt(db: DatabaseSync, now: number, id: string, loggedIn: (span: { from: number; to: number }) => Logged): WalkOrRide | null {
  const began = recordBegan(db, now, id);
  if (began === null) return null;
  const [start, end] = [began - NEAR_MS, began + NEAR_MS];
  return walksAndRides(db, now, start, end, loggedIn(loggedSpan(start, end))).find((one) => one.id === id) ?? null;
}

/** The same, as the exercise module's sessions say what is logged. */
export const recordNamed = (db: DatabaseSync, now: number, id: string): Effect.Effect<WalkOrRide | null, UnavailableError> =>
  Effect.gen(function* () {
    const began = recordBegan(db, now, id);
    if (began === null) return null;
    const logged = yield* loggedOver(loggedSpan(began - NEAR_MS, began + NEAR_MS));
    return recordAt(db, now, id, () => logged);
  });

/** His word on a record before it was changed (what followed to it from another record included), and the span it was said over, so the change can be put back and written. */
export interface Changed {
  id: string;
  before: Word | null;
  after: Word | null;
  start: number;
  end: number | null;
}

/**
 * Keeps `word` as his word on each of `records` at `now` (null: takes it back), or refuses, none kept: a record there is
 * none of, a walk still under way or that never left where he was, or one a workout of his already covers. A trip that
 * has not begun (he is still where it will leave from) or ended is kept all the same, and written once it ends. A trip
 * said to be neither only loses his word: it is a vehicle again. A word taken back is kept as taken back, its row never
 * deleted: his word on another record that follows to this one would hold of it again. Given `unless`, what an undo
 * takes back, it is refused where his word is no longer that.
 */
export const say = (db: DatabaseSync, now: number, records: readonly string[], word: Word | null, unless?: { readonly saidSince: Word | null }): Effect.Effect<Changed[], NotFoundError | UnavailableError> =>
  Effect.gen(function* () {
    const changes: Changed[] = [];
    const said = saidOf(db);
    for (const id of new Set(records)) {
      const span = yield* spanToSay(db, now, id);
      const before = saidOn(said, { id, ...span })?.word ?? null;
      if (unless && before !== unless.saidSince) return yield* new UnavailableError(`what ${id} counts as has changed since: ${before === null ? "nothing is said of it" : `it is ${WORD_WORDS[before]}`} now`);
      const after = word === "neither" && isTripId(id) ? null : word;
      changes.push({ id, before, after, ...span });
    }
    transaction(db, () => {
      for (const { id, after, start, end } of changes) {
        db.prepare(
          "INSERT INTO said (record, word, start_at, end_at, said_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (record) DO UPDATE SET word = excluded.word, start_at = excluded.start_at, end_at = excluded.end_at, said_at = excluded.said_at",
        ).run(id, after, start, end, now);
      }
    });
    return changes;
  });

/** The span of the record `id`, when his word may be kept on it (see `say`). */
const spanToSay = (db: DatabaseSync, now: number, id: string): Effect.Effect<{ start: number; end: number | null }, NotFoundError | UnavailableError> =>
  Effect.gen(function* () {
    if (isWalkId(id)) {
      const walk = yield* recordNamed(db, now, id);
      if (walk === null) return yield* new NotFoundError(`there is no walk ${id} to speak of: it is still under way, never left where he was, or a workout of his already covers it`);
      return { start: walk.start, end: walk.end };
    }
    if (!isTripId(id)) return yield* new NotFoundError(`${JSON.stringify(id)} is no record of a walk (walk-from-…) or a trip (trip-from-…)`);
    const trip = tripSpans(db, now, 0, Number.MAX_SAFE_INTEGER).find((span) => span.id === id);
    if (trip) {
      const [over] = trip.toVisit === null ? [] : (yield* loggedOver({ from: trip.start, to: trip.end })).filter((workout) => coveringWorkout([workout], trip.start, trip.end) !== null);
      if (over) return yield* new NotFoundError(`${id} is already a workout of his: a ${over.family} from ${over.key.origin}, ${timeOfDay(over.start)} to ${timeOfDay(over.end)}`);
      return { start: trip.start, end: trip.toVisit === null ? null : trip.end };
    }
    // The visit it will leave, when he is still there.
    const visit = db.prepare("SELECT captured_at AS at FROM recorder_event WHERE kind = 'visit' AND event_id = ?").get(id.slice("trip-from-".length)) as { at: number } | undefined;
    if (!visit) return yield* new NotFoundError(`no recorder trip ${id}`);
    return { start: visit.at, end: null };
  });

/** Where a walk's or ride's time was read, as a time read from his recorded data names its source. */
export const timeSourceOf = (one: Pick<WalkOrRide, "id" | "start" | "end">): string =>
  `location history: ${isTripId(one.id) ? "recorder trip" : "the phone's walking motion"} ${one.id}, ${timeOfDay(one.start)} to ${timeOfDay(one.end)}`;

/**
 * A record's number in the Walks and rides table, whose rows are numbers (the core's edits find a row by one): a 53-bit
 * hash of its id (cyrb53), since its id holds a UUID. As stable as the id; two sharing one would take hundreds of
 * millions of records.
 */
export function recordNumber(id: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) {
    const ch = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** The record numbered `number` (recordNumber), as the table's rows and its edits name one; null for none. */
export function recordNumbered(db: DatabaseSync, now: number, number: string, loggedIn: (span: { from: number; to: number }) => Logged): WalkOrRide | null {
  const is = (id: string) => String(recordNumber(id)) === number;
  const whole = (db.prepare("SELECT event_id AS id FROM recorder_activity WHERE activity = 'walking' AND confidence <> 'low'").all() as Array<{ id: string }>).map(({ id }) => `walk-from-${id}`);
  const said = (db.prepare("SELECT record AS id FROM said").all() as Array<{ id: string }>).map(({ id }) => id);
  const id = whole.find(is) ?? said.find(is);
  if (id !== undefined) return recordAt(db, now, id, loggedIn);
  // One that began part way through a change: its id is known only once it is worked out.
  const first = firstWalking(db);
  return first === null ? null : (walksAndRides(db, now, first, now + 1, loggedIn(loggedSpan(first, now + 1))).find((one) => is(one.id)) ?? null);
}

/** The phone's first change of motion, or the first thing he said: no walk or ride is before it; null with neither. */
export const firstWalking = (db: DatabaseSync): number | null =>
  (db.prepare("SELECT min(at) AS at FROM (SELECT min(captured_at) AS at FROM recorder_activity UNION ALL SELECT min(start_at) FROM said)").get() as { at: number | null }).at;
