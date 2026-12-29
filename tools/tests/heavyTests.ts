// The heavy tests: the few test files that cost most of a whole run (restic against real repositories, git
// repositories made per test, demos built with Vite), listed with what each guards in heavy-tests.json at
// the repository's root, by their paths from it. `npm test`, the day run, leaves them out unless a file filter names
// them; `npm run test:all`, the night's run, runs everything (run.ts). No time limit holds a file to the list: how long
// a file takes on a busy machine measures the machine. An entry whose file is gone fails heavyTests.test.ts; an entry
// for a first-party module that is not in this checkout is left alone, and so is one under shipped/ in a copy of the
// core alone (npm run core-alone), which has no shipped/.
//
// The plugin also queues heavy runs machine-wide (server/heavyLock.ts): a run of tests that holds a listed file or more than
// HEAVY_FILE_COUNT files takes the machine's heavy-run lock (~/.local/state/heavy-test.lock, unless HEAVY_TEST_LOCK names
// another or says "off") before its first test, and lets it go after its last. A smaller run never waits, nor does one
// that already has its place in Infinitary's line (takeHeavyTurn). It sets HEAVY_TEST_LOCK to "off" in its own
// environment at once, so nothing the run starts (a test that runs vitest in a copy of the core, a command a test
// starts) waits for the lock its own run holds.

import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Plugin } from "vite";
import type { Reporter, TestSpecification, Vitest } from "vitest/node";
import { REPO } from "../../server/dataHome.ts";
import { absentFirstParty, MODULES_DIR } from "../../server/modules/installed.ts";
import { SHIPPED_DIR } from "../checks/coreAlone.ts";
import { type HeldLock, LockNotTaken } from "../../server/fileLock.ts";
import { hasLinePlace, heavyLockFile, LOCK_ENV, LOCK_OFF, takeHeavyTurn } from "../../server/heavyLock.ts";

/** The list, at the repository's root: each heavy test file by its path from there, with what it guards and why it is heavy. */
export const HEAVY_FILE = "heavy-tests.json";

/** More test files than this in one run make it heavy, listed or not: it takes the lock. */
export const HEAVY_FILE_COUNT = 20;

/** The heavy test files listed at `root`, each with what it guards. */
export function readHeavyTests(root = REPO): Readonly<Record<string, string>> {
  const file = join(root, HEAVY_FILE);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
}

/**
 * Whether `path` (from the repository's root) is under a part of the repository that the checkout at `root` lacks as a
 * whole: the folder of a first-party module it does not have, or shipped/ in a copy of the core alone (coreAlone.ts),
 * which holds neither.
 */
export const ofAbsentPart = (root: string, path: string, absent: ReadonlySet<string>): boolean => {
  const [top, id] = path.split("/");
  if (top === MODULES_DIR) return id !== undefined && absent.has(id);
  return top === SHIPPED_DIR && !existsSync(join(root, SHIPPED_DIR));
};

/** What is wrong with the list at `root`: an entry whose file is not there (but one of a part the checkout lacks as a whole), or one that names no test file. */
export function heavyListProblems(root = REPO, absent: ReadonlySet<string> = new Set(absentFirstParty(root))): string[] {
  const problems: string[] = [];
  for (const [path, why] of Object.entries(readHeavyTests(root))) {
    if (!/\.test\.tsx?$/.test(path)) problems.push(`${path} in ${HEAVY_FILE} is no test file: list test files only, by their paths from the repository's root.`);
    else if (!existsSync(join(root, path)) && !ofAbsentPart(root, path, absent)) problems.push(`${path} is no longer in the repository: remove it from ${HEAVY_FILE}.`);
    if (typeof why !== "string" || why.trim() === "") problems.push(`${path} in ${HEAVY_FILE} says nothing of what it guards: write that, and why it is heavy.`);
  }
  return problems;
}

/** Whether a run of `paths` is heavy: it holds a listed file, or more than HEAVY_FILE_COUNT files. */
export const isHeavyRun = (paths: readonly string[], listed: Readonly<Record<string, string>>): boolean => paths.length > HEAVY_FILE_COUNT || paths.some((path) => path in listed);

/** A path from the repository's root, with forward slashes, for a test module's id. */
const fromRoot = (root: string, id: string): string => relative(root, id).split(sep).join("/");

/** The reporter the plugin adds: the lock around a heavy run. */
class HeavyTests implements Reporter {
  private held: HeldLock | null = null;
  private readonly root: string;
  private readonly lock: string | null;
  private readonly placed: boolean;

  constructor(root: string, lock: string | null, placed: boolean) {
    this.root = root;
    this.lock = lock;
    this.placed = placed;
  }

  async onTestRunStart(specifications: ReadonlyArray<TestSpecification>): Promise<void> {
    const paths = [...new Set(specifications.map((spec) => fromRoot(this.root, spec.moduleId)))];
    if (!isHeavyRun(paths, readHeavyTests(this.root))) return;
    try {
      this.held = await takeHeavyTurn({ file: this.lock, what: "the test run", placed: this.placed });
    } catch (error) {
      if (!(error instanceof LockNotTaken)) throw error;
      // Nothing has started yet: no worker, no test.
      console.error(error.message);
      process.exit(1);
    }
  }

  async onTestRunEnd(): Promise<void> {
    await this.held?.release();
    this.held = null;
  }
}

/**
 * The plugin for the repository's vitest.config.ts, and for a module's own (server/fixtures/testConfig.ts): adds the
 * reporter to whichever reporters the run has (the config's or the command line's), and turns the lock off
 * (HEAVY_TEST_LOCK "off") in the environment the run's workers and their processes inherit: unset, it would be the
 * machine's default, which their own run may hold.
 */
export function heavyTests(root = REPO): Plugin {
  const lock = heavyLockFile();
  const placed = hasLinePlace();
  process.env[LOCK_ENV] = LOCK_OFF;
  let added = false;
  return {
    name: "life-archive:heavy-tests",
    configureVitest({ vitest }: { vitest: Vitest }) {
      if (added) return;
      added = true;
      (vitest.config.reporters as unknown[]).push(new HeavyTests(root, lock, placed));
    },
  } as Plugin;
}
