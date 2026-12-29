// The folder named on the archive's command line (--data) is the one whose settings friend map's commands reckon in:
// its archive keeps that folder's zone, and a query's reader (sqlRead.ts, a process of its own the ARCHIVE_COMMAND starts) reckons
// its days in it too, whatever the machine's zone. Each run with no PATH, on a made-up folder of its own, with friend map
// the only module installed (sdk/testing.ts's installAlone), so the command finds it wherever this module is kept.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { ARCHIVE_COMMAND } from "life-archive/sdk/server.ts";
import { installAlone } from "life-archive/sdk/testing.ts";

const folder = mkdtempSync(join(tmpdir(), "friend-map-settings-folder-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Friend map alone, installed as the loader finds any module: the environment that names it to the archive's command. */
const alone = await installAlone(join(folder, "modules"), fileURLToPath(new URL("../", import.meta.url)));

const run = (args: string[]) =>
  spawnSync(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, ...args], {
    cwd: folder,
    encoding: "utf8",
    input: "",
    timeout: 60_000,
    env: { LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, ...alone },
  });

const made = () => {
  const own = mkdtempSync(join(folder, "own-"));
  // Friend map added, whose commands these are (a new archive is the base alone).
  writeFileSync(join(own, "settings.json"), JSON.stringify({ timeZone: "Asia/Tokyo", phoneCountry: "44", modules: { "friend-map": true } }));
  return own;
};

describe("a folder named on the archive's command line", () => {
  it("is the folder whose zone friend map's archive keeps", () => {
    const own = made();
    expect(run(["people", "--data", own]).status).toBe(0);
    const archive = new DatabaseSync(join(own, "modules", "friend-map", "archive.sqlite"), { readOnly: true });
    expect(archive.prepare("SELECT value FROM meta WHERE key = 'time_zone'").get()).toEqual({ value: "Asia/Tokyo" });
    archive.close();
  });

  it("reaches the processes the ARCHIVE_COMMAND starts: a query's reader reckons in that folder's zone", () => {
    const own = made();
    expect(run(["person", "new", "Ada", "Sample", "--why", "a made-up person", "--data", own]).status).toBe(0);
    // 14:00 UTC is 23:00 on the 15th in Tokyo, whichever zone the machine is in.
    const found = (day: string) => run(["people", "--query", `SELECT person_id FROM people WHERE day(${Date.parse("2026-01-15T14:00:00Z")}) = '${day}'`, "--data", own]).stdout;
    expect(found("2026-01-15")).toContain("Ada Sample");
    expect(found("2026-01-16")).not.toContain("Ada Sample");
  });
});
