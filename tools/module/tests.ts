// A module's tests, run from its own folder with its own vitest.config.ts (tools/module/cli.ts's `test`): the two
// lines the join writes, which make its settings from the SDK's (sdk/testConfig.ts), so the tests run on what they run
// on in the checkout, and are refused before any runs where the folder is not joined to this checkout. The vitest run
// is the checkout's own, by the Node running this, in the module's folder; its arguments go to it as given (a file
// from the module's folder, -t, --reporter). `npx vitest run` in the folder does the same, through the join's link.

import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { joinCommand } from "../../server/modules/joined.ts";
import { FolderRefused } from "./folder.ts";

/** A module's own test settings, at its folder's root. */
const CONFIG = "vitest.config.ts";

/** The process that runs a module's tests: the command, its arguments and the folder it runs in. */
export interface TestRun {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

/**
 * The process that runs the tests of the module in `folder` on the checkout at `root`, with `rest` handed to vitest.
 * Refuses (FolderRefused) a folder that is not there, and one with no vitest.config.ts, saying how it gets one.
 */
export function testRun(folder: string, rest: readonly string[] = [], root = REPO): TestRun {
  const at = resolve(folder);
  if (!statSync(at, { throwIfNoEntry: false })?.isDirectory()) throw new FolderRefused(`No folder at ${at}: name a module's folder, or run this in one.`);
  if (!existsSync(join(at, CONFIG))) {
    throw new FolderRefused(`${at} has no ${CONFIG}, the settings its tests run by from its own folder: join it to the life archive first (${joinCommand(root)}, run there), which writes one. A module inside the checkout is tested from the checkout's root (npx vitest run modules/<id>).`);
  }
  return { command: process.execPath, args: [join(resolve(root), "node_modules", "vitest", "vitest.mjs"), "run", ...rest], cwd: at };
}

/** Runs the tests of the module in `folder` (testRun), its output this process's own; the exit code. */
export function runTests(folder: string, rest: readonly string[] = [], root = REPO): number {
  const { command, args, cwd } = testRun(folder, rest, root);
  const run = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (run.error) throw new Error(`vitest could not be run in ${cwd}: ${run.error.message}`);
  return run.status ?? 1;
}
