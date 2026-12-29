// Whether a module stands beside the core alone: its tests pass with no other module installed (docs/modules.md's
// "Tests, fixtures and documents"). For each module named, or each this checkout has with a file git tracks or would,
// and each first-party module in it, when none is, it copies the checkout's core and that one module (coreAlone.ts's copyCore: a git repository of its
// own in a temporary folder, with this checkout's node_modules lent) and runs the module's tests there, so a test that
// leans on another module fails here though it passes beside them all. A module named may be one git does not track (a
// private one, a new one): its files are then taken from its folder (coreAlone.ts's folderFiles). A word that names no
// installed module is refused, never handed to vitest: vitest's arguments come after a `--`, or from the first option.
// A module that asks another for a service tests what it does with one and without (a made-up one of its own), never
// the other module itself; what holds only for several modules together is shipped/'s. The checkout itself is never
// touched. Run with no module named, it ends by saying each first-party module that is not in this checkout, whose
// tests it did not run (installed.ts's absentLine).
// It is not part of npm test, which it would run again inside itself.
//   npm run module-alone [-- <module id> ...] [-- <vitest arguments: a file of it from the root, -t, --reporter>]

import { spawnSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { absentLine, firstPartyModules, hasModuleCode, isModuleId, MODULES_DIR } from "../../server/modules/installed.ts";
import { copyCore, copyEnvironment, installedIds, moduleFiles } from "./coreAlone.ts";

/**
 * The modules of the checkout at `root` that are run when none is named: every folder under modules/ with a file git
 * tracks or would, and every first-party module there (installed.ts's
 * firstPartyModules). A private module git ignores is run only when named.
 */
export function modules(root = REPO): string[] {
  const dir = join(root, MODULES_DIR);
  const firstParty = firstPartyModules(root);
  return readdirSync(dir).filter((id) => isModuleId(id) && (moduleFiles(id, root).length > 0 || (firstParty.includes(id) && hasModuleCode(dir, id)))).sort();
}

/**
 * The command's arguments, parted: the modules to run (the words before the first `--` or option, each once), and what
 * is left for vitest (a `--` between the two is dropped). Throws on a word that is none of `installed`, saying which
 * are, so a misspelt or missing module is never run as a filter of every other.
 */
export function parted(args: readonly string[], installed: readonly string[]): { ids: string[]; rest: string[] } {
  const until = args.findIndex((arg) => arg.startsWith("-"));
  const words = until === -1 ? [...args] : args.slice(0, until);
  const unknown = words.filter((word) => !installed.includes(word));
  if (unknown.length > 0) {
    const have = installed.length === 0 ? "none is installed" : `the installed modules are ${installed.join(", ")}`;
    throw new Error(`no module ${unknown.map((word) => JSON.stringify(word)).join(", ")} is installed here (${have}); vitest's arguments go after a --: npm run module-alone -- <id> -- <vitest arguments>`);
  }
  const rest = until === -1 ? [] : args.slice(args[until] === "--" ? until + 1 : until);
  return { ids: [...new Set(words)], rest };
}

/**
 * Vitest's arguments for module `id`: its whole folder, unless `rest` names a file of it (by its path from the
 * repository's root, modules/<id>/...), which then is all that is run; vitest runs what any of its filters matches, so
 * the folder beside a file of it would be the whole folder again.
 */
export function filtered(id: string, rest: readonly string[]): string[] {
  const folder = `${MODULES_DIR}/${id}`;
  return rest.some((arg) => arg.startsWith(`${folder}/`)) ? [...rest] : [folder, ...rest];
}

if (import.meta.main) {
  let ids: string[];
  let rest: string[];
  try {
    ({ ids, rest } = parted(process.argv.slice(2), installedIds()));
  } catch (error) {
    console.error(`${(error as Error).message}.`);
    process.exit(2);
  }
  const failed: string[] = [];
  for (const id of ids.length > 0 ? ids : modules()) {
    const own = moduleFiles(id).length === 0 ? " (git does not track it here: its files are taken from its folder, but its node_modules and what its own .gitignore leaves out)" : "";
    const copy = copyCore(REPO, [id]);
    console.log(`\n${id} beside the core alone, in ${copy}${own}: running its tests with no other module installed.`);
    const run = spawnSync(join(copy, "node_modules", ".bin", "vitest"), ["run", ...filtered(id, rest)], { cwd: copy, env: copyEnvironment(), stdio: "inherit" });
    rmSync(copy, { recursive: true, force: true });
    if (run.status !== 0) failed.push(id);
  }
  if (failed.length === 0) console.log("\nEach module's tests pass beside the core alone.");
  else console.error(`\nNot every module's tests pass beside the core alone: ${failed.join(", ")} (a test of its leans on another module; docs/modules.md's "Tests, fixtures and documents").`);
  // With none named, "each" is each that is here: one that is not is said.
  const absent = ids.length === 0 ? absentLine() : null;
  if (absent !== null) console.error(absent);
  process.exit(failed.length === 0 ? 0 : 1);
}
