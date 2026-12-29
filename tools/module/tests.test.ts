// The process that runs a module's tests from its own folder (tests.ts), and what it refuses.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FolderRefused } from "./folder.ts";
import { testRun } from "./tests.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-tests-")));
afterAll(() => rmSync(PLACE, { recursive: true, force: true }));

describe("a module's tests, from its own folder", () => {
  it("are run by the checkout's own vitest, with this Node, in the module's folder, vitest's arguments as given", () => {
    const folder = join(PLACE, "life-archive-pond");
    mkdirSync(folder);
    writeFileSync(join(folder, "vitest.config.ts"), "export default {};\n");
    expect(testRun(folder, ["server/rows.test.ts", "-t", "a made-up row"], "/made-up/life-archive")).toEqual({
      command: process.execPath,
      args: ["/made-up/life-archive/node_modules/vitest/vitest.mjs", "run", "server/rows.test.ts", "-t", "a made-up row"],
      cwd: folder,
    });
    expect(testRun(folder, [], "/made-up/life-archive").args).toEqual(["/made-up/life-archive/node_modules/vitest/vitest.mjs", "run"]);
  });

  it("are refused where the folder is not there, or has no vitest.config.ts, saying how it gets one", () => {
    expect(() => testRun(join(PLACE, "nowhere"))).toThrow(FolderRefused);
    const folder = join(PLACE, "life-archive-herb-bed");
    mkdirSync(folder);
    expect(() => testRun(folder, [], "/made-up/life-archive")).toThrow(`${folder} has no vitest.config.ts, the settings its tests run by from its own folder: join it to the life archive first (node /made-up/life-archive/tools/module/cli.ts link, run there), which writes one.`);
  });
});
