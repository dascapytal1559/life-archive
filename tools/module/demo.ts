// A module's own demo, built from wherever its folder is (tools/module/cli.ts's `demo`; docs/demo.md's "One module's
// demo"): the life archive's demo with that module alone beside the base, on the testing data's made-up data and with
// no network, opening on the place the module names. It is the one build (tools/demo/build.ts), run by this checkout's
// own file with the Node running this, so a module's `demo` script names no path to the core:
//
//   - A module in the checkout's modules/ is named to the build by its id. A first-party one is built here, as any
//     build of the first-party modules; one that is not (a private one, a new one) in a checkout of its own in a
//     temporary folder, which the build does by itself (tools/demo/privateModule.ts).
//   - A module kept in a folder of its own beside the checkout, joined to it, is named by its folder: the build takes
//     its files from there into a checkout of its own in a temporary folder, as a private module's, since the one
//     build cannot take a page's files from outside its root. That build says, before it builds and when it is done,
//     that the demo holds the module's code and made-up data.
//
// The demo goes into dist-demo/ at the checkout's root, where `npm run serve:demo` there shows it, unless --out names
// another folder (from the folder the command is run in). Plain synchronous code: it runs once, in a command, and
// waits for the one process it starts.

import { spawnSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { REPO, sameFolder } from "../../server/dataHome.ts";
import { MODULES_DIR } from "../../server/modules/installed.ts";
import { insideCheckout, isJoinedTo, joinCommand } from "../../server/modules/joined.ts";
import { FolderRefused, soundModuleIn } from "./folder.ts";

/** What a module's demo is built with, beside its folder: the place it opens on (the build's own, Events, unless named), where it goes, and whether the made-up folder is kept. */
export interface DemoOptions {
  readonly open?: string;
  /** The folder it is built into, as given: a path from `cwd` unless it is a whole one. */
  readonly out?: string;
  readonly keep?: boolean;
  /** The folder the command is run in, which a path given for `out` is from. */
  readonly cwd?: string;
}

/** The process that builds a module's demo: the command, its arguments and the folder it runs in. */
export interface DemoRun {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

/**
 * The process that builds the demo of the module in `folder` on the checkout at `root` (see the top). Refuses
 * (FolderRefused) a folder that is not there or is no module's, one inside the checkout that is not one of its
 * modules (a module is modules/<id>/ there), and one outside it that is not joined to it, saying how it is joined.
 */
export function demoRun(folder: string, { open, out, keep = false, cwd = process.cwd() }: DemoOptions = {}, root = REPO): DemoRun {
  const at = resolve(folder);
  const module = soundModuleIn(at, root);
  const inside = insideCheckout(at, root);
  if (inside && !sameFolder(dirname(at), join(root, MODULES_DIR))) {
    throw new FolderRefused(`${at} is inside this checkout (${resolve(root)}) and is none of its modules, which are the folders of ${join(resolve(root), MODULES_DIR)}, so it has no demo: run this in a module's folder there, or in one kept in a folder of its own outside the checkout.`);
  }
  if (!inside && !isJoinedTo(at, root)) {
    throw new FolderRefused(`${at} is not joined to this life archive (${resolve(root)}), whose packages its code is built with, so its demo is not built: run ${joinCommand(root)} there, then build it again.`);
  }
  return {
    command: process.execPath,
    args: [
      "--no-warnings",
      join(resolve(root), "tools", "demo", "build.ts"),
      // In the checkout a module's id is its folder's name; a folder of its own is read by the build, as the server would read it.
      ...(inside ? ["--modules", basename(at)] : ["--folder", module.folder]),
      ...(open === undefined ? [] : ["--open", open]),
      "--no-network",
      ...(out === undefined ? [] : ["--out", resolve(cwd, out)]),
      ...(keep ? ["--keep"] : []),
    ],
    cwd: resolve(root),
  };
}

/** Builds the demo of the module in `folder` (demoRun), its output this process's own; the build's exit code. */
export function runDemo(folder: string, options: DemoOptions = {}, root = REPO): number {
  const { command, args, cwd } = demoRun(folder, options, root);
  const run = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (run.error) throw new Error(`The demo's build could not be run in ${cwd}: ${run.error.message}`);
  return run.status ?? 1;
}
