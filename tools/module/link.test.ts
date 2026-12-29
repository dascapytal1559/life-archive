// The join (link.ts), on a made-up module kept in a folder of its own beside a made-up checkout: its own package
// installed for real by this Node's npm, offline, from a made-up tarball (HOME is a
// temporary folder, so npm's cache and settings are the test's own); the links made, the two settings files written
// and never written over, a second run that leaves the folder as it was, what stops a link, and each refusal.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installPackages } from "../../server/manager/packagesOf.ts";
import { FolderRefused } from "./folder.ts";
import { link, linkLines, MODULE_TSCONFIG, MODULE_VITEST_CONFIG } from "./link.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-link-")));

beforeEach(() => {
  mkdirSync(join(PLACE, "home"), { recursive: true });
  vi.stubEnv("HOME", join(PLACE, "home"));
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(PLACE, { recursive: true, force: true });
});

/** Writes `files` (a JSON file's object, or a file's text) under `folder`. */
function write(folder: string, files: Record<string, unknown>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return folder;
}

/** A made-up package packed as npm would serve it; its tarball's path. */
function tarball(name: string, version: string): string {
  const folder = write(join(PLACE, "packages", `${name}-${version}`), { "package/package.json": { name, version }, "package/index.js": "module.exports = 1;\n" });
  const file = `${folder}.tgz`;
  const packed = spawnSync("tar", ["-czf", file, "-C", folder, "package"], { env: { ...process.env, COPYFILE_DISABLE: "1" }, encoding: "utf8" });
  if (packed.status !== 0) throw new Error(`tar failed: ${packed.stderr}`);
  return file;
}

const KETTLE = tarball("kettle", "1.0.0");

let made = 0;

/** A made-up checkout of the life archive: its root lists itself, trowel and a scoped package, each installed by hand, with TypeScript's and vitest's commands. */
const checkout = (): string =>
  write(join(PLACE, `checkout-${++made}`), {
    "package.json": { name: "life-archive", private: true, dependencies: { "life-archive": "file:.", trowel: "^1.0.0", "@pond/scoop": "^1.0.0" } },
    "node_modules/trowel/package.json": { name: "trowel", version: "1.0.0" },
    "node_modules/@pond/scoop/package.json": { name: "@pond/scoop", version: "1.0.0" },
    "node_modules/.bin/tsc": "#!/bin/sh\n",
    "node_modules/.bin/vitest": "#!/bin/sh\n",
    "tools/module/cli.ts": "#!/usr/bin/env node\n",
  });

/** The pond module in a folder of its own outside every checkout, named as its clone would be: it imports the SDK by name and the core's trowel. */
const pond = (manifest: Record<string, unknown> = {}, files: Record<string, unknown> = {}): string =>
  write(join(PLACE, `beside-${++made}`, "life-archive-pond"), {
    "package.json": { name: "life-archive-pond", version: "0.1.0", private: true, lifeArchive: true, ...manifest },
    "module.ts": 'import "life-archive/sdk/server.ts";\nimport "trowel";\nexport const pond = "pond";\n',
    ...files,
  });

/** Every file under `folder` with what it holds, and every link with where it leads: to tell that nothing in it changed. */
function contents(folder: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .sort()
      .flatMap((path) => {
        const info = lstatSync(join(folder, path));
        return info.isDirectory() ? [] : [[path, info.isSymbolicLink() ? `link ${readlinkSync(join(folder, path))}` : readFileSync(join(folder, path), "utf8")]];
      }),
  );
}

const LINKS = [".bin/life-archive-module", ".bin/tsc", ".bin/vitest", "@pond/scoop", "life-archive", "trowel"];

describe("the join", () => {
  it("links a module that lists no package to the life archive, each package the core provides, the two commands and the life archive's own, and writes its two settings files", () => {
    const root = checkout();
    const folder = pond();
    const linked = link(folder, { root, offline: true });
    expect(linked).toMatchObject({ id: "pond", folder, root, made: LINKS, kept: [], wrote: ["tsconfig.json", "vitest.config.ts"], problems: [] });
    expect(linked.packages).toMatchObject({ listed: [], installed: false });
    expect(realpathSync(join(folder, "node_modules/life-archive"))).toBe(root);
    for (const name of ["trowel", "@pond/scoop", ".bin/tsc", ".bin/vitest"]) expect(realpathSync(join(folder, "node_modules", name)), name).toBe(join(root, "node_modules", name));
    // The life archive's own command by its file, never through the checkout's .bin: a copy of a checkout borrows that folder from the checkout it was made of.
    expect(realpathSync(join(folder, "node_modules/.bin/life-archive-module"))).toBe(join(root, "tools/module/cli.ts"));
    expect(readFileSync(join(folder, "tsconfig.json"), "utf8")).toBe(MODULE_TSCONFIG);
    expect(readFileSync(join(folder, "vitest.config.ts"), "utf8")).toBe(MODULE_VITEST_CONFIG);
    expect(JSON.parse(MODULE_TSCONFIG)).toEqual({ extends: "life-archive/sdk/module.tsconfig.json", include: ["."], exclude: ["**/node_modules"] });
    expect(MODULE_VITEST_CONFIG).toBe('import { moduleTestConfig } from "life-archive/sdk/testConfig.ts";\n\nexport default moduleTestConfig(import.meta.dirname);\n');
    expect(linked.sound).toMatch(/^pond lists each package it uses once/);
    const lines = linkLines(linked);
    expect(lines[0]).toBe(`Joined pond (${folder}) to the life archive at ${root}.`);
    expect(lines).toContain("  its own packages  it lists none");
    expect(lines).toContain("  links             6 made in its node_modules: the life archive, each package the core provides, tsc and vitest, and life-archive-module");
    expect(lines).toContain("  settings          wrote tsconfig.json and vitest.config.ts");
    expect(lines).toContain("  npx life-archive-module check   whether it would run on this life archive");
    expect(lines).toContain("  npx life-archive-module demo    its own demo, of made-up data (its package.json's demo script names the place it opens on)");
    // Nothing was written outside the module's folder.
    expect(readdirSync(dirname(folder))).toEqual(["life-archive-pond"]);
    expect(readdirSync(root).sort()).toEqual(["node_modules", "package.json", "tools"]);
  });

  it("changes nothing run again, and never writes over a settings file that is there", () => {
    const root = checkout();
    const folder = pond({}, { "vitest.config.ts": "export default {};\n" });
    const first = link(folder, { root });
    expect(first.wrote).toEqual(["tsconfig.json"]);
    const before = contents(folder);
    const again = link(folder, { root });
    expect(again).toMatchObject({ made: [], kept: LINKS, wrote: [], problems: [] });
    expect(contents(folder)).toEqual(before);
    expect(before["vitest.config.ts"]).toBe("export default {};\n");
    expect(linkLines(again)).toContain("  links             0 made in its node_modules, 6 there already: the life archive, each package the core provides, tsc and vitest, and life-archive-module");
    expect(linkLines(again)).toContain("  settings          none written (tsconfig.json and vitest.config.ts left as they are)");
  });

  it("installs the module's own packages with every script off, then makes the links the install would have taken away, the same on a second run", () => {
    const root = checkout();
    const folder = pond({ dependencies: { kettle: `file:${KETTLE}` } }, { "brew.ts": 'import "kettle";\n' });
    const calls: unknown[] = [];
    const install: typeof installPackages = (at, options) => {
      calls.push([at, options]);
      return installPackages(at, options);
    };
    const linked = link(folder, { root, offline: true, install });
    expect(calls).toEqual([[folder, { root, offline: true, judge: false }]]);
    expect(linked.problems).toEqual([]);
    expect(linked.packages).toMatchObject({ listed: ["kettle"], installed: true, offline: true, packages: 1, wrote: ["node_modules", "package-lock.json"] });
    expect(linked.made).toEqual(LINKS);
    // Its own package is a folder of its own; the core's are links.
    expect(lstatSync(join(folder, "node_modules/kettle")).isDirectory()).toBe(true);
    expect(lstatSync(join(folder, "node_modules/trowel")).isSymbolicLink()).toBe(true);
    expect(linkLines(linked).find((line) => line.startsWith("  its own packages"))).toMatch(/^ {2}its own packages {2}1 installed in its own node_modules, from npm's cache alone \(.* MB\), every install script off; npm wrote its package-lock\.json$/);
    const before = contents(folder);
    // Now by the lockfile npm wrote (npm ci, which empties node_modules first): the same folder after.
    const again = link(folder, { root, offline: true });
    expect(again.problems).toEqual([]);
    expect(again.wrote).toEqual([]);
    expect(contents(folder)).toEqual(before);
  }, 120_000);

  it("mends a link that leads elsewhere, and leaves a real folder where a link belongs, saying it", () => {
    const [root, other] = [checkout(), checkout()];
    const folder = pond({}, { "node_modules/trowel/package.json": { name: "trowel", version: "2.0.0" } });
    symlinkSync(other, join(folder, "node_modules/life-archive"));
    const linked = link(folder, { root });
    expect(realpathSync(join(folder, "node_modules/life-archive"))).toBe(root);
    expect(linked.made).toEqual([".bin/life-archive-module", ".bin/tsc", ".bin/vitest", "@pond/scoop", "life-archive"]);
    expect(lstatSync(join(folder, "node_modules/trowel")).isDirectory()).toBe(true);
    expect(linked.sound).toBeNull();
    expect(linked.problems).toEqual([
      `${folder} holds a folder of its own where the link to the core's trowel belongs (node_modules/<its name> there), which is left as it is: a copy of a package the core provides is never the module's to bring, so find what brought it (the packages check below says), then join again.`,
      `trowel, one of the core's packages, is installed 2 times (${join(root, "node_modules/trowel")}, 1.0.0; node_modules/trowel, 2.0.0): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls trowel) and make it take the root's.`,
    ]);
    expect(linkLines(linked)).toContain("pond is joined, but not sound yet:");
  });

  it("says a package the checkout has not installed, which it cannot link", () => {
    const root = checkout();
    rmSync(join(root, "node_modules/@pond"), { recursive: true });
    const linked = link(pond(), { root });
    expect(linked.made).toEqual([".bin/life-archive-module", ".bin/tsc", ".bin/vitest", "life-archive", "trowel"]);
    expect(linked.problems).toEqual([`The life archive at ${root} has not installed @pond/scoop (nothing at node_modules/<its name> there), so no link to it was made: run npm ci there, then join again.`]);
  });

  it("refuses a folder inside the checkout, which needs no join, one that is not there, and one whose package.json does not make it a module", () => {
    const root = checkout();
    const inside = write(join(root, "modules/pond"), { "package.json": { name: "life-archive-pond", lifeArchive: true } });
    expect(() => link(inside, { root })).toThrow(FolderRefused);
    expect(() => link(inside, { root })).toThrow(`${inside} is inside this checkout (${root}), where a module finds the life archive and the core's packages in the folders above it, so it needs no join`);
    expect(existsSync(join(inside, "node_modules"))).toBe(false);
    expect(() => link(join(PLACE, "nowhere"), { root })).toThrow(`No folder at ${join(PLACE, "nowhere")}`);
    const cases: Array<[Record<string, unknown> | string, RegExp]> = [
      [{ name: "life-archive-pond" }, /is no module's folder: .*package\.json says nothing of the life archive \("lifeArchive", which makes a folder a module\)/],
      [{ name: "life-archive-pond", lifeArchive: { mark: "sturdy" } }, /its lifeArchive is not a module's: its mark is "sturdy"/],
      [{ lifeArchive: true }, /has no name, and a module kept outside modules\/ takes its id from it/],
      [{ name: "pond_life", lifeArchive: true }, /that is no module's id/],
      ["{ not json", /is no module's folder: its package\.json cannot be read as JSON/],
    ];
    for (const [manifest, said] of cases) {
      const folder = write(join(PLACE, `beside-${++made}`, "life-archive-pond"), { "package.json": manifest });
      expect(() => link(folder, { root }), JSON.stringify(manifest)).toThrow(said);
      expect(() => link(folder, { root })).toThrow(FolderRefused);
      expect(readdirSync(folder)).toEqual(["package.json"]);
    }
  });
});
