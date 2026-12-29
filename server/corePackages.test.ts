// The core's packages (corePackages.ts): what the root's package.json lists, and one copy of each in what Vite serves,
// builds and tests, whatever a module's folder holds. The one Vite (vite.config.ts), the one build
// (tools/demo/vite.ts) and the tests (vitest.config.ts) each resolve them to the root's copy; and Vite so configured
// builds a made-up module's page whose folder holds its own React with the root's.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, type Rollup } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { demoConfig } from "../tools/demo/vite.ts";
import viteConfig from "../vite.config.ts";
import vitestConfig from "../vitest.config.ts";
import { corePackages, listedIn, packagesOnce } from "./corePackages.ts";

const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A folder of its own for a test, removed after it. */
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "life-archive-core-packages-"));
  made.push(dir);
  return dir;
};

describe("the core's packages", () => {
  it("are every package a package.json lists, of every sort, each once", () => {
    expect(listedIn({ dependencies: { trowel: "1", lantern: "2" }, devDependencies: { kettle: "3" }, peerDependencies: { trowel: "1" }, optionalDependencies: { "@pond/charts": "4" } })).toEqual(["@pond/charts", "kettle", "lantern", "trowel"]);
    const root = folder();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { trowel: "1" }, devDependencies: { kettle: "3" } }));
    expect(corePackages(root)).toEqual(["kettle", "trowel"]);
  });

  it("are the root's, the ones a page shares among them", () => {
    expect(corePackages()).toEqual(expect.arrayContaining(["react", "react-dom", "effect", "vite", "@ui-sdk/core", "@ui-sdk/react"]));
  });

  it("are each resolved to the root's copy by the one Vite, the one build and the tests", () => {
    const pages = demoConfig(folder(), folder(), []);
    expect(viteConfig.resolve?.dedupe).toEqual(packagesOnce());
    expect(pages.resolve?.dedupe).toEqual(packagesOnce());
    expect(vitestConfig.resolve?.dedupe).toEqual(packagesOnce());
  });

  it("leave out of that the life archive's own name, which the root lists to be linked and which is no package to settle a copy of", () => {
    // Named there, Vite would find it from the config's root with no link, and hide a missing link from the tests and the pages.
    expect(corePackages()).toContain("life-archive");
    expect(packagesOnce()).toEqual(corePackages().filter((name) => name !== "life-archive"));
    expect(packagesOnce()).toContain("react");
    const root = folder();
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { trowel: "1", "life-archive": "file:." } }));
    expect(packagesOnce(root)).toEqual(["trowel"]);
  });
});

describe("a module's page whose folder holds its own copy of a core package", () => {
  /** A made-up checkout: React at the root, another React in the pond module's folder, and a page of pond's that says which it got. */
  const checkout = (): string => {
    const root = folder();
    const react = (dir: string, which: string) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "react", version: "0.0.0", type: "module", main: "index.js" }));
      writeFileSync(join(dir, "index.js"), `export default "${which}";\n`);
    };
    react(join(root, "node_modules/react"), "the root's react");
    react(join(root, "modules/pond/node_modules/react"), "pond's own react");
    writeFileSync(join(root, "modules/pond/page.js"), 'import which from "react";\nconsole.log(which);\n');
    return root;
  };

  const built = async (root: string, dedupe: string[]): Promise<string> => {
    const output = (await build({ configFile: false, root, logLevel: "silent", resolve: { dedupe }, build: { write: false, minify: false, rollupOptions: { input: join(root, "modules/pond/page.js") } } })) as Rollup.RollupOutput;
    return output.output.map((part) => ("code" in part ? part.code : "")).join("\n");
  };

  it("is built with the root's copy, as the configs resolve", async () => {
    const code = await built(checkout(), corePackages());
    expect(code).toContain("the root's react");
    expect(code).not.toContain("pond's own react");
  });

  it("would be built with its own copy without", async () => {
    expect(await built(checkout(), [])).toContain("pond's own react");
  });
});
