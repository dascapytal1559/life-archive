// The machine-wide queue for heavy runs: one exclusive lock on one file (fileLock.ts), so two heavy runs on one machine
// take turns instead of overloading it and failing on time limits. A heavy run is a run of tests (this checkout's,
// another worktree's, another project's that takes the same lock), or one of the archive's big local models while it is
// loaded (modelTurn.ts: the file MODELS_LOCK names, the same file on a machine that has both). A wait has a limit, an
// hour unless asked.
//
// The queue is on by default, so no one need remember it: a test run takes ~/.local/state/heavy-test.lock (defaultLockFile,
// under the home folder of whoever runs it) unless the environment's HEAVY_TEST_LOCK names another file, or says "off"
// (LOCK_OFF) for none (heavyLockFile). The tool that needs the turn takes it; whoever starts a run types nothing. Where
// the default file cannot be made (a home folder the run may not write, in a sandbox), the run says so and goes without
// waiting its turn; a file HEAVY_TEST_LOCK names is never passed over so, and a run that cannot take it fails.
//
// The vitest plugin takes it for a heavy run of tests (tools/tests/heavyTests.ts), the Safari check for itself
// (shipped/tools/browser/check.ts), and each big local model for as long as it is loaded (modelTurn.ts).
//
// A test run or Safari check started through Infinitary's line for heavy runs (`infinitary-load-axi run`) never waits
// here (takeHeavyTurn): the line gave it processors and memory before it started and keeps them for it until it ends,
// so a wait would hold them idle with other runs behind it. It takes the lock when it is free, which keeps models and
// runs from outside the line waiting as ever, and goes on beside the holder when it is not. Taking the lock before
// joining the line is no way round it: the holder would wait in line behind runs that wait for its lock.

import { closeSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type HeldLock, LockNotTaken, type LockWords, takeFileLock, type TakeOptions } from "./fileLock.ts";

/** The environment variable naming the lock's file for test runs, when it is not the default (defaultLockFile): one path, the same for every checkout and project on the machine. */
export const LOCK_ENV = "HEAVY_TEST_LOCK";

/** What HEAVY_TEST_LOCK says for no lock at all: every run goes at once. */
export const LOCK_OFF = "off";

/** The lock's file when HEAVY_TEST_LOCK names none, under the home folder `home`: the machine's one queue for heavy runs. */
export const defaultLockFile = (home = homedir()): string => join(home, ".local", "state", "heavy-test.lock");

/**
 * The lock's file for a heavy run of tests or the Safari check, from `env`: the file HEAVY_TEST_LOCK names; null when it
 * says "off"; the default file (defaultLockFile) when it is unset or empty, made here, its folder too, if it is not
 * there yet, and null, said (`say`), when it cannot be made or opened.
 */
export function heavyLockFile(env: NodeJS.ProcessEnv = process.env, home = homedir(), say: (line: string) => void = (line) => console.log(line)): string | null {
  const named = env[LOCK_ENV]?.trim();
  if (named === LOCK_OFF) return null;
  if (named) return named;
  const file = defaultLockFile(home);
  try {
    mkdirSync(dirname(file), { recursive: true });
    closeSync(openSync(file, "a"));
    return file;
  } catch (error) {
    say(`The heavy-run lock's default file ${file} cannot be made or opened (${error instanceof Error ? error.message : String(error)}), so heavy runs go without waiting their turn; ${LOCK_ENV} can name a file this run may write.`);
    return null;
  }
}

/** How long a run waits for the lock before it fails, unless asked otherwise: an hour, longer than any one heavy run. */
export const WAIT_SECONDS = 3600;

const HEAVY: LockWords = { name: "heavy-run lock", other: "another heavy run", holder: "another heavy run (a test run or a big local model)" };

/**
 * Takes the heavy-run lock, waiting for whoever holds it; null when no lock is named or no tool is there (said).
 * Rejects with LockNotTaken (fileLock.ts) when the wait runs out, the tool fails or the wait is given up (`signal`).
 */
export const takeHeavyLock = ({ waitSeconds = WAIT_SECONDS, ...options }: Omit<TakeOptions, "words" | "waitSeconds"> & { readonly waitSeconds?: number }): Promise<HeldLock | null> =>
  takeFileLock({ ...options, words: HEAVY, waitSeconds });

/** The variable Infinitary's line sets for a run it has given a place, and for all that run starts: the place's id. Empty or unset outside the line. */
export const LINE_PLACE_ENV = "INFINITARY_LOAD_HOLD";

/** Whether this process runs in a place Infinitary's line gave it. */
export const hasLinePlace = (env: NodeJS.ProcessEnv = process.env): boolean => Boolean(env[LINE_PLACE_ENV]?.trim());

/**
 * The turn of a test run or the Safari check: the heavy-run lock, waited for (takeHeavyLock), but for a run that has
 * its place in the line (`placed`), which takes the lock only if it is free and otherwise goes on without it (null), said.
 */
export async function takeHeavyTurn({ placed = hasLinePlace(), say = (line) => console.log(line), ...options }: Pick<TakeOptions, "file" | "what" | "say"> & { readonly placed?: boolean }): Promise<HeldLock | null> {
  if (!placed) return takeHeavyLock({ ...options, say });
  try {
    return await takeHeavyLock({ ...options, say, waitSeconds: 0 });
  } catch (error) {
    if (!(error instanceof LockNotTaken && error.timedOut)) throw error;
    say(`Another heavy run holds the heavy-run lock ${options.file}; ${options.what} has its own place in this computer's line, so it goes on without waiting.`);
    return null;
  }
}
