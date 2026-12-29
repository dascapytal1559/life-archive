// The process that builds a module's own demo from wherever its folder is (demo.ts), and what it refuses. The build
// itself is tools/demo/'s to test (build.ts, privateModule.ts); this is which build a folder gets.
//
// And the `demo` word once from start to end, as a person runs it: a made-up module, made from the template a new
// module is made from, in a folder of its own outside the checkout, joined to this checkout by its own command, then
// `life-archive-module demo` run there for real, as a process, with the archive named an empty temporary folder. It
// builds (in a checkout of its own in the temporary folder the run is given), exits 0, holds the console's page and
// exactly that module beside the base, and writes nothing in this checkout. About five seconds on this Mac.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { NO_ENV_FILE, REPO } from "../../server/dataHome.ts";
import { formsOf, renamed, TEMPLATE_DIR, templateFiles } from "../../server/manager/new.ts";
import { demoBaseIds } from "../demo/record.ts";
import { demoRun } from "./demo.ts";
import { FolderRefused } from "./folder.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-demo-")));
afterAll(() => rmSync(PLACE, { recursive: true, force: true }));

/** Writes `files` (a JSON file's object) under `folder`. */
function write(folder: string, files: Record<string, unknown>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), JSON.stringify(content));
  }
  return folder;
}

/** A made-up checkout whose modules/ holds the pond module, and a folder beside its modules that is none of them. */
const root = write(join(PLACE, "checkout"), {
  "package.json": { name: "life-archive" },
  "modules/pond/package.json": { name: "life-archive-pond", lifeArchive: true },
  "templates/module/package.json": { name: "life-archive-sample", lifeArchive: true },
});
const build = join(root, "tools/demo/build.ts");

/** A made-up module, herb-bed, kept in a folder of its own outside the checkout, named as its clone would be. */
const beside = (name: string): string => write(join(PLACE, name, "life-archive-herb-bed"), { "package.json": { name: "life-archive-herb-bed", lifeArchive: true } });

describe("a module's own demo", () => {
  it("is, for a module in the checkout's modules/, the one build of the base and that module by its id, with no network, run in the checkout", () => {
    expect(demoRun(join(root, "modules/pond"), { open: "events/pond" }, root)).toEqual({
      command: process.execPath,
      args: ["--no-warnings", build, "--modules", "pond", "--open", "events/pond", "--no-network"],
      cwd: root,
    });
    // With no place it opens where the build opens by itself; the folder it goes to is from where the command is run.
    expect(demoRun(join(root, "modules/pond"), { out: "../../made", keep: true, cwd: join(root, "modules/pond") }, root).args).toEqual(["--no-warnings", build, "--modules", "pond", "--no-network", "--out", join(root, "made"), "--keep"]);
    expect(demoRun(join(root, "modules/pond"), { out: "/made-up/out", cwd: "/elsewhere" }, root).args.slice(-2)).toEqual(["--out", "/made-up/out"]);
  });

  it("is, for a module kept in a folder of its own and joined to the checkout, the build told its folder, which takes its files from there", () => {
    const folder = beside("joined");
    mkdirSync(join(folder, "node_modules"));
    symlinkSync(root, join(folder, "node_modules/life-archive"));
    expect(demoRun(folder, { open: "/pages/herb-bed" }, root)).toEqual({
      command: process.execPath,
      args: ["--no-warnings", build, "--folder", folder, "--open", "/pages/herb-bed", "--no-network"],
      cwd: root,
    });
  });

  it("is refused for a folder outside the checkout that is not joined to it, saying how it is joined", () => {
    const folder = beside("alone");
    expect(() => demoRun(folder, {}, root)).toThrow(FolderRefused);
    expect(() => demoRun(folder, {}, root)).toThrow(`${folder} is not joined to this life archive (${root}), whose packages its code is built with, so its demo is not built: run node ${join(root, "tools/module/cli.ts")} link there, then build it again.`);
    // One joined to another life archive is not joined to this one.
    const other = write(join(PLACE, "another checkout"), { "package.json": { name: "life-archive" } });
    mkdirSync(join(folder, "node_modules"));
    symlinkSync(other, join(folder, "node_modules/life-archive"));
    expect(() => demoRun(folder, {}, root)).toThrow(/is not joined to this life archive/);
  });

  it("is refused for a folder inside the checkout that is none of its modules, and for one that is no module's", () => {
    expect(() => demoRun(join(root, "templates/module"), {}, root)).toThrow(`${join(root, "templates/module")} is inside this checkout (${root}) and is none of its modules, which are the folders of ${join(root, "modules")}, so it has no demo`);
    expect(() => demoRun(join(PLACE, "nowhere"), {}, root)).toThrow(FolderRefused);
    expect(() => demoRun(PLACE, {}, root)).toThrow(/is no module's folder/);
  });
});

describe("the demo word, from start to end, on a made-up module in a folder of its own", () => {
  it("joins it to this checkout, builds its demo, exits 0, holds the console's page and exactly that module, and writes nothing here", () => {
    // The herb bed, as `npm run modules -- new` would make it from the template, in a folder named as a clone would be.
    const folder = join(PLACE, "whole", "life-archive-herb-bed");
    const forms = formsOf("herb-bed");
    const template = join(REPO, TEMPLATE_DIR);
    for (const path of templateFiles(template)) {
      mkdirSync(dirname(join(folder, renamed(path, forms))), { recursive: true });
      writeFileSync(join(folder, renamed(path, forms)), renamed(readFileSync(join(template, path), "utf8"), forms));
    }
    const [home, temporary, archive, out] = ["home", "tmp", "archive", "out"].map((name) => join(PLACE, "whole", name));
    for (const made of [home, temporary, archive]) mkdirSync(made!);
    // Nothing of the tests' environment but the PATH: an empty archive is named, no .env.local is read (this checkout's,
    // or in a worktree the checkout's it was made from), and every temporary folder of the run is inside this test's own.
    const env = { PATH: process.env.PATH ?? "", HOME: home!, TMPDIR: temporary!, NO_COLOR: "1", LIFE_ARCHIVE_DATA: archive!, [NO_ENV_FILE]: "1" };
    const command = (...args: string[]) => spawnSync(process.execPath, ["--no-warnings", join(REPO, "tools/module/cli.ts"), ...args], { cwd: folder, encoding: "utf8", env, timeout: 280_000 });
    // What this checkout holds, as git sees it, and its own dist-demo/, where a demo goes unless --out names another folder.
    const here = () => {
      const status = spawnSync("git", ["status", "--porcelain"], { cwd: REPO, encoding: "utf8" });
      return { status: `${status.status}\n${status.stdout}`, distDemo: statSync(join(REPO, "dist-demo"), { throwIfNoEntry: false })?.mtimeMs ?? null };
    };
    const before = here();

    const joined = command("link", "--offline");
    expect(joined.status, `${joined.stdout}${joined.stderr}`).toBe(0);
    const built = command("demo", "--open", "events/herb-bed", "--out", out!);
    const said = `${built.stdout}${built.stderr}`;
    expect(built.status, said).toBe(0);

    // It says whose demo it is, and that it holds exactly that module.
    expect(said).toContain(`This demo holds the code and the made-up data of herb-bed, kept in a folder of its own (${folder}): publishing it publishes them.`);
    expect(said).toContain("Exactly herb-bed on, whatever their marks.");
    expect(said).toContain(`into ${out}, opening on /events/herb-bed.`);
    // The console's page, opening on the module's place, and the data of the base's modules and that module alone.
    expect(readFileSync(join(out!, "index.html"), "utf8")).toContain("<script");
    expect(readFileSync(join(out!, "_redirects"), "utf8").split("\n")[0]).toBe("/ /events/herb-bed 302");
    expect(readdirSync(join(out!, "demo-data", "db", "modules")).sort()).toEqual([...demoBaseIds(), "herb-bed"].sort());
    // Its page half is in the build: the name its tab on Events is drawn by.
    const assets = join(out!, "assets");
    expect(readdirSync(assets).some((name) => name.endsWith(".js") && readFileSync(join(assets, name), "utf8").includes("Herb bed"))).toBe(true);

    // Nothing was written outside the temporary folders: this checkout is as it was, the checkout of its own the build
    // made was in the temporary folder it was given and is gone, and beside the module's folder is only what was put there.
    expect(here()).toEqual(before);
    expect(said).toContain(`Building it in a checkout of its own, ${join(temporary!, "life-archive-core-alone-")}`);
    expect(readdirSync(temporary!).filter((name) => name.startsWith("life-archive-core-alone-") || name.startsWith("life-archive-demo-"))).toEqual([]);
    expect(readdirSync(home!)).toEqual([]);
    expect(readdirSync(join(PLACE, "whole")).sort()).toEqual(["archive", "home", "life-archive-herb-bed", "out", "tmp"]);
    expect(existsSync(join(folder, "dist-demo"))).toBe(false);
  }, 300_000);
});
