// The core alone (coreAlone.ts), on a made-up checkout: its core is every file git tracks or would, nothing under
// modules/ or node_modules/, a file ignored neither; and its copy is a git repository of its own holding exactly that,
// with an empty modules/, the packages its own list brings lent by a link each (none that only a module's brings, and
// neither Vite's cache nor the folder it writes a config file into as it loads one, nor npm's link to a workspace), and its links copied as links. And a module beside the core alone
// (moduleAlone.ts): the same copy with that module's files and packages, and no other's; a module git does not track
// taken from its folder when it is named (what its own .gitignore leaves out, its packages and any .git left out), and
// a word that names no installed module refused rather than handed to vitest; and a module kept in a folder of its
// own anywhere, taken from there as the module of its id.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gitEnvironment } from "../gitEnvironment.ts";
import { firstPartyModules, MODULES_BESIDE_ENV, MODULES_FOLDER_ENV } from "../../server/modules/installed.ts";
import { copyCore, copyEnvironment, coreFiles, folderFiles, installedIds, isCorePath, moduleFiles } from "./coreAlone.ts";
import { filtered, parted, modules } from "./moduleAlone.ts";

let checkout: string;
const copies: string[] = [];

beforeAll(() => {
  checkout = mkdtempSync(join(tmpdir(), "life-archive-core-alone-test-"));
  const put = (path: string, text = "made up") => {
    mkdirSync(dirname(join(checkout, path)), { recursive: true });
    writeFileSync(join(checkout, path), text);
  };
  put(".gitignore", "node_modules/\n/modules/*\n!/modules/shipped/\n/ignored.txt\n");
  put("server/main.ts");
  put("modules/shipped/module.ts");
  put("modules/private/module.ts");
  // A private module as its folder holds it: what its own .gitignore leaves out (its data, a log in a folder of its
  // own), its installed packages, its own repository's .git and a repository nested in it, none of which is its code.
  put("modules/private/.gitignore", "/data/\n");
  put("modules/private/server/.gitignore", "*.log\n");
  put("modules/private/server/store.ts");
  put("modules/private/server/run.log");
  put("modules/private/data/made-up.sqlite");
  put("modules/private/node_modules/trowel/index.js");
  put("modules/private/.git/HEAD", "ref: refs/heads/main\n");
  put("node_modules/some-package/index.js");
  put("node_modules/.vite/deps/_metadata.json");
  put("node_modules/.vite-temp/vite.config.ts.timestamp-1.mjs");
  // What npm installed, all in the one folder: the core's package and what it asks for, the shipped module's two, an
  // optional peer of the core's that only the private module's install brought, and npm's folder of commands.
  for (const name of ["@pond/core", "@pond/charts", "trowel", "kettle", ".bin"]) put(`node_modules/${name}/index.js`);
  put(
    "package-lock.json",
    JSON.stringify({
      packages: {
        "": { dependencies: { "some-package": "1.0.0" } },
        "modules/shipped": { dependencies: { "@pond/charts": "1.0.0", trowel: "1.0.0" } },
        "node_modules/life-archive-shipped": { resolved: "modules/shipped", link: true },
        "node_modules/some-package": { dependencies: { "@pond/core": "1.0.0" }, peerDependencies: { kettle: "1.0.0" }, peerDependenciesMeta: { kettle: { optional: true } } },
        "node_modules/@pond/core": {},
        "node_modules/@pond/charts": {},
        "node_modules/trowel": {},
        "node_modules/kettle": {},
      },
    }),
  );
  put("ignored.txt");
  // npm's link to a module that is one of the root's workspaces.
  symlinkSync("../modules/shipped", join(checkout, "node_modules", "life-archive-shipped"));
  execFileSync("git", ["init", "-q"], { cwd: checkout });
  execFileSync("git", ["add", "-A"], { cwd: checkout });
  // A new file not yet added, and a link, as AGENTS.md's CLAUDE.md is.
  put("server/new.ts");
  symlinkSync("server/main.ts", join(checkout, "LINK.md"));
  // A repository nested in the private module, and a link in it.
  put("modules/private/vendored/lib.ts");
  execFileSync("git", ["init", "-q"], { cwd: join(checkout, "modules", "private", "vendored") });
  symlinkSync("server/store.ts", join(checkout, "modules", "private", "store-link.ts"));
});

afterAll(() => {
  for (const folder of [checkout, ...copies]) rmSync(folder, { recursive: true, force: true });
});

describe("the core alone", () => {
  it("is everything but the modules and the installed packages", () => {
    expect(isCorePath("server/main.ts")).toBe(true);
    expect(isCorePath("modules/shipped/module.ts")).toBe(false);
    expect(isCorePath("shipped/viewer/rail.test.ts")).toBe(false);
    expect(isCorePath("node_modules/some-package/index.js")).toBe(false);
    expect(isCorePath("tools/modules.ts")).toBe(true);
  });

  it("is each file git tracks or would, a new one too, and none it ignores or under modules/", () => {
    expect(coreFiles(checkout)).toEqual([".gitignore", "LINK.md", "package-lock.json", "server/main.ts", "server/new.ts"]);
  });

  it("is copied into a git repository of its own, with an empty modules/ and the packages its own list brings lent", () => {
    const copy = copyCore(checkout);
    copies.push(copy);
    expect(readdirSync(join(copy, "modules"))).toEqual([]);
    // Each package by a link, and never Vite's cache, which a server in the copy would write over under one in the checkout,
    // nor the folder a Vite started in the copy would write its temporary config file into, nor npm's link to a workspace, which would put the checkout's module back beside the core alone. Of a scope, the
    // core's alone; and none a module's list brings, nor the optional peer nobody's list does.
    // The packages lent, and the copy's own link to itself, by which a module finds the SDK by name: never the checkout's.
    expect(readdirSync(join(copy, "node_modules")).sort()).toEqual([".bin", "@pond", "life-archive", "some-package"]);
    expect(readlinkSync(join(copy, "node_modules", "life-archive"))).toBe("..");
    expect(realpathSync(join(copy, "node_modules", "life-archive"))).toBe(realpathSync(copy));
    expect(readdirSync(join(copy, "node_modules", "@pond"))).toEqual(["core"]);
    expect(readlinkSync(join(copy, "node_modules", "@pond", "core"))).toBe(join(checkout, "node_modules", "@pond", "core"));
    expect(readlinkSync(join(copy, "node_modules", "some-package"))).toBe(join(checkout, "node_modules", "some-package"));
    expect(lstatSync(join(copy, "LINK.md")).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(copy, "server/new.ts"), "utf8")).toBe("made up");
    expect(existsSync(join(copy, "ignored.txt"))).toBe(false);
    expect(execFileSync("git", ["ls-files"], { cwd: copy, encoding: "utf8" }).trim().split("\n")).toEqual([".gitignore", "LINK.md", "package-lock.json", "server/main.ts", "server/new.ts"]);
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: copy, encoding: "utf8" })).toBe("");
  });

  it("copies with none of the git variables a hook exports, so the repository they name is left as it was", () => {
    const other = mkdtempSync(join(tmpdir(), "life-archive-core-alone-other-"));
    copies.push(other);
    const inOther = (...args: string[]) => execFileSync("git", ["-c", "user.name=keeper", "-c", "user.email=keeper@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: other, env: gitEnvironment(), encoding: "utf8" });
    inOther("init", "-q", "-b", "main");
    writeFileSync(join(other, "notes.md"), "made up");
    inOther("add", "-A");
    inOther("commit", "-q", "-m", "made up");
    const head = inOther("rev-parse", "HEAD");
    const index = readFileSync(join(other, ".git", "index"));
    const hook = { GIT_DIR: join(other, ".git"), GIT_INDEX_FILE: join(other, ".git", "index"), GIT_WORK_TREE: other };
    Object.assign(process.env, hook);
    let copy = "";
    try {
      copy = copyCore(checkout);
    } finally {
      for (const key of Object.keys(hook)) delete process.env[key];
    }
    copies.push(copy);
    expect(inOther("rev-parse", "HEAD")).toBe(head);
    expect(readFileSync(join(other, ".git", "index"))).toEqual(index);
    expect(execFileSync("git", ["ls-files"], { cwd: copy, env: gitEnvironment(), encoding: "utf8" }).trim().split("\n")).toEqual([".gitignore", "LINK.md", "package-lock.json", "server/main.ts", "server/new.ts"]);
  });
});

describe("a copy's own processes", () => {
  it("are told nothing of where this checkout's modules are, nor of git's: the copy's modules are those copied into it", () => {
    const env = copyEnvironment({ PATH: "/made-up/bin", GIT_DIR: "/made-up/.git", [MODULES_FOLDER_ENV]: "/made-up/modules", [MODULES_BESIDE_ENV]: "/made-up/kept-beside/thicket" });
    expect(env).toEqual({ PATH: "/made-up/bin" });
  });
});

describe("a module beside the core alone", () => {
  it("is each folder under modules/ with a file git tracks or would, a private one left out", () => {
    expect(moduleFiles("shipped", checkout)).toEqual(["modules/shipped/module.ts"]);
    expect(moduleFiles("private", checkout)).toEqual([]);
    expect(modules(checkout)).toEqual(["shipped"]);
  });

  it("is copied with the core, its own files and packages, and no other module's", () => {
    const copy = copyCore(checkout, ["shipped"]);
    copies.push(copy);
    expect(readdirSync(join(copy, "modules"))).toEqual(["shipped"]);
    expect(readdirSync(join(copy, "node_modules")).sort()).toEqual([".bin", "@pond", "life-archive", "some-package", "trowel"]);
    expect(readdirSync(join(copy, "node_modules", "@pond")).sort()).toEqual(["charts", "core"]);
    // The module it holds is first-party there, as in the checkout, whose .gitignore names it.
    expect(execFileSync("git", ["ls-files"], { cwd: copy, encoding: "utf8" }).trim().split("\n")).toEqual([".gitignore", "LINK.md", "modules/shipped/module.ts", "package-lock.json", "server/main.ts", "server/new.ts"]);
    expect(firstPartyModules(copy)).toEqual(["shipped"]);
    expect(execFileSync("git", ["log", "-1", "--format=%s"], { cwd: copy, encoding: "utf8" }).trim()).toBe("the core and shipped alone");
  });

  it("is any module installed when named, git tracking it or not, its files then taken from its folder", () => {
    expect(installedIds(checkout)).toEqual(["private", "shipped"]);
    // Its code and its own .gitignore files, a link as a link; not what they leave out, its packages, its .git, nor the repository nested in it.
    expect(folderFiles("private", checkout)).toEqual(["modules/private/.gitignore", "modules/private/module.ts", "modules/private/server/.gitignore", "modules/private/server/store.ts", "modules/private/store-link.ts"]);
    expect(folderFiles("nowhere", checkout)).toEqual([]);
    // Whatever its .gitignore says, nothing that by its name holds secrets or data: a copy may become a build someone publishes.
    for (const forgotten of [".env", ".env.local", "kept.sqlite", "kept.sqlite-wal", "server/old.db"]) writeFileSync(join(checkout, "modules", "private", forgotten), "made-up");
    writeFileSync(join(checkout, "modules", "private", ".env.example"), "MADE_UP=1\n");
    try {
      expect(folderFiles("private", checkout)).toEqual(["modules/private/.env.example", "modules/private/.gitignore", "modules/private/module.ts", "modules/private/server/.gitignore", "modules/private/server/store.ts", "modules/private/store-link.ts"]);
    } finally {
      for (const made of [".env", ".env.local", ".env.example", "kept.sqlite", "kept.sqlite-wal", "server/old.db"]) rmSync(join(checkout, "modules", "private", made), { force: true });
    }
  });

  it("copies a module git does not track from its folder, tracked in the copy, with its own packages lent and no other module", () => {
    const copy = copyCore(checkout, ["private"]);
    copies.push(copy);
    expect(readdirSync(join(copy, "modules"))).toEqual(["private"]);
    // And first-party in the copy, where a build of the copy's own modules alone holds it.
    expect(firstPartyModules(copy)).toEqual(["private", "shipped"]);
    expect(execFileSync("git", ["ls-files", "modules"], { cwd: copy, encoding: "utf8" }).trim().split("\n")).toEqual(folderFiles("private", checkout));
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: copy, encoding: "utf8" })).toBe("");
    expect(lstatSync(join(copy, "modules", "private", "store-link.ts")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(copy, "modules", "private", "node_modules", "trowel"))).toBe(join(checkout, "modules", "private", "node_modules", "trowel"));
    for (const left of ["data", ".git", "vendored", "server/run.log"]) expect(existsSync(join(copy, "modules", "private", left)), left).toBe(false);
  });

  it("copies a module kept in a folder of its own, wherever it is, as the module of its id: tracked and first-party in the copy, its packages lent but the join's link to the life archive", () => {
    const place = mkdtempSync(join(tmpdir(), "life-archive-core-alone-kept-"));
    copies.push(place);
    // Named as a clone of its own repository would be, and joined to the checkout: its own package, and the link by which it finds the life archive.
    const folder = join(place, "life-archive-herb-bed");
    for (const [path, text] of Object.entries({ "package.json": "{}", "module.ts": "made up", ".gitignore": "/node_modules/\n*.log\n", "sown.log": "made up", "node_modules/trowel/index.js": "made up" })) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    symlinkSync(checkout, join(folder, "node_modules", "life-archive"));
    const copy = copyCore(checkout, [], { "herb-bed": folder });
    copies.push(copy);
    expect(readdirSync(join(copy, "modules"))).toEqual(["herb-bed"]);
    expect(firstPartyModules(copy)).toEqual(["herb-bed", "shipped"]);
    expect(execFileSync("git", ["ls-files", "modules"], { cwd: copy, encoding: "utf8" }).trim().split("\n")).toEqual([".gitignore", "module.ts", "package.json"].map((path) => `modules/herb-bed/${path}`));
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: copy, encoding: "utf8" })).toBe("");
    expect(readlinkSync(join(copy, "modules", "herb-bed", "node_modules", "trowel"))).toBe(join(folder, "node_modules", "trowel"));
    // In the copy the life archive is the copy, found in the folders above the module: the join's link to the checkout is never lent.
    expect(lstatSync(join(copy, "modules", "herb-bed", "node_modules", "life-archive"), { throwIfNoEntry: false })).toBeUndefined();
    expect(readlinkSync(join(copy, "node_modules", "life-archive"))).toBe("..");
    // It takes the place of the checkout's own module of its id, where that one is named too.
    const inPlace = copyCore(checkout, ["shipped"], { shipped: folder });
    copies.push(inPlace);
    expect(readdirSync(join(inPlace, "modules", "shipped")).sort()).toEqual([".gitignore", "module.ts", "node_modules", "package.json"]);
  });

  it("parts the command's arguments into the modules named and what is vitest's, refusing a word that is no installed module", () => {
    const known = ["pond", "shed"];
    expect(parted([], known)).toEqual({ ids: [], rest: [] });
    expect(parted(["shed", "pond", "shed"], known)).toEqual({ ids: ["shed", "pond"], rest: [] });
    expect(parted(["pond", "--", "-t", "a title"], known)).toEqual({ ids: ["pond"], rest: ["-t", "a title"] });
    expect(parted(["--", "modules/pond/server/x.test.ts"], known)).toEqual({ ids: [], rest: ["modules/pond/server/x.test.ts"] });
    expect(parted(["-t", "a title"], known)).toEqual({ ids: [], rest: ["-t", "a title"] });
    // Never handed to vitest as a filter, which would run every other module instead.
    expect(() => parted(["pnd"], known)).toThrow('no module "pnd" is installed here (the installed modules are pond, shed); vitest\'s arguments go after a --');
    expect(() => parted(["pond", "modules/pond/server/x.test.ts"], known)).toThrow(/no module "modules\/pond\/server\/x.test.ts" is installed here/);
    expect(() => parted(["pond"], [])).toThrow(/\(none is installed\)/);
  });

  it("runs a module's whole folder, or the file of it that is named, never both: vitest runs what any filter matches", () => {
    expect(filtered("pond", [])).toEqual(["modules/pond"]);
    expect(filtered("pond", ["-t", "a title"])).toEqual(["modules/pond", "-t", "a title"]);
    expect(filtered("pond", ["modules/pond/server/x.test.ts", "--reporter=verbose"])).toEqual(["modules/pond/server/x.test.ts", "--reporter=verbose"]);
    // Another module's file is no file of this one: the folder still.
    expect(filtered("pond", ["modules/pond-life/x.test.ts"])).toEqual(["modules/pond", "modules/pond-life/x.test.ts"]);
  });
});
