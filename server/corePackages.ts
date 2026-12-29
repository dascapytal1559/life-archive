// The packages the core provides: every one the root's package.json lists, its dependencies and its devDependencies
// (React, react-dom, Effect, Vite, the UI library and the rest). A module takes these from the core and never brings a
// copy of its own (docs/modules.md's "Packages"): what only it uses it lists in its own package.json, installed with the
// core's by npm install at the root, through the root's workspaces.
//
// One list, read by everything that holds "one copy": the one Vite (vite.config.ts) and the one build (tools/demo/vite.ts)
// resolve each of these to the root's copy whatever a module's folder holds (`resolve.dedupe`), and so do the tests
// (vitest.config.ts); and the packages check (tools/checks/packages.ts) fails on a module that lists one, and on a second
// copy of one installed anywhere.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SDK_NAME } from "../src/sdkVersion.ts";
import { REPO } from "./dataHome.ts";

/** What a package.json lists of packages, by name: its dependencies of every sort. */
export interface Listing {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

/** Every package a package.json lists, of any sort, sorted. */
export const listedIn = (listing: Listing): string[] =>
  [...new Set([listing.dependencies, listing.devDependencies, listing.optionalDependencies, listing.peerDependencies].flatMap((names) => Object.keys(names ?? {})))].sort();

/**
 * The packages the core provides: every one the package.json at `root` lists, sorted. A Vite config gives them as its
 * `resolve.dedupe`, so each is the root's copy whoever imports it: a page of a module whose folder holds a copy of its
 * own (a private module's own install, or one npm could not lift to the root) still gets the root's React. Vite resolves
 * a package `dedupe` names from the config's root, never from the file that imports it, and every config here has its
 * root in the repository, where the first node_modules above it is the root's.
 */
export function corePackages(root = REPO): string[] {
  return listedIn(JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Listing);
}

/**
 * The packages a Vite config resolves once (its `resolve.dedupe`): the core's, but the life archive's own name. The
 * root lists itself (`"life-archive": "file:."`) so that npm links it into node_modules, where a module finds the SDK
 * by name (src/sdkVersion.ts's SDK_NAME); it is the checkout, not a package to settle a copy of. Named here, Vite would
 * find the name from the config's root with no link there at all, and so hide a missing link from the tests and the
 * pages while Node and TypeScript, which need it, fail: left out, a checkout not installed since the name came fails
 * the same way in every tool.
 */
export const packagesOnce = (root = REPO): string[] => corePackages(root).filter((name) => name !== SDK_NAME);
