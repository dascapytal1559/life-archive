// The export browser's hold: one job at a time drives it. A job (friend map's export round, another module's
// own) takes the browser through takeExportBrowser, which takes the hold first, then starts the browser (quitting
// first one a job before left running), and as the job's scope closes, however it closes, quits the browser and gives the
// hold back. A second job meanwhile waits for it, up to the bound it gives (0: not at all), and then steps aside
// (BrowserBusy, whose message is the line for its log, naming who holds it).
//
// The hold is a lock on export-browser/hold (fileLock.ts): taken through the system's lock tool, it is let go when the
// job's process ends, however it ends, so a crashed job never leaves it taken, and the next job quits the browser it
// left, cutting off whatever of that job still drives it, and starts its own. Beside it, export-browser/holder.json says which job holds it, since when, under which process, for
// the waiting job's log alone; nothing trusts it. A browser the owner opened by hand (browser.ts's openByHand) holds no
// hold: a job that finds it refuses to touch it (BrowserUnavailable, "by-hand"), and never quits it.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Data, Effect, type Scope } from "effect";
import { isAlive } from "../alive.ts";
import { type HeldLock, LockNotTaken, takeFileLock } from "../fileLock.ts";
import { BrowserUnavailable, type ExportBrowser, ownFolder, quitBrowser, startBrowser } from "./browser.ts";

/** The hold's file, and the note of who holds it, in the browser's folder. */
export const HOLD_FILE = "hold";
export const HOLDER_FILE = "holder.json";

/** Who holds the browser, as its note says. */
interface Holder {
  readonly job: string;
  readonly pid: number;
  readonly since: string;
}

/** Another job held the browser past the wait: the job steps aside. Its message is the line its log says. */
export class BrowserBusy extends Data.TaggedError("ExportBrowserBusy")<{ readonly message: string }> {}

export interface TakeBrowserOptions {
  /** The job, in words, for its own log and the note a waiting job reads ("friend map's export round run-1a2b3c4d"). */
  readonly job: string;
  /** The longest it waits for another job to give the browser back, in seconds; 0 steps aside at once. */
  readonly waitSeconds: number;
  /** Where it says what it waited for, started and quit. */
  readonly log: (line: string) => void;
  /** How long a browser it starts has to answer, and one it quits to end (startBrowser's and quitBrowser's waitMs). */
  readonly startMs?: number;
  readonly quitMs?: number;
}

/** A span of seconds in words. */
const span = (seconds: number): string => (seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

/** The holder its note names, when that note is there, whole, and its process alive. */
async function readHolder(browser: ExportBrowser): Promise<Holder | null> {
  try {
    const note = JSON.parse(await readFile(join(browser.folder, HOLDER_FILE), "utf8")) as Partial<Holder>;
    if (typeof note.job !== "string" || typeof note.pid !== "number" || typeof note.since !== "string") return null;
    return isAlive(note.pid) ? (note as Holder) : null;
  } catch {
    return null;
  }
}

/** Who holds it, in words: "friend map's export round run-1a2b3c4d (process 4242, since ...)", or "another job". */
const holderWords = (holder: Holder | null): string => (holder ? `${holder.job} (process ${holder.pid}, since ${holder.since})` : "another job");

/**
 * The hold, for the scope: taken at once when no job holds it, else once the job that does gives it back, waiting up
 * to `waitSeconds`. Past that, BrowserBusy. A lock tool that fails is BrowserUnavailable ("no-hold"); a machine with
 * none goes without the hold, saying so. Interrupted while it waits, the wait is given up and nothing is held.
 */
const hold = (browser: ExportBrowser, { job, waitSeconds, log }: TakeBrowserOptions): Effect.Effect<HeldLock | null, BrowserBusy | BrowserUnavailable, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async (signal) => {
        await ownFolder(browser);
        await mkdir(browser.folder, { recursive: true, mode: 0o700 });
        const before = await readHolder(browser);
        const words = { name: "export browser's hold", other: holderWords(before), holder: holderWords(before) };
        const held = await takeFileLock({ file: join(browser.folder, HOLD_FILE), words, what: job, waitSeconds, say: log, signal });
        const note: Holder = { job, pid: process.pid, since: new Date().toISOString() };
        if (held) await writeFile(join(browser.folder, HOLDER_FILE), `${JSON.stringify(note)}\n`, { mode: 0o600 });
        return held;
      },
      catch: (error) => error,
    }).pipe(
      Effect.catch((error) =>
        error instanceof BrowserUnavailable ? Effect.fail(error) : Effect.promise(() => readHolder(browser)).pipe(Effect.flatMap((holder) =>
          Effect.fail(error instanceof LockNotTaken && error.timedOut
            ? new BrowserBusy({ message: `${job} steps aside: the export browser is held by ${holderWords(holder)}${waitSeconds > 0 ? `, past the ${span(waitSeconds)} it waits` : ""}` })
            : new BrowserUnavailable({ reason: "no-hold", message: `the export browser's hold could not be taken: ${(error as Error).message}` })),
        )),
      ),
    ),
    (held) =>
      Effect.promise(async () => {
        if (held === null) return;
        const holder = await readHolder(browser);
        if (holder?.pid === process.pid) await rm(join(browser.folder, HOLDER_FILE), { force: true });
        await held.release();
      }),
    { interruptible: true },
  );

/**
 * The export browser, the job's for its scope: its hold taken (waiting up to `waitSeconds`, else BrowserBusy), then
 * the browser started behind every window, one a job before left running quit first; as the scope closes, the browser quit and the hold given back. BrowserUnavailable when it cannot be had: open by hand
 * ("by-hand"), its port taken, its app missing, its DevTools silent, or a start that failed ("failed"). The job reaches
 * it at browser.ts's endpointOf (Tab.local), and its downloads land in its `downloads`.
 */
export const takeExportBrowser = (browser: ExportBrowser, options: TakeBrowserOptions): Effect.Effect<void, BrowserBusy | BrowserUnavailable, Scope.Scope> =>
  Effect.gen(function* () {
    yield* hold(browser, options);
    // Started and quit as one: a signal while it starts waits for it, then quits it.
    const { leftover } = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => startBrowser(browser, options.startMs),
        catch: (error) => (error instanceof BrowserUnavailable ? error : new BrowserUnavailable({ reason: "failed", message: `the export browser could not be started: ${(error as Error).message}` })),
      }),
      () => Effect.promise(async () => options.log((await quitBrowser(browser, options.quitMs)) ? "quit the export browser" : "the export browser did not quit")),
    );
    options.log(leftover ? "quit the export browser a job before left running, and started it anew" : "started the export browser");
  });
