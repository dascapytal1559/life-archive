// A clock for the worker's tests: it reads `time.now`, which the test moves by hand past a wait instead of waiting it
// out, and every sleep on it passes at once (Instagram's gap before its picture, say).

import { Clock, Effect } from "effect";

/** A clock at `time.now`, as the test moves it. */
export const movedByHand = (time: { now: number }): Clock.Clock => ({
  currentTimeMillisUnsafe: () => time.now,
  currentTimeMillis: Effect.sync(() => time.now),
  currentTimeNanosUnsafe: () => BigInt(time.now) * 1_000_000n,
  currentTimeNanos: Effect.sync(() => BigInt(time.now) * 1_000_000n),
  monotonicTimeNanosUnsafe: () => BigInt(time.now) * 1_000_000n,
  monotonicTimeNanos: Effect.sync(() => BigInt(time.now) * 1_000_000n),
  sleep: () => Effect.void,
});

/** Runs `effect` on a clock moved by hand (movedByHand). */
export const runAt = <A>(time: { now: number }, effect: Effect.Effect<A>): Promise<A> =>
  Effect.runPromise(effect.pipe(Effect.provideService(Clock.Clock, movedByHand(time))));
