// A module's own lockfile, made from the root's: what npm would install for the module's own list were it installed
// by itself, held to what the checkout's one lockfile installs for it. A module that lists packages keeps one in its
// own folder (modules/<id>/package-lock.json), which npm passes over while the module is one of the root's workspaces
// (the root's holds every workspace's) and installs by where the module stands alone: in a folder of its own beside a
// checkout, and in the repository it is published to. It is made here: started from the places the root's lockfile
// installs for that module's list, normalised by npm offline as the join installs a module's packages (peers left to the
// core), and then held to the root's: a package at another version than the root's lockfile has for it
// is refused, naming the package and both versions. npm runs here only with --offline and scripts off, in the folder
// given, which is never a module's folder inside a checkout: there npm would take the checkout's root for its own, and
// write the root's lockfile. So a module's is made in a temporary folder that holds its package.json alone
// (moduleLockText), and written from there.
//
// All of that is of a module that is one of the root's workspaces, whose packages the root's lockfile installs. A
// first-party module that is no workspace of the root keeps its own lockfile, which nothing here holds to the root's
// or writes again (isRootWorkspace, server/modules/ownPackages.ts).
//
// Two callers: `npm run packages -- --write-locks`, which writes every first-party module's again after the root's
// changed (writeModuleLocks), and the test that holds each to what the root's gives (shipped/modules/carries.test.ts).

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { npmCli, npmEnv } from "../../server/manager/packagesOf.ts";
import { firstPartyModules, MODULES_DIR } from "../../server/modules/installed.ts";
import { isRootWorkspace } from "../../server/modules/ownPackages.ts";
import { brought, LOCKFILE, ROOT_PLACE, type Locked } from "./lockfile.ts";

/** A package.json as written: any JSON object. */
export type PackageJson = Record<string, unknown>;

/** A lockfile could not be made as it must be: the message is the sentence that says why, and what to do. */
export class LockRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LockRefused";
  }
}

/** What ends a refusal, unless the caller says what comes after for it. */
const AGAIN = "then run this again";

/** A package.json as npm writes one: two spaces, and a closing newline. */
export const packageText = (json: unknown): string => `${JSON.stringify(json, null, 2)}\n`;

/** npm's lockfile as written: its places under `packages`, and its own keys. */
export interface LockFile {
  readonly name?: string;
  readonly version?: string;
  readonly lockfileVersion?: number;
  readonly packages: Record<string, Locked & Record<string, unknown>>;
  readonly [key: string]: unknown;
}

const LISTS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "peerDependenciesMeta"] as const;

/** A lockfile's own place for a package.json: its name, version, licence, workspaces and lists, as npm writes them. */
export function placeOfPackage(json: PackageJson, at: Locked & Record<string, unknown>): Locked & Record<string, unknown> {
  const own: Record<string, unknown> = { ...at };
  for (const key of ["name", "version", "license", "workspaces", ...LISTS]) {
    if (json[key] === undefined) delete own[key];
    else own[key] = json[key];
  }
  return own as Locked & Record<string, unknown>;
}

/** The last lines of what a process said, for a refusal. */
const tail = (text: string, lines = 12): string => text.trim().split("\n").slice(-lines).join(" / ");

/**
 * npm's `install --package-lock-only`, offline and with scripts off, in `folder`: its lockfile written anew from its
 * package.json and the lockfile there (if any), from this machine's cache alone. `legacyPeers` leaves peers out, as the
 * join installs a module's packages (they are the core's). Refuses (LockRefused), saying what npm said and ending with
 * `again`, when npm cannot do it offline.
 */
export function npmLockOnly(folder: string, what: string, { legacyPeers = false, again = AGAIN }: { legacyPeers?: boolean; again?: string } = {}): void {
  const args = ["install", "--package-lock-only", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", ...(legacyPeers ? ["--legacy-peer-deps"] : [])];
  const run = spawnSync(process.execPath, [npmCli(), ...args], { cwd: folder, encoding: "utf8", env: npmEnv(), timeout: 300_000 });
  if (run.status !== 0) {
    throw new LockRefused(`npm could not write ${what}'s lockfile offline (npm ${args.join(" ")}, in ${folder}, said: ${tail(`${run.stderr ?? ""}\n${run.error?.message ?? ""}`) || `exit ${run.status}`}): put what it needs in npm's cache from the development repository's own install, ${again}.`);
  }
}

/** Whether a package.json lists any package of its own. */
export const listsPackages = (json: PackageJson): boolean =>
  (["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const).some((key) => typeof json[key] === "object" && json[key] !== null && Object.keys(json[key] as object).length > 0);

/** A package's name from its place in a lockfile ("node_modules/a/node_modules/@b/c" is "@b/c"); null for a place that is no package. */
const nameOfPlace = (place: string): string | null => /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(place)?.[1] ?? null;

/**
 * The lockfile a module's tree starts from: its own place from its package.json `json`, and each place the root's
 * lockfile installs for `modules/<id>` (brought), moved to the module's own root (its own node_modules, and the root's,
 * become the tree's; a package of its own wins over the root's of the same name, as Node finds the nearer). npm then
 * keeps each version it can, so the module's lockfile starts from the root's choices rather than the newest in the cache.
 */
export function seedModuleLock(rootLockText: string, id: string, json: PackageJson): string {
  const lock = JSON.parse(rootLockText) as LockFile;
  const from = `modules/${id}`;
  const places = brought(lock.packages, [from]);
  const lifted: Record<string, unknown> = {};
  const own: Record<string, unknown> = {};
  for (const place of [...places].sort()) {
    const entry = lock.packages[place]!;
    if (entry.link) continue;
    if (place.startsWith(`${from}/`)) own[place.slice(from.length + 1)] = entry;
    else if (place.startsWith("node_modules/")) lifted[place] = entry;
  }
  const rootPlace = placeOfPackage(json, {});
  return packageText({ name: json.name, version: json.version, lockfileVersion: lock.lockfileVersion ?? 3, requires: true, packages: { [ROOT_PLACE]: rootPlace, ...lifted, ...own } });
}

/**
 * What in the module's lockfile (`moduleLockText`) is at another version than the root's lockfile has for it, each in
 * words: a package's versions in the root's are those it installs for `modules/<id>`, or, for one it installs there for
 * no one, every version it holds; a package the root's lockfile does not hold at all is said too.
 */
export function heldToRoot(moduleLockText: string, rootLockText: string, id: string): string[] {
  const root = (JSON.parse(rootLockText) as LockFile).packages;
  const forModule = brought(root, [`modules/${id}`]);
  const versions = (places: Iterable<string>, name: string) => new Set([...places].filter((place) => nameOfPlace(place) === name && !root[place]!.link).map((place) => (root[place] as { version?: string }).version ?? "?"));
  const problems: string[] = [];
  for (const [place, entry] of Object.entries((JSON.parse(moduleLockText) as LockFile).packages)) {
    const name = nameOfPlace(place);
    if (name === null || entry.link) continue;
    const version = (entry as { version?: string }).version ?? "?";
    let allowed = versions(forModule, name);
    if (allowed.size === 0) allowed = versions(Object.keys(root), name);
    if (allowed.size === 0) problems.push(`${name} ${version}, which the root's lockfile does not hold`);
    else if (!allowed.has(version)) problems.push(`${name} at ${version}, where the root's lockfile has ${[...allowed].sort().join(" and ")}`);
  }
  return problems;
}

/**
 * Writes module `id`'s own lockfile into `folder` (which holds its package.json), when that lists packages: seeded
 * from the root's lockfile, normalised by npm offline with peers left to the core, and held to the root's versions.
 * Answers whether it wrote one. Refuses (LockRefused), naming each package and both versions and ending with `again`,
 * when one is not the root's.
 */
export function writeModuleLock(folder: string, id: string, rootLockText: string, again = AGAIN): boolean {
  const json = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as PackageJson;
  if (!listsPackages(json)) return false;
  writeFileSync(join(folder, LOCKFILE), seedModuleLock(rootLockText, id, json));
  npmLockOnly(folder, `the ${id} module`, { legacyPeers: true, again });
  const problems = heldToRoot(readFileSync(join(folder, LOCKFILE), "utf8"), rootLockText, id);
  if (problems.length > 0) {
    throw new LockRefused(`The ${id} module's own lockfile would install ${problems.join("; ")}: it must install what the development repository's lockfile does, so bring the two to one version there (npm install in the development repository, and commit), ${again}.`);
  }
  return true;
}

/** The command that writes every first-party module's own lockfile again from the root's, from the checkout's root. */
export const WRITE_LOCKS = "npm run packages -- --write-locks";

/**
 * The text of module `id`'s own lockfile as the root's lockfile gives it for its package.json (`packageJson`, as
 * written): made in a temporary folder that holds that package.json alone (writeModuleLock), which is removed. Null
 * for one that lists no package: it has no lockfile. Refuses (LockRefused) as writeModuleLock does.
 */
export function moduleLockText(id: string, packageJson: string, rootLockText: string, again = AGAIN): string | null {
  const folder = mkdtempSync(join(tmpdir(), `life-archive-lock-${id}-`));
  try {
    writeFileSync(join(folder, "package.json"), packageJson);
    return writeModuleLock(folder, id, rootLockText, again) ? readFileSync(join(folder, LOCKFILE), "utf8") : null;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Whether the own lockfile of module `id`, whose package.json is `packageJson` (as written), is held to the root's
 * lockfile in the checkout at `root`: one that lists no package is (it has none, and is held to having none), and of
 * those that list some, each that is one of the root's workspaces. One that lists packages and is no workspace keeps
 * its own (see the top).
 */
export const lockHeldToRoot = (id: string, packageJson: string, root = REPO): boolean => !listsPackages(JSON.parse(packageJson) as PackageJson) || isRootWorkspace(id, root);

/**
 * Writes the own lockfile of each first-party module in the checkout at `root` from the root's (moduleLockText), and
 * takes away that of one that lists no package any more: the ids whose lockfile changed, those left as they were, and
 * those passed over as they keep their own (`own`: each that lists packages and is no workspace of the root,
 * lockHeldToRoot).
 * Refuses (LockRefused) the first whose lockfile cannot be made.
 */
export function writeModuleLocks(root = REPO): { readonly wrote: readonly string[]; readonly same: readonly string[]; readonly own: readonly string[] } {
  const rootLock = readFileSync(join(root, LOCKFILE), "utf8");
  const [wrote, same, own]: string[][] = [[], [], []];
  for (const id of firstPartyModules(root)) {
    const folder = join(root, MODULES_DIR, id);
    if (!existsSync(join(folder, "package.json"))) continue;
    const packageJson = readFileSync(join(folder, "package.json"), "utf8");
    if (!lockHeldToRoot(id, packageJson, root)) {
      own!.push(id);
      continue;
    }
    const file = join(folder, LOCKFILE);
    const now = existsSync(file) ? readFileSync(file, "utf8") : null;
    const text = moduleLockText(id, packageJson, rootLock);
    if (text === now) same!.push(id);
    else {
      if (text === null) rmSync(file);
      else writeFileSync(file, text);
      wrote!.push(id);
    }
  }
  return { wrote: wrote!, same: same!, own: own! };
}
