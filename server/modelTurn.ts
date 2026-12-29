// The big local models' turns: Nemotron 3.5 Transcribe (voiceTools.ts: the voice journals and a fetched video's
// words), the inspirations' listener (Qwen3-Omni) and the day reconcile's look at his photos (SigLIP2, then Gemma:
// modules/reconcile/server/models.ts). Each needs from
// a few to some 20 GB of memory while it is loaded, and two of them at once, or one beside a whole test run, push a
// machine into swap and slow everything on it several times over. So each takes the machine's heavy-run lock
// (heavyLock.ts) for as long as its model is loaded, and lets it go as it stops: one at a time, and never started while
// a heavy test run holds the same lock.
//
// The lock's file is MODELS_LOCK (the environment, then .env.local): on a machine whose test runs take turns too, the
// file they take (heavyLock.ts: ~/.local/state/heavy-test.lock unless HEAVY_TEST_LOCK names another), so models and
// test runs share one queue. Unset, nothing waits, as on a machine with nothing else heavy on it.
//
// A model waits long rather than skip its work: up to TURN_WAIT_SECONDS, which no heavy run's turn comes near (a whole
// test run takes some ten minutes, and a test run gives up its own wait after an hour). One that waited that long and
// gave up fails as its caller fails any model that did not run, saying so (TurnNotTaken's message), so a stuck holder
// shows in the caller's log instead of a silent queue: the voice journal tries the recording again at its next pass.

import { Data, Effect, type Scope } from "effect";
import { pathSetting } from "./dataHome.ts";
import { LockNotTaken } from "./fileLock.ts";
import { takeHeavyLock } from "./heavyLock.ts";

/** The setting naming the lock's file. */
export const MODELS_LOCK = "MODELS_LOCK";

/** The longest a model waits for its turn: three hours. */
export const TURN_WAIT_SECONDS = 3 * 3600;

/** A model's turn that was not taken: its wait ran out (`timedOut`), the lock tool failed, or the wait was given up. */
export class TurnNotTaken extends Data.TaggedError("TurnNotTaken")<{ readonly message: string; readonly timedOut?: boolean }> {}

/** The lock's file this installation names (MODELS_LOCK, the environment then .env.local), or null for none. */
export function modelsLock(env: NodeJS.ProcessEnv = process.env): string | null {
  return pathSetting(MODELS_LOCK, { env }) ?? null;
}

export interface TurnOptions {
  /** The lock's file; the installation's (modelsLock) unless given, and null for none. */
  readonly lock?: string | null;
  readonly waitSeconds?: number;
  /** Where to say that it waits and how long it waited (the log); nothing is said of a turn taken at once. */
  readonly say?: (line: string) => void;
}

/**
 * The turn of the model `what` ("Nemotron"), held until the scope closes: taken at once when no other heavy run holds
 * the lock, else when the one before lets it go. Interrupted while it waits, the wait is given up and nothing is held.
 */
export const modelTurn = (what: string, { lock = modelsLock(), waitSeconds = TURN_WAIT_SECONDS, say = (line) => console.log(line) }: TurnOptions = {}): Effect.Effect<void, TurnNotTaken, Scope.Scope> =>
  lock === null
    ? Effect.void
    : Effect.acquireRelease(
        Effect.tryPromise({
          try: (signal) => takeHeavyLock({ file: lock, what, waitSeconds, say, signal }),
          catch: (error) => new TurnNotTaken({ message: `${what} did not get its turn: ${(error as Error).message}`, timedOut: error instanceof LockNotTaken && error.timedOut }),
        }),
        (held) => Effect.promise(async () => held?.release()),
        { interruptible: true },
      ).pipe(Effect.asVoid);
