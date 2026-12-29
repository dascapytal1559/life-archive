// The packages check (packages.ts): how it reads a package from an import, each failure on made-up modules and
// packages, the installed copies it finds on a made-up checkout, one module's folder judged on made-up checkouts
// (in a folder of the checkout outside modules/, and kept in a folder of its own outside the checkout,
// joined to it by links), the command for one folder run as a process, and the repository.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { installedFor } from "../../server/modules/ownPackages.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { describedBy, folderPackageProblems, folderReport, importedPackages, installedCopies, packageOf, packageProblems, repositoryPackageProblems, type PackageFacts } from "./packages.ts";

describe("the package an import names", () => {
  it("is its name, or its scope and name, without a path or a query", () => {
    expect(["lantern", "lantern/dist/x.css", "@pond/charts", "@pond/charts/sub", "lantern?url"].map(packageOf)).toEqual(["lantern", "lantern", "@pond/charts", "@pond/charts", "lantern"]);
  });

  it("is none for a file, a built-in or a virtual module", () => {
    expect(["./a.ts", "../b", "/c", "node:fs", "fs", "path/posix", "virtual:pond", "\0x"].map(packageOf)).toEqual(Array(8).fill(null));
    // The life archive itself, by the SDK's name: the checkout a module sits in or beside, on nobody's list of packages.
    expect(["life-archive/sdk/server.ts", "life-archive", "life-archive-charts/x"].map(packageOf)).toEqual([null, null, "life-archive-charts"]);
  });
});

describe("the package a list's entry stands for", () => {
  it("is the one its types describe, a scoped one too, and else itself", () => {
    expect(["lantern", "@pond/charts", "@types/lantern", "@types/pond__charts"].map(describedBy)).toEqual(["lantern", "@pond/charts", "lantern", "@pond/charts"]);
  });
});

describe("what a file imports", () => {
  it("is every package it reaches in any way: an import, a type, a re-export, a side effect, import(), typeof import() and import.meta.resolve()", () => {
    const code = [
      'import a from "alpha";',
      'import type { B } from "@pond/beta/sub";',
      'export * from "gamma/x.js";',
      'export { d } from "delta";',
      'import "epsilon/style.css";',
      'const z = () => import("zeta?url");',
      'type T = typeof import("eta");',
      'const r = import.meta.resolve("iota/package.json");',
      'import fs from "node:fs";',
      'import x from "./local.ts";',
    ].join("\n");
    expect(importedPackages(code, "a.ts")).toEqual(["@pond/beta", "alpha", "delta", "epsilon", "eta", "gamma", "iota", "zeta"]);
  });

  it("reads CommonJS's require() and import = require(), and in a module's file refuses a source not written out", () => {
    const code = ['const kettle = require("kettle");', 'import lid = require("lid/sub");', 'const own = require("./own.ts");'].join("\n");
    expect(importedPackages(code, "a.ts")).toEqual(["kettle", "lid"]);
    const computed = 'const name = "kettle";\nexport const load = () => import(name);\nexport const take = () => require(name);';
    expect(importedPackages(computed, "core.ts")).toEqual([]);
    expect(() => importedPackages(computed, "modules/pond/load.ts", { module: true })).toThrow(
      "modules/pond/load.ts imports from a source that is not written out (a variable or an expression), so which package it is cannot be told: write the package's name, or the path of the module's own file, out",
    );
    expect(importedPackages(code, "modules/pond/a.ts", { module: true })).toEqual(["kettle", "lid"]);
  });

  it("reads a re-export with no spaces in it, and require() called with ?. or in parentheses", () => {
    // Each alone in its file: another import beside it can send the file to the full parse, which misses none of them.
    const alone = ['export*from"kettle";', 'export{lid}from"kettle";', 'require?.("kettle");', '(require)("kettle");'];
    expect(alone.map((code) => importedPackages(code, "a.ts"))).toEqual([["kettle"], ["kettle"], ["kettle"], ["kettle"]]);
  });

  it("reads a source written as a template literal, and refuses one with ${…} in it that may name any package", () => {
    const code = ["const z = () => import(`zeta`);", "const r = import.meta.resolve(`iota/package.json`);", "const own = (lang: string) => import(`./locales/${lang}.json`);"].join("\n");
    expect(importedPackages(code, "a.ts")).toEqual(["iota", "zeta"]);
    expect(() => importedPackages("const p = (name: string) => import(`@pond/${name}`);", "b.ts")).toThrow("b.ts imports from `@pond/${…}`, a source with ${…} in it, so which package it is cannot be told: write the package's name out");
  });

  it("reads JSX", () => {
    expect(importedPackages('import { lit } from "lantern";\nexport const A = () => <div>{lit}</div>;', "a.tsx")).toEqual(["lantern"]);
  });
});

/** A sound checkout: the core lists two packages, the pond module one of its own. */
const SOUND: PackageFacts = {
  core: ["react", "trowel"],
  coreImports: new Map([["react", ["viewer/a.tsx"]]]),
  shippedImports: new Map([["lantern", ["shipped/x.test.ts"]]]),
  modules: [{ id: "pond", listed: ["lantern"], imports: new Map([["lantern", ["modules/pond/viewer/map.tsx"]], ["react", ["modules/pond/viewer.tsx"]]]) }],
  uninstalled: [],
  copies: new Map([["react", [{ path: "node_modules/react", version: "19.3.0" }]]]),
  unreadable: [],
  shared: new Map(),
};

describe("what is wrong", () => {
  it("is nothing in a sound checkout", () => {
    expect(packageProblems(SOUND)).toEqual([]);
  });

  it("is a module importing a package neither its own package.json nor the root's lists, one only another module lists among them", () => {
    const herbBed = { id: "herb-bed", listed: [], imports: new Map([["lantern", ["modules/herb-bed/a.ts", "modules/herb-bed/b.ts", "modules/herb-bed/c.ts"]]]) };
    expect(packageProblems({ ...SOUND, modules: [...SOUND.modules, herbBed] })).toEqual([
      "modules/herb-bed/a.ts and 2 more files import lantern, which neither herb-bed's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.",
    ]);
  });

  it("is a module listing a package the root lists", () => {
    const pond = { ...SOUND.modules[0]!, listed: ["lantern", "react"] };
    expect(packageProblems({ ...SOUND, modules: [pond] })).toEqual([
      "pond's package.json lists react, which the root's package.json lists too: the core provides it, and a module never brings its own copy. Take it out of pond's package.json.",
    ]);
  });

  it("is a module listing the life archive itself, said as what it is; and the root listing itself, which links it, is none", () => {
    const pond = { ...SOUND.modules[0]!, listed: ["lantern", "life-archive"] };
    const linked = { ...SOUND, core: [...SOUND.core, "life-archive"] };
    expect(packageProblems(linked)).toEqual([]);
    expect(packageProblems({ ...linked, modules: [pond] })).toEqual([
      "pond's package.json lists life-archive, which is the life archive itself and no package: a module reaches the SDK through the life archive it sits in or beside, and never installs one. Take it out of pond's package.json.",
    ]);
  });

  it("is the root listing a package the core imports nowhere and a module does, its types with it, and never one nobody imports", () => {
    const digs = (id: string) => ({ id, listed: [], imports: new Map([["trowel", [`modules/${id}/dig.ts`]]]) });
    // SOUND lists trowel with nobody importing it (a tool, say), which is no problem; a module importing it makes it one.
    expect(packageProblems({ ...SOUND, core: ["@types/trowel", "react", "trowel"], modules: [...SOUND.modules, digs("herb-bed")] })).toEqual([
      "The root's package.json lists @types/trowel, the types of trowel, which the core imports nowhere and herb-bed does: the root's list is the core's, and a package only modules use is each one's to list, so the core installs without it. Move it to herb-bed's package.json.",
      "The root's package.json lists trowel, which the core imports nowhere and herb-bed does: the root's list is the core's, and a package only modules use is each one's to list, so the core installs without it. Move it to herb-bed's package.json.",
    ]);
    expect(packageProblems({ ...SOUND, modules: [...SOUND.modules, digs("herb-bed"), digs("orchard")] })).toEqual([
      "The root's package.json lists trowel, which the core imports nowhere and herb-bed and orchard do: the root's list is the core's, and a package only modules use is each one's to list, so the core installs without it. Move it to each one's package.json.",
    ]);
    // The core importing it too makes it the core's, whoever else does.
    expect(packageProblems({ ...SOUND, coreImports: new Map([...SOUND.coreImports, ["trowel", ["server/dig.ts"]]]), modules: [...SOUND.modules, digs("herb-bed")] })).toEqual([]);
  });

  it("is the core importing a package only a module lists", () => {
    expect(packageProblems({ ...SOUND, coreImports: new Map([...SOUND.coreImports, ["lantern", ["server/a.ts"]]]) })).toEqual([
      "server/a.ts imports lantern, which the root's package.json does not list: the core imports only the packages it lists, never one only a module brings, so it installs and runs without any module.",
    ]);
  });

  it("is shipped/ importing a package no package.json lists", () => {
    expect(packageProblems({ ...SOUND, shippedImports: new Map([["kettle", ["shipped/y.test.ts"]]]) })).toEqual(["shipped/y.test.ts imports kettle, which no package.json lists: neither the root's nor any module's."]);
  });

  it("is a module whose package.json does not parse, read from a checkout as from disk", () => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-packages-unreadable-"));
    try {
      for (const [path, text] of Object.entries({ "package.json": "{}", "modules/carp/package.json": "{ not json", "modules/pond/package.json": "{}" })) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      }
      spawnSync("git", ["init", "-q"], { cwd: root });
      expect(repositoryPackageProblems(root)).toEqual([expect.stringMatching(/^modules\/carp\/package\.json does not parse \(.+\), so nothing of carp's packages could be judged/)]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is a package a module lists that is not installed", () => {
    expect(packageProblems({ ...SOUND, uninstalled: [{ id: "pond", name: "lantern" }] })).toEqual([
      "pond's package.json lists lantern, which is not installed where its code would find it: npm install at the root installs the packages of each module the root's package.json names among its workspaces.",
    ]);
  });

  it("is a second copy of one of the core's packages, wherever it is installed", () => {
    const copies = new Map([["react", [{ path: "node_modules/react", version: "19.3.0" }, { path: "modules/pond/node_modules/react", version: "18.2.0" }]]]);
    expect(packageProblems({ ...SOUND, copies })).toEqual([
      "react, one of the core's packages, is installed 2 times (node_modules/react, 19.3.0; modules/pond/node_modules/react, 18.2.0): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls react) and make it take the root's.",
    ]);
  });

  it("is two versions installed of a package more than one of ours lists, each copy named; and nothing when every copy is one version", () => {
    const copies = [{ path: "node_modules/lantern", version: "1.0.0" }, { path: "modules/orchard/node_modules/lantern", version: "1.1.0" }];
    expect(packageProblems({ ...SOUND, shared: new Map([["lantern", { listedBy: ["orchard", "pond"], copies }]]) })).toEqual([`lantern, which orchard and pond each list, is installed in 2 versions (node_modules/lantern, 1.0.0; modules/orchard/node_modules/lantern, 1.1.0): ${ONE_VERSION}`]);
    expect(packageProblems({ ...SOUND, shared: new Map([["lantern", { listedBy: ["orchard", "pond"], copies: copies.map((copy) => ({ ...copy, version: "1.0.0" })) }]]) })).toEqual([]);
  });
});

/** How the sentence for two versions of a package more than one of ours lists ends: why, and what to do. */
const ONE_VERSION =
  "every installed copy of a package more than one of ours lists is one version, as two versions in the one server are two that do not know each other, and of a native library two that may not load together. Bring them to one: give each one's package.json the same range and write its lockfile again, then install again (npm install at the root for the root's copy, npm install --ignore-scripts --legacy-peer-deps in a module's folder for its own).";

describe("a package more than one first-party module lists, in a made-up checkout", () => {
  const made: string[] = [];
  afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /**
   * A checkout whose first-party modules, the orchard and the pond, both list lantern: the pond finds the root's copy
   * (1.0.0), and the orchard, which installs its own packages, has its own at `orchards`. A private module, the
   * heron, lists it too, with a copy of its own at 2.0.0.
   */
  const checkout = (orchards: string): string => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-packages-versions-"));
    made.push(root);
    const lists = { dependencies: { lantern: "^1.0.0" } };
    const files: Record<string, unknown> = {
      "package.json": { dependencies: { react: "^19.3.0" } },
      "node_modules/react/package.json": { version: "19.3.0" },
      "modules/pond/package.json": lists,
      "node_modules/lantern/package.json": { version: "1.0.0" },
      "modules/orchard/package.json": lists,
      "modules/orchard/node_modules/lantern/package.json": { version: orchards },
      "modules/heron/package.json": lists,
      "modules/heron/node_modules/lantern/package.json": { version: "2.0.0" },
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), JSON.stringify(content));
    }
    writeFileSync(join(root, FIRST_PARTY_FILE), firstPartyText(["orchard", "pond"]));
    spawnSync("git", ["init", "-q"], { cwd: root });
    return root;
  };

  it("passes while every installed copy is one version: the root's, and a module's own beside it", () => {
    const root = checkout("1.0.0");
    expect(repositoryPackageProblems(root)).toEqual([]);
    expect(folderPackageProblems(root, "modules/orchard")).toEqual([]);
    expect(folderPackageProblems(root, "modules/pond")).toEqual([]);
  });

  it("fails on two versions, in one line that names each copy and its version, in the whole check and in the check of the one folder", () => {
    const root = checkout("1.1.0");
    const said = `lantern, which orchard and pond each list, is installed in 2 versions (node_modules/lantern, 1.0.0; modules/orchard/node_modules/lantern, 1.1.0): ${ONE_VERSION}`;
    expect(repositoryPackageProblems(root)).toEqual([said]);
    expect(folderPackageProblems(root, "modules/orchard")).toEqual([said]);
    // Nothing is said of it before the folder's packages are installed.
    expect(folderPackageProblems(root, "modules/orchard", { beforeInstall: true })).toEqual([]);
  });

  it("holds a module that is not first-party to the first-party modules' version when its own folder is judged", () => {
    const root = checkout("1.0.0");
    expect(folderPackageProblems(root, "modules/heron")).toEqual([
      `lantern, which heron, orchard and pond each list, is installed in 2 versions (node_modules/lantern, 1.0.0; modules/heron/node_modules/lantern, 2.0.0; modules/orchard/node_modules/lantern, 1.0.0): ${ONE_VERSION}`,
    ]);
  });
});

describe("what is installed, in a made-up checkout", () => {
  const made: string[] = [];
  afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /** A checkout in a temporary folder, with a package.json at each of `packages` (from its root) saying its version. */
  const checkout = (packages: Record<string, string>): string => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-packages-"));
    made.push(root);
    writeFileSync(join(root, "package.json"), "{}");
    for (const [path, version] of Object.entries(packages)) {
      mkdirSync(join(root, path), { recursive: true });
      writeFileSync(join(root, path, "package.json"), JSON.stringify({ version }));
    }
    return root;
  };

  it("finds every copy of a package: at the root, nested at any depth, scoped, and under a module's own node_modules", () => {
    const root = checkout({
      "node_modules/react": "19.3.0",
      "node_modules/lantern/node_modules/react": "18.2.0",
      "node_modules/@pond/charts": "1.0.0",
      "node_modules/@pond/charts/node_modules/@pond/core": "2.0.0",
      "node_modules/@pond/core": "3.0.0",
      "modules/pond/node_modules/react": "17.0.0",
      "modules/pond/node_modules/trowel": "1.0.0",
    });
    writeFileSync(join(root, "modules/pond/package.json"), "{}");
    const copies = installedCopies(root, ["react", "@pond/core", "trowel"]);
    expect(copies.get("react")?.map(({ path, version }) => `${path} ${version}`).sort()).toEqual(["modules/pond/node_modules/react 17.0.0", "node_modules/lantern/node_modules/react 18.2.0", "node_modules/react 19.3.0"]);
    expect(copies.get("@pond/core")?.map(({ path }) => path).sort()).toEqual(["node_modules/@pond/charts/node_modules/@pond/core", "node_modules/@pond/core"]);
    expect(copies.get("trowel")).toHaveLength(1);
  });

  it("follows a link into a node_modules (a lent package) and not npm's link to a workspace", () => {
    const lender = checkout({ "node_modules/react": "19.3.0" });
    const root = checkout({ "modules/pond/node_modules/react": "18.2.0" });
    writeFileSync(join(root, "modules/pond/package.json"), "{}");
    mkdirSync(join(root, "node_modules"));
    symlinkSync(join(lender, "node_modules/react"), join(root, "node_modules/react"));
    symlinkSync(join(root, "modules/pond"), join(root, "node_modules/life-archive-pond"));
    expect(installedCopies(root, ["react"]).get("react")?.map(({ path }) => path).sort()).toEqual(["modules/pond/node_modules/react", "node_modules/react"]);
  });

  it("finds a module's package where its code would: in its own node_modules or the root's, and nowhere else", () => {
    const root = checkout({ "node_modules/lantern": "1.0.0", "modules/pond/node_modules/kettle": "1.0.0", "modules/herb-bed/node_modules/trowel": "1.0.0" });
    for (const id of ["pond", "herb-bed"]) mkdirSync(dirname(join(root, `modules/${id}/package.json`)), { recursive: true });
    expect(["lantern", "kettle", "trowel"].map((name) => installedFor(root, "modules/pond", name))).toEqual([true, true, false]);
  });
});

describe("one module's folder, in a made-up checkout", () => {
  const made: string[] = [];
  afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  /** The pond module in a folder of the checkout outside modules/: it lists lantern, installed in its own folder, and imports it and the core's react. */
  const STAGED = {
    ".module-staging/pond/package.json": { dependencies: { lantern: "^1.0.0" } },
    ".module-staging/pond/viewer/map.tsx": 'import { lit } from "lantern";\nimport { useState } from "react";\nexport { lit, useState };\n',
    ".module-staging/pond/node_modules/lantern/package.json": { version: "1.0.0" },
  };

  /** A checkout in a temporary folder whose root lists react and trowel, both installed, with `files` (from its root) beside them: a JSON file's object, or a file's text. */
  const checkout = (files: Record<string, unknown>): string => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-packages-folder-"));
    made.push(root);
    const all = { "package.json": { dependencies: { react: "^19.3.0", trowel: "^1.0.0" } }, "node_modules/react/package.json": { version: "19.3.0" }, "node_modules/trowel/package.json": { version: "1.0.0" }, ...files };
    for (const [path, content] of Object.entries(all)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
    }
    return root;
  };

  it("passes a sound module staged outside modules/, given from the root, absolutely, or by a link to its folder", () => {
    const root = checkout(STAGED);
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([]);
    expect(folderPackageProblems(root, join(root, ".module-staging/pond"))).toEqual([]);
    symlinkSync(join(root, ".module-staging/pond"), join(root, "pond-link"));
    expect(folderReport(root, "pond-link").lines[0]).toMatch(/^pond lists each package/);
  });

  it("is a package it lists that the root lists", () => {
    const root = checkout({ ...STAGED, ".module-staging/pond/package.json": { dependencies: { lantern: "^1.0.0" }, peerDependencies: { react: "^19.0.0" } } });
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([
      "pond's package.json lists react, which the root's package.json lists too: the core provides it, and a module never brings its own copy. Take it out of pond's package.json.",
    ]);
  });

  it("is a package its code imports that neither it nor the root lists", () => {
    const root = checkout({ ...STAGED, ".module-staging/pond/server/brew.ts": 'import { boil } from "kettle";\nexport { boil };\n' });
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([
      ".module-staging/pond/server/brew.ts imports kettle, which neither pond's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.",
    ]);
    const required = checkout({ ...STAGED, ".module-staging/pond/server/brew.ts": 'const { boil } = require("kettle");\nexport { boil };\n' });
    expect(folderPackageProblems(required, ".module-staging/pond")).toEqual([
      ".module-staging/pond/server/brew.ts imports kettle, which neither pond's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.",
    ]);
  });

  it("is a package it lists that is not installed where its code would find it, and one in the root's node_modules is", () => {
    const root = checkout({ ...STAGED, ".module-staging/pond/package.json": { dependencies: { kettle: "^2.0.0", lantern: "^1.0.0", rake: "^1.0.0" } }, "node_modules/rake/package.json": { version: "1.0.0" } });
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([
      "pond's package.json lists kettle, which is not installed where its code would find it: npm install at the root installs the packages of each module the root's package.json names among its workspaces, and any other module installs its own in its folder (npm install --ignore-scripts --legacy-peer-deps there).",
    ]);
  });

  it("says nothing of what is not installed for one judged before its packages are, and still what it lists and imports", () => {
    const root = checkout({ ...STAGED, ".module-staging/pond/package.json": { dependencies: { kettle: "^2.0.0", lantern: "^1.0.0", react: "^19.0.0" } } });
    expect(folderPackageProblems(root, ".module-staging/pond", { beforeInstall: true })).toEqual([
      "pond's package.json lists react, which the root's package.json lists too: the core provides it, and a module never brings its own copy. Take it out of pond's package.json.",
    ]);
    expect(folderPackageProblems(root, ".module-staging/pond").some((line) => line.includes("is not installed where its code would find it"))).toBe(true);
  });

  it("is a copy of one of the core's packages under its own node_modules, said with the root's", () => {
    const root = checkout({ ...STAGED, ".module-staging/pond/node_modules/react/package.json": { version: "19.3.1" } });
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([
      "react, one of the core's packages, is installed 2 times (node_modules/react, 19.3.0; .module-staging/pond/node_modules/react, 19.3.1): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls react) and make it take the root's.",
    ]);
  });

  it("finds such a copy nested at any depth in its own node_modules", () => {
    const root = checkout({ ...STAGED, ".module-staging/pond/node_modules/lantern/node_modules/kettle/node_modules/trowel/package.json": { version: "0.9.0" } });
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([
      "trowel, one of the core's packages, is installed 2 times (node_modules/trowel, 1.0.0; .module-staging/pond/node_modules/lantern/node_modules/kettle/node_modules/trowel, 0.9.0): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls trowel) and make it take the root's.",
    ]);
  });

  it("judges that module alone, wherever it is: not the core's copies, not another module", () => {
    const root = checkout({
      ...STAGED,
      "node_modules/lantern/node_modules/react/package.json": { version: "18.2.0" },
      "modules/herb-bed/package.json": { dependencies: { trowel: "^1.0.0" } },
      "modules/herb-bed/dig.ts": 'import "kettle";\n',
    });
    expect(folderPackageProblems(root, ".module-staging/pond")).toEqual([]);
    expect(folderPackageProblems(root, "modules/herb-bed")).toEqual([
      "modules/herb-bed/dig.ts imports kettle, which neither herb-bed's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.",
      "herb-bed's package.json lists trowel, which the root's package.json lists too: the core provides it, and a module never brings its own copy. Take it out of herb-bed's package.json.",
    ]);
  });

  it("refuses the checkout itself, a folder not there and one with no package.json, inside the checkout or outside it", () => {
    const root = checkout({ ...STAGED, ".module-staging/herb-bed/dig.ts": "export {};\n" });
    const elsewhere = mkdtempSync(join(tmpdir(), "life-archive-packages-elsewhere-"));
    made.push(elsewhere);
    expect(() => folderPackageProblems(root, ".")).toThrow(/is this checkout itself, not a module's folder/);
    expect(() => folderPackageProblems(root, ".module-staging/orchard")).toThrow(/^No folder at /);
    expect(() => folderPackageProblems(root, ".module-staging/herb-bed")).toThrow(".module-staging/herb-bed has no package.json, so it is no module.");
    expect(() => folderPackageProblems(root, elsewhere)).toThrow(`${elsewhere} has no package.json, so it is no module.`);
  });

  /** The pond module kept in a folder of its own outside the checkout at `root`, named as its clone would be, with `files` (from its folder) and a link in its node_modules for each of `links` (a name to where it leads). */
  const beside = (files: Record<string, unknown>, links: Record<string, string>): string => {
    const folder = join(mkdtempSync(join(tmpdir(), "life-archive-packages-beside-")), "life-archive-pond");
    made.push(dirname(folder));
    const all = { "package.json": { name: "life-archive-pond", dependencies: { lantern: "^1.0.0" } }, "viewer/map.tsx": 'import { lit } from "lantern";\nimport { useState } from "react";\nimport "life-archive/sdk/viewer.ts";\nexport { lit, useState };\n', "node_modules/lantern/package.json": { version: "1.0.0" }, ...files };
    for (const [path, content] of Object.entries(all)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), typeof content === "string" ? content : JSON.stringify(content));
    }
    for (const [name, to] of Object.entries(links)) {
      mkdirSync(dirname(join(folder, "node_modules", name)), { recursive: true });
      symlinkSync(to, join(folder, "node_modules", name));
    }
    return folder;
  };
  const join_ = (root: string): string => `join it to this life archive (node ${join(root, "tools/module/cli.ts")} link, run in that folder), which makes the links`;

  it("passes a module kept outside the checkout and joined to it: a link to the core's copy of a package is no second copy", () => {
    const root = checkout({});
    const folder = beside({}, { "life-archive": root, react: join(root, "node_modules/react"), trowel: join(root, "node_modules/trowel") });
    expect(folderPackageProblems(root, folder)).toEqual([]);
    // Named by what its package.json's name gives, whatever its folder is called.
    expect(folderReport(root, folder)).toEqual({ lines: ["pond lists each package it uses once, where it belongs, each is installed where its code would find it, and it brings no copy of one of the core's."], code: 0 });
  });

  it("is, of a module kept outside the checkout, a package of the core's its code imports with no link to it, and no link to the life archive", () => {
    const root = checkout({});
    const folder = beside({ "server/dig.ts": 'import "trowel";\n' }, {});
    expect(folderPackageProblems(root, folder)).toEqual([
      `${folder} has no link to the life archive (node_modules/life-archive), by which a module kept outside a checkout finds the SDK: ${join_(root)}.`,
      `pond's code imports react and trowel, which the core provides, and ${folder} has no link to the core's copy of each (node_modules/<its name> there): ${join_(root)}.`,
    ]);
    // Before its packages are installed, nothing is said of what is not there yet.
    expect(folderPackageProblems(root, folder, { beforeInstall: true })).toEqual([]);
    const joined = beside({}, { "life-archive": root, trowel: join(root, "node_modules/trowel") });
    expect(folderPackageProblems(root, joined)).toEqual([`pond's code imports react, which the core provides, and ${joined} has no link to the core's copy of it (node_modules/react there): ${join_(root)}.`]);
  });

  it("is, of a module kept outside the checkout, a link to the life archive that leads to another checkout, whose copy of a package is a second copy", () => {
    const root = checkout({});
    const other = checkout({});
    const folder = beside({}, { "life-archive": other, react: join(other, "node_modules/react") });
    expect(folderPackageProblems(root, folder)).toEqual([
      `${folder}'s link to the life archive (node_modules/life-archive) leads to ${realpathSync(other)}, another checkout than the one judging it (${root}): ${join_(root)}.`,
      `react, one of the core's packages, is installed 2 times (${join(root, "node_modules/react")}, 19.3.0; node_modules/react, 19.3.0): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls react) and make it take the root's.`,
    ]);
  });

  it("is, of a module kept outside the checkout, a real copy of one of the core's packages and a package it lists that is not in its own folder, its files shown from its folder", () => {
    const root = checkout({ "node_modules/lantern/package.json": { version: "1.0.0" } });
    const folder = beside({ "node_modules/react/package.json": { version: "19.3.1" }, "node_modules/lantern/package.json": "", "server/brew.ts": 'import "kettle";\n' }, { "life-archive": root });
    rmSync(join(folder, "node_modules/lantern"), { recursive: true });
    expect(folderPackageProblems(root, folder)).toEqual([
      "server/brew.ts imports kettle, which neither pond's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.",
      `pond's package.json lists lantern, which is not installed where its code would find it: a module kept in a folder of its own has its packages installed there by the join (node ${join(root, "tools/module/cli.ts")} link, run in that folder).`,
      `react, one of the core's packages, is installed 2 times (${join(root, "node_modules/react")}, 19.3.0; node_modules/react, 19.3.1): the core provides one copy, the root's, and a second in the server or a page is one that does not know the first. Find what brought it (npm ls react) and make it take the root's.`,
    ]);
  });

  it("is said by the command a line a problem, exit 1, and in one plain line for a sound folder, exit 0", () => {
    const sound = checkout(STAGED);
    expect(folderReport(sound, ".module-staging/pond")).toEqual({
      lines: ["pond lists each package it uses once, where it belongs, each is installed where its code would find it, and it brings no copy of one of the core's."],
      code: 0,
    });
    const faulty = checkout({ ...STAGED, ".module-staging/pond/package.json": { dependencies: { kettle: "^2.0.0", lantern: "^1.0.0", react: "^19.3.0" } }, ".module-staging/pond/node_modules/react/package.json": { version: "19.3.1" } });
    const { lines, code } = folderReport(faulty, ".module-staging/pond");
    expect(code).toBe(1);
    expect(lines.map((line) => line.slice(0, line.indexOf(":")))).toEqual([
      "pond's package.json lists react, which the root's package.json lists too",
      "pond's package.json lists kettle, which is not installed where its code would find it",
      "react, one of the core's packages, is installed 2 times (node_modules/react, 19.3.0; .module-staging/pond/node_modules/react, 19.3.1)",
    ]);
    expect(folderReport(faulty, ".module-staging/orchard")).toEqual({ lines: [`No folder at ${join(faulty, ".module-staging/orchard")}.`], code: 1 });
  });
});

describe("the command for one module's folder, run on the repository", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["--no-warnings", join(REPO, "tools/checks/packages.ts"), ...args], { cwd: REPO, encoding: "utf8", env: { ...process.env, LIFE_ARCHIVE_URL: "http://127.0.0.1:4699" } });

  it("passes the core's made-up module, a folder outside modules/, exit 0, and says of a folder outside the checkout that is no module that it is none, exit 1", () => {
    const sound = run("--folder", "server/fixtures/garden");
    expect([sound.status, sound.stdout, sound.stderr]).toEqual([0, "garden lists each package it uses once, where it belongs, each is installed where its code would find it, and it brings no copy of one of the core's.\n", ""]);
    const outside = mkdtempSync(join(tmpdir(), "life-archive-packages-outside-"));
    try {
      const refused = run("--folder", outside);
      expect(refused.status).toBe(1);
      expect(refused.stderr).toBe(`${outside} has no package.json, so it is no module.\n`);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
    expect(run("--folder").stderr).toBe("--folder needs a module's folder: npm run packages -- --folder <folder>\n");
  });
});

describe("the repository", () => {
  it("lists each package once, where it belongs, and installs each of the core's once", () => {
    expect(repositoryPackageProblems()).toEqual([]);
  });
});
