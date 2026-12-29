// The test entry: `npm run test:change`, `npm test` and `npm run test:all`, each vitest's `run` with the arguments after
// it; the first runs the type check too, which gets none of them.
//
//   change  (npm run test:change)  the run for a change: the repository's rule tests (RULE_TESTS: file size, tokens,
//                                  the seam, the made-up names, the SDK's door, the documents) and the tests of what
//                                  changed since the branch left main (`--base <ref>` for another): each test file
//                                  changed, and the test file beside each other file changed (x.ts's x.test.ts).
//                                  Then the type check (tools/checks/typecheck.ts), whatever the tests found, so a
//                                  change waits for the machine once; it fails when either does.
//   day     (npm test)             every test but the heavy ones (heavy-tests.json, heavyTests.ts) and the night's
//                                  groups (night-tests.json, nightTests.ts). A file filter or --changed runs what it
//                                  picks, those among them: npm test -- server/archive/nas
//   all     (npm run test:all)     every test, then the seam's tests again in real browsers and the Safari check
//                                  (docs/browsers.md) where this repository has them: the night's review's run. A file
//                                  that failed on a time limit alone is run again by itself once (timedOut.ts) before
//                                  the night is called failed: a limit hit while the machine was busy is no finding,
//                                  one hit again alone is.
//
// Each takes its turn on the machine-wide heavy-run lock (server/heavyLock.ts: on by default) when it is heavy, by itself,
// with nothing in front of the command: vitest's own plugin takes it for a heavy run of tests (heavyTests.ts), in real
// browsers too, and the Safari check for itself. None waits for it in a place Infinitary's line gave the run.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parseCLI } from "vitest/node";
import { REPO } from "../../server/dataHome.ts";
import { readHeavyTests } from "./heavyTests.ts";
import { isTestFile, nightExcludes, readNightTests } from "./nightTests.ts";
import { TIMED_OUT_ALONE, TIMED_OUT_ENV, type TimedOut } from "./timedOut.ts";

const VITEST = join(REPO, "node_modules", "vitest", "vitest.mjs");
const TYPECHECK = join(REPO, "tools", "checks", "typecheck.ts");

/** The seam's tests in real browsers and the Safari check, which a copy of the core without shipped/ has neither of. */
const SEAM_BROWSERS = join(REPO, "shipped", "tools", "browser", "seam.config.ts");
const BROWSER_CHECK = join(REPO, "shipped", "tools", "browser", "check.ts");

/** The folders of the repository's rule tests, from its root: cheap checks of its conventions, run for every change. */
export const RULE_TESTS = ["tools/checks", "tools/docs", "sdk", "server/fixtures", "shipped/sdk", "shipped/tools/docs", "shipped/server/fixtures"];

/** The branch a change is measured from, unless `--base` names another. */
export const CHANGE_BASE = "main";

/**
 * vitest's arguments for a day or night run: `args` as given, and for the day run that picks no files itself (no file
 * filter, --changed or --related), an --exclude for each heavy file and each night's group.
 */
export function vitestArgs(which: "day" | "all", args: readonly string[], heavy: Readonly<Record<string, string>> = readHeavyTests(), night: Readonly<Record<string, string>> = readNightTests()): string[] {
  if (which === "all") return ["run", ...args];
  let picks: boolean;
  try {
    const { filter, options } = parseCLI(["vitest", "run", ...args]);
    picks = filter.length > 0 || options.changed !== undefined || options.related !== undefined;
  } catch {
    // vitest will say what is wrong with them itself.
    picks = true;
  }
  const excluded = picks ? [] : [...Object.keys(heavy), ...nightExcludes(night)];
  return ["run", ...args, ...excluded.flatMap((pattern) => ["--exclude", pattern])];
}

/**
 * The test files a change picks, by their paths from the repository's root, from the paths it changed: each changed
 * test file that is there, and the test file beside each other changed file (x.ts or x.tsx: x.test.ts, x.test.tsx).
 */
export function changePicks(changed: readonly string[], exists: (path: string) => boolean): string[] {
  const picks = new Set<string>();
  for (const path of changed) {
    if (isTestFile(path)) {
      if (exists(path)) picks.add(path);
      continue;
    }
    const stem = /^(.*)\.(ts|tsx|js|mjs)$/.exec(path)?.[1];
    if (stem === undefined) continue;
    for (const beside of [`${stem}.test.ts`, `${stem}.test.tsx`]) if (exists(beside)) picks.add(beside);
  }
  return [...picks].sort();
}

/** git's lines for `args` in the repository, or what it said when it failed. */
function git(args: readonly string[]): { ok: true; lines: string[] } | { ok: false; said: string } {
  const ran = spawnSync("git", ["-C", REPO, ...args], { encoding: "utf8" });
  if (ran.status !== 0) return { ok: false, said: (ran.stderr || ran.error?.message || `exit ${ran.status}`).trim() };
  return { ok: true, lines: ran.stdout.split("\n").filter((line) => line !== "") };
}

/** The paths changed since the branch left `base`, committed or not, and the files git does not track yet and does not ignore. */
export function changedSince(base: string): { ok: true; paths: string[] } | { ok: false; said: string } {
  const from = git(["merge-base", "HEAD", base]);
  if (!from.ok) return { ok: false, said: `git found no commit this branch shares with ${base} (${from.said}): name another with --base <ref>.` };
  const changed = git(["diff", "--name-only", "--no-renames", from.lines[0]!]);
  if (!changed.ok) return { ok: false, said: `git could not say what changed since ${base}: ${changed.said}` };
  const untracked = git(["ls-files", "--others", "--exclude-standard"]);
  if (!untracked.ok) return { ok: false, said: `git could not list the files it does not track: ${untracked.said}` };
  return { ok: true, paths: [...new Set([...changed.lines, ...untracked.lines])] };
}

/** vitest's arguments for a change's run: the rule tests and the picks, each by its full path (a filter matches any path holding it), then `args`. */
export const changeArgs = (picks: readonly string[], args: readonly string[]): string[] => ["run", ...[...RULE_TESTS.map((folder) => `${folder}/`), ...picks].map((path) => join(REPO, path)), ...args];

/** Runs `command` with this process's input and output, passing on a stop; resolves to its exit status. */
function run(command: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: REPO, stdio: "inherit", env });
    const stop = (signal: NodeJS.Signals) => child.kill(signal);
    process.on("SIGINT", stop).on("SIGTERM", stop);
    child.on("exit", (code, signal) => {
      process.off("SIGINT", stop).off("SIGTERM", stop);
      done(code ?? (signal === "SIGINT" ? 130 : 1));
    });
  });
}

/**
 * The seam's tests in real browsers, then the Safari check, each taking its own turn on the lock; neither without
 * shipped/. The second runs whatever the first found, so one night says all that both see.
 */
async function browserChecks(): Promise<number> {
  if (!existsSync(BROWSER_CHECK)) {
    console.log("No browser checks here (shipped/ is the development repository's alone): the tests were everything.");
    return 0;
  }
  const seam = await run(process.execPath, [VITEST, "run", "--config", SEAM_BROWSERS]);
  const safari = await run(process.execPath, ["--no-warnings", BROWSER_CHECK]);
  return seam !== 0 ? seam : safari;
}

/**
 * What the night's run does once its tests have run (exiting `exit`, its reporter having written `said`): which files to
 * run again, and whether it failed whatever they do, as it did on anything but a time limit, recorded or not.
 */
export function afterNight(exit: number, said: TimedOut | null): { again: readonly string[]; failed: boolean } {
  if (exit === 0) return { again: [], failed: false };
  return { again: said?.timedOut ?? [], failed: exit !== TIMED_OUT_ALONE || said === null || said.otherFailures };
}

/** The night's own vitest arguments without the files they pick, for a run of `again` alone. */
export function rerunArgs(args: readonly string[], again: readonly string[]): string[] {
  const { filter } = parseCLI(["vitest", "run", ...args]);
  return ["run", ...args.filter((arg) => !filter.includes(arg)), "--no-file-parallelism", ...again];
}

/** The night's tests: every test, and each file that failed on a time limit alone run again by itself, once. */
async function nightTests(args: readonly string[]): Promise<number> {
  const folder = mkdtempSync(join(tmpdir(), "life-archive-night-"));
  try {
    const record = join(folder, "timed-out.json");
    const exit = await run(process.execPath, [VITEST, ...vitestArgs("all", args)], { ...process.env, [TIMED_OUT_ENV]: record });
    const said = existsSync(record) ? (JSON.parse(readFileSync(record, "utf8")) as TimedOut) : null;
    const { again, failed } = afterNight(exit, said);
    if (again.length === 0) return exit;
    const names = again.map((file) => relative(REPO, file));
    console.log(`\n${names.length === 1 ? "A test file" : `${names.length} test files`} failed on a time limit alone, which a busy machine can cause: running ${names.length === 1 ? "it" : "each"} again by itself, once.\n  ${names.join("\n  ")}`);
    const rerun = await run(process.execPath, [VITEST, ...rerunArgs(args, again)]);
    console.log(rerun === 0 ? `\nRun again by itself, ${names.length === 1 ? "it passed" : "each passed"}: no finding.${failed ? " The run failed on its other failures, above." : ""}` : "\nRun again by itself, it failed again: that is a finding.");
    return failed || rerun !== 0 ? 1 : 0;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * The change's check: the rule tests and the tests of what changed since `--base` (main unless given), then the type
 * check, whether or not a test failed. Exits by the tests' failure, else the type check's. A run told to stop during
 * its tests stops there, and one whose base git cannot find runs neither.
 */
async function changeCheck(args: readonly string[]): Promise<number> {
  const at = args.indexOf("--base");
  const base = at === -1 ? CHANGE_BASE : args[at + 1];
  if (base === undefined) {
    console.error("--base needs a ref: npm run test:change -- --base <ref>");
    return 2;
  }
  const rest = at === -1 ? args : [...args.slice(0, at), ...args.slice(at + 2)];
  const changed = changedSince(base);
  if (!changed.ok) {
    console.error(changed.said);
    return 2;
  }
  const picks = changePicks(changed.paths, (path) => existsSync(join(REPO, path)));
  console.log(`The rule tests, and ${picks.length === 0 ? "no test of what changed since " + base : `${picks.length} test ${picks.length === 1 ? "file" : "files"} of what changed since ${base}: ${picks.join(", ")}`}.`);
  let stopped = false;
  const stop = () => { stopped = true; };
  process.on("SIGINT", stop).on("SIGTERM", stop);
  const tests = await run(process.execPath, [VITEST, ...changeArgs(picks, rest)]);
  process.off("SIGINT", stop).off("SIGTERM", stop);
  if (stopped) {
    console.log("\nStopped during the change's tests: the type check did not run.");
    return tests !== 0 ? tests : 1;
  }
  const types = await run(process.execPath, ["--no-warnings", TYPECHECK]);
  const said = (exit: number) => (exit === 0 ? "passed" : `FAILED (exit ${exit})`);
  console.log(`\nThe change's tests: ${said(tests)}.\nThe type check: ${said(types)}.`);
  return tests !== 0 ? tests : types;
}

if (import.meta.main) {
  const [which, ...args] = process.argv.slice(2);
  if (which === "change") process.exit(await changeCheck(args));
  if (which === "day") process.exit(await run(process.execPath, [VITEST, ...vitestArgs("day", args)]));
  if (which === "all") {
    const tests = await nightTests(args);
    process.exit(tests !== 0 ? tests : await browserChecks());
  }
  console.error("Usage: node tools/tests/run.ts change|day|all [vitest's arguments] (npm run test:change, npm test, npm run test:all)");
  process.exit(2);
}
