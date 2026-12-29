// The test entry's choices (run.ts): what the day run leaves to the night, what a change picks, and what the night does
// once its tests have run; with the night's list (nightTests.ts) and which failures were time limits alone (timedOut.ts).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { NIGHT_FILE, nightExcludes, nightListProblems, readNightTests } from "./nightTests.ts";
import { afterNight, changePicks, vitestArgs } from "./run.ts";
import { limitsAlone, TIMED_OUT_ALONE } from "./timedOut.ts";

it("leaves the heavy files and the night's groups out of a day run that picks no files itself, and nothing out of the rest", () => {
  const heavy = { "server/a.test.ts": "slow" };
  const night = { "server/manager": "a group", "modules/b/c.test.ts": "a file" };
  const excluded = ["--exclude", "server/a.test.ts", "--exclude", "server/manager/**", "--exclude", "modules/b/c.test.ts"];
  expect(vitestArgs("day", [], heavy, night)).toEqual(["run", ...excluded]);
  expect(vitestArgs("day", ["--reporter", "dot"], heavy, night)).toEqual(["run", "--reporter", "dot", ...excluded]);
  expect(vitestArgs("day", ["-t", "a name", "server/manager"], heavy, night)).toEqual(["run", "-t", "a name", "server/manager"]);
  expect(vitestArgs("day", ["--changed", "main"], heavy, night)).toEqual(["run", "--changed", "main"]);
  expect(vitestArgs("all", [], heavy, night)).toEqual(["run"]);
});

it("picks for a change each changed test file that is there, and the test beside each other changed file", () => {
  const there = new Set(["server/a.test.ts", "server/b.test.ts", "viewer/c.test.tsx", "server/kept.test.ts"]);
  expect(changePicks(["server/a.ts", "server/kept.test.ts", "server/gone.test.ts", "viewer/c.tsx", "server/alone.ts", "docs/running.md", "server/a.test.ts"], (path) => there.has(path))).toEqual(["server/a.test.ts", "server/kept.test.ts", "viewer/c.test.tsx"]);
});

it("runs again only the files that failed on a time limit alone, and fails the night still on anything else", () => {
  expect(afterNight(0, null)).toEqual({ again: [], failed: false });
  expect(afterNight(1, null)).toEqual({ again: [], failed: true });
  expect(afterNight(1, { timedOut: [], otherFailures: true })).toEqual({ again: [], failed: true });
  expect(afterNight(TIMED_OUT_ALONE, { timedOut: ["/r/a.test.ts"], otherFailures: false })).toEqual({ again: ["/r/a.test.ts"], failed: false });
  expect(afterNight(1, { timedOut: ["/r/a.test.ts"], otherFailures: true })).toEqual({ again: ["/r/a.test.ts"], failed: true });
  // Its time limits alone recorded, but something failed after them (a global teardown): vitest's 1 is the night's failure.
  expect(afterNight(1, { timedOut: ["/r/a.test.ts"], otherFailures: false })).toEqual({ again: ["/r/a.test.ts"], failed: true });
});

it("calls a file's failure a time limit alone only when every error is one", () => {
  expect(limitsAlone([{ message: "Test timed out in 30000ms.\nIf this is a long-running test…" }, { message: "Hook timed out in 60000ms." }])).toBe(true);
  expect(limitsAlone([{ message: "Test timed out in 30000ms." }, { message: "expected 1 to be 2" }])).toBe(false);
  expect(limitsAlone([{ message: "The query timed out in 300ms" }])).toBe(false);
  expect(limitsAlone([])).toBe(false);
});

it("lists only groups that are in the repository, each with what it guards", () => {
  expect(nightListProblems()).toEqual([]);
  expect(nightExcludes(readNightTests()).length).toBeGreaterThan(0);
});

it("says each entry that is gone, is neither a test file nor a folder of them, or says nothing, and passes over an absent module's", () => {
  const root = mkdtempSync(join(tmpdir(), "life-archive-night-list-"));
  try {
    mkdirSync(join(root, "server", "group", "deep"), { recursive: true });
    mkdirSync(join(root, "server", "empty"));
    writeFileSync(join(root, "server", "group", "deep", "a.test.ts"), "");
    writeFileSync(join(root, "server", "b.test.ts"), "");
    writeFileSync(join(root, "server", "c.ts"), "");
    writeFileSync(join(root, NIGHT_FILE), JSON.stringify({
      "server/group": "A folder of tests",
      "server/b.test.ts": "A test file",
      "server/c.ts": "Not a test",
      "server/empty": "No tests in it",
      "server/gone": "Deleted",
      "server/group/": "With a slash",
      "modules/pond/server": "A module that is not here",
      "server/quiet.test.ts": " ",
    }));
    writeFileSync(join(root, "server", "quiet.test.ts"), "");
    expect(nightListProblems(root, new Set(["pond"]))).toEqual([
      "server/c.ts in night-tests.json is neither a test file nor a folder of them: list only those, by their paths from the repository's root.",
      "server/empty in night-tests.json is neither a test file nor a folder of them: list only those, by their paths from the repository's root.",
      "server/gone is no longer in the repository: remove it from night-tests.json.",
      "server/group/ in night-tests.json ends with a slash: name a folder without one.",
      "server/quiet.test.ts in night-tests.json says nothing of what it guards: write that, and why it waits for the night.",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
