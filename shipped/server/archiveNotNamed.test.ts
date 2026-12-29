// With no archive's folder named (dataHome.ts), the archive's reads over the testing data (--testing) still answer, as
// they never open it. Only friend map's timeline and search take --testing, so this is the shipped set's, not the
// core's: the core's refusals are server/archiveNotNamed.test.ts's. Each process runs with nothing named, .env.local not
// read at all (the checkout running the tests may name the archive's folder there) and a made-up home.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ArchiveNotNamed, NO_ENV_FILE, REPO } from "../../server/dataHome.ts";
import { testingSettingsFile } from "../../server/fixtures/testingSettings.ts";

const home = mkdtempSync(join(tmpdir(), "life-archive-not-named-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const SENTENCE = `${new ArchiveNotNamed(REPO).message}\n`;

describe("with no archive's folder named", () => {
  it.each([
    ["with the testing settings named", { LIFE_ARCHIVE_SETTINGS: testingSettingsFile() }],
    ["with no settings file named, every module still answering for its made-up data", {}],
  ])("the archive's reads over the testing data (--testing) need none, as they never open it: %s", (_with, settingsEnv) => {
    // The made-up data's fixtures run tools on PATH (health's reads a PDF), so it is given here.
    const ran = spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/archive/cli.ts"), "search", "rope", "--testing", "--redacted", "--json", "--why", "a test of --testing"], {
      cwd: home,
      encoding: "utf8",
      input: "",
      timeout: 60_000,
      env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: home, [NO_ENV_FILE]: "1", LIFE_ARCHIVE_URL: "http://127.0.0.1:1", LIFE_ARCHIVE_READER: "test", ...settingsEnv },
    });
    expect(ran.stderr).not.toContain(SENTENCE);
    expect(ran.status).toBe(0);
    expect(Array.isArray(JSON.parse(ran.stdout))).toBe(true);
  });
});
