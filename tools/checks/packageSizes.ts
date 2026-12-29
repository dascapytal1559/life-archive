// What the installed packages weigh, by whose list brings them (docs/modules.md's "Packages"): the core's own, which
// is all an install without any module's folder holds, and what each module the root names among its workspaces adds
// to that. Whose a package is comes from npm's lockfile (lockfile.ts), since npm lifts them all into the one
// node_modules; what it weighs, from the files installed in this checkout, as du counts them. packages.ts prints it.
//   npm run packages -- --sizes

import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { brought, ROOT_PLACE, type Lock } from "./lockfile.ts";

/** Some packages together: what they take on disk, and how many are installed. */
export interface Weight {
  readonly bytes: number;
  readonly packages: number;
}

export interface PackageSizes {
  /** What the root's own list brings: an install with no module's folder. */
  readonly core: Weight;
  /** What each module's list adds to the core's, by the module's place ("modules/pond"). A package two modules bring is in each one's. */
  readonly adds: ReadonlyArray<Weight & { readonly place: string }>;
  /** Everything installed for the core's list and every module's, each package once. */
  readonly all: Weight;
}

/**
 * The weights, given the lockfile and what is installed at a place of it (`bytesAt`: its own files, without what is
 * nested under it, which is a place of its own; null when nothing is there, as for a package of another machine's).
 * The modules are the root's workspaces.
 */
export function packageSizes(lock: Lock, bytesAt: (place: string) => number | null): PackageSizes {
  const weigh = (places: Iterable<string>): Weight => {
    const found = [...places].map(bytesAt).filter((bytes): bytes is number => bytes !== null);
    return { bytes: found.reduce((sum, bytes) => sum + bytes, 0), packages: found.length };
  };
  const core = brought(lock, [ROOT_PLACE]);
  const modules = lock[ROOT_PLACE]?.workspaces ?? [];
  const beyond = (place: string) => [...brought(lock, [place])].filter((at) => !core.has(at));
  return {
    core: weigh(core),
    adds: modules.map((place) => ({ place, ...weigh(beyond(place)) })),
    all: weigh(new Set([...core, ...modules.flatMap(beyond)])),
  };
}

/** What a folder's own files take on disk, as du counts them (the blocks they hold), without any node_modules inside it. */
function ownBytes(folder: string): number {
  let bytes = lstatSync(folder).blocks * 512;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) bytes += entry.name === "node_modules" ? 0 : ownBytes(path);
    else bytes += lstatSync(path).blocks * 512;
  }
  return bytes;
}

/** What is installed at a place of the lockfile in the checkout at `root`: its own files' bytes on disk, or null when it is not there. */
export const bytesOnDisk =
  (root: string) =>
  (place: string): number | null =>
    lstatSync(join(root, place), { throwIfNoEntry: false })?.isDirectory() ? ownBytes(join(root, place)) : null;

const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MB`;

/**
 * The weights as lines to print: a base install, what each module adds, and everything. A module none of whose
 * packages is installed (its folder is not in this checkout, so npm passed it over) is said as that, never as nothing.
 */
export function sizeLines({ core, adds, all }: PackageSizes): string[] {
  const rows = adds.map(({ place, bytes, packages }) => (packages === 0 ? ([place, "", "not installed here"] as const) : ([place, megabytes(bytes), `${packages} package${packages === 1 ? "" : "s"}`] as const)));
  const wide = (at: 0 | 1) => Math.max(0, ...rows.map((row) => row[at].length));
  return [
    `The core's own packages, which are all an install without any module's folder holds: ${megabytes(core.bytes)}, ${core.packages} packages.`,
    ...(rows.length > 0 ? ["What each module's own list adds to that:"] : []),
    ...rows.map(([place, size, count]) => `  ${place.padEnd(wide(0))}  ${size === "" ? count : `${size.padStart(wide(1))}  ${count}`}`),
    `Everything: ${megabytes(all.bytes)}, ${all.packages} packages (one that two modules bring is counted once).`,
  ];
}
