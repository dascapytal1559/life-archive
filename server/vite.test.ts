// Vite serves the page under /life-archive/ (on the tailnet): any file it is allowed by path, so what it is allowed is
// held here (vite.config.ts): the page's code, the SDK and the modules, and the packages, never the repository's root
// or the archive's folder. And the page's modules as it serves them, from the page's list (server/moduleList.ts), on a
// made-up checkout the real config is made for (viewerConfig): one in its modules/ and one kept in a folder of its own
// beside it are loaded alike, and the two guards over a module's files know both.

import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Plugin } from "vite";
import { describe, expect, it, vi } from "vitest";
import viteConfig, { viewerConfig } from "../vite.config.ts";

/** A made-up module: its package.json, and its viewer.tsx (one declaring an aspect at its id, unless given). */
interface MadeUp {
  readonly manifest?: string;
  readonly viewer?: string;
}

/** A made-up module's folder at `folder`: its package.json, and its viewer.tsx declaring an aspect at `id` unless given. */
function moduleFolder(folder: string, id: string, { manifest = `{ "lifeArchive": true }\n`, viewer }: MadeUp): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), manifest);
  writeFileSync(join(folder, "viewer.tsx"), viewer ?? `export default { aspects: [{ key: "${id}" }], views: [] };\n`);
}

/** A made-up checkout in a folder of the test's own, at its checkout/: the page's real viewer/modules.ts, and under modules/ each folder given. */
function checkout(modules: Readonly<Record<string, MadeUp>>): string {
  const root = join(mkdtempSync(join(tmpdir(), "life-archive-vite-")), "checkout");
  mkdirSync(join(root, "viewer"), { recursive: true });
  cpSync(fileURLToPath(new URL("../viewer/modules.ts", import.meta.url)), join(root, "viewer", "modules.ts"));
  for (const [id, module] of Object.entries(modules)) moduleFolder(join(root, "modules", id), id, module);
  return root;
}

/** A made-up module kept beside the checkout at `root`, in a folder not named by its id, its package.json naming it `life-archive-<id>` unless given. Its folder. */
function keptBeside(root: string, id: string, module: MadeUp = {}): string {
  const folder = join(root, "..", `clone-of-${id}`);
  moduleFolder(folder, id, { manifest: `{ "name": "life-archive-${id}", "lifeArchive": true }\n`, ...module });
  return folder;
}

/** The real config's plugins, and its guard of the scan, made for the checkout at `root` and the modules kept `beside` it. */
function pluginsFor(root: string, beside: readonly string[] = []): { plugins: Plugin[]; scan: { load: (id: string) => unknown } } {
  const config = viewerConfig({ root, beside });
  return { plugins: config.plugins as Plugin[], scan: (config.optimizeDeps!.rolldownOptions!.plugins as unknown as { load: (id: string) => unknown }[])[0]! };
}

/** What viewer/modules.ts loads for the page when Vite, with the real config's plugins for `root` and the modules kept `beside` it, serves it and the server said `on`. */
async function moduleViewers(root: string, on: Readonly<Record<string, boolean>>, beside: readonly string[] = []): Promise<unknown> {
  const server = await createServer({
    configFile: false,
    root: join(root, "viewer"),
    cacheDir: join(root, "cache"),
    plugins: pluginsFor(root, beside).plugins,
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const modules = (await server.ssrLoadModule("/modules.ts")) as { loadModuleViewers: (on: Readonly<Record<string, boolean>>) => Promise<unknown> };
    return await modules.loadModuleViewers(on);
  } finally {
    quiet.mockRestore();
    await server.close();
  }
}

/** Runs `test` on a made-up checkout of `modules`, removed after. */
async function inCheckout<T>(modules: Readonly<Record<string, MadeUp>>, test: (root: string) => Promise<T>): Promise<T> {
  const root = checkout(modules);
  try {
    return await test(root);
  } finally {
    rmSync(join(root, ".."), { recursive: true, force: true });
  }
}

/** A viewer.tsx that does not parse, and one that throws as it loads. */
const UNPARSABLE = "export default { aspects: [, views: \n";
const THROWS = `throw new Error("made-up failure");\n`;

describe("Vite, serving the page under /life-archive/ (on the tailnet)", () => {
  it("is allowed the page's code, the SDK, the modules and the packages alone, never the repository's root or the archive's folder", () => {
    const fs = (viteConfig as { server: { fs: { strict: boolean; allow: string[]; deny: string[] } } }).server.fs;
    const root = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");
    expect(fs.strict).toBe(true);
    expect(fs.allow.map((path) => path.replace(/\/$/, ""))).toEqual([`${root}/viewer`, `${root}/src`, `${root}/sdk`, `${root}/modules`, `${root}/node_modules`]);
    expect(fs.deny).toEqual(expect.arrayContaining(["**/data/**", "**/life-archive-data/**", "**/*.sqlite", ".env.*"]));
  });

  it("refuses by path the repository's root reached through the SDK's link (node_modules/life-archive) and any *.local.md, and serves an allowed package's file", async () => {
    await inCheckout({}, async (root) => {
      const real = realpathSync(root);
      mkdirSync(join(real, "node_modules", "made-up-package"), { recursive: true });
      writeFileSync(join(real, "node_modules", "made-up-package", "index.js"), "export const madeUp = 1;\n");
      symlinkSync("..", join(real, "node_modules", "life-archive"));
      writeFileSync(join(real, "AGENTS.local.md"), "made-up orders\n");
      mkdirSync(join(real, "modules"), { recursive: true });
      writeFileSync(join(real, "modules", "CLAUDE.local.md"), "made-up orders\n");
      const config = viewerConfig({ root: real, beside: [] });
      const port = 5737;
      const server = await createServer({ ...config, configFile: false, logLevel: "silent", cacheDir: join(real, "cache"), server: { ...config.server, host: "127.0.0.1", port, strictPort: true, hmr: false } });
      await server.listen();
      try {
        const status = async (path: string) => (await fetch(`http://127.0.0.1:${port}/life-archive/@fs${real}/${path}`)).status;
        expect(await status("node_modules/made-up-package/index.js")).toBe(200);
        expect(await status("node_modules/life-archive/AGENTS.local.md")).toBe(403);
        expect(await status("node_modules/life-archive/viewer/modules.ts")).toBe(403);
        expect(await status("modules/CLAUDE.local.md")).toBe(403);
      } finally {
        await server.close();
      }
    });
  });

  // docs/modules.md: a module whose package.json does not parse is broken, and off for the page, and the console goes
  // on. Vite's resolver reads that file too, as it serves viewer/modules.ts, whose every viewer.tsx it resolves:
  // left alone it fails viewer/modules.ts, and with it every page.
  it("serves the page's modules with one whose package.json does not parse as declaring nothing, the others as they are", async () => {
    const loaded = await inCheckout({ sample: {}, typo: { manifest: `{ "lifeArchive": true, oops }\n` } }, (root) => moduleViewers(root, { sample: true, typo: true }));
    expect(loaded).toEqual([
      { id: "sample", viewer: { aspects: [{ key: "sample" }], views: [] } },
      { id: "typo", viewer: { aspects: [], views: [] } },
    ]);
  }, 30_000);

  it("loads only the modules the server said are on: a broken viewer.tsx of one off, or one it did not name, is never loaded", async () => {
    const loaded = await inCheckout({ off: { viewer: UNPARSABLE }, sample: {}, unnamed: { viewer: THROWS } }, (root) => moduleViewers(root, { off: false, sample: true }));
    expect(loaded).toEqual([{ id: "sample", viewer: { aspects: [{ key: "sample" }], views: [] } }]);
  }, 30_000);

  // Vite's scan for the packages to bundle ahead reads every module's files, off or broken too, and fails whole on one
  // that does not parse, leaving the page with no packages bundled: the scan reads such a file as empty.
  it("scans a module's file that does not parse as empty, every other as it is, one kept beside the checkout too", async () => {
    await inCheckout({ broken: { viewer: UNPARSABLE }, sample: {} }, async (root) => {
      const thicket = keptBeside(root, "thicket", { viewer: UNPARSABLE });
      const fernery = keptBeside(root, "fernery");
      const { scan } = pluginsFor(root, [thicket, fernery]);
      expect(scan.load(join(root, "modules", "broken", "viewer.tsx"))).toBe("");
      expect(scan.load(join(root, "modules", "sample", "viewer.tsx"))).toBeNull();
      expect(scan.load(join(root, "viewer", "modules.ts"))).toBeNull();
      expect(scan.load(join(thicket, "viewer.tsx"))).toBe("");
      expect(scan.load(join(fernery, "viewer.tsx"))).toBeNull();
      // A file that does not parse in a folder no module of the list is in is not a module's: left to Vite.
      writeFileSync(join(root, "..", "stray.tsx"), UNPARSABLE);
      expect(scan.load(join(root, "..", "stray.tsx"))).toBeNull();
      expect(pluginsFor(root).scan.load(join(thicket, "viewer.tsx"))).toBeNull();
    });
  });

  it("loads the page half of a module kept in a folder of its own beside the checkout, by the id its package.json names, with the checkout's own", async () => {
    const loaded = await inCheckout({ sample: {} }, (root) => moduleViewers(root, { sample: true, thicket: true }, [keptBeside(root, "thicket")]));
    expect(loaded).toEqual([
      { id: "sample", viewer: { aspects: [{ key: "sample" }], views: [] } },
      { id: "thicket", viewer: { aspects: [{ key: "thicket" }], views: [] } },
    ]);
  }, 30_000);

  // One kept beside whose package.json does not parse has no id of its own (installed.ts lists it as beside-1, broken):
  // its viewer.tsx is in the list all the same, and must not fail the list.
  it("serves one kept beside whose package.json does not parse as declaring nothing, the others as they are", async () => {
    const loaded = await inCheckout({ sample: {} }, (root) => moduleViewers(root, { "beside-1": true, sample: true }, [keptBeside(root, "thicket", { manifest: `{ "name": "life-archive-thicket", oops }\n` })]));
    expect(loaded).toEqual([
      { id: "beside-1", viewer: { aspects: [], views: [] } },
      { id: "sample", viewer: { aspects: [{ key: "sample" }], views: [] } },
    ]);
  }, 30_000);

  it("tells an on module whose viewer.tsx does not load, or declares no viewer, as failed, and loads every other", async () => {
    const loaded = await inCheckout(
      { broken: { viewer: UNPARSABLE }, empty: { viewer: "export const nothing = 1;\n" }, sample: {}, throws: { viewer: THROWS } },
      (root) => moduleViewers(root, { broken: true, empty: true, sample: true, throws: true }),
    );
    expect(loaded).toEqual([
      { id: "broken", failed: expect.any(String) },
      { id: "empty", failed: "its viewer.tsx has no default export of defineViewer's shape" },
      { id: "sample", viewer: { aspects: [{ key: "sample" }], views: [] } },
      { id: "throws", failed: "made-up failure" },
    ]);
  }, 30_000);
});
