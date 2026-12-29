// The night's groups: whole groups of tests that the day run (npm test) leaves to the night's (npm run test:all), as
// it leaves the heavy files (heavyTests.ts), listed with what each guards in night-tests.json at the repository's root,
// by their paths from it: a test file, or a folder all of whose test files are the night's. They are the groups that
// cost a large share of a day run and caught little or nothing in it (the test audit of 10 December 2026); a group that
// guards what cannot be undone (the privacy check, the NAS backup) is judged on that, not on its catches, and is not
// moved here by cost.
//
// Unlike a heavy file, a file of a group does not make a run heavy: a run of one takes no turn on the machine's lock. A
// run that picks its own files (a file filter, --changed, --related, npm run test:change) runs those it picks, the
// night's among them, so a change to what a group guards still runs that group's tests beside it.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { absentFirstParty } from "../../server/modules/installed.ts";
import { ofAbsentPart } from "./heavyTests.ts";

/** The list, at the repository's root: each group by its path from there, with what it guards and why it waits for the night. */
export const NIGHT_FILE = "night-tests.json";

/** A test file, by its name. */
export const isTestFile = (path: string): boolean => /\.test\.tsx?$/.test(path);

/** The night's groups listed at `root`, each with what it guards. */
export function readNightTests(root = REPO): Readonly<Record<string, string>> {
  const file = join(root, NIGHT_FILE);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
}

/** Whether the folder at `path` holds a test file, at any depth. */
const holdsTests = (path: string): boolean => readdirSync(path, { recursive: true, encoding: "utf8" }).some(isTestFile);

/**
 * What is wrong with the list at `root`: an entry that is not there (but one of a part the checkout lacks as a whole,
 * as heavyTests.ts passes over), that is neither a test file nor a folder of them, or that says nothing of what it guards.
 */
export function nightListProblems(root = REPO, absent: ReadonlySet<string> = new Set(absentFirstParty(root))): string[] {
  const problems: string[] = [];
  for (const [path, why] of Object.entries(readNightTests(root))) {
    const there = join(root, path);
    if (path.endsWith("/")) problems.push(`${path} in ${NIGHT_FILE} ends with a slash: name a folder without one.`);
    else if (!existsSync(there)) {
      if (!ofAbsentPart(root, path, absent)) problems.push(`${path} is no longer in the repository: remove it from ${NIGHT_FILE}.`);
    } else if (statSync(there).isDirectory() ? !holdsTests(there) : !isTestFile(path)) problems.push(`${path} in ${NIGHT_FILE} is neither a test file nor a folder of them: list only those, by their paths from the repository's root.`);
    if (typeof why !== "string" || why.trim() === "") problems.push(`${path} in ${NIGHT_FILE} says nothing of what it guards: write that, and why it waits for the night.`);
  }
  return problems;
}

/** vitest's --exclude patterns for the groups: a test file as itself, a folder as everything under it. */
export const nightExcludes = (groups: Readonly<Record<string, string>>): string[] => Object.keys(groups).map((path) => (isTestFile(path) ? path : `${path}/**`));
