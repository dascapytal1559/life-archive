// The made-up settings (testingSettings.ts) hold the core's own and each installed module's own section under the
// module's id, read through the server's list of modules: one in the checkout's modules/ and one kept in a folder of
// its own beside the checkout alike, the second under the id its package.json names, and none of a folder that is no
// module. The file they are written to is named by what it holds. A made-up checkout in a folder of the test's own.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CORE_TESTING_SETTINGS, testingSettings, testingSettingsFile } from "./testingSettings.ts";

const base = mkdtempSync(join(tmpdir(), "life-archive-testing-settings-test-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** A folder holding a package.json and, when given, a module's own made-up settings. */
function folderWith(folder: string, packageJson: unknown, own?: unknown): string {
  mkdirSync(join(folder, "testing-data"), { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify(packageJson));
  if (own !== undefined) writeFileSync(join(folder, "testing-data", "settings.json"), JSON.stringify(own));
  return folder;
}

const root = join(base, "checkout");
mkdirSync(join(root, "testing-data"), { recursive: true });
// The core's own, with this run's folder in them: the file they are written to is then no other run's.
const CORE = { timeZone: "Australia/Hobart", pages: "all", madeIn: base };
writeFileSync(join(root, CORE_TESTING_SETTINGS), JSON.stringify(CORE));
folderWith(join(root, "modules", "hedgerow"), { name: "life-archive-hedgerow", lifeArchive: true }, { cutEvery: 14 });
folderWith(join(root, "modules", "rockery"), { name: "life-archive-rockery", lifeArchive: true });
// A folder that is no module, though it holds settings: nothing of it is read.
folderWith(join(root, "modules", "leftovers"), { name: "leftovers" }, { stray: true });
const thicket = folderWith(join(base, "a clone of thicket"), { name: "@someone/life-archive-thicket", lifeArchive: true }, { paths: 3 });

describe("the made-up settings", () => {
  it("are the core's own and each installed module's own section under its id, in the ids' order", () => {
    expect(testingSettings(root)).toEqual({ ...CORE, hedgerow: { cutEvery: 14 } });
    expect(Object.keys(testingSettings(root))).toEqual(["timeZone", "pages", "madeIn", "hedgerow"]);
  });

  it("hold the section of a module kept beside the checkout, under the id its package.json names", () => {
    expect(testingSettings(root, [thicket])).toEqual({ ...CORE, hedgerow: { cutEvery: 14 }, thicket: { paths: 3 } });
  });

  it("are written as one file named by what it holds: the same file for the same settings, another for others", () => {
    const file = testingSettingsFile(root);
    const withBeside = testingSettingsFile(root, [thicket]);
    try {
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(testingSettings(root));
      expect(basename(file)).toMatch(/^[0-9a-f]{16}\.json$/);
      expect(testingSettingsFile(root)).toBe(file);
      expect(withBeside).not.toBe(file);
      expect(JSON.parse(readFileSync(withBeside, "utf8"))).toEqual(testingSettings(root, [thicket]));
    } finally {
      // The two are this test's own, of settings no other checkout has: taken away from the folder the files share.
      for (const written of [file, withBeside]) rmSync(written, { force: true });
    }
  });

  // The night's run of 30 December 2026 lost the file of an earlier run to macOS's clearing at 3:35.
  it("are written as new where an earlier run left the file, which macOS would otherwise clear in the middle of this one", () => {
    const file = testingSettingsFile(root);
    try {
      const longAgo = new Date("2026-01-01T00:00:00Z");
      utimesSync(file, longAgo, longAgo);
      testingSettingsFile(root);
      const { atime, mtime } = statSync(file);
      expect(atime.getTime()).toBeGreaterThan(longAgo.getTime());
      expect(mtime.getTime()).toBeGreaterThan(longAgo.getTime());
    } finally {
      rmSync(file, { force: true });
    }
  });
});
