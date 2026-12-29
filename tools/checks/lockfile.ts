// What npm's lockfile (package-lock.json) says each list of packages brings: everything installed for the root's own
// list, which is the core's, and for the list of each module the root names among its workspaces (docs/modules.md's
// "Packages"). npm installs them all together, lifted to the root's node_modules where it can, so the folder alone no
// longer says whose a package is; the lockfile does. The core alone and a module beside it (coreAlone.ts) are lent
// exactly what theirs bring, and the packages' sizes (packages.ts's --sizes) are counted by it.
//
// It follows a list as npm does: each package it names, found as Node finds one (the nearest node_modules at or above
// the place that asks), then what that one asks for, and so on: its dependencies, its optional ones (those for another
// machine are in the lockfile and not on disk), and its peers but those it marks optional, which npm installs for no one.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** npm's lockfile, at a checkout's root. */
export const LOCKFILE = "package-lock.json";

/** The root's own place in the lockfile: its package.json, the core's list. */
export const ROOT_PLACE = "";

type Names = Readonly<Record<string, string>>;

/** What the lockfile holds at one place: what is there, and what it asks for. */
export interface Locked {
  readonly dependencies?: Names;
  readonly devDependencies?: Names;
  readonly optionalDependencies?: Names;
  readonly peerDependencies?: Names;
  readonly peerDependenciesMeta?: Readonly<Record<string, { readonly optional?: boolean }>>;
  /** The root's alone: the modules' places that are its workspaces ("modules/pond"). */
  readonly workspaces?: readonly string[];
  /** The version installed there (a package's). */
  readonly version?: string;
  /** npm's link to a workspace (node_modules/life-archive-pond), which is at `resolved` (modules/pond). */
  readonly link?: boolean;
  readonly resolved?: string;
}

/** The lockfile's places: "" the root, "modules/pond" a module that is a workspace, "node_modules/lantern" (and deeper) a package. */
export type Lock = Readonly<Record<string, Locked>>;

export const readLock = (root: string): Lock => (JSON.parse(readFileSync(join(root, LOCKFILE), "utf8")) as { packages: Lock }).packages;

/**
 * The place of package `name` for what is at `from`: the nearest node_modules at or above it that holds one, as Node
 * finds it (a link to a workspace is that workspace's place); null when the lockfile installs none (an optional peer
 * nobody asked for).
 */
export function placeOf(lock: Lock, from: string, name: string): string | null {
  for (let at = from; ; at = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : ROOT_PLACE) {
    const place = `${at === ROOT_PLACE ? "" : `${at}/`}node_modules/${name}`;
    const entry = lock[place];
    if (entry) return entry.link ? (entry.resolved ?? place) : place;
    if (at === ROOT_PLACE) return null;
  }
}

/** What a place asks for, by name: its dependencies of every sort, but a peer it marks optional. */
const asked = (entry: Locked): string[] => [
  ...Object.keys(entry.dependencies ?? {}),
  ...Object.keys(entry.devDependencies ?? {}),
  ...Object.keys(entry.optionalDependencies ?? {}),
  ...Object.keys(entry.peerDependencies ?? {}).filter((name) => !entry.peerDependenciesMeta?.[name]?.optional),
];

/**
 * Every place the lockfile installs for the lists at `starts` (ROOT_PLACE for the core's, "modules/pond" for a
 * module's): what each asks for, what those ask for, and so on. A start is none of what it brings, and one the lockfile
 * does not hold (a private module, which is no workspace) brings nothing here.
 */
export function brought(lock: Lock, starts: readonly string[]): Set<string> {
  const places = new Set<string>();
  const seen = new Set(starts);
  const queue = [...starts];
  for (let from = queue.pop(); from !== undefined; from = queue.pop()) {
    const entry = lock[from];
    if (!entry) continue;
    for (const name of asked(entry)) {
      const place = placeOf(lock, from, name);
      if (place === null || seen.has(place)) continue;
      seen.add(place);
      places.add(place);
      queue.push(place);
    }
  }
  return places;
}

/** The packages among the places given that sit in the root's node_modules itself, by name ("lantern", "@pond/charts"): what a copy is lent, each bringing what is nested under it. */
export function liftedNames(places: Iterable<string>): Set<string> {
  const names = new Set<string>();
  for (const place of places) {
    const name = /^node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(place)?.[1];
    if (name) names.add(name);
  }
  return names;
}
