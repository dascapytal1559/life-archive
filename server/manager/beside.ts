// A module kept beside the checkout (modules/installed.ts's MODULES_BESIDE_ENV: one module's own folder outside the
// checkout, which its owner named) is found, listed, checked and switched on or off as one in modules/ is. It holds its
// id against a new module in the checkout.

import { keptBeside, MODULES_BESIDE_ENV } from "../modules/installed.ts";

/**
 * Why no module of the id `id` is added to, or made in, the checkout at `root`, when one of that id is kept beside the
 * checkout: that one would take the new one's place (installed.ts's installedModules). `wayOut` is what to do instead.
 * Null when none is.
 */
export function besideTaken(id: string, root: string, wayOut: string): string | null {
  const folder = keptBeside(id, root);
  if (folder === undefined) return null;
  return `A module ${id} is kept beside this checkout already, in ${folder} (the folder its owner named in ${MODULES_BESIDE_ENV}), and it would take the place of one put in this checkout: ${wayOut}.`;
}
