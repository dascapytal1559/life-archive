// The page's list of modules (moduleList.ts), on a made-up checkout with one module in its modules/ and one kept in a
// folder of its own beside it: what the list holds of each, the two modules the plugin serves from it (each page half
// behind a function, each demo half imported), the filter of ids, what the plugin gives Vite besides (the page halves
// to scan from, and the folder kept beside where files are served under an allow list), and which files are a listed
// module's. Vite serving and loading them is server/vite.test.ts's.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UserConfig } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { demosSource, isModuleViewer, MODULE_DEMOS, MODULE_VIEWERS, moduleList, moduleOfFile, pageModules, slashed, viewersSource } from "./moduleList.ts";

// Its real path, as the list says a module's folder by both where they differ (the system's temporary folder is a link on a Mac).
const base = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-list-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** A made-up module's folder holding `files` beside a package.json that names it `life-archive-<id>`. */
function moduleIn(folder: string, id: string, files: readonly string[]): string {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name: `life-archive-${id}`, lifeArchive: true }));
  for (const file of files) writeFileSync(join(folder, file), "export default {};\n");
  return folder;
}

const root = join(base, "checkout");
const hedgerow = moduleIn(join(root, "modules", "hedgerow"), "hedgerow", ["viewer.tsx", "demo.ts"]);
const rockery = moduleIn(join(root, "modules", "rockery"), "rockery", ["module.ts"]);
const thicket = moduleIn(join(base, "clone of thicket"), "thicket", ["viewer.tsx", "demo.ts"]);
const fernery = moduleIn(join(base, "fernery-clone"), "fernery", ["viewer.tsx"]);
const beside = [thicket, fernery];

type Hooks = { config: (config: UserConfig) => UserConfig; resolveId: (source: string) => string | null; load: (id: string) => string | null };
const hooksOf = (modules = pageModules({ root, beside })) => moduleList(modules) as unknown as Hooks;

describe("the page's list of modules", () => {
  it("is the server's own list for the checkout, in the ids' order: each module's id and folder, wherever it is kept, with its page half and its demo half where it has them", () => {
    expect(pageModules({ root, beside })).toEqual([
      { id: "fernery", folder: fernery, beside: true, viewer: join(fernery, "viewer.tsx") },
      { id: "hedgerow", folder: hedgerow, beside: false, viewer: join(hedgerow, "viewer.tsx"), demo: join(hedgerow, "demo.ts") },
      { id: "rockery", folder: rockery, beside: false },
      { id: "thicket", folder: thicket, beside: true, viewer: join(thicket, "viewer.tsx"), demo: join(thicket, "demo.ts") },
    ]);
    // A made-up checkout has none kept beside it unless given: the environment speaks of this checkout alone.
    expect(pageModules({ root }).map((module) => module.id)).toEqual(["hedgerow", "rockery"]);
  });

  it("holds only the modules a filter of ids lets through", () => {
    expect(pageModules({ root, beside, only: (id) => id !== "thicket" && id !== "hedgerow" }).map((module) => module.id)).toEqual(["fernery", "rockery"]);
    expect(pageModules({ root, beside, only: () => false })).toEqual([]);
  });

  it("is served as each page half by id, behind a function that loads it, and a module with no viewer.tsx adds nothing", () => {
    const hooks = hooksOf();
    expect(hooks.resolveId(MODULE_VIEWERS)).toBe(`\0${MODULE_VIEWERS}`);
    expect(hooks.resolveId("./modules.ts")).toBeNull();
    expect(hooks.load(`\0${MODULE_VIEWERS}`)).toBe(
      [
        "export const viewers = {",
        `  "fernery": () => import(${JSON.stringify(slashed(join(fernery, "viewer.tsx")))}).then((module) => module.default),`,
        `  "hedgerow": () => import(${JSON.stringify(slashed(join(hedgerow, "viewer.tsx")))}).then((module) => module.default),`,
        `  "thicket": () => import(${JSON.stringify(slashed(join(thicket, "viewer.tsx")))}).then((module) => module.default),`,
        "};",
        "",
      ].join("\n"),
    );
    expect(hooks.load(join(root, "viewer", "modules.ts"))).toBeNull();
    expect(viewersSource([])).toBe("export const viewers = {\n\n};\n");
  });

  it("is served as each demo half by id, imported as the list is, and a module with no demo.ts adds nothing", () => {
    const hooks = hooksOf();
    expect(hooks.resolveId(MODULE_DEMOS)).toBe(`\0${MODULE_DEMOS}`);
    expect(hooks.load(`\0${MODULE_DEMOS}`)).toBe(
      [
        `import demo0 from ${JSON.stringify(slashed(join(hedgerow, "demo.ts")))};`,
        `import demo1 from ${JSON.stringify(slashed(join(thicket, "demo.ts")))};`,
        "export const demos = {",
        `  "hedgerow": demo0,`,
        `  "thicket": demo1,`,
        "};",
        "",
      ].join("\n"),
    );
    expect(demosSource([])).toBe("\nexport const demos = {\n\n};\n");
    // The filter is the list's: a module left out is in neither.
    const filtered = hooksOf(pageModules({ root, beside, only: (id) => id === "hedgerow" }));
    expect(filtered.load(`\0${MODULE_VIEWERS}`)).not.toContain("thicket");
    expect(filtered.load(`\0${MODULE_DEMOS}`)).not.toContain("thicket");
  });

  it("gives Vite each page half to scan from, keeping its own default, and the folders kept beside the checkout where it serves under an allow list", () => {
    const hooks = hooksOf();
    const viewers = [join(fernery, "viewer.tsx"), join(hedgerow, "viewer.tsx"), join(thicket, "viewer.tsx")].map(slashed);
    const allowed = { server: { fs: { allow: [join(root, "modules")] } } };
    expect(hooks.config(allowed)).toEqual({ optimizeDeps: { entries: ["**/*.html", ...viewers] }, server: { fs: { allow: [fernery, thicket].map(slashed) } } });
    // With no allow list (a build, a test) nothing is added to one, and entries already given are added to.
    expect(hooks.config({ optimizeDeps: { entries: ["index.html"] } })).toEqual({ optimizeDeps: { entries: viewers } });
    // With none kept beside, the allow list is left as it is: the checkout's modules/ is allowed whole already.
    expect(hooksOf(pageModules({ root })).config(allowed)).toEqual({ optimizeDeps: { entries: ["**/*.html", slashed(join(hedgerow, "viewer.tsx"))] } });
    expect(hooksOf([]).config(allowed)).toEqual({});
  });

  it("knows a listed module's files by its folder, wherever that is, as Vite names them", () => {
    const modules = pageModules({ root, beside });
    expect(moduleOfFile(modules, join(thicket, "viewer", "Page.tsx"))?.id).toBe("thicket");
    expect(moduleOfFile(modules, `/@fs/${slashed(join(thicket, "viewer.tsx")).replace(/^\//, "")}?v=1a2b`)?.id).toBe("thicket");
    expect(moduleOfFile(modules, join(hedgerow, "demo.ts"))?.id).toBe("hedgerow");
    expect(moduleOfFile(modules, join(root, "viewer", "modules.ts"))).toBeUndefined();
    expect(moduleOfFile(modules, join(base, "fernery-clone-2", "viewer.tsx"))).toBeUndefined();
    expect(moduleOfFile(pageModules({ root }), join(thicket, "viewer.tsx"))).toBeUndefined();
    expect(isModuleViewer(modules, join(thicket, "viewer.tsx"))).toBe(true);
    expect(isModuleViewer(modules, join(hedgerow, "viewer.tsx"))).toBe(true);
    expect(isModuleViewer(modules, join(thicket, "viewer", "viewer.tsx"))).toBe(false);
    // On Windows the system's paths have backslashes and Vite's ids forward slashes (a drive's C:/Users/...).
    const windows = [{ id: "thicket", folder: "C:\\Users\\someone\\modules\\thicket", viewer: "C:\\Users\\someone\\modules\\thicket\\viewer.tsx", beside: false }];
    expect(moduleOfFile(windows, "/@fs/C:/Users/someone/modules/thicket/viewer.tsx")?.id).toBe("thicket");
    expect(isModuleViewer(windows, "C:/Users/someone/modules/thicket/viewer.tsx?t=1")).toBe(true);
    // A path as the system names it, with backslashes, is the same file.
    expect(moduleOfFile(windows, "C:\\Users\\someone\\modules\\thicket\\viewer\\Page.tsx")?.id).toBe("thicket");
    expect(isModuleViewer(windows, "C:\\Users\\someone\\modules\\thicket\\viewer.tsx")).toBe(true);
    expect(viewersSource(windows)).toContain('import("C:/Users/someone/modules/thicket/viewer.tsx")');
    expect(isModuleViewer(modules, join(rockery, "viewer.tsx"))).toBe(false);
  });
});
