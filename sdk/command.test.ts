// A module's command takes --data <dir> (sdk/command.ts reads it first, server/onDataFlag.ts) and its own strict
// parseArgs takes it too (DATA_OPTION), rather than refusing it as an unknown option. Run on a made-up empty folder,
// with the made-up module's command (server/fixtures/garden/cli.ts), printing its usage.

import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const GARDEN = fileURLToPath(new URL("../server/fixtures/garden/cli.ts", import.meta.url));

it("lets a module's command be given --data, as every entry point is", async () => {
  const folder = await mkdtemp(join(tmpdir(), "life-archive-data-flag-"));
  try {
    // Its own settings, saying nothing: the tests' made-up settings hold sections of modules the core's tests run
    // without, each of which is said once on stderr (server/settings.ts), and this is about --data alone.
    const settings = join(folder, "settings.json");
    await writeFile(settings, "{}\n");
    const { stdout, stderr } = await promisify(execFile)(process.execPath, ["--no-warnings", GARDEN, "help", "--data", folder], { env: { ...process.env, LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_SETTINGS: settings } });
    expect(stderr).toBe("");
    expect(stdout).toMatch(/^Usage: npm run garden/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}, 60_000);
