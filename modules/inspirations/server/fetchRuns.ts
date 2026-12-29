// The inspirations' fetches in flight (agents.ts's inspirations_fetch), and the downloads of a post's media
// (downloadTool.ts's inspirations_download), each kind its own FetchRuns keyed by what it works on: each runs in a fiber of its own, apart from the
// MCP call that started it, so a call answers within its client's limit (Claude Code gives up on an MCP request after
// 60 s, while a video's fetch can take minutes) and a client that gave up leaves the fetch to finish and be kept. One
// fetch at a time, so a fetch has the host's browser and the Mac's work to itself; one fetch per item, so a call for an item already being
// fetched joins that fetch rather than starting another. A fetch's failure is kept until the item is fetched again, so
// a caller that came back later is told it rather than meeting a silent second fetch, and it is logged. The fibers are
// the module's own (FetchFibers, in its services Layer): as the server stops they are interrupted, so a fetch's host
// session and temporary files are let go. All of it lives in this server's memory: a fetch cut short by a restart is
// simply not there afterwards.

import { Cause, Clock, Context, Deferred, Effect, Exit, FiberSet, Layer, Option, Semaphore } from "effect";
import { ToolRefused } from "life-archive/sdk/server.ts";

/** A fetch in flight: waiting its turn behind another item's, or running, since `since`. */
export interface FetchRun<A> {
  state: "waiting" | "running";
  since: number;
  readonly done: Deferred.Deferred<A, ToolRefused>;
}

/** A fetch that failed, at `at`, and why. */
export interface FetchFailure {
  readonly at: number;
  readonly message: string;
}

/** An item's fetch as a caller sees it: in flight, failed since it was last fetched, or nothing (never fetched, or done). */
export type FetchState = { readonly state: "waiting" | "running"; readonly since: number } | ({ readonly state: "failed" } & FetchFailure);

/** Why an ended fetch failed, in a line. */
const failureOf = (cause: Cause.Cause<ToolRefused>): string => {
  const error = Cause.findErrorOption(cause);
  if (Option.isSome(error)) return error.value.message;
  if (Cause.hasInterruptsOnly(cause)) return "the fetch was stopped before it ended";
  const squashed = Cause.squash(cause);
  return `the fetch failed: ${squashed instanceof Error ? squashed.message : String(squashed)}`;
};

/** The fibers the inspirations' fetches run in, owned by the module's services Layer and interrupted as it closes. */
export class FetchFibers extends Context.Service<FetchFibers, FiberSet.FiberSet<unknown, unknown>>()("life-archive/inspirations/FetchFibers") {}

/** The module's fetch fibers, for its services Layer. */
export const fetchFibersLayer = Layer.effect(FetchFibers, FiberSet.make<unknown, unknown>());

/**
 * The runs of one kind of one door's inspirations tools (an item's fetches, by its number; a post's downloads, by its
 * link), each named in the log as `named` says ("inspiration #12").
 */
export class FetchRuns<A, K extends number | string = number> {
  private readonly runs = new Map<K, FetchRun<A>>();
  private readonly failures = new Map<K, FetchFailure>();
  private readonly one = Semaphore.makeUnsafe(1);
  private readonly named: (key: K) => string;

  constructor(named: (key: K) => string = (key) => `the fetch of inspiration #${key}`) {
    this.named = named;
  }

  /** Item `id`'s fetch in flight, or null. */
  inFlight(id: K): FetchRun<A> | null {
    return this.runs.get(id) ?? null;
  }

  /** How item `id`'s last fetch failed, when it did and nothing has been fetched since. */
  failure(id: K): FetchFailure | null {
    return this.failures.get(id) ?? null;
  }

  /** Item `id`'s fetch as a caller sees it. */
  state(id: K): FetchState | null {
    const run = this.runs.get(id);
    if (run) return { state: run.state, since: run.since };
    const failure = this.failures.get(id);
    return failure ? { state: "failed", ...failure } : null;
  }

  /**
   * Item `id`'s fetch in flight, or `work` started as its fetch in a fiber of its own (waiting its turn behind any other
   * item's): the run, and whether this call started it. The check and the start are one step, so two calls never start two.
   */
  start(id: K, work: Effect.Effect<A, ToolRefused>): Effect.Effect<{ run: FetchRun<A>; started: boolean }, never, FetchFibers> {
    const { runs, failures, one, named } = this;
    return Effect.gen(function* () {
      const fibers = yield* FetchFibers;
      const now = yield* Clock.currentTimeMillis;
      const running = runs.get(id);
      if (running) return { run: running, started: false };
      const run: FetchRun<A> = { state: "waiting", since: now, done: Deferred.makeUnsafe<A, ToolRefused>() };
      runs.set(id, run);
      failures.delete(id);
      const turn = Effect.gen(function* () {
        run.state = "running";
        run.since = yield* Clock.currentTimeMillis;
        return yield* work;
      });
      const ended = (exit: Exit.Exit<A, ToolRefused>) =>
        Effect.gen(function* () {
          const at = yield* Clock.currentTimeMillis;
          yield* Effect.sync(() => {
            runs.delete(id);
            if (Exit.isSuccess(exit)) return void failures.delete(id);
            failures.set(id, { at, message: failureOf(exit.cause) });
            console.error(`[inspirations] ${named(id)} failed:`, Cause.pretty(exit.cause));
          });
          yield* Deferred.done(run.done, exit);
        });
      yield* FiberSet.run(fibers, one.withPermits(1)(turn).pipe(Effect.onExit(ended)));
      return { run, started: true };
    });
  }
}
