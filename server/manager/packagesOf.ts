// A module folder's own packages (tools/module/link.ts, tools/installPackages.ts), installed with every script off,
// and judged: how many, what they weigh, which have install scripts, and what the packages check says of them.
//
// A package's install script is code that runs during an install, and npm 11 runs them unless told not to: a
// dependency's `preinstall`, `install` and `postinstall` (with only a warning), a native package's build of its
// binding.gyp, and the module's own `postinstall` and `prepare` (with none). So npm is run with --ignore-scripts and
// with npm_config_ignore_scripts=true in its environment (which the npm that prepares a git dependency inherits); none of
// those scripts runs, and each one npm would have run is listed instead. Settings cannot turn them back on: the flag
// wins over every npmrc, allow-scripts and dangerously-allow-all-scripts among them. What the flag does not stop is a
// setting that names a program npm runs for itself (git= runs it for a git dependency), so a module that brings its own
// .npmrc, which npm would read as the install's settings, is refused before anything is installed.
//
// npm is the one that came with this Node, run by this Node (npmCli): the same whether the command was started by
// `npm run`, from a shell or by a test with an empty PATH, and the npm of the version .node-version pins. It runs with
// this process's environment less every npm_ variable, which an `npm run` above passes down about itself (its log level,
// silent under `npm run -s`, would hide npm's own words on a failure). A module that brings its lockfile is installed
// by `npm ci`, which installs exactly what it locked and never rewrites the file (`npm install` rewrites even one in step
// with its package.json, and what is installed would then no longer be what its repository holds); one without is installed by
// `npm install`, which writes one. Either way npm treats the folder as its own project: the checkout's package.json,
// package-lock.json and node_modules are never written, and this says so loudly if they were.
//
// The judging is the repository's own packages check (tools/checks/packages.ts --folder), the checkout's own file, run by
// this Node as a process, so the server's code does not import the tools'. A package the module lists that the root
// lists too is found before anything is installed: the check is run on the folder as it is, and says it in its own
// sentence.
//
// A module's packages may themselves ask for one of the core's (a package of types asks for @types/node, say), and
// installed in the module's own folder npm gives them a copy of it there, which the check refuses: a second copy of one
// of the core's is one that does not know the first. In the development repository npm's workspaces lift such a copy to
// the root and nobody sees it; a module installed by itself would be refused for it. So after the install, a copy there of
// a package the core provides is taken away when the core's own version (the one installed at the checkout's root) is
// inside every range the module's packages ask for it by, as the module's own lockfile says them (src/versionRange.ts
// judges a range; one it cannot read is not inside): its packages then find the core's copy, as they would in a
// workspace. When the core's version is outside a range asked, the copy stays and the check refuses it as before, the
// problems saying who asks for what. Plain synchronous code: it runs once, in a command, and waits for each process it
// starts.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { inRange, parseRange, parseVersion } from "../../src/versionRange.ts";
import { corePackages, listedIn, type Listing } from "../corePackages.ts";
import { REPO } from "../dataHome.ts";

/** Who asks for a package, in a module's lockfile, and by what range: a package's name, or the module itself. */
export interface Asked {
  readonly by: string;
  readonly range: string;
}

/** A copy of one of the core's packages a module's install brought into its own folder: its version there, the core's, and who asks for it. */
export interface CoreCopy {
  readonly name: string;
  /** Each copy's version, where it was installed (from the module's folder), in order. */
  readonly copies: ReadonlyArray<{ readonly path: string; readonly version: string }>;
  /** The version installed at the checkout's root, the one the core loads; null when none is installed there. */
  readonly core: string | null;
  /** Who asks for it in the module's lockfile, and by what range, sorted by who. */
  readonly asked: readonly Asked[];
}

export interface PackagesReport {
  /** What its package.json lists, of every sort, sorted. */
  readonly listed: readonly string[];
  /** Whether an install ran: it lists some, and nothing was found that refuses it first. */
  readonly installed: boolean;
  /** Whether it was installed from npm's cache alone (--offline), never asking the registry. */
  readonly offline: boolean;
  /** The copies of the core's packages the install brought that were taken away, as the core's version is inside every range asked: the module's packages find the core's. */
  readonly takenAway: readonly CoreCopy[];
  /** The paths from its folder the install wrote that were not there before (node_modules; package-lock.json when it brought none), sorted. */
  readonly wrote: readonly string[];
  /** How many packages are under its node_modules, at any depth. */
  readonly packages: number;
  /** What its node_modules takes on disk, as du counts it. */
  readonly bytes: number;
  /** Each installed package npm would have run an install script of, none run: its name, and which (`preinstall`, `install`, `postinstall`, or `node-gyp rebuild` for a binding.gyp npm would build). */
  readonly withScripts: ReadonlyArray<{ readonly name: string; readonly scripts: readonly string[] }>;
  /** The module's own package.json scripts, as written, none run. */
  readonly own: Readonly<Record<string, string>>;
  /** What is wrong, one a line: the packages check's lines for it, and a refusal found before installing. */
  readonly problems: readonly string[];
}

/** How long an install may take: a module's packages come from the registry, a large one in a minute or two. */
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;

/** How long the packages check may take: it reads the module's code and its node_modules. */
const CHECK_TIMEOUT_MS = 2 * 60 * 1000;

/** What npm or the check may print at most. */
const MAX_OUTPUT = 64 * 1024 * 1024;

/** The scripts npm runs as it installs a package, in its order. */
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"] as const;

/** The install script npm makes for a package with a binding.gyp and neither an install nor a preinstall script (@npmcli/run-script's). */
const GYP_BUILD = "node-gyp rebuild";

/** The lockfiles npm reads in a project's folder; one the module brings is installed by `npm ci`. */
const LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json"] as const;

const NODE_MODULES = "node_modules";

/**
 * npm's own command-line script, the one that came with the Node at `execPath`: `<prefix>/lib/node_modules/npm/` beside
 * `<prefix>/bin/node`. It is what `npm run` itself runs (`npm_execpath`). Throws a plain Error naming where it looked when this Node has none.
 */
export function npmCli(execPath = process.execPath): string {
  const found = join(dirname(execPath), "..", "lib", NODE_MODULES, "npm", "bin", "npm-cli.js");
  if (!existsSync(found)) {
    throw new Error(`This Node (${execPath}) has no npm beside it (looked for ${resolve(found)}): install the Node .node-version names with its npm, then try again.`);
  }
  return resolve(found);
}

/** The environment npm runs in: `env` less every npm_ variable (an `npm run` above passes down its own settings), with every script off. */
export function npmEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(Object.entries(env).filter(([key]) => !/^npm_/i.test(key))), npm_config_ignore_scripts: "true", npm_config_update_notifier: "false" };
}

/** The arguments npm is run with in a module's folder: `ci` when it brought a lockfile, else `install`; every script off. */
export function npmArguments(brought: boolean, offline: boolean): string[] {
  return [brought ? "ci" : "install", "--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund", ...(offline ? ["--offline"] : [])];
}

/** One package installed under a node_modules: its name, and its folder there (a folder, or npm's link to one). */
interface Installed {
  readonly name: string;
  readonly dir: string;
}

const isRealFolder = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Every package installed under the node_modules `folder`, at any depth: scoped ones by their scope, a link counted without following it, hidden entries (.bin, .package-lock.json) none. */
function installedUnder(folder: string): Installed[] {
  if (!isRealFolder(folder)) return [];
  return readdirSync(folder)
    .filter((entry) => !entry.startsWith("."))
    .sort()
    .flatMap((entry) => (entry.startsWith("@") ? (isRealFolder(join(folder, entry)) ? readdirSync(join(folder, entry)).filter((name) => !name.startsWith(".")).sort().map((name) => `${entry}/${name}`) : []) : [entry]))
    .flatMap((name) => {
      const dir = join(folder, name);
      return [{ name, dir }, ...(isRealFolder(dir) ? installedUnder(join(dir, NODE_MODULES)) : [])];
    });
}

/** What a folder and everything in it take on disk, as du counts them (the blocks each holds), links not followed. */
function bytesOf(path: string): number {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return 0;
  return info.blocks * 512 + (info.isDirectory() ? readdirSync(path).reduce((sum, entry) => sum + bytesOf(join(path, entry)), 0) : 0);
}

/** A version in words for the problems: the version, or that none is installed. */
const coreWords = (core: string | null): string => (core === null ? "none (it is not installed at the checkout's root)" : core);

/** Who asks for a package, in words: "@types/ws asks *", "a asks ^1.0.0 and b asks ^2.0.0". */
export const askedWords = (asked: readonly Asked[]): string => (asked.length === 0 ? "no package of its lockfile asks for it" : asked.map(({ by, range }) => `${by} asks ${range}`).join(" and "));

/** Whether `version` (the core's) is inside every range of `asked` (none asked: no saying, so not inside); a range or a version that cannot be read is not. */
export function insideEvery(version: string | null, asked: readonly Asked[]): boolean {
  if (version === null || parseVersion(version) === null || asked.length === 0) return false;
  return asked.every(({ range }) => {
    const read = parseRange(range);
    return read !== null && inRange(version, read);
  });
}

/** A package's name from its place in a lockfile ("node_modules/a/node_modules/@b/c" is "@b/c"); null for one that is no package's (the module's own, ""). */
const nameOfPlace = (place: string): string | null => /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(place)?.[1] ?? null;

/** Who asks for `name` in the lockfile in `folder` (its packages' places), by what range, sorted by who; none when there is no lockfile to read. The shrinkwrap is the lockfile when there is one, as npm takes it over package-lock.json. */
function askedIn(folder: string, name: string): Asked[] {
  let places: Record<string, Record<string, unknown>>;
  try {
    const lockfile = existsSync(join(folder, LOCKFILES[1])) ? LOCKFILES[1] : LOCKFILES[0];
    places = (JSON.parse(readFileSync(join(folder, lockfile), "utf8")) as { packages?: Record<string, Record<string, unknown>> }).packages ?? {};
  } catch {
    return [];
  }
  const asked: Asked[] = [];
  for (const [place, entry] of Object.entries(places)) {
    for (const list of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      const range = (entry[list] as Record<string, unknown> | undefined)?.[name];
      if (typeof range === "string") asked.push({ by: place === "" ? basename(folder) : (nameOfPlace(place) ?? place), range });
    }
  }
  return asked.sort((a, b) => a.by.localeCompare(b.by) || a.range.localeCompare(b.range));
}

/** The version a package.json in `dir` states, or "no version". */
function versionIn(dir: string): string {
  try {
    const version = (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version?: unknown }).version;
    return typeof version === "string" ? version : "no version";
  } catch {
    return "no version";
  }
}

/**
 * Each of the core's packages (`core`) the install brought a copy of into the module's folder `at` (under its
 * node_modules, at any depth; a link is none), with the core's own version at `root` and who asks for it, by name.
 * The tests' settings of a module kept in a folder of its own ask it too, before a test runs (server/fixtures/testConfig.ts).
 */
export function coreCopiesIn(at: string, root: string, core: ReadonlySet<string>): CoreCopy[] {
  const found = new Map<string, Array<{ path: string; version: string }>>();
  for (const { name, dir } of installedUnder(join(at, NODE_MODULES))) {
    if (!core.has(name) || !isRealFolder(dir)) continue;
    found.set(name, [...(found.get(name) ?? []), { path: relative(at, dir).split(sep).join("/"), version: versionIn(dir) }]);
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([name, copies]) => {
    const coreDir = join(root, NODE_MODULES, name);
    return { name, copies, core: existsSync(join(coreDir, "package.json")) ? versionIn(coreDir) : null, asked: askedIn(at, name) };
  });
}

/** Takes away each copy of `copy` from the module's folder `at`, and every link left leading nowhere in a .bin beside one. */
function takeAway(at: string, copy: CoreCopy): void {
  for (const { path } of copy.copies) {
    const dir = join(at, path);
    rmSync(dir, { recursive: true, force: true });
    // The node_modules it was in (the scope's parent for a scoped one): a command it gave is a link in its .bin.
    const bin = join(copy.name.startsWith("@") ? dirname(dirname(dir)) : dirname(dir), ".bin");
    if (!isRealFolder(bin)) continue;
    for (const entry of readdirSync(bin)) if (!existsSync(join(bin, entry))) rmSync(join(bin, entry), { force: true });
  }
}

/** The problem of a copy that stays: who asks for what, and that the core's version is outside it. */
const keptProblem = (copy: CoreCopy): string =>
  `${copy.name} is one of the core's packages, and its packages ask for it by a range the core's (${coreWords(copy.core)}) is not inside (${askedWords(copy.asked)}), so the copy they brought (${copy.copies.map(({ path, version }) => `${path}, ${version}`).join("; ")}) stays: the module cannot be added until its packages take the core's version of it.`;

/** A package.json's fields this reads, each as it may be written. */
interface Manifest extends Listing {
  readonly scripts?: unknown;
  readonly gypfile?: unknown;
}

const scriptsOf = (manifest: Manifest): Record<string, string> =>
  manifest.scripts !== null && typeof manifest.scripts === "object" ? Object.fromEntries(Object.entries(manifest.scripts).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : {};

/** The install scripts npm would run of the package in `dir`, by its own rules: those its package.json names, else a build of its binding.gyp. */
function installScripts(dir: string): string[] {
  let manifest: Manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
  } catch {
    return [];
  }
  const scripts = scriptsOf(manifest);
  const named = INSTALL_SCRIPTS.filter((event) => scripts[event] !== undefined);
  const builds = scripts.install === undefined && scripts.preinstall === undefined && manifest.gypfile !== false && lstatSync(join(dir, "binding.gyp"), { throwIfNoEntry: false })?.isFile() === true;
  return builds ? [...named, GYP_BUILD] : named;
}

/** What the files of the checkout's own packages are, to tell afterwards that nothing changed them: its package.json and package-lock.json by their bytes, its node_modules by what is at its top. */
function rootPrint(root: string): string {
  const hash = createHash("sha256");
  for (const file of ["package.json", "package-lock.json"]) hash.update(`${file}\0${existsSync(join(root, file)) ? createHash("sha256").update(readFileSync(join(root, file))).digest("hex") : "none"}\0`);
  const modules = join(root, NODE_MODULES);
  const info = lstatSync(modules, { throwIfNoEntry: false });
  hash.update(info ? `${info.mtimeMs}\0${readdirSync(modules).sort().join("\0")}` : "none");
  return hash.digest("hex");
}

/** Runs the checkout's own packages check on `folder`; its problems, one a line. Throws a plain Error when it could not judge at all. */
function checkedProblems(root: string, folder: string, beforeInstall: boolean): string[] {
  const check = join(root, "tools", "checks", "packages.ts");
  if (!existsSync(check)) throw new Error(`${root} has no packages check (${check}) to judge ${folder} by.`);
  const run = spawnSync(process.execPath, ["--no-warnings", check, "--folder", folder, ...(beforeInstall ? ["--before-install"] : [])], { cwd: root, encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout: CHECK_TIMEOUT_MS });
  if (run.error) throw new Error(`The packages check could not be run on ${folder}: ${run.error.message}`);
  if (run.status === 0) return [];
  const lines = run.stderr.split("\n").filter((line) => line.trim() !== "");
  if (run.status !== 1 || lines.length === 0) {
    const how = run.status === null ? `was stopped by ${run.signal}` : `exited ${run.status}`;
    throw new Error(`The packages check ${how} on ${folder} without saying what is wrong${run.stderr.trim() || run.stdout.trim() ? `:\n${[run.stdout, run.stderr].map((text) => text.trim()).filter(Boolean).join("\n")}` : ""}`);
  }
  return lines;
}

/** Runs npm with `args` in `folder`; throws a plain Error with what it said when it fails, or when it does not finish in time. */
function runNpm(folder: string, args: readonly string[], node: string): void {
  const run = spawnSync(node, [npmCli(node), ...args], { cwd: folder, env: npmEnv(), encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout: INSTALL_TIMEOUT_MS });
  const said = [run.stdout, run.stderr].map((text) => (text ?? "").trim()).filter(Boolean).join("\n");
  if (run.error) {
    const why = (run.error as NodeJS.ErrnoException).code === "ETIMEDOUT" ? `did not finish within ${INSTALL_TIMEOUT_MS / 60_000} minutes` : `could not be run (${run.error.message})`;
    throw new Error(`npm ${args[0]} in ${folder} ${why}${said ? `:\n${said}` : ""}`);
  }
  if (run.status !== 0) throw new Error(`npm ${args[0]} in ${folder} failed (${run.status === null ? `stopped by ${run.signal}` : `exit ${run.status}`})${said ? `:\n${said}` : ", saying nothing"}`);
}

/**
 * Installs the packages of the module in `folder` (absolute, or from the checkout at `root`) with every install script
 * off, and judges them. With `judge` false the packages check is left to the caller, who runs it once the folder is
 * joined to the core (a folder outside the checkout: tools/module/link.ts makes its links after the install, which
 * would take them away). `node` is the Node whose npm runs: the running one unless an install of a core under another Node says its own.
 * Throws a plain Error when npm fails, with what it said.
 */
export function installPackages(folder: string, { root = REPO, offline = false, judge = true, node = process.execPath }: { root?: string; offline?: boolean; judge?: boolean; node?: string } = {}): PackagesReport {
  const at = resolve(root, folder);
  const manifestFile = join(at, "package.json");
  let manifest: Manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Manifest;
  } catch (error) {
    throw new Error(`${manifestFile} cannot be read as JSON (${(error as Error).message}), so its packages cannot be installed.`);
  }
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error(`${manifestFile} is not a JSON object, so its packages cannot be installed.`);
  const listed = listedIn(manifest);
  const own = scriptsOf(manifest);
  const core = new Set(corePackages(root));

  const refusals = listed.length > 0 && existsSync(join(at, ".npmrc"))
    ? [`${basename(at)} brings its own .npmrc, which npm would read as the settings for installing its packages, and a setting there can name a program npm runs (git=), with install scripts off or not: a module's packages are installed with this machine's npm settings alone. Take the .npmrc out of the module.`]
    : [];
  const install = listed.length > 0 && refusals.length === 0 && !listed.some((name) => core.has(name));

  const before = new Set(readdirSync(at));
  const takenAway: CoreCopy[] = [];
  const kept: string[] = [];
  if (install) {
    const print = rootPrint(root);
    runNpm(at, npmArguments(LOCKFILES.some((file) => before.has(file)), offline), node);
    if (rootPrint(root) !== print) {
      throw new Error(`Installing the packages of ${at} changed the checkout's own package.json, package-lock.json or node_modules in ${root}, which npm in a module's folder never should: look there (git status, npm ls) before anything else.`);
    }
    for (const copy of coreCopiesIn(at, root, core)) {
      if (insideEvery(copy.core, copy.asked)) {
        takeAway(at, copy);
        takenAway.push(copy);
      } else kept.push(keptProblem(copy));
    }
  }
  const wrote = readdirSync(at).filter((entry) => !before.has(entry)).sort();
  const packages = installedUnder(join(at, NODE_MODULES));
  return {
    listed,
    installed: install,
    offline,
    takenAway,
    wrote,
    packages: packages.length,
    bytes: bytesOf(join(at, NODE_MODULES)),
    withScripts: packages.flatMap(({ name, dir }) => {
      const scripts = installScripts(dir);
      return scripts.length > 0 ? [{ name, scripts }] : [];
    }),
    own,
    // One whose packages were not installed, as it was refused, is judged by what it lists and imports alone.
    problems: [...refusals, ...kept, ...(judge ? checkedProblems(root, at, listed.length > 0 && !install) : [])],
  };
}
