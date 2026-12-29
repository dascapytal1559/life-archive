// The second gate a module passes (the first is its manifest, server/modules/installed.ts): its code typechecked against
// the checkout it would join, so a module that imports a name this SDK lacks, or declares itself for another SDK's
// definition, is caught in TypeScript's own words before a line of it runs. TypeScript only reads the code; nothing it
// checks is run.
//
// It is checked as `npm run typecheck` checks the checkout, with the checkout's own TypeScript and tsconfig.json. A
// temporary folder holds a tsconfig.json that extends the checkout's, names the code to check, and points at the
// checkout's types (TypeScript looks for them beside the config, which is not in the checkout); the folder goes
// whatever happens. TypeScript's own command is run (what a module's author runs; the JavaScript API of TypeScript 7
// is marked unstable), by this Node, from the checkout's root,
// so its lines name a file inside the checkout by its path from there (`modules/pond/module.ts(2,24): error TS2305:
// …`). A module's own node_modules, the packages it installed, is not its code and is not checked.
// server/manager/check.ts runs it for `npm run modules -- check`; two shipped tests use it to hold two modules' copies of
// a service to each other (shipped/modules/exercise/services.test.ts, shipped/modules/health/services.test.ts).

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { REPO } from "../dataHome.ts";

export interface Typechecked {
  readonly ok: boolean;
  /** TypeScript's own lines when it fails, their paths from the checkout's root; "" when it passes. */
  readonly output: string;
  readonly seconds: number;
}

/** What TypeScript may print at most before the run is refused: far more than any module's errors. */
const MAX_OUTPUT = 64 * 1024 * 1024;

/** A line of TypeScript's own diagnostics (`error TS2305: …`), which a failure of its checks always has. */
const DIAGNOSTIC = /\berror TS\d+:/;

/**
 * Typechecks the code under `include` (folders) and `files` against the checkout at `root`: its tsconfig.json, its
 * TypeScript. Each path is absolute or from `root`. Throws (a plain Error) where the check cannot be made at all:
 * TypeScript not installed in the checkout, nothing to check, a path that is not there, or TypeScript stopping without
 * saying why; a result is always TypeScript's own verdict.
 */
export function typecheck({ root = REPO, include = [], files = [] }: { root?: string; include?: readonly string[]; files?: readonly string[] }): Typechecked {
  const started = performance.now();
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  if (!existsSync(tsc)) throw new Error(`TypeScript is not installed in ${root} (there is no ${tsc}): run npm ci there, then check again`);
  const base = join(root, "tsconfig.json");
  if (!existsSync(base)) throw new Error(`${root} has no tsconfig.json to check against`);
  const folders = include.map((path) => resolve(root, path));
  const single = files.map((path) => resolve(root, path));
  if (folders.length + single.length === 0) throw new Error("nothing to typecheck: no folder in `include` and no file in `files`");
  for (const path of [...folders, ...single]) if (!existsSync(path)) throw new Error(`cannot typecheck ${path}: it is not there`);

  const config = {
    extends: base,
    compilerOptions: { typeRoots: [join(root, "node_modules", "@types"), join(root, "node_modules")] },
    // Replacing the checkout's own list, as `exclude` replaces its own (whose paths are from the checkout's root).
    include: folders,
    exclude: folders.map((folder) => join(folder, "**", "node_modules")),
    ...(single.length > 0 ? { files: single } : {}),
  };
  const folder = mkdtempSync(join(tmpdir(), "life-archive-typecheck-"));
  try {
    writeFileSync(join(folder, "tsconfig.json"), JSON.stringify(config, null, 2));
    const run = spawnSync(process.execPath, [tsc, "-p", folder, "--pretty", "false"], { cwd: root, encoding: "utf8", maxBuffer: MAX_OUTPUT });
    if (run.error) throw new Error(`TypeScript could not be run in ${root}: ${run.error.message}`);
    const seconds = (performance.now() - started) / 1000;
    if (run.status === 0) return { ok: true, output: "", seconds };
    const output = [run.stdout, run.stderr].map((text) => text.trim()).filter(Boolean).join("\n");
    if (run.status === null || !DIAGNOSTIC.test(output)) {
      const how = run.status === null ? `was stopped by ${run.signal}` : `exited ${run.status}`;
      throw new Error(`TypeScript ${how} in ${root} without checking anything${output ? `:\n${output}` : ""}`);
    }
    return { ok: false, output, seconds };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
