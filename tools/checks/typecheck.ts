// npm run typecheck [-- <tsc's arguments>]: the checkout's types, as two compiler projects. The root's (tsconfig.json)
// is the core and the modules that are here, and is checked always. shipped/'s (shipped/tsconfig.json, which extends
// the root's) is the tests of the first-party modules taken together, which import the modules' own files: it compiles
// only where every first-party module is in modules/, so it is checked only there (docs/modules.md's "Tests, fixtures
// and documents"). Where one is absent, one line says that
// shipped/ was not checked and which modules are absent, and the exit is the root's result alone. A copy of the core
// alone has no shipped/: its root's project is checked, and nothing is said. Arguments go to TypeScript, for each project.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { absentFirstParty, absentWords } from "../../server/modules/installed.ts";
import { SHIPPED_DIR } from "./coreAlone.ts";

/** A compiler project's settings file, in the folder it is the project of. */
const CONFIG = "tsconfig.json";

/**
 * What the type check of the checkout at `root` checks: each project's settings file, from the root, in order (the
 * root's, then shipped/'s where there is one and no first-party module is absent), and the line said of shipped/'s
 * where it is left unchecked (null where it is checked, or there is none).
 */
export function typecheckPlan(root = REPO): { readonly projects: readonly string[]; readonly unchecked: string | null } {
  const shipped = join(SHIPPED_DIR, CONFIG);
  if (!existsSync(join(root, shipped))) return { projects: [CONFIG], unchecked: null };
  const absent = absentWords(absentFirstParty(root));
  if (absent === null) return { projects: [CONFIG, shipped], unchecked: null };
  return { projects: [CONFIG], unchecked: `${SHIPPED_DIR}/ was not type-checked: it is the tests of every first-party module together, and ${absent}.` };
}

if (import.meta.main) {
  const tsc = join(REPO, "node_modules", "typescript", "bin", "tsc");
  if (!existsSync(tsc)) {
    console.error(`TypeScript is not installed in ${REPO} (there is no ${tsc}): run npm ci there, then check again.`);
    process.exit(1);
  }
  const { projects, unchecked } = typecheckPlan();
  let failed = 0;
  for (const project of projects) {
    const run = spawnSync(process.execPath, [tsc, "--noEmit", "-p", project, ...process.argv.slice(2)], { cwd: REPO, stdio: "inherit" });
    if (run.status !== 0) failed = run.status ?? 1;
  }
  if (unchecked !== null) console.error(unchecked);
  process.exit(failed);
}
