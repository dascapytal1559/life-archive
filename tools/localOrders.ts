// The owner's own orders for their agents (AGENTS.local.md, which git ignores) in a linked worktree, where git brings
// only what is committed: links to the main checkout's, so that every worktree reads the orders as they stand. Where the
// main checkout has none, or there is none (worktrees of a bare clone), they come from this computer's own place for
// them, ~/.config/life-archive/AGENTS.local.md, which a main checkout without orders is linked to as well. It is the
// first step AGENTS.md gives an agent, and no git hook, as a program that makes worktrees may run git with hooks off.
//   npm run -s local-orders

import { existsSync, lstatSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { checkoutsOf, REPO } from "../server/dataHome.ts";

const ORDERS = "AGENTS.local.md";
/** The name Claude Code reads by itself. */
const CLAUDE_ORDERS = "CLAUDE.local.md";

/** Links `name` at `root` to `target`, unless anything is there: a worktree may hold orders of its own, or a link whose target is gone. */
function linkMissing(root: string, name: string, target: string): void {
  if (lstatSync(join(root, name), { throwIfNoEntry: false }) === undefined) symlinkSync(target, join(root, name));
}

/** Gives the checkout at `root` the links it lacks, to its main checkout's orders, else to those under the home folder `home`; whether it can now read any. */
export function linkLocalOrders(root = REPO, home = homedir()): boolean {
  const orders = [...checkoutsOf(root).slice(1), join(home, ".config", "life-archive")].map((folder) => join(folder, ORDERS)).find((file) => existsSync(file));
  if (orders !== undefined) {
    linkMissing(root, ORDERS, orders);
    linkMissing(root, CLAUDE_ORDERS, ORDERS);
  }
  return existsSync(join(root, ORDERS));
}

if (import.meta.main) {
  console.log(linkLocalOrders() ? `Read ${ORDERS} now: it holds this installation's owner's orders, and wins over AGENTS.md.` : `This installation has no ${ORDERS}: AGENTS.md stands alone.`);
}
