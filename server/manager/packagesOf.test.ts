// A staged module's packages (packagesOf.ts), installed for real by this Node's npm, offline, from made-up packages the
// tests pack as tarballs (as the registry serves one), into a made-up module staged in a made-up checkout in a temporary
// folder (.module-staging/pond/, the root listing a made-up core package installed by hand). Install scripts that would
// write a marker, and a control that shows they do when scripts are on; what is counted, weighed and written; a refusal
// before anything is installed; a lockfile the module brings, left as it was; npm failing; and the checkout's own
// files untouched. HOME is a temporary folder, so npm's cache and settings are the test's own, never this machine's.
//
// The packages check judges a folder against the checkout it lives in (tools/checks/packages.ts --folder, by REPO), so a
// made-up checkout has its own tools/checks/packages.ts: a few lines that run the real check's judgement
// (folderReport) for that checkout, printing as the real command prints. The real command itself is run on this
// checkout's made-up module, server/fixtures/garden, which lists no package, so nothing is installed here.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listedIn } from "../corePackages.ts";
import { REPO } from "../dataHome.ts";
import { insideEvery, installPackages, npmArguments, npmCli, npmEnv } from "./packagesOf.ts";

/** Everything the tests make, by its real path. */
const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "packages-of-test-")));

/** Where a script that ran would leave its marker. */
const MARKERS = join(PLACE, "markers");

/** Where the made-up packages' tarballs are. */
const PACKAGES = join(PLACE, "packages");

beforeAll(() => {
  mkdirSync(join(PLACE, "home"));
  mkdirSync(MARKERS);
});

// Before each test, so a configuration that unstubs after each cannot hand npm this machine's home.
beforeEach(() => {
  vi.stubEnv("HOME", join(PLACE, "home"));
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(PLACE, { recursive: true, force: true });
});

/** Writes `text` to `path`, its folders made. */
function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** A script that leaves the marker `name` when it runs. */
const marking = (name: string): string => `node -e "require('fs').writeFileSync('${join(MARKERS, name)}', 'ran')"`;

/** Packs a made-up package as npm would serve it (a tarball of a `package/` folder), with an index.js and `extra` files; its tarball's path. */
function tarball(manifest: { name: string; version: string; [key: string]: unknown }, extra: Record<string, string> = {}): string {
  const file = `${manifest.name.replace("@", "").replace("/", "-")}-${manifest.version}`;
  const folder = join(PACKAGES, file);
  write(join(folder, "package", "package.json"), json(manifest));
  write(join(folder, "package", "index.js"), "module.exports = 1;\n");
  for (const [path, text] of Object.entries(extra)) write(join(folder, "package", path), text);
  // COPYFILE_DISABLE keeps macOS's tar from adding its ._ files.
  const packed = spawnSync("tar", ["-czf", join(PACKAGES, `${file}.tgz`), "-C", folder, "package"], { env: { ...process.env, COPYFILE_DISABLE: "1" }, encoding: "utf8" });
  if (packed.status !== 0) throw new Error(`tar failed: ${packed.stderr}`);
  return join(PACKAGES, `${file}.tgz`);
}

const KETTLE = tarball({ name: "kettle", version: "1.0.0" });
const KETTLE_2 = tarball({ name: "kettle", version: "2.0.0" });
const LADLE = tarball({ name: "ladle", version: "1.0.0", dependencies: { kettle: `file:${KETTLE_2}` } });
const SCOOP = tarball({ name: "@pond/scoop", version: "1.0.0" });
const HOOK = tarball({ name: "pond-hook", version: "1.0.0", scripts: { install: marking("hook-install"), postinstall: marking("hook-postinstall"), test: marking("hook-test") } });
const GYP = tarball({ name: "pond-gyp", version: "1.0.0" }, { "binding.gyp": json({ targets: [] }) });
const TROWEL = tarball({ name: "trowel", version: "1.0.0" });
const TROWEL_2 = tarball({ name: "trowel", version: "2.0.0" });

/** The made-up checkout's packages check: the real one's judgement for this checkout, as the real command prints it. */
const CHECK = `// A made-up checkout's packages check: the real check's judgement, for this checkout.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { folderReport } from ${JSON.stringify(pathToFileURL(join(REPO, "tools", "checks", "packages.ts")).href)};
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { lines, code } = folderReport(root, process.argv[process.argv.indexOf("--folder") + 1], { beforeInstall: process.argv.includes("--before-install") });
for (const line of lines) (code === 0 ? console.log : console.error)(line);
process.exit(code);
`;

let checkouts = 0;

/** A made-up checkout whose root lists one made-up core package, trowel, installed by hand, with the module pond staged in it; its root and pond's folder. */
function checkout(pond: Record<string, unknown>, files: Record<string, string> = {}): { root: string; folder: string } {
  const root = join(PLACE, `checkout-${++checkouts}`);
  write(join(root, "package.json"), json({ name: "made-up-core", private: true, dependencies: { trowel: "^1.0.0" } }));
  write(join(root, "node_modules", "trowel", "package.json"), json({ name: "trowel", version: "1.0.0" }));
  write(join(root, "node_modules", "trowel", "index.js"), "module.exports = 1;\n");
  write(join(root, "tools", "checks", "packages.ts"), CHECK);
  const folder = join(root, ".module-staging", "pond");
  write(join(folder, "package.json"), json({ name: "life-archive-pond", version: "0.1.0", lifeArchive: true, ...pond }));
  write(join(folder, "module.ts"), 'export const pond = "pond";\n');
  for (const [path, text] of Object.entries(files)) write(join(folder, path), text);
  return { root, folder };
}

/** Every file under `folder` with what it holds, and every link with where it leads: to tell that nothing in it changed. */
function contents(folder: string): Record<string, string> {
  if (!existsSync(folder)) return {};
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .sort()
      .flatMap((path) => {
        const info = lstatSync(join(folder, path));
        return info.isDirectory() ? [] : [[path, info.isSymbolicLink() ? `link ${realpathSync(join(folder, path))}` : readFileSync(join(folder, path), "utf8")]];
      }),
  );
}

/** The checkout's own packages: its package.json, its package-lock.json (none here) and its node_modules, whole. */
const rootPackages = (root: string): unknown => ({
  manifest: readFileSync(join(root, "package.json"), "utf8"),
  lock: existsSync(join(root, "package-lock.json")),
  modules: contents(join(root, "node_modules")),
});

/** What du says the folder takes, in bytes (it counts in 1,024-byte blocks with -k). */
const du = (folder: string): number => Number(spawnSync("du", ["-sk", folder], { encoding: "utf8" }).stdout.split("\t")[0]) * 1024;

const INSTALL = 60_000;

describe("finding npm, and how it is run", () => {
  it("is the npm that came with this Node, whatever PATH says", () => {
    const cli = npmCli();
    expect(existsSync(cli)).toBe(true);
    expect(cli.endsWith(join("node_modules", "npm", "bin", "npm-cli.js"))).toBe(true);
    const version = spawnSync(process.execPath, [cli, "--version"], { cwd: PLACE, env: { HOME: join(PLACE, "home") }, encoding: "utf8" });
    expect([version.status, /^\d+\.\d+\.\d+\n$/.test(version.stdout)]).toEqual([0, true]);
  });

  it("is refused, naming where it looked, for a Node with no npm beside it", () => {
    const lonely = join(PLACE, "lonely-node", "bin", "node");
    write(lonely, "");
    expect(() => npmCli(lonely)).toThrow(new RegExp(`has no npm beside it \\(looked for ${join(PLACE, "lonely-node", "lib", "node_modules", "npm", "bin", "npm-cli.js").replaceAll(/[.()]/g, "\\$&")}\\)`));
  });

  it("runs with every script off, in an environment without what an npm run above passed down", () => {
    const env = npmEnv({ PATH: "/bin", HOME: "/home/pond", npm_config_loglevel: "silent", NPM_CONFIG_IGNORE_SCRIPTS: "false", npm_lifecycle_event: "modules",npm_execpath: "/x" });
    expect(env).toEqual({ PATH: "/bin", HOME: "/home/pond", npm_config_ignore_scripts: "true", npm_config_update_notifier: "false" });
    expect(npmArguments(false, false)).toEqual(["install", "--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund"]);
    expect(npmArguments(true, true)).toEqual(["ci", "--ignore-scripts", "--legacy-peer-deps", "--no-audit", "--no-fund", "--offline"]);
  });
});

describe("a module's packages", () => {
  it("are none to install when it lists none, and it is still judged: nothing is written", () => {
    const { root, folder } = checkout({});
    expect(installPackages(folder, { root, offline: true })).toEqual({ listed: [], installed: false, offline: true, takenAway: [], wrote: [], packages: 0, bytes: 0, withScripts: [], own: {}, problems: [] });
    expect(readdirSync(folder).sort()).toEqual(["module.ts", "package.json"]);

    const { root: other, folder: importing } = checkout({}, { "map.ts": 'import { lit } from "lantern";\nexport const map = lit;\n' });
    expect(installPackages(importing, { root: other, offline: true }).problems).toEqual([
      ".module-staging/pond/map.ts imports lantern, which neither pond's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.",
    ]);
  });

  it(
    "are installed in its folder, counted at any depth and weighed as du weighs them, and what the install wrote is said exactly; the checkout's own are untouched",
    () => {
      const { root, folder } = checkout({ dependencies: { kettle: `file:${KETTLE}`, ladle: `file:${LADLE}`, "@pond/scoop": `file:${SCOOP}` } }, { "map.ts": 'import kettle from "kettle";\nimport scoop from "@pond/scoop";\nexport const map = [kettle, scoop];\n' });
      const before = rootPackages(root);
      const started = performance.now();
      const report = installPackages(folder, { root, offline: true });
      const seconds = (performance.now() - started) / 1000;
      expect(report).toEqual({ listed: ["@pond/scoop", "kettle", "ladle"], installed: true, offline: true, takenAway: [], wrote: ["node_modules", "package-lock.json"], packages: 4, bytes: report.bytes, withScripts: [], own: {}, problems: [] });
      // kettle 2, ladle's, cannot sit beside pond's kettle 1, so npm puts it under ladle's own node_modules.
      expect(JSON.parse(readFileSync(join(folder, "node_modules", "ladle", "node_modules", "kettle", "package.json"), "utf8")).version).toBe("2.0.0");
      expect(report.bytes).toBeGreaterThan(0);
      expect(report.bytes).toBe(du(join(folder, "node_modules")));
      expect(rootPackages(root)).toEqual(before);
      expect(seconds).toBeLessThan(30);
    },
    INSTALL,
  );

  it(
    "run no script: not a package's install or postinstall, not a native build, not its own postinstall or prepare; each is listed instead",
    () => {
      const own = { postinstall: marking("own-postinstall"), prepare: marking("own-prepare"), preinstall: marking("own-preinstall"), test: "vitest run" };
      const { root, folder } = checkout({ dependencies: { "pond-hook": `file:${HOOK}`, "pond-gyp": `file:${GYP}`, kettle: `file:${KETTLE}` }, scripts: own });
      const before = rootPackages(root);
      const report = installPackages(folder, { root, offline: true });
      expect(readdirSync(MARKERS)).toEqual([]);
      expect(report.withScripts).toEqual([
        { name: "pond-gyp", scripts: ["node-gyp rebuild"] },
        { name: "pond-hook", scripts: ["install", "postinstall"] },
      ]);
      expect(report.own).toEqual(own);
      expect([report.installed, report.packages, report.problems]).toEqual([true, 3, []]);
      expect(rootPackages(root)).toEqual(before);

      // The control: the same module (but the native build, which needs a compiler), installed with scripts on, leaves every marker.
      const { folder: control } = checkout({ dependencies: { "pond-hook": `file:${HOOK}` }, scripts: own });
      const ran = spawnSync(process.execPath, [npmCli(), "install", "--offline", "--no-audit", "--no-fund"], { cwd: control, env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: join(PLACE, "home"), npm_config_update_notifier: "false" }, encoding: "utf8" });
      expect(ran.status).toBe(0);
      expect(readdirSync(MARKERS).sort()).toEqual(["hook-install", "hook-postinstall", "own-postinstall", "own-preinstall", "own-prepare"]);
      rmSync(MARKERS, { recursive: true });
      mkdirSync(MARKERS);
    },
    INSTALL,
  );

  it("are refused before anything is installed when it lists one the root lists, in the packages check's own sentence", () => {
    const { root, folder } = checkout({ dependencies: { trowel: "^1.0.0", kettle: `file:${KETTLE}` } });
    const report = installPackages(folder, { root, offline: true });
    expect(report).toEqual({
      listed: ["kettle", "trowel"],
      installed: false,
      offline: true,
      takenAway: [],
      wrote: [],
      packages: 0,
      bytes: 0,
      withScripts: [],
      own: {},
      problems: [
        "pond's package.json lists trowel, which the root's package.json lists too: the core provides it, and a module never brings its own copy. Take it out of pond's package.json.",
      ],
    });
    // Nothing was installed, as it was refused: that its packages are not there is no finding, and is not said.
    expect(existsSync(join(folder, "node_modules"))).toBe(false);
  });

  it("are refused before anything is installed when it brings its own .npmrc, which npm would read as the install's settings", () => {
    const { root, folder } = checkout({ dependencies: { kettle: `file:${KETTLE}` } }, { ".npmrc": `git=${join(PLACE, "not-git.sh")}\n` });
    const report = installPackages(folder, { root, offline: true });
    expect([report.installed, report.wrote, report.problems[0]]).toEqual([
      false,
      [],
      "pond brings its own .npmrc, which npm would read as the settings for installing its packages, and a setting there can name a program npm runs (git=), with install scripts off or not: a module's packages are installed with this machine's npm settings alone. Take the .npmrc out of the module.",
    ]);
    expect(existsSync(join(folder, "node_modules"))).toBe(false);
  });

  it(
    "are installed as its own lockfile says when it brings one, which is left byte for byte and is not among what the install wrote",
    () => {
      const { folder: first } = checkout({ dependencies: { kettle: `file:${KETTLE}` } });
      expect(spawnSync(process.execPath, [npmCli(), ...npmArguments(false, true)], { cwd: first, env: npmEnv(), encoding: "utf8" }).status).toBe(0);
      // Written in another layout than npm's, as an author's tool might: npm install would rewrite it, npm ci leaves it.
      const lock = JSON.stringify(JSON.parse(readFileSync(join(first, "package-lock.json"), "utf8")));
      const { root, folder } = checkout({ dependencies: { kettle: `file:${KETTLE}` } }, { "package-lock.json": lock });
      const before = rootPackages(root);
      const report = installPackages(folder, { root, offline: true });
      expect([report.installed, report.wrote, report.packages, report.problems]).toEqual([true, ["node_modules"], 1, []]);
      expect(readFileSync(join(folder, "package-lock.json"), "utf8")).toBe(lock);
      expect(rootPackages(root)).toEqual(before);

      // One out of step with its package.json is refused by npm, in its words, and rewritten by nobody.
      const { root: stale, folder: behind } = checkout({ dependencies: { kettle: `file:${KETTLE}`, ladle: `file:${LADLE}` } }, { "package-lock.json": lock });
      expect(() => installPackages(behind, { root: stale, offline: true })).toThrow(/npm ci in .* failed \(exit 1\):\n[^]*can only install packages when your package\.json and package-lock\.json/);
      expect(readFileSync(join(behind, "package-lock.json"), "utf8")).toBe(lock);
    },
    INSTALL,
  );

  it(
    "throw, with what npm said, when npm fails: a package that is nowhere, offline",
    () => {
      const { root, folder } = checkout({ dependencies: { "no-such-pond-package": "1.0.0" } });
      const before = rootPackages(root);
      expect(() => installPackages(folder, { root, offline: true })).toThrow(/^npm install in .* failed \(exit 1\):\nnpm error code ENOTCACHED\nnpm error request to https:\/\/registry\.npmjs\.org\/no-such-pond-package failed/);
      expect(rootPackages(root)).toEqual(before);
    },
    INSTALL,
  );

  it("are judged by this checkout's own packages check, run as a process, on its made-up module (which lists none, so nothing is installed)", () => {
    const garden = join(REPO, "server", "fixtures", "garden");
    expect(listedIn(JSON.parse(readFileSync(join(garden, "package.json"), "utf8")))).toEqual([]);
    const files = readdirSync(garden).sort();
    expect(installPackages(garden)).toEqual({ listed: [], installed: false, offline: false, takenAway: [], wrote: [], packages: 0, bytes: 0, withScripts: [], own: {}, problems: [] });
    expect(readdirSync(garden).sort()).toEqual(files);
  });
});

describe("a copy of one of the core's packages that a module's packages bring", () => {
  /**
   * A module listing spade, whose own package asks for trowel (the made-up core's) by `range`, with the lockfile it
   * brings saying so, as npm writes one from the registry: written here from an install of the tarballs, offline, its
   * spade's range for trowel set to `range` (the tarballs' own `file:` addresses are no range at all).
   */
  function asking(range: string, trowel: string, lockfile = "package-lock.json"): { root: string; folder: string } {
    const spade = tarball({ name: "spade", version: "1.0.0", dependencies: { trowel: `file:${trowel}` } });
    const { folder: first } = checkout({ dependencies: { spade: `file:${spade}` } });
    expect(spawnSync(process.execPath, [npmCli(), ...npmArguments(false, true)], { cwd: first, env: npmEnv(), encoding: "utf8" }).status).toBe(0);
    const lock = JSON.parse(readFileSync(join(first, "package-lock.json"), "utf8")) as { packages: Record<string, { dependencies?: Record<string, string> }> };
    lock.packages["node_modules/spade"]!.dependencies = { trowel: range };
    return checkout({ dependencies: { spade: `file:${spade}` } }, { [lockfile]: json(lock) });
  }

  it(
    "is taken away when the core's version is inside every range asked, and the gate passes, saying so",
    () => {
      const { root, folder } = asking("^1.0.0", TROWEL);
      const before = rootPackages(root);
      const report = installPackages(folder, { root, offline: true });
      expect(report.takenAway).toEqual([{ name: "trowel", copies: [{ path: "node_modules/trowel", version: "1.0.0" }], core: "1.0.0", asked: [{ by: "spade", range: "^1.0.0" }] }]);
      expect([report.installed, report.packages, report.problems]).toEqual([true, 1, []]);
      expect(existsSync(join(folder, "node_modules", "trowel"))).toBe(false);
      expect(rootPackages(root)).toEqual(before);
    },
    INSTALL,
  );

  it(
    "is judged by the ranges its npm-shrinkwrap.json asks by, when that is the lockfile it brings",
    () => {
      const { folder, root } = asking("^1.0.0", TROWEL, "npm-shrinkwrap.json");
      const report = installPackages(folder, { root, offline: true });
      expect(report.takenAway).toEqual([{ name: "trowel", copies: [{ path: "node_modules/trowel", version: "1.0.0" }], core: "1.0.0", asked: [{ by: "spade", range: "^1.0.0" }] }]);
      expect(report.problems).toEqual([]);
    },
    INSTALL,
  );

  it(
    "stays when the core's version is outside a range asked, and the gate refuses it, saying who asks for what",
    () => {
      const { root, folder } = asking("^2.0.0", TROWEL_2);
      const report = installPackages(folder, { root, offline: true });
      expect(report.takenAway).toEqual([]);
      expect(report.problems[0]).toBe(
        "trowel is one of the core's packages, and its packages ask for it by a range the core's (1.0.0) is not inside (spade asks ^2.0.0), so the copy they brought (node_modules/trowel, 2.0.0) stays: the module cannot be added until its packages take the core's version of it.",
      );
      expect(report.problems[1]).toMatch(/^trowel, one of the core's packages, is installed 2 times \(node_modules\/trowel, 1\.0\.0; \.module-staging\/pond\/node_modules\/trowel, 2\.0\.0\)/);
      expect(existsSync(join(folder, "node_modules", "trowel"))).toBe(true);
    },
    INSTALL,
  );

  it("is judged inside only when every range asked is read and holds the core's version", () => {
    const asked = (...ranges: string[]) => ranges.map((range, at) => ({ by: `spade-${at}`, range }));
    expect(insideEvery("24.19.2", asked("*", "^24.0.0", ">=20 <25"))).toBe(true);
    expect(insideEvery("24.19.2", asked("*", "^22.0.0"))).toBe(false);
    // A range it cannot read, a version it cannot read, no core's copy, and no one asking are none of them inside.
    expect(insideEvery("24.19.2", asked("file:../spade.tgz"))).toBe(false);
    expect(insideEvery("0.1.0-beta.10", asked("*"))).toBe(false);
    expect(insideEvery(null, asked("*"))).toBe(false);
    expect(insideEvery("1.0.0", [])).toBe(false);
  });
});
