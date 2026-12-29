// A wait for a time by the wall clock. Effect.sleep counts on a clock that stops while the machine sleeps (Node's timers
// run on a monotonic clock, which on a Mac does not advance while it sleeps), so one long sleep, worked out as a time
// less now, ends as much later as the machine slept: a wait for tomorrow's 06:00 begun on a Mac asleep each night from
// 23:00 to 07:00 ends near 14:00. A wait by the wall clock sleeps in steps of at most WAKE_STEP_MS and reads the clock
// after each, so it ends at most a step after its time, however long the machine slept meanwhile.

import { Clock, Effect } from "effect";

/** The longest a wait by the wall clock sleeps before it reads the clock again. */
export const WAKE_STEP_MS = 60_000;

/** Waits until the wall clock (Clock.currentTimeMillis) reads `at` or later; at once when it already does. */
export const sleepUntil = (at: number): Effect.Effect<void> =>
  Effect.gen(function* () {
    for (let left = at - (yield* Clock.currentTimeMillis); left > 0; left = at - (yield* Clock.currentTimeMillis)) yield* Effect.sleep(Math.min(left, WAKE_STEP_MS));
  });

/** Waits `ms` by the wall clock, as sleepUntil waits for `ms` from now. */
export const sleepFor = (ms: number): Effect.Effect<void> => Clock.currentTimeMillis.pipe(Effect.flatMap((now) => sleepUntil(now + ms)));
