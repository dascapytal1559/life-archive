// Which test files of a run failed on a time limit alone, for the night's run (run.ts's `all`) to run again by
// themselves before it calls the night failed: a test or hook that ran out of time while the machine was busy is no
// finding, and one that fails on its limit again, alone, is.
//
// The plugin's reporter writes them, when the run is given a file to write them to (TIMED_OUT_ENV, which run.ts sets
// for the night's run alone), as { timedOut, otherFailures }: each file whose every error was a time limit, by its full
// path, and whether anything else failed (a file with any other error, an error outside every file, a run cut short).
// It gives a run whose only failures were time limits an exit status of its own (TIMED_OUT_ALONE), which anything that
// fails after the tests (a global teardown, an error while closing) writes over with vitest's own 1, so the night's run
// knows when the record is the whole story.

import { writeFileSync } from "node:fs";
import type { Plugin } from "vite";
import type { Reporter, SerializedError, TestModule, TestRunEndReason, Vitest } from "vitest/node";

/** The environment variable that names the file the reporter writes; unset, it writes nothing. */
export const TIMED_OUT_ENV = "LIFE_ARCHIVE_TIMED_OUT_FILE";

/** The exit status of a run whose only failures were time limits, until anything after its tests fails (vitest's 1, or 130 cut short). */
export const TIMED_OUT_ALONE = 3;

/** What the reporter writes. */
export interface TimedOut {
  /** The files whose every error was a time limit, by their full paths. */
  readonly timedOut: readonly string[];
  /** Whether anything else failed. */
  readonly otherFailures: boolean;
}

/** vitest's words for a test or a hook that ran out of time. */
const LIMIT = /^(Test|Hook) timed out in \d+ms\b/;

/** Whether `errors` are all time limits, and there is at least one. */
export const limitsAlone = (errors: readonly Pick<SerializedError, "message">[]): boolean => errors.length > 0 && errors.every(({ message }) => LIMIT.test(message));

/** Every error of a test file: its own (collection, its top-level hooks), each suite's (their hooks), each test's. */
function errorsOf(module: TestModule): SerializedError[] {
  const tests = [...module.children.allTests()].flatMap((test) => {
    const result = test.result();
    return result.state === "failed" ? [...result.errors] : [];
  });
  return [...module.errors(), ...[...module.children.allSuites()].flatMap((suite) => suite.errors()), ...tests];
}

/** What a run's end says: the failed files that ran out of time alone, and whether anything else failed. */
export function timedOutOf(modules: ReadonlyArray<TestModule>, unhandled: ReadonlyArray<SerializedError>, reason: TestRunEndReason): TimedOut {
  const timedOut: string[] = [];
  let otherFailures = unhandled.length > 0 || reason === "interrupted";
  for (const module of modules) {
    if (module.state() !== "failed") continue;
    if (limitsAlone(errorsOf(module))) timedOut.push(module.moduleId);
    else otherFailures = true;
  }
  return { timedOut, otherFailures };
}

/** The plugin for the repository's vitest.config.ts: adds the reporter, which writes (and sets TIMED_OUT_ALONE) only when TIMED_OUT_ENV names a file. */
export function timedOutFiles(): Plugin {
  let added = false;
  return {
    name: "life-archive:timed-out-files",
    configureVitest({ vitest }: { vitest: Vitest }) {
      const file = process.env[TIMED_OUT_ENV];
      // Read once, and gone from what the run's workers and their processes inherit: a test that runs vitest in a copy
      // of the core would write over it.
      delete process.env[TIMED_OUT_ENV];
      if (added || file === undefined || file === "") return;
      added = true;
      const reporter: Reporter = {
        onTestRunEnd: (modules, unhandled, reason) => {
          const said = timedOutOf(modules, unhandled, reason);
          writeFileSync(file, `${JSON.stringify(said)}\n`);
          if (said.timedOut.length > 0 && !said.otherFailures) process.exitCode = TIMED_OUT_ALONE;
        },
      };
      (vitest.config.reporters as unknown[]).push(reporter);
    },
  } as Plugin;
}
