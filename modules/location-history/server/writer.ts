// The captain's walks and rides written as workouts of his, with no question (module.ts's `work`): what walksAndRides.ts
// says stands written, handed to the exercise module (../services.ts's TripWorkouts) a span at a time, whole. So the
// calendar always follows what his phone and his word say now: a walk is written once the phone's record reaches past its
// end, grows if he walks on after a longer stop, and goes when a device's workout is imported over it.
//
// As the server starts, the whole of the recorder's motion record is written, from its first change (26 November 2026 on
// his): a rule changed is a record written again, with no backfill of its own. Then every LOOK_EVERY_MS the last
// RECENT_MS, and as far back as anything the phone has sent since the last look reaches (one that was away from the
// tailnet for a fortnight sends that fortnight late). His word writes at once (sayAndWrite). With the exercise module off
// nothing is written.
//
// Each write first asks the open places list where the walks' stops were (stopNames.ts's keepListed). His word on a
// stop writes the whole record, as it names every stop at that place, years back.

import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, NotFoundError, Option, type UnavailableError } from "life-archive/sdk/server.ts";
import { TripWorkouts } from "../services.ts";
import { REACH_MS } from "./outings.ts";
import { keepListed, sayStop, type NamedStop, type Naming } from "./stopNames.ts";
import { firstWalking, loggedOver, loggedSpan, recordNamed, say, timeSourceOf, walksAndRides, type Changed, type WalkOrRide, type Word } from "./walksAndRides.ts";

/** How often the latest days are looked at again. */
export const LOOK_EVERY_MS = 5 * 60_000;
/** The days every look reads: eight, so a watch that synced a week late still takes the walk it logged. */
const RECENT_MS = 8 * REACH_MS;
/** The whole record is written this much at a time, so the server answers between. */
const PART_MS = 28 * REACH_MS;

/** Writes the walks and rides that began in [from, to) as they stand now, and takes away those that stand no more; nothing with the exercise module off. */
const writeSpan = (db: DatabaseSync, from: number, to: number): Effect.Effect<void, UnavailableError> =>
  Effect.gen(function* () {
    const keeper = yield* Effect.serviceOption(TripWorkouts);
    if (Option.isNone(keeper)) return;
    const logged = yield* loggedOver(loggedSpan(from, to));
    const now = yield* Clock.currentTimeMillis;
    const read = () => walksAndRides(db, now, from, to, logged);
    const before = read();
    const renamed = yield* keepListed(db, before.flatMap((one) => one.stops));
    const written = (renamed ? read() : before).filter((one) => one.standing === "written");
    yield* keeper.value.keep(
      { from, to },
      written.map((one) => ({
        trip: one.id, family: one.family, start: one.start, end: one.end, meters: one.meters, stops: one.stops.map(({ from, to, named }) => ({ from, to, named })), saidAt: one.saidAt, timeSource: timeSourceOf(one),
      })),
    );
  });

/** Writes the whole record's, from its first change of motion or the first thing he said; nothing with the exercise module off. */
export const writeAll = (db: DatabaseSync): Effect.Effect<void, UnavailableError> =>
  Effect.gen(function* () {
    const keeper = yield* Effect.serviceOption(TripWorkouts);
    if (Option.isNone(keeper)) return;
    const now = yield* Clock.currentTimeMillis;
    for (let from = firstWalking(db) ?? now; from < now; from += PART_MS) {
      yield* writeSpan(db, from, Math.min(from + PART_MS, now));
      yield* Effect.yieldNow;
    }
  });

/** The earliest time anything the phone sent since `since` is of; null when it sent nothing. */
const sentSince = (db: DatabaseSync, since: number): number | null =>
  (db.prepare("SELECT min(at) AS at FROM (SELECT min(captured_at) AS at FROM recorder_activity WHERE received_at >= ? UNION ALL SELECT min(min(captured_at, coalesce(arrived_at, captured_at))) FROM recorder_event WHERE updated_at >= ?)").get(since, since) as { at: number | null }).at;

/** The writer as the server runs it: the whole record as it starts, then the latest days every LOOK_EVERY_MS, until the fiber is interrupted. A look that fails says so once and the next tries again. */
export function walksWriter(db: DatabaseSync, log: (line: string) => void = (line) => console.log(`[location-history] ${line}`)): Effect.Effect<void> {
  let told: string | null = null;
  const telling = (look: Effect.Effect<void, UnavailableError>) =>
    look.pipe(
      Effect.tap(() => Effect.sync(() => (told = null))),
      Effect.as(true),
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          const line = `his walks and rides could not be written: ${String(cause)}`;
          if (line !== told) log(line);
          told = line;
          return false;
        }),
      ),
    );
  return Effect.gen(function* () {
    let whole = false;
    let looked = yield* Clock.currentTimeMillis;
    while (true) {
      const now = yield* Clock.currentTimeMillis;
      if (!whole) whole = yield* telling(writeAll(db));
      else {
        const from = Math.min(now - RECENT_MS, (sentSince(db, looked) ?? now) - REACH_MS);
        if (yield* telling(writeSpan(db, from, now))) looked = now;
      }
      yield* Effect.sleep(LOOK_EVERY_MS);
    }
  });
}

/** Keeps `word` as his word on each of `records` (null: takes it back), all or none (walksAndRides.ts's `say`), and writes what that changes at once: each record's word before and after, with its span. */
export const sayAndWrite = (db: DatabaseSync, records: readonly string[], word: Word | null, unless?: { readonly saidSince: Word | null }): Effect.Effect<Changed[], NotFoundError | UnavailableError> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const changes = yield* say(db, now, records, word, unless);
    yield* writeSpan(db, Math.min(...changes.map((one) => one.start)) - REACH_MS, Math.max(...changes.map((one) => one.end ?? one.start)) + REACH_MS);
    return changes;
  });

/** A walk and one of its stops, which began at `from` (ms, to the second). */
export const stopOf = (db: DatabaseSync, record: string, from: number): Effect.Effect<{ walk: WalkOrRide; stop: NamedStop }, NotFoundError | UnavailableError> =>
  Effect.gen(function* () {
    const walk = yield* recordNamed(db, yield* Clock.currentTimeMillis, record);
    if (walk === null) return yield* new NotFoundError(`there is no walk ${record}`);
    // An agent gives a stop back by its start as it was told it, to the second.
    const second = (at: number) => Math.floor(at / 1000);
    const stop = walk.stops.find((one) => second(one.from) === second(from));
    return stop ? { walk, stop } : yield* new NotFoundError(`${record} has no stop that began then`);
  });

/** Keeps `word` as his on the stop of the walk `record` that began at `from` (null: takes it back), and writes what that names at once: his word before, and the stop now. */
export const nameStop = (db: DatabaseSync, record: string, from: number, word: Naming | null): Effect.Effect<{ before: Naming | null; stop: NamedStop }, NotFoundError | UnavailableError> =>
  Effect.gen(function* () {
    const { stop } = yield* stopOf(db, record, from);
    const before = sayStop(db, yield* Clock.currentTimeMillis, stop, word);
    yield* writeAll(db);
    return { before, stop: (yield* stopOf(db, record, from)).stop };
  });
