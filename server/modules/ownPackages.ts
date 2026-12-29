// Where a module's own packages are installed, and what installs them (docs/modules.md's "Packages"). A module lists
// in its own package.json what only it uses, and its code finds each in a node_modules of its folder or of one above
// it, up to the checkout's root. Which install puts them there depends on how the module is kept:
//
//   - one of the root's workspaces (the root's package.json names its folder): the root's own install;
//   - any other module in the checkout (a private one): an install in its own folder;
//   - a module kept in a folder of its own outside the checkout: the join (tools/module/link.ts), which installs its
//     packages there and links the core's.
//
// One answer to each question, for everything that asks: the packages check (tools/checks/packages.ts) and the module
// manager's check (server/manager/check.ts), which says "install its packages" before it shows a page of compiler errors that
// come of nothing else. It reads package.json files and looks for folders: nothing is installed or changed here, and
// it imports nothing but Node's own and this checkout's files, so a checkout whose packages are not installed can ask.

import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { listedIn, type Listing } from "../corePackages.ts";
import { REPO } from "../dataHome.ts";
import { MODULES_DIR } from "./installed.ts";
import { insideCheckout, joinCommand, realOf } from "./joined.ts";

/** Where packages are installed, in a folder that holds a package.json. */
const NODE_MODULES = "node_modules";

/**
 * Whether module `id` is one of the workspaces the package.json of the checkout at `root` names (`modules/<id>`, or a
 * pattern with * for any one part), so the root's install installs its packages and the root's lockfile holds them. A
 * module that is none installs its own in its folder, by its own lockfile.
 */
export function isRootWorkspace(id: string, root = REPO): boolean {
  let workspaces: unknown;
  try {
    workspaces = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { workspaces?: unknown }).workspaces;
  } catch {
    return false;
  }
  if (!Array.isArray(workspaces)) return false;
  const place = `${MODULES_DIR}/${id}`;
  return workspaces.some((pattern) => typeof pattern === "string" && new RegExp(`^${pattern.replace(/^\.\//, "").replace(/\/+$/, "").split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+")}$`).test(place));
}

/** Whether package `name` is installed where code in `folder` (from `root`) would find it: in a node_modules of that folder or one above it, up to the root. */
export function installedFor(root: string, folder: string, name: string): boolean {
  for (let at = folder; ; at = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : "") {
    if (existsSync(join(root, at, NODE_MODULES, name, "package.json"))) return true;
    if (at === "") return false;
  }
}

/** How the packages of a module that is one of the root's workspaces are installed. */
export const ROOT_INSTALLS = "npm install at the root installs the packages of each module the root's package.json names among its workspaces";

/**
 * How the packages of the module in `folder` (its path from the root of the checkout at `root`) are installed, as the
 * words that end the sentence for a package that is not: by the root's install for one of the root's workspaces, and
 * for any other (a private module, say) by an install in its own folder.
 */
export function howInstalled(root: string, folder: string): string {
  const id = folder.startsWith(`${MODULES_DIR}/`) && !folder.slice(MODULES_DIR.length + 1).includes("/") ? folder.slice(MODULES_DIR.length + 1) : null;
  if (id !== null && isRootWorkspace(id, root)) return `${ROOT_INSTALLS}.`;
  return `${ROOT_INSTALLS}, and any other module installs its own in its folder (npm install --ignore-scripts --legacy-peer-deps there).`;
}

/** How the packages of a module kept in a folder of its own outside the checkout at `root` are installed, as howInstalled's words are. */
export const joinInstalls = (root: string): string => `a module kept in a folder of its own has its packages installed there by the join (${joinCommand(root)}, run in that folder).`;

/** The packages a module lists that are not installed where its code would find them, with how they are installed. */
export interface Uninstalled {
  readonly names: readonly string[];
  /** A whole sentence: howInstalled's, or for a folder outside the checkout joinInstalls's. */
  readonly how: string;
}

/**
 * The packages the module in `folder` (its full path) lists that are not installed where its code would find them, for
 * the checkout at `root`, with how its packages are installed; null when every one is, or it lists none. A module in
 * the checkout finds a package in its own node_modules or one above it, up to the root's; one kept outside it, in its
 * own alone. Null too for a package.json that does not read: what reads it first says so.
 */
export function uninstalledOf(root: string, folder: string): Uninstalled | null {
  let listed: string[];
  try {
    listed = listedIn(JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Listing);
  } catch {
    return null;
  }
  const inside = insideCheckout(folder, root);
  const path = inside ? relative(realOf(root), realOf(folder)).split(sep).join("/") : "";
  const names = listed.filter((name) => (inside ? !installedFor(root, path, name) : !existsSync(join(folder, NODE_MODULES, name, "package.json"))));
  return names.length === 0 ? null : { names, how: inside ? howInstalled(root, path) : joinInstalls(root) };
}

/**
 * What is said of them where something else failed for want of them (the module manager's check, at "compiles here"):
 * which packages, and the command that installs them, as words that follow the module's name or "it" and end a sentence.
 */
export function uninstalledWords({ names, how }: Uninstalled): string {
  const named = names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `its package.json lists ${named}, which ${names.length === 1 ? "is" : "are"} not installed where its code would find ${names.length === 1 ? "it" : "them"}: ${how}`;
}
