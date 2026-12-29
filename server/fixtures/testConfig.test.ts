// The tests' settings (testConfig.ts): the one source the root's vitest.config.ts reads, the settings made for a
// made-up module inside a made-up checkout's modules/ and for one kept in a folder of its own beside it, each with the
// own test environment of the modules installed for the run under the core's list (testingEnv.ts), and each refusal a
// folder not joined to the checkout gets before a test runs.

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Reporter } from "vitest/node";
import { HEAVY_FILE_COUNT } from "../../tools/tests/heavyTests.ts";
import { lockTool } from "../fileLock.ts";
import { LINE_PLACE_ENV, LOCK_ENV, LOCK_OFF, takeHeavyLock } from "../heavyLock.ts";
import rootConfig from "../../vitest.config.ts";
import { REPO } from "../dataHome.ts";
import { MODULE_VIEWERS } from "../moduleList.ts";
import { MODULES_BESIDE_ENV } from "../modules/installed.ts";
import { coreTest, joinProblem, moduleTestSettings, SETUP_FILE } from "./testConfig.ts";
import { coreTestEnv, modulesTestEnv, TEST_COMPILE_CACHE } from "./testingEnv.ts";
import { testingSettingsFile } from "./testingSettings.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-test-config-")));
afterAll(() => rmSync(PLACE, { recursive: true, force: true }));

/** Writes `files` (a JSON file's object, or a file's text) under `folder`. */
function write(folder: string, files: Record<string, unknown>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return folder;
}

let made = 0;

/** A made-up checkout: its root lists trowel and lantern, both installed, and its modules/ holds the pond module, with made-up settings and a test environment of its own. */
const checkout = (): string =>
  write(join(PLACE, `checkout-${++made}`), {
    "package.json": { name: "life-archive", dependencies: { "life-archive": "file:.", trowel: "^1.0.0", lantern: "^1.0.0" } },
    "node_modules/trowel/package.json": { name: "trowel", version: "1.0.0" },
    "node_modules/lantern/package.json": { name: "lantern", version: "1.0.0" },
    "testing-data/settings.json": { timeZone: "Australia/Melbourne" },
    "modules/pond/package.json": { name: "life-archive-pond", lifeArchive: true },
    "modules/pond/viewer.tsx": "export default {};\n",
    "modules/pond/testing-data/settings.json": { depth: 2 },
    "modules/pond/testing-data/env.json": { POND_WEATHER: "still" },
  });

/** A made-up module, herb-bed, kept in a folder of its own outside every checkout, named as its clone would be. */
const beside = (files: Record<string, unknown> = {}): string =>
  write(join(PLACE, `beside-${++made}`, "life-archive-herb-bed"), {
    "package.json": { name: "life-archive-herb-bed", lifeArchive: true },
    "viewer.tsx": "export default {};\n",
    "testing-data/settings.json": { rows: 3 },
    "testing-data/env.json": { HERB_BED_SEASON: "spring" },
    ...files,
  });

/** A link named `name` in `folder`'s node_modules that leads to `to`. */
function linked(folder: string, name: string, to: string): void {
  mkdirSync(dirname(join(folder, "node_modules", name)), { recursive: true });
  symlinkSync(to, join(folder, "node_modules", name));
}

/** The page's list of module viewers a config's plugin serves, as text. */
function viewersOf(settings: { plugins: unknown[] }): string {
  const plugin = settings.plugins[0] as { resolveId: (source: string) => string | null; load: (id: string) => string | null };
  return plugin.load(plugin.resolveId(MODULE_VIEWERS)!)!;
}

describe("the tests' settings", () => {
  it("are one source: the root's vitest.config.ts runs on what coreTest gives, the made-up addresses and the setup file by its full path among it", () => {
    const { include, ...shared } = (rootConfig as { test: Record<string, unknown> }).test;
    expect(shared).toEqual(coreTest(testingSettingsFile(), modulesTestEnv()));
    expect(include).toContain("modules/*/**/*.test.{ts,tsx}");
    expect(coreTest("/made-up/settings.json").env).toEqual(coreTestEnv("/made-up/settings.json"));
    expect(coreTestEnv("/made-up/settings.json")).toMatchObject({ LIFE_ARCHIVE_SETTINGS: "/made-up/settings.json", LIFE_ARCHIVE_DATA: "/nonexistent/life-archive-data", LIFE_ARCHIVE_URL: "http://127.0.0.1:1" });
    // Every process a test starts keeps Node's compile cache in this checkout's node_modules/.cache, which git ignores.
    expect(coreTestEnv("/made-up/settings.json").NODE_COMPILE_CACHE).toBe(join(REPO, "node_modules", ".cache", "node-compile-cache"));
    expect(process.env.NODE_COMPILE_CACHE).toBe(TEST_COMPILE_CACHE);
    // The installed modules' own environment is laid under the core's list, which wins where a caller hands it one of its names.
    expect(coreTest("/made-up/settings.json", { POND_WEATHER: "still", LIFE_ARCHIVE_URL: "http://elsewhere.invalid" }).env).toEqual({ POND_WEATHER: "still", ...coreTestEnv("/made-up/settings.json") });
    // This very run has what vitest.config.ts made of the two: every variable of an installed module's, as its file says it.
    expect(process.env).toMatchObject(modulesTestEnv());
    expect(coreTest("/made-up/settings.json").setupFiles).toEqual([SETUP_FILE]);
    expect(SETUP_FILE).toMatch(/^\/.*\/server\/onSettings\.ts$/);
  });
});

describe("a module's test settings, made from its folder", () => {
  it("are the core's own with the module's tests, for a module in the checkout's modules/: nothing is kept beside", () => {
    const root = checkout();
    const folder = join(root, "modules", "pond");
    const settings = moduleTestSettings(folder, { root });
    const { include, env, ...shared } = settings.test;
    const { env: _, ...core } = coreTest(env.LIFE_ARCHIVE_SETTINGS!);
    expect(shared).toEqual(core);
    // The core's list, and the own environment of the one module the checkout has.
    expect(env).toEqual({ POND_WEATHER: "still", ...coreTestEnv(env.LIFE_ARCHIVE_SETTINGS!) });
    expect(env[MODULES_BESIDE_ENV]).toBeUndefined();
    expect(include).toEqual(["**/*.test.{ts,tsx}"]);
    expect(settings.root).toBe(folder);
    expect(settings.resolve.dedupe).toEqual(["lantern", "trowel"]);
    expect(settings.server.fs.allow).toEqual([root, folder]);
    // The made-up settings are the checkout's: the core's, and its own module's section.
    expect(JSON.parse(readFileSync(env.LIFE_ARCHIVE_SETTINGS!, "utf8"))).toEqual({ timeZone: "Australia/Melbourne", pond: { depth: 2 } });
    expect(viewersOf(settings)).toContain(JSON.stringify(join(folder, "viewer.tsx")));
  });

  it("name a module kept beside the checkout to the tests' processes, with the made-up settings and the page's list made for it, and let Vite serve its folder", () => {
    const root = checkout();
    const folder = beside();
    const settings = moduleTestSettings(folder, { root });
    const { env } = settings.test;
    expect(env[MODULES_BESIDE_ENV]).toBe(folder);
    // Its own environment, and that of the checkout's module, which the processes its tests start load too.
    expect(env).toEqual({ HERB_BED_SEASON: "spring", POND_WEATHER: "still", ...coreTestEnv(env.LIFE_ARCHIVE_SETTINGS!), [MODULES_BESIDE_ENV]: folder });
    expect(settings.test.setupFiles).toEqual([SETUP_FILE]);
    expect(settings.test.include).toEqual(["**/*.test.{ts,tsx}"]);
    expect(settings.root).toBe(folder);
    expect(settings.server.fs.allow).toEqual([root, folder]);
    // The checkout's own modules and the one kept beside it: a section each, and a page half each.
    expect(JSON.parse(readFileSync(env.LIFE_ARCHIVE_SETTINGS!, "utf8"))).toEqual({ timeZone: "Australia/Melbourne", "herb-bed": { rows: 3 }, pond: { depth: 2 } });
    expect(viewersOf(settings)).toContain(JSON.stringify(join(folder, "viewer.tsx")));
    expect(viewersOf(settings)).toContain(JSON.stringify(join(root, "modules", "pond", "viewer.tsx")));
  });

  it.skipIf(lockTool() === null)("make a run of the module's own wait its turn on the heavy-test lock, and hand what it starts the queue off", async () => {
    const root = checkout();
    const folder = join(root, "modules", "pond");
    const file = join(PLACE, "heavy.lock");
    vi.stubEnv(LOCK_ENV, file);
    // This run may have a place in Infinitary's line, in which the module's would not wait.
    vi.stubEnv(LINE_PLACE_ENV, "");
    const { plugins } = moduleTestSettings(folder, { root });
    expect(process.env[LOCK_ENV]).toBe(LOCK_OFF);
    vi.unstubAllEnvs();
    const reporters: Reporter[] = [];
    for (const plugin of plugins) (plugin as { configureVitest?: (run: unknown) => void }).configureVitest?.({ vitest: { config: { reporters } } });
    expect(reporters).toHaveLength(1);
    const held = await takeHeavyLock({ file, what: "another run", say: () => {} });
    const files = Array.from({ length: HEAVY_FILE_COUNT + 1 }, (_, i) => ({ moduleId: join(folder, `t${i}.test.ts`) }));
    let saidWaiting: () => void = () => {};
    const waiting = new Promise<boolean>((done) => (saidWaiting = () => done(true)));
    const said = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      if (String(line).startsWith("Waiting for")) saidWaiting();
    });
    const start = Promise.resolve(reporters[0]!.onTestRunStart!(files as never)).then(() => false);
    try {
      expect(await Promise.race([start, waiting])).toBe(true);
    } finally {
      await held!.release();
      await start;
      await reporters[0]!.onTestRunEnd!([], [], "passed");
      said.mockRestore();
    }
  });

  it("allow Vite a folder by the path it is named by and by its real one, where a link leads to it", () => {
    const root = checkout();
    const folder = beside();
    const through = join(dirname(dirname(folder)), `link-${++made}`);
    symlinkSync(folder, through);
    expect(moduleTestSettings(through, { root }).server.fs.allow).toEqual([root, through, folder]);
  });
});

describe("what stops a module's tests before any runs", () => {
  const again = (root: string, folder: string): string => `join it to the life archive again (node ${join(root, "tools/module/cli.ts")} link, run in ${folder})`;

  it("is nothing for a module in the checkout, and for one beside it joined by links: a link to the core's copy of a package is no copy", () => {
    const root = checkout();
    expect(joinProblem(join(root, "modules", "pond"), root)).toBeNull();
    const folder = beside();
    linked(folder, "life-archive", root);
    linked(folder, "trowel", join(root, "node_modules", "trowel"));
    expect(joinProblem(folder, root)).toBeNull();
  });

  it("is a folder outside the checkout with no link to the life archive", () => {
    const root = checkout();
    const folder = beside();
    expect(joinProblem(folder, root)).toBe(`${folder} has no link to the life archive it is kept beside (${join(folder, "node_modules/life-archive")}), by which its code and its tests find the SDK and the core's packages, so its tests are not run: ${again(root, folder)}.`);
  });

  it("is a link to the life archive that leads to another checkout than the one whose settings these are", () => {
    const [root, other] = [checkout(), checkout()];
    const folder = beside();
    linked(folder, "life-archive", other);
    expect(joinProblem(folder, root)).toBe(`${join(folder, "node_modules/life-archive")} leads to ${other}, another life archive than the one these test settings are of (${root}), so its tests are not run: ${again(root, folder)}.`);
    expect(joinProblem(folder, other)).toBeNull();
  });

  it("is a real copy of one of the core's packages under the module's own node_modules, at any depth, joined or in the checkout", () => {
    const root = checkout();
    const folder = beside({ "node_modules/trowel/package.json": { name: "trowel", version: "2.0.0" }, "node_modules/kettle/node_modules/lantern/package.json": { name: "lantern", version: "0.9.0" } });
    linked(folder, "life-archive", root);
    expect(joinProblem(folder, root)).toBe(
      `${folder} holds a copy of its own of lantern, trowel (node_modules/kettle/node_modules/lantern, 0.9.0; node_modules/trowel, 2.0.0), which the core provides and Node would load beside the core's own (a plain npm install there brings one), so its tests are not run: ${again(root, folder)}, which installs its packages with every script off and makes its links.`,
    );
    write(join(root, "modules", "pond"), { "node_modules/trowel/package.json": { name: "trowel", version: "2.0.0" } });
    expect(joinProblem(join(root, "modules", "pond"), root)).toMatch(/holds a copy of its own of trowel \(node_modules\/trowel, 2\.0\.0\)/);
  });
});
