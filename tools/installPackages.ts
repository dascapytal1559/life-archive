// The root's packages for a linked git worktree, taken from its main checkout without taking their space again: on a
// Mac, `cp -c` clones the main checkout's node_modules, whose blocks both then share until one writes, where `npm ci`
// writes a full copy (about 1 GB). Only when the result is what npm ci would install here: the two lockfiles are the
// same bytes, and the main checkout holds what its lockfile says. Anywhere else, or when the clone fails, it is
// `npm ci`, given the arguments after the command's name.
//   npm run install-packages [-- <npm ci's arguments>]

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { REPO } from "../server/dataHome.ts";
import { npmCli } from "../server/manager/packagesOf.ts";

const NODE_MODULES = "node_modules";

/** What running the main checkout's own copy writes into its node_modules: left behind, as it changes while it is copied. */
const CACHES = [".cache", ".vite", ".vite-temp"];

/**
 * Whether `main` holds what the lockfile at `root` says. node_modules/.package-lock.json is npm's record of what it
 * installed: npm ci removes it with the rest first and writes it last, so it is absent while an install is unfinished.
 * A package locked as optional may be missing (those for other machines are).
 */
function holdsLocked(main: string, root: string): boolean {
  try {
    const lockfile = readFileSync(join(root, "package-lock.json"), "utf8");
    if (readFileSync(join(main, "package-lock.json"), "utf8") !== lockfile) return false;
    const locked = JSON.parse(lockfile).packages as Record<string, { optional?: boolean }>;
    const installed = JSON.parse(readFileSync(join(main, NODE_MODULES, ".package-lock.json"), "utf8")).packages as typeof locked;
    return [...new Set([...Object.keys(locked), ...Object.keys(installed)])].every((place) => {
      // "" is the root itself, which npm's record leaves out.
      if (place === "") return true;
      // A package npm puts in a module's own folder is outside the node_modules that is cloned.
      if (!place.startsWith(`${NODE_MODULES}/`) && place.includes(`/${NODE_MODULES}/`)) return false;
      return installed[place] === undefined ? locked[place]?.optional === true : isDeepStrictEqual(installed[place], locked[place]);
    });
  } catch {
    return false;
  }
}

/** Puts a clone of `main`'s node_modules at `root`, in place of any there; false when it could not. */
function cloned(main: string, root: string): boolean {
  const from = join(main, NODE_MODULES);
  const to = join(root, NODE_MODULES);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to);
  const entries = readdirSync(from).filter((entry) => !CACHES.includes(entry));
  return spawnSync("cp", ["-c", "-R", ...entries.map((entry) => join(from, entry)), to], { stdio: "inherit" }).status === 0;
}

/** The main checkout of the linked worktree at `root`, whose .git is a file naming the git folder they share; null when `root` is no linked worktree. */
function mainCheckout(root: string): string | null {
  if (!statSync(join(root, ".git"), { throwIfNoEntry: false })?.isFile()) return null;
  return dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim());
}

const root = resolve(REPO);
const main = process.platform === "darwin" ? mainCheckout(root) : null;
// Asked again after: an install may have started in the main checkout while it was being cloned.
if (main !== null && holdsLocked(main, root) && cloned(main, root) && holdsLocked(main, root)) {
  console.log(`Cloned the packages of ${main}, which match this checkout's lockfile.`);
} else {
  process.exitCode = spawnSync(process.execPath, [npmCli(), "ci", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" }).status ?? 1;
}
