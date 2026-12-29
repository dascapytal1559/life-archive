// The owner's own orders for their agents (AGENTS.local.md, which git ignores) in a linked worktree, where git brings
// only what is committed: links to the main checkout's, so that every worktree reads the orders as they stand. It is the
// first step AGENTS.md gives an agent, and no git hook, as a program that makes worktrees may run git with hooks off.
//   npm run -s local-orders

import { existsSync, lstatSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { checkoutsOf, REPO } from "../server/dataHome.ts";

const ORDERS = "AGENTS.local.md";
/** The name Claude Code reads by itself. */
const CLAUDE_ORDERS = "CLAUDE.local.md";

/** Links `name` at `root` to `target`, unless anything is there: a worktree may hold orders of its own, or a link whose target is gone. */
function linkMissing(root: string, name: string, target: string): void {
  if (lstatSync(join(root, name), { throwIfNoEntry: false }) === undefined) symlinkSync(target, join(root, name));
}

/** Gives the checkout at `root` the links it lacks, when it is a linked worktree whose main checkout has orders; whether it can now read any. */
export function linkLocalOrders(root = REPO): boolean {
  const main = checkoutsOf(root)[1];
  if (main !== undefined && existsSync(join(main, ORDERS))) {
    linkMissing(root, ORDERS, join(main, ORDERS));
    linkMissing(root, CLAUDE_ORDERS, ORDERS);
  }
  return existsSync(join(root, ORDERS));
}

if (import.meta.main) {
  console.log(linkLocalOrders() ? `Read ${ORDERS} now: it holds this installation's owner's orders, and wins over AGENTS.md.` : `This installation has no ${ORDERS}: AGENTS.md stands alone.`);
}
