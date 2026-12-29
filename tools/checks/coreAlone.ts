// Whether the core stands alone: its tests pass with no module installed (docs/modules.md's "Tests, fixtures and
// documents"). It copies the checkout's core (every file git tracks or would, its uncommitted changes included, and
// nothing under modules/ or shipped/, the tests of the shipped modules together) into a temporary folder, makes that a
// git repository of its own, lends it the packages the core's own list brings (the root's package.json, by npm's
// lockfile: none that only a module's list brings, and not Vite's cache), and runs the tests there, so a core test
// that leans on a real module, or on a package only a module brings, fails here though it passes beside them. The
// checkout itself is never touched. Arguments go to vitest (a file, -t, --reporter). The copy can hold modules
// beside the core (copyCore's `beside`), each with the packages its own list brings, a module git does not track taken
// from its folder, or from a folder of its own anywhere (copyCore's `kept`): moduleAlone.ts runs one module's tests so,
// with no other installed, and tools/demo/privateModule.ts builds a private module's demo so, and that of a module
// kept in a folder of its own.
// It is not part of npm test, which it would run again inside itself; the nightly review runs it.
//   npm run core-alone [-- <vitest arguments>]

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { SDK_NAME } from "../../src/sdkVersion.ts";
import { REPO } from "../../server/dataHome.ts";
import { FIRST_PARTY_FILE, firstPartyModules, firstPartyText, isModuleId, moduleAt, MODULES_BESIDE_ENV, MODULES_DIR, MODULES_FOLDER_ENV } from "../../server/modules/installed.ts";
import { gitEnvironment, withoutGitVariables } from "../gitEnvironment.ts";
import { brought, liftedNames, readLock, ROOT_PLACE } from "./lockfile.ts";

/** The folder of the tests of the modules this repository ships, taken together (shipped/README.md): no part of the core, as no module is. */
export const SHIPPED_DIR = "shipped";

/** Whether a path from the repository's root is the core's: everything but the modules, the tests of them together (and node_modules, lent, not copied). */
export const isCorePath = (path: string): boolean => !path.startsWith(`${MODULES_DIR}/`) && !path.startsWith(`${SHIPPED_DIR}/`) && !path.startsWith("node_modules/");

/**
 * Each file git tracks, or would (new files it does not ignore), in the checkout at `root`, that is still there. A
 * repository nested in it that git does not ignore is listed as its folder, with a closing slash: none of it is taken,
 * as it is no file of this checkout's git.
 */
function listedFiles(root: string): string[] {
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, env: withoutGitVariables(), encoding: "utf8" });
  return [...new Set(listed.split("\0").filter((path) => path !== "" && !path.endsWith("/")))].filter((path) => lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined).sort();
}

/** The core's files in the checkout at `root`: each git tracks, or would (new files it does not ignore), that is still there. */
export function coreFiles(root = REPO): string[] {
  return listedFiles(root).filter(isCorePath);
}

/** Module `id`'s files in the checkout at `root`, as the core's are listed: each git tracks, or would. */
export function moduleFiles(id: string, root = REPO): string[] {
  return listedFiles(root).filter((path) => path.startsWith(`${MODULES_DIR}/${id}/`));
}

/**
 * Every module installed in the checkout at `root`, git tracking it or not: each folder under its modules/ whose name
 * is an id and whose package.json makes it a module, or cannot be read (a broken module is still one), as the loader
 * finds them (installed.ts's moduleAt), always in the checkout's own modules/.
 */
export function installedIds(root = REPO): string[] {
  const dir = join(root, MODULES_DIR);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isModuleId(entry.name) && moduleAt(dir, entry.name) !== null)
    .map((entry) => entry.name)
    .sort();
}

/**
 * Names never copied out of a private module's folder, whatever its own .gitignore says: an env file (but the example
 * one, which is there to be read), and a SQLite database with the files it keeps beside it.
 */
const NEVER_COPIED = (name: string): boolean => (/^\.env(?:\..+)?$/.test(name) && name !== ".env.example") || /\.(?:sqlite3?|db)(?:-wal|-shm|-journal)?$/.test(name);

/**
 * The files of a module kept in `folder`, by their paths from it, whatever a git around it says: as git would list
 * them were the folder a repository of its own. So what its own .gitignore files leave out is left out (what an
 * install leaves there, its data, its logs), and so are a .git, a repository nested in it and its node_modules (lent,
 * not copied); the machine's own ignore list is not read, so the list is the same on every machine. Links are listed,
 * as files. Whatever its .gitignore says, a file that by its name holds secrets or data (NEVER_COPIED: an env file, a
 * database) is left out too: a copy may become a build someone publishes (tools/demo/privateModule.ts), and a private
 * module's folder is where such a file would be forgotten. None for a folder that is not there.
 */
export function filesOfFolder(folder: string): string[] {
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return [];
  // An empty repository of git's, only to ask it which files the folder holds: never the checkout's, nor one in the folder.
  const asking = mkdtempSync(join(tmpdir(), "life-archive-module-files-"));
  try {
    execFileSync("git", ["init", "-q", "--bare", asking], { env: gitEnvironment(), stdio: "ignore" });
    const listed = execFileSync("git", ["-c", "core.excludesFile=/dev/null", `--git-dir=${asking}`, `--work-tree=${folder}`, "ls-files", "-z", "--others", "--exclude-standard"], { cwd: folder, env: gitEnvironment(), encoding: "utf8" });
    // A nested repository is listed as its folder, with a closing slash: none of it is taken.
    return listed
      .split("\0")
      .filter((path) => path !== "" && !path.endsWith("/") && !path.split("/").includes("node_modules") && !NEVER_COPIED(path.split("/").at(-1)!))
      .sort();
  } finally {
    rmSync(asking, { recursive: true, force: true });
  }
}

/**
 * Module `id`'s files in the checkout at `root` by its folder (filesOfFolder), each by its path from the checkout's
 * root: for a module git does not track (a private one, which .gitignore's /modules/* leaves out whole).
 */
export function folderFiles(id: string, root = REPO): string[] {
  return filesOfFolder(join(root, MODULES_DIR, id)).map((path) => `${MODULES_DIR}/${id}/${path}`);
}

/**
 * Each file the repository's checks read in the checkout at `root` (file size, the tokens, the seam, the rewards, the
 * made-up names): each git tracks, or would, that is still there. So a private module, which git
 * ignores, is never read.
 */
export function checkedFiles(root = REPO): string[] {
  return listedFiles(root);
}

/** Some of a checkout's files with one owner, whose own lists judge them: the core, or one first-party module. */
export interface Owned {
  /** The module's id; null for the core. */
  readonly id: string | null;
  /** The owner's root from the checkout's, as the start of a path: "" the core's, "modules/<id>/" a module's. Its lists are there. */
  readonly at: string;
  /** Its files, each by its path from its own root. */
  readonly paths: readonly string[];
}

/**
 * `paths` (from the root of the checkout at `root`) parted by whose they are, for the checks whose lists each owner
 * keeps for itself (file size's and the tokens' ratchets): the core first, with every path that is no first-party
 * module's (the template's and shipped/'s among them), then each first-party module (installed.ts's
 * firstPartyModules) with a file among them, in the list's order, its paths from its own folder. So a module's files
 * are judged by the list in its own folder, and a first-party module that is
 * not here has no part: nothing of it is judged, and no list of the core's names it.
 */
export function byOwner(paths: readonly string[], root = REPO): Owned[] {
  const modules = firstPartyModules(root).map((id) => ({ id, at: `${MODULES_DIR}/${id}/` }));
  const ownerOf = (path: string) => modules.find(({ at }) => path.startsWith(at));
  const core: Owned = { id: null, at: "", paths: paths.filter((path) => ownerOf(path) === undefined) };
  return [core, ...modules.map(({ id, at }) => ({ id, at, paths: paths.filter((path) => path.startsWith(at)).map((path) => path.slice(at.length)) })).filter((owned) => owned.paths.length > 0)];
}

/**
 * A copy of the core of the checkout at `root` in a new temporary folder, with a modules/ holding the modules `beside`
 * alone (none, unless named: each with its own files as git lists them, or, for one git does not track, as its folder
 * holds them: folderFiles), the packages lent (lendPackages) that the core's list and theirs bring by the checkout's
 * lockfile, and no other module's, with whatever each of them has installed in its own folder, and every file
 * committed in a git repository of its own (the tests that ask git which files the repository holds ask it; a module
 * git does not track in the checkout is tracked in the copy). Each module it holds is first-party there: one the
 * checkout's list of first-party modules does not name (a private one) is added to the copy's, so a build of the
 * copy's own modules alone holds it. Links are copied as links. The caller removes it.
 *
 * `kept` are modules kept in folders of their own, wherever those are, each by the id it is to have in the copy: its
 * files are taken from its folder (filesOfFolder) into the copy's modules/<id>/, in place of the checkout's own module
 * of that id where `beside` names one, and what it has installed in its own folder is lent (the links a join made
 * there among it, but the one to the life archive, which in the copy is the copy).
 */
export function copyCore(root = REPO, beside: readonly string[] = [], kept: Readonly<Record<string, string>> = {}): string {
  const own = beside.filter((id) => !(id in kept));
  const listed = new Map(own.map((id) => [id, moduleFiles(id, root)]));
  const untracked = own.filter((id) => listed.get(id)!.length === 0);
  for (const id of untracked) listed.set(id, folderFiles(id, root));
  const copy = mkdtempSync(join(tmpdir(), "life-archive-core-alone-"));
  const copied = (from: string, to: string): void => {
    mkdirSync(dirname(to), { recursive: true });
    if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), to);
    else copyFileSync(from, to);
  };
  for (const path of [...coreFiles(root), ...[...listed.values()].flat()]) copied(join(root, path), join(copy, path));
  const outside = Object.entries(kept).map(([id, folder]) => ({ id, folder, files: filesOfFolder(folder) }));
  for (const { id, folder, files } of outside) for (const path of files) copied(join(folder, path), join(copy, MODULES_DIR, id, path));
  mkdirSync(join(copy, MODULES_DIR), { recursive: true });
  // The copy's list of first-party modules: the checkout's, and each module copied in that it does not name.
  const named = firstPartyModules(root);
  const taken = [...own.filter((id) => listed.get(id)!.length > 0), ...outside.filter(({ files }) => files.length > 0).map(({ id }) => id)].filter((id) => !named.includes(id));
  if (taken.length > 0) appendFileSync(join(copy, FIRST_PARTY_FILE), firstPartyText(taken));
  const git = (...args: string[]) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=core-alone", "-c", "user.email=core-alone@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: copy, env: gitEnvironment(), stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  // The copy's .gitignore leaves out every module it does not name, as the checkout's does: a module git does not
  // track there, or one from a folder of its own, is added all the same, all of it, as only its own files were copied.
  const added = [...untracked.filter((id) => listed.get(id)!.length > 0), ...outside.filter(({ files }) => files.length > 0).map(({ id }) => id)];
  if (added.length > 0) git("add", "-f", "--", ...added.map((id) => `${MODULES_DIR}/${id}`));
  const held = [...own, ...outside.map(({ id }) => id)];
  git("commit", "-q", "-m", held.length > 0 ? `the core and ${held.join(", ")} alone` : "the core alone");
  // Lent after the commit, and kept out of the copy's git.
  const theirs = liftedNames(brought(readLock(root), [ROOT_PLACE, ...own.map((id) => `${MODULES_DIR}/${id}`)]));
  lendPackages(join(root, "node_modules"), join(copy, "node_modules"), theirs);
  // The copy's own link to itself, as npm makes it from the root's package.json (`"life-archive": "file:."`), by which
  // a module finds the SDK by name (src/sdkVersion.ts's SDK_NAME): made here, never lent, since the checkout's leads
  // to the checkout's SDK (lendPackages passes it over, as it does npm's links to the workspaces).
  mkdirSync(join(copy, "node_modules"), { recursive: true });
  symlinkSync("..", join(copy, "node_modules", SDK_NAME));
  appendFileSync(join(copy, ".git", "info", "exclude"), "/node_modules\n");
  for (const { id, from } of [...own.map((id) => ({ id, from: join(root, MODULES_DIR, id) })), ...outside.map(({ id, folder }) => ({ id, from: folder }))]) {
    if (lstatSync(join(copy, MODULES_DIR, id), { throwIfNoEntry: false }) !== undefined) lendPackages(join(from, "node_modules"), join(copy, MODULES_DIR, id, "node_modules"));
  }
  return copy;
}

/**
 * What Vite keeps beside the packages, each one checkout's own: the dependencies it has made ready for its servers
 * (.vite), which another's would write over, and the folder it writes a config file into as it loads it (.vite-temp).
 */
const VITE_OWN = [".vite", ".vite-temp"];

/** Whether `path` is npm's link to a workspace (a link that leads out of every node_modules, to a module's own folder), or a link to a folder no longer there. */
function linksToWorkspace(path: string): boolean {
  if (!lstatSync(path).isSymbolicLink()) return false;
  const real = (() => {
    try {
      return realpathSync(path);
    } catch {
      return null;
    }
  })();
  return real === null || !real.split(sep).includes("node_modules");
}

/**
 * Lends the installed packages in `from` (a node_modules folder; nothing where there is none) to a copy, as `to`: a
 * folder of the copy's own holding a link to each package, or to each of `only` when given, by name (a scope's one by
 * one, since its others may be another's), and none to what Vite keeps there (VITE_OWN). A link to the whole folder would
 * share its cache, and a server a test starts in the copy, whose folder is another, would make it anew under a server
 * running in the checkout, whose pages then fail to load their packages; and a Vite started in the copy would write its
 * temporary config file into the checkout. npm's link to a module that is one of the
 * root's workspaces is no package, and lending it would put the checkout's module back beside the core alone.
 */
function lendPackages(from: string, to: string, only?: ReadonlySet<string>): void {
  if (lstatSync(from, { throwIfNoEntry: false }) === undefined) return;
  mkdirSync(to, { recursive: true });
  const lend = (name: string) => symlinkSync(join(from, name), join(to, name));
  for (const name of readdirSync(from)) {
    if (VITE_OWN.includes(name) || linksToWorkspace(join(from, name))) continue;
    // What is no package (npm's .bin, its own record of the folder) is lent whole.
    if (!only || name.startsWith(".")) lend(name);
    else if (!name.startsWith("@")) {
      if (only.has(name)) lend(name);
    } else {
      const scoped = readdirSync(join(from, name)).filter((sub) => only.has(`${name}/${sub}`));
      if (scoped.length > 0) mkdirSync(join(to, name));
      for (const sub of scoped) lend(`${name}/${sub}`);
    }
  }
}

/**
 * The environment a copy's own processes run in: the caller's, without git's variables, and without the two that say
 * where a checkout's modules are (a folder in place of its modules/, and the modules kept beside it), which would name
 * this checkout's to the copy, whose modules are those copied into it and no other.
 */
export function copyEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = withoutGitVariables(base);
  delete env[MODULES_FOLDER_ENV];
  delete env[MODULES_BESIDE_ENV];
  return env;
}

if (import.meta.main) {
  const copy = copyCore();
  console.log(`The core alone, in ${copy}: running its tests with no module installed.`);
  const run = spawnSync(join(copy, "node_modules", ".bin", "vitest"), ["run", ...process.argv.slice(2)], { cwd: copy, env: copyEnvironment(), stdio: "inherit" });
  rmSync(copy, { recursive: true, force: true });
  if (run.status === 0) console.log("The core's tests pass with no module installed.");
  else console.error("The core's tests do not all pass with no module installed: a core test leans on a real module (docs/modules.md's \"Tests, fixtures and documents\").");
  process.exit(run.status ?? 1);
}
