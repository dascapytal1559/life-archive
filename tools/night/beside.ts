// The night's check of the modules kept beside the checkout (night.ts): each against the core of the commit checked,
// since their code is in no commit of it and nothing else says when a change to the core stops one. What fails is said
// in the night's line and holds nothing up: the publish holds none of their code.

import { basename, resolve } from "node:path";
import type { Gate } from "../../server/manager/check.ts";
import { checkFolder, wouldRun } from "../module/check.ts";

/** Why the module kept in `folder` would not run on the core of the checkout at `root`, or null. It names no path. */
export function besideProblem(folder: string, root: string): string | null {
  try {
    const said = checkFolder(folder, { root });
    if (wouldRun(said)) return null;
    const { checked, packages } = said;
    const parts: Array<[string, Gate | null]> = [["says it runs here", checked.runsHere], ["compiles here", checked.compiles], ["its packages", packages]];
    const [part, gate] = parts.find(([, tried]) => tried !== null && !tried.pass) as [string, Gate];
    return `the ${checked.id} module kept beside this checkout would not run on it (${part}: ${gate.words.replaceAll(folder, checked.id).replaceAll(`${resolve(root)}/`, "")})`;
  } catch (error) {
    return `the module kept beside this checkout as ${basename(folder)} could not be checked: ${(error as Error).message.replaceAll(folder, basename(folder))}`;
  }
}
