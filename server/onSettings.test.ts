// Every process runs on the archive's settings: a process that did not read them would reckon its days in the machine's
// zone and read phone numbers as written. Each entry point is started on a settings file that cannot be used and must stop
// on it, saying so, before it does anything: on a made-up folder, with no PATH, so one that failed to stop could reach nothing.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO } from "./dataHome.ts";
import { runOnSettings, scriptFiles, someOf } from "./fixtures/entryPoints.ts";
import { gardenEnv, installGarden } from "./fixtures/garden.ts";

/**
 * Those that read no clock, phone number or settings: the testing data's generator, which always runs on the testing settings; the test entry (npm test, npm run
 * test:all), which runs the tests themselves, which run on the testing settings; the check that the core stands alone, which
 * runs the tests themselves, as the checks that a module stands beside it alone and in a folder of its own do; the
 * commands for a module kept in a folder of its own, which join it, check its code and run its tests and open no
 * archive; and the check that it names no module, the check of what the code asks of the machine, the check of the
 * packages, which each read the code (and what is installed) alone; a worktree's package installer, which reads the lockfiles alone and must never be
 * started here, as it would install over the checkout's own packages; a worktree's link to its owner's orders, which reads no archive; the type check, which runs TypeScript over the
 * code; and the app icons' writer, which draws the mark from its drawing alone.
 */
const NEEDS_NONE = new Set(["tools/checks/fileSize.ts", "tools/checks/tokenLint.ts", "tools/checks/touchLint.ts", "tools/checks/coreAlone.ts", "tools/checks/coreNames.ts", "tools/checks/machine.ts", "tools/checks/typecheck.ts", "tools/checks/packages.ts", "tools/checks/moduleAlone.ts", "tools/installPackages.ts", "tools/localOrders.ts", "tools/module/cli.ts", "server/fixtures/testing-data.ts", "tools/tests/run.ts", "tools/appIcon.ts"]);

// The core's own entry points: what package.json runs of the core's, and the made-up module's command. The core has no
// connector of its own (every connector is a module's: server/connectors/host.ts); the modules' entry points (their
// commands, modules/<id>/cli.ts, their connectors and the rest) and the shipped set's own (shipped/, the Safari lane) are
// shipped/server/onSettings.test.ts's.
const named = [
  ...scriptFiles().filter((file) => !file.startsWith("shipped/")),
  "server/fixtures/garden/cli.ts", // the made-up module's, which stands for a real module's in the core's tests
];
const entries = someOf(named.filter((file) => !NEEDS_NONE.has(file)), "core entry points");

const folder = mkdtempSync(join(tmpdir(), "life-archive-entry-points-"));
const wrong = join(folder, "settings.json");
writeFileSync(wrong, JSON.stringify({ timezone: "Asia/Tokyo" }));
// The made-up module alone, for the archive's commands that hand a module's command on.
const modules = join(folder, "modules");
beforeAll(() => installGarden(modules));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("each entry point", () => {
  it("is a file that is there, and each passed over is one of them, so that no name here names nothing", () => {
    expect(named.filter((file) => !existsSync(join(REPO, file)))).toEqual([]);
    expect([...NEEDS_NONE].filter((file) => !named.includes(file))).toEqual([]);
  });

  it.each(entries)("%s stops on a settings file it cannot use", (file) => {
    const ran = runOnSettings(file, folder, wrong);
    expect(ran.stderr, file).toContain("is not what docs/settings.md describes");
    expect(ran.status, file).toBe(1);
  });
});

describe("a key settings.json no longer takes, in the archive's commands", () => {
  it("stops the command saying where it goes, with no stack, and the archive's settings.json is left as it is", () => {
    const own = mkdtempSync(join(folder, "own-"));
    const written = JSON.stringify({ maps: { regions: {} } });
    writeFileSync(join(own, "settings.json"), written);
    const ran = spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/archive/cli.ts"), "content-log"], {
      cwd: folder,
      encoding: "utf8",
      input: "",
      timeout: 25_000,
      env: { LIFE_ARCHIVE_DATA: own, PATH: "", HOME: folder },
    });
    expect(ran.stderr).toMatch(/"maps" is the \S+ module's setting now: write /);
    expect(ran.stderr).not.toMatch(/^\s+at .*:\d+:\d+/m);
    expect(ran.status).toBe(1);
    expect(readFileSync(join(own, "settings.json"), "utf8")).toBe(written);
  });
});

describe("a switch naming no installed module, in the archive's commands", () => {
  it("is said so, and the command goes on, as settings.json may switch a module another checkout has", () => {
    const own = mkdtempSync(join(folder, "own-"));
    writeFileSync(join(own, "settings.json"), JSON.stringify({ modules: { helath: false } }));
    const ran = spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/archive/cli.ts"), "content-log"], {
      cwd: folder,
      encoding: "utf8",
      input: "",
      timeout: 25_000,
      env: { LIFE_ARCHIVE_DATA: own, PATH: "", HOME: folder },
    });
    expect(ran.stderr).toContain(`the settings' modules name "helath", of a module this checkout does not have, so it switches nothing here`);
    expect(ran.stderr).not.toMatch(/^\s+at .*:\d+:\d+/m);
    expect(ran.status).toBe(0);
  });
});

describe("a folder named on the command line", () => {
  const run = (file: string, args: string[]) =>
    spawnSync(process.execPath, ["--no-warnings", join(REPO, file), ...args], {
      cwd: folder,
      encoding: "utf8",
      input: "",
      timeout: 60_000,
      env: { LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, ...gardenEnv(modules) },
    });
  const made = () => {
    const own = mkdtempSync(join(folder, "own-"));
    // The garden, a private module and so on, whose commands these are (a new archive is otherwise the base alone).
    writeFileSync(join(own, "settings.json"), JSON.stringify({ timeZone: "Asia/Tokyo", phoneCountry: "44" }));
    return own;
  };
  const CLI = "server/archive/cli.ts";

  it("is the folder whose settings the archive's CLI reads, and the module's command it hands on, and a file it cannot use there stops it", () => {
    const own = made();
    const ran = run(CLI, ["garden", "zone", "--data", own]);
    expect(ran.stderr).not.toMatch(/^\s+at .*:\d+:\d+/m);
    expect(ran.status).toBe(0);
    expect(ran.stdout).toBe("The garden reckons its days in Asia/Tokyo.\n");

    writeFileSync(join(own, "settings.json"), JSON.stringify({ timezone: "Asia/Tokyo" }));
    const stopped = run(CLI, ["garden", "zone", "--data", own]);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain(join(own, "settings.json"));
  });

  it("is the folder whose settings check-data reads", () => {
    const own = made();
    writeFileSync(join(own, "settings.json"), JSON.stringify({ timezone: "Asia/Tokyo" }));
    const stopped = run("server/check-data.ts", [own]);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain(join(own, "settings.json"));
  });
});
