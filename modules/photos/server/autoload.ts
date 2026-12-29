// The archive loads the photos by itself: as the server starts, and every 15 minutes after (loader.ts's loadOnce), so
// the Photos page never needs a step in a terminal. With `lazy`, a load reads the library's facts and names alone until
// something first asks for the small pictures, then every load reads them too. A load that fails for a while only (the
// app stopped answering, the launcher was slow) is tried again sooner, in 2 minutes. One that fails for a lasting cause, which only the owner's hand
// puts right (Photos refused in System Settings or its question unanswered, the app not built or built from other code,
// a library setting it would refuse: loader.ts's LoadFailed `lasting`), waits the normal 15 minutes, so the app is not
// launched, and macOS not asked, every 2 minutes for as long as it stands. The page says why it failed, what to do and
// when the next try is. It runs in the module's work (module.ts), interrupted as the server stops.
//
// Off a Mac there is no Photos to read: the page says so, and nothing is tried.

import { Effect } from "effect";
import { LoadFailed, loadOnce, reportLine, type LoadDeps } from "./loader.ts";
import type { PhotoMemory } from "./memory.ts";

/** How long after a load that ended well the next begins. */
export const REFRESH_MS = 15 * 60_000;
/** How long after a load that failed for a while only the next begins (one that failed for a lasting cause waits REFRESH_MS). */
export const RETRY_MS = 2 * 60_000;

export interface AutoloadDeps extends LoadDeps {
  /** Where a line goes for the server's log: counts, times and errors, never a name, a place or a picture. */
  readonly log: (line: string) => void;
  /** The platform this server runs on (process.platform unless said: the tests'). */
  readonly platform?: NodeJS.Platform;
  readonly refreshMs?: number;
  readonly retryMs?: number;
  /** When true, loads read only library names and facts until something first asks for small pictures (`memory.requestPictures`). */
  readonly lazy?: boolean;
}

/** Sleeps `ms`, or wakes at once when something first asks for small pictures. */
const waitOrPictureAsk = (memory: PhotoMemory, ms: number): Effect.Effect<void> =>
  Effect.race(
    Effect.sleep(ms),
    Effect.callback<void>((resume) => {
      if (memory.picturesWanted()) {
        resume(Effect.void);
        return;
      }
      const stop = memory.watchPictureRequests(() => {
        stop();
        resume(Effect.void);
      });
      return Effect.sync(stop);
    }),
  );

/** Loads the photos now and again for as long as the server runs. */
export const autoload = (deps: AutoloadDeps): Effect.Effect<void> =>
  Effect.gen(function* () {
    const { memory, log, lazy = false } = deps;
    if ((deps.platform ?? process.platform) !== "darwin") {
      memory.setStatus({ state: "failed", error: "Photos is a Mac's library, and this archive's server is not running on a Mac", nextAt: null });
      return;
    }
    let lastError: string | null = null;
    for (;;) {
      const pictures = !lazy || memory.picturesWanted();
      memory.setStatus({ state: "loading", error: null, nextAt: null });
      // A load that broke (a bug, not a failure it could say) is a failure too: the schedule goes on.
      const outcome = yield* Effect.result(loadOnce(deps, { pictures }).pipe(Effect.catchDefect((defect) => Effect.fail(new LoadFailed({ message: `the load broke: ${defect instanceof Error ? defect.message : String(defect)}` })))));
      const endedAt = Date.now();
      let wait: number;
      if (outcome._tag === "Success") {
        const report = outcome.success;
        wait = deps.refreshMs ?? REFRESH_MS;
        // A load that found nothing new is not worth a line, unless it follows a failure.
        if (report.changed || lastError !== null) log(reportLine(report));
        lastError = null;
        // If something asked for pictures while a names-only pass was in flight, start the picture load at once.
        if (!pictures && memory.picturesWanted()) continue;
        memory.setStatus({ state: pictures ? "loaded" : "idle", error: null, endedAt, seconds: report.seconds, nextAt: endedAt + wait });
        if (!pictures) yield* waitOrPictureAsk(memory, wait);
        else yield* Effect.sleep(wait);
      } else {
        const why = outcome.failure.message;
        wait = outcome.failure.lasting ? (deps.refreshMs ?? REFRESH_MS) : (deps.retryMs ?? RETRY_MS);
        if (why !== lastError) log(`load failed: ${why}`);
        lastError = why;
        memory.setStatus({ state: "failed", error: why, endedAt, nextAt: endedAt + wait });
        if (!pictures && !outcome.failure.lasting) yield* waitOrPictureAsk(memory, wait);
        else yield* Effect.sleep(wait);
      }
    }
  });
