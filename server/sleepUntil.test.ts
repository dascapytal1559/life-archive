// A wait by the wall clock (sleepUntil.ts) on a clock of the test's own: it ends at its time when the machine stays
// awake, and within a step of waking when the machine slept past its time, which one Effect.sleep of the whole wait
// does not (its timers' clock stops while the machine sleeps, as the faked timers' clock stays put here while the
// system time jumps).

import { Effect, Fiber } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sleepFor, sleepUntil, WAKE_STEP_MS } from "./sleepUntil.ts";

afterEach(() => vi.useRealTimers());

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 7, 12, 0);

/** Runs `wait` from START, answering whether it has ended. */
function waiting(wait: Effect.Effect<void>) {
  vi.useFakeTimers({ now: START, toFake: ["Date", "setTimeout", "clearTimeout"] });
  let ended = false;
  const fiber = Effect.runFork(wait.pipe(Effect.tap(() => Effect.sync(() => void (ended = true)))));
  const flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  /** The timers run on by `ms`, a step at a time, as an awake machine's do. */
  const awake = async (ms: number) => {
    for (let left = ms; left > 0; left -= WAKE_STEP_MS) {
      await vi.advanceTimersByTimeAsync(Math.min(left, WAKE_STEP_MS));
      await flush();
    }
  };
  return { ended: () => ended, awake, flush, stop: () => Effect.runPromise(Fiber.interrupt(fiber)) };
}

describe("a wait by the wall clock", () => {
  it("ends at its time on a machine awake throughout, and not before", async () => {
    const wait = waiting(sleepUntil(START + 3 * HOUR));
    await wait.awake(3 * HOUR - WAKE_STEP_MS);
    expect(wait.ended()).toBe(false);
    await wait.awake(WAKE_STEP_MS);
    expect(wait.ended()).toBe(true);
  });

  it("ends within a step of waking when the machine slept past its time", async () => {
    const wait = waiting(sleepFor(18 * HOUR));
    await wait.awake(2 * HOUR);
    // Asleep for twenty hours: the wall clock moves on, the timers' clock does not.
    vi.setSystemTime(Date.now() + 20 * HOUR);
    await wait.flush();
    expect(wait.ended()).toBe(false);
    await wait.awake(WAKE_STEP_MS);
    expect(wait.ended()).toBe(true);
    await wait.stop();
  });

  it("ends at once when its time has come already", async () => {
    const wait = waiting(sleepUntil(START - 1));
    await wait.flush();
    expect(wait.ended()).toBe(true);
  });
});
