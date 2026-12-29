// Every process runs on the archive's settings, the modules' as the core's: each entry point of the modules installed
// here (every one this repository ships, and any other beside them), each first-party module's command (its cli.ts,
// which `npm run module -- <id>` runs), the files friend map's command's words run, friend map's SQL reader and each
// module's connectors, is started on a settings file that cannot be used and must stop on it, saying so, before it does
// anything. The core's own entry points, and how each is run, are the core's
// server/onSettings.test.ts's.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { connectorsIn, runOnSettings, scriptFiles, someOf } from "../../server/fixtures/entryPoints.ts";
import { firstPartyModules, modulesFolder } from "../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

const installed = existsSync(modulesFolder()) ? readdirSync(modulesFolder()) : [];
const connectors = installed.map((id) => `modules/${id}/connectors`).filter((dir) => existsSync(join(REPO, dir))).flatMap(connectorsIn);
/**
 * Those that read no settings: the Safari lane, which drives browsers over a made-up archive it makes on the testing
 * settings and never opens the archive's own (shipped/tools/browser/check.ts).
 */
const NEEDS_NONE = new Set(["shipped/tools/browser/check.ts"]);

// The shipped set's own, which package.json runs.
const named = scriptFiles().filter((file) => file.startsWith("shipped/"));
// The first-party modules' commands (modules/<id>/cli.ts, which import sdk/command.ts first), by the list of them: no
// script of package.json names one (`npm run module -- <id>` runs each), so the list of modules does.
const commands = someOf(FIRST_PARTY.map((id) => `modules/${id}/cli.ts`).filter((file) => existsSync(join(REPO, file))), "first-party modules' commands (modules/<id>/cli.ts)");
// What friend map's command's words run (its commandWords.ts), each in a process of its own, as its scheduled jobs' launchd agents run them by path.
const WORDS_RUN = ["modules/friend-map/connectors/wechat-ios/extract.ts", "modules/friend-map/connectors/whatsapp-db/macCalls.ts", "modules/friend-map/jobs/mac-exports.ts", "modules/friend-map/jobs/mac-imports.ts"];
const entries = [
  ...named.filter((file) => !NEEDS_NONE.has(file)),
  ...commands,
  ...WORDS_RUN,
  "modules/friend-map/server/sqlRead.ts", // run by sqlQuery.ts, a process of its own for each query
  ...connectors,
].filter((file) => existsSync(join(REPO, file)));

const folder = mkdtempSync(join(tmpdir(), "life-archive-entry-points-shipped-"));
const wrong = join(folder, "settings.json");
writeFileSync(wrong, JSON.stringify({ timezone: "Asia/Tokyo" }));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("each entry point", () => {
  it("passes over only entry points package.json runs, so that no name here names nothing", () => {
    expect([...NEEDS_NONE].filter((file) => !named.includes(file))).toEqual([]);
  });

  it("holds every first-party module's command, so that none left the check when the root's script for it went", () => {
    expect(commands).toEqual(["ai-usage", "exercise", "friend-map", "gift-cards", "health", "journal", "media", "photos", "places", "plans", "purchases", "reconcile", "rituals", "sleep"].map((id) => `modules/${id}/cli.ts`));
    expect(WORDS_RUN.filter((file) => !existsSync(join(REPO, file)))).toEqual([]);
  });

  it.each([...NEEDS_NONE])("%s reads no settings: on a file that cannot be used, all it imports loads", (file) => {
    const ran = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(join(REPO, file)).href)})`], {
      cwd: folder,
      encoding: "utf8",
      input: "",
      timeout: 25_000,
      env: { LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_SETTINGS: wrong, PATH: "", HOME: folder },
    });
    expect(ran.stderr, file).toBe("");
    expect(ran.status, file).toBe(0);
  });

  it.each(entries)("%s stops on a settings file it cannot use", (file) => {
    const ran = runOnSettings(file, folder, wrong);
    expect(ran.stderr, file).toContain("is not what docs/settings.md describes");
    expect(ran.status, file).toBe(1);
  });
});
