// How a module kept in a folder of its own beside a checkout is joined to it (docs/writing-a-module.md's "A module in a
// folder of its own"): by links in the module's own node_modules, one named as the SDK is (life-archive) that leads to
// the checkout, and one for each package the core provides that leads to the checkout's copy, so Node, TypeScript and
// Vite find from the module's folder exactly what a module under modules/ finds in the folders above it. The join's
// command makes them (tools/module/link.ts); what reads them says here, in one place, where a folder is joined to: the
// tests' settings for a module kept alone (server/fixtures/testConfig.ts), the packages check on a folder outside the
// checkout (tools/checks/packages.ts) and the commands themselves (tools/module/).

import { existsSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { SDK_NAME } from "../../src/sdkVersion.ts";
import { REPO } from "../dataHome.ts";

/** Where packages are installed, in a module's folder as in the checkout's. */
const NODE_MODULES = "node_modules";

/** A path with every link in it followed; as written, resolved, where nothing is there. */
export function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** The command that joins a module's folder to the checkout at `root`, as a person types it standing in that folder. */
export const joinCommand = (root = REPO): string => `node ${join(resolve(root), "tools", "module", "cli.ts")} link`;

/** Whether `folder` is inside the checkout at `root` (or is the checkout), by their real paths: there a module finds the core in the folders above it, and needs no join. */
export function insideCheckout(folder: string, root = REPO): boolean {
  const [at, checkout] = [realOf(folder), realOf(root)];
  return at === checkout || at.startsWith(checkout.endsWith(sep) ? checkout : `${checkout}${sep}`);
}

/** The link in `folder`'s own node_modules by which its code finds the life archive by name. */
export const coreLink = (folder: string): string => join(folder, NODE_MODULES, SDK_NAME);

/** The folder the life archive's name leads to from `folder`'s own node_modules, every link followed; null when nothing is there, or it leads nowhere. */
export function joinedTo(folder: string): string | null {
  const link = coreLink(folder);
  return existsSync(link) ? realpathSync(link) : null;
}

/** Whether `folder`'s own link to the life archive leads to the checkout at `root`. */
export const isJoinedTo = (folder: string, root = REPO): boolean => joinedTo(folder) === realOf(root);
