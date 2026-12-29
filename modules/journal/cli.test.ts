// `npm run module -- journal` (cli.ts) hands every word to the voice journals' command, on a made-up archive's folder of
// its own, wherever `--data <dir>` stands.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("./cli.ts", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "life-archive-journal-cli-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const run = (args: string[]) => spawnSync(process.execPath, ["--no-warnings", CLI, ...args], { encoding: "utf8", input: "", timeout: 25_000, env: { ...process.env, HOME: folder } });

describe("npm run module -- journal", () => {
  it("hands the voice journals' command its words, with --data before or after them", () => {
    for (const args of [["--data", folder, "frobnicate"], ["frobnicate", "--data", folder], [`--data=${folder}`, "frobnicate"]]) {
      const ran = run(args);
      expect(ran.stdout, args.join(" ")).toContain("unknown command frobnicate: run, status, bedtime, retry, kinds, ignore, install or uninstall");
      expect(ran.status, args.join(" ")).toBe(1);
    }
  });
});
