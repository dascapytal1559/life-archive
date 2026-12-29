// The tests' settings, in one place: what every test of the core and of a module runs on, read by the root's
// vitest.config.ts and by the settings a module kept alone makes from its own folder (sdk/testConfig.ts hands
// moduleTestConfig on; a module's vitest.config.ts is two lines that call it). So a module's tests run from its own
// folder on what they run on in the checkout: the same made-up addresses and settings, the same setup file, the same
// workers and time-outs, the core's one copy of each package. The environment is the core's own list and, under it,
// each installed module's own, which the module keeps in its own folder (testingEnv.ts).
//
// A module's folder may be in the checkout's modules/ or a folder of its own beside the checkout. Beside it, the
// settings also name the module to the processes its tests start (installed.ts's MODULES_BESIDE_ENV, and the made-up
// settings file made for that list), let Vite serve the core's files and the module's, and give the page's list of
// modules the module too. And they refuse to run a test at all where the folder is not joined to this checkout, or
// holds a copy of its own of one of the core's packages (joinProblem): Vite would resolve each to one copy and hide
// what Node, which runs the server, would load.

import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";
import { corePackages, packagesOnce } from "../corePackages.ts";
import { REPO, sameFolder } from "../dataHome.ts";
import { coreCopiesIn } from "../manager/packagesOf.ts";
import { moduleList, pageModules } from "../moduleList.ts";
import { MODULES_BESIDE_ENV, MODULES_DIR } from "../modules/installed.ts";
import { coreLink, insideCheckout, joinCommand, joinedTo, realOf } from "../modules/joined.ts";
import { requirePinnedNode } from "../nodeVersion.ts";
import { heavyTests } from "../../tools/tests/heavyTests.ts";
import { coreTestEnv, modulesTestEnv } from "./testingEnv.ts";
import { testingSettingsFile } from "./testingSettings.ts";

/** The file every test's worker loads first, by its full path: the process's time zone, locale and phone country from the settings (server/onSettings.ts). */
export const SETUP_FILE = join(REPO, "server", "onSettings.ts");

/** The file vitest runs once before a run's first test file and after its last, by its full path: the run's folder (testRun.ts). */
export const RUN_SETUP_FILE = join(REPO, "server", "fixtures", "testRun.ts");

/**
 * The tests run with the modules beside the checkout that the environment names, never those .env.local keeps, which
 * are the real installation's: said in the environment as an empty list, so this process, which reads the modules to
 * set the tests up, and every process it starts read one list. Call it before any module is looked for.
 */
export function testModulesFromEnvironment(): void {
  process.env[MODULES_BESIDE_ENV] ??= "";
}

/**
 * The tests' settings but which tests are run (vitest's `test`), with `settingsFile` the made-up settings and `own`
 * the own test environment of the modules installed for the run (testingEnv.ts's modulesTestEnv; none, unless given),
 * which the core's own list is laid over.
 */
export function coreTest(settingsFile: string, own: Readonly<Record<string, string>> = {}) {
  return {
    // A page's component is tested in a `.test.tsx` that names its own environment (`// @vitest-environment jsdom`)
    // and starts from viewer/ui/testing/setup.ts; everything else runs in Node.
    environment: "node" as const,
    env: { ...own, ...coreTestEnv(settingsFile) },
    setupFiles: [SETUP_FILE],
    // The run's own folder, which its workers share for what is made once for the whole run (testRun.ts).
    globalSetup: [RUN_SETUP_FILE],
    // vitest gives every stylesheet as empty but those named here: one asked for as its text (`?raw`,
    // viewer/ui/testing/sheet.ts) is given whole.
    css: { include: [/[?&]raw\b/] },
    // Most tests here build a real archive, and many start processes of their
    // own (the archive's CLI, the SQL reader, git, restic), so a worker is
    // more than a core. vitest's default, a worker for every core but one,
    // took this 16-core Mac to a load of 15 on its own and 60 beside other
    // work, and tests timed out. Half the cores costs an idle run a few
    // seconds and a busy one runs in a third of the time.
    maxWorkers: "50%",
    // Time for a busy machine: beside 14 busy cores, tests that start node
    // processes took up to 8 s and mapFacts' beforeAll over 10 s, past
    // vitest's 5 s and 10 s. A test that needs more still says so itself.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  };
}

/** A module's test settings as vitest reads them: Vite's, with vitest's `test` among them. */
export interface ModuleTestSettings {
  /** The module's folder: what its tests are found from and run in. */
  readonly root: string;
  readonly plugins: Plugin[];
  readonly resolve: { readonly dedupe: string[] };
  readonly server: { readonly fs: { readonly allow: string[] } };
  readonly test: ReturnType<typeof coreTest> & { readonly include: string[] };
}

/**
 * The test settings of the module in `folder` on the checkout at `root`: the core's own (coreTest), with the module's
 * own tests, the page's list of modules (server/moduleList.ts) and Vite allowed the core's folder and the module's, by
 * the paths they are named by and their real ones. A module in the checkout's modules/ is found there by every
 * process, so nothing more is said; any other folder is one kept beside the checkout, and is named to the processes the
 * tests start (MODULES_BESIDE_ENV, that module alone, so a run does not turn on what else a shell names), with the
 * made-up settings and the modules' own test environment made for the checkout's modules and it.
 */
export function moduleTestSettings(folder: string, { root = REPO }: { root?: string } = {}): ModuleTestSettings {
  const at = resolve(folder);
  const beside = sameFolder(dirname(at), join(root, MODULES_DIR)) ? undefined : [at];
  const test = coreTest(testingSettingsFile(root, beside), modulesTestEnv(root, beside));
  return {
    root: at,
    // A module's run from its own folder takes its turn on the heavy-test lock, as the root's does.
    plugins: [moduleList(pageModules({ root, ...(beside ? { beside } : {}) })), heavyTests(root)],
    // A test, like a page, gets the core's copy of each of the core's packages (server/corePackages.ts). Vite finds
    // each from this folder, so beside the checkout it rests on the join's links.
    resolve: { dedupe: packagesOnce(root) },
    // A component's test (jsdom) is served its files by Vite, which refuses any outside the folders named here.
    server: { fs: { allow: [...new Set([resolve(root), realOf(root), at, realOf(at)])] } },
    test: {
      ...test,
      include: ["**/*.test.{ts,tsx}"],
      env: { ...test.env, ...(beside ? { [MODULES_BESIDE_ENV]: at } : {}) },
    },
  };
}

/**
 * Why the tests of the module in `folder` cannot be run on the checkout at `root`, in one sentence that says what to
 * do; null when they can. A folder outside the checkout must be joined to it: its own link to the life archive is
 * there, and leads to this checkout and no other. And no folder may hold a copy of its own of one of the core's
 * packages (a link to the core's copy is none): a plain `npm install` in a module's folder brings one, as a peer of a
 * package the module lists, and takes the join's links away.
 */
export function joinProblem(folder: string, root = REPO): string | null {
  const at = resolve(folder);
  const again = `join it to the life archive again (${joinCommand(root)}, run in ${at})`;
  if (!insideCheckout(at, root)) {
    const found = joinedTo(at);
    if (found === null) return `${at} has no link to the life archive it is kept beside (${coreLink(at)}), by which its code and its tests find the SDK and the core's packages, so its tests are not run: ${again}.`;
    if (found !== realOf(root)) return `${coreLink(at)} leads to ${found}, another life archive than the one these test settings are of (${resolve(root)}), so its tests are not run: ${again}.`;
  }
  const copies = coreCopiesIn(at, root, new Set(corePackages(root)));
  if (copies.length === 0) return null;
  const where = copies.flatMap((copy) => copy.copies.map(({ path, version }) => `${path}, ${version}`)).join("; ");
  return `${at} holds a copy of its own of ${copies.map((copy) => copy.name).join(", ")} (${where}), which the core provides and Node would load beside the core's own (a plain npm install there brings one), so its tests are not run: ${again}, which installs its packages with every script off and makes its links.`;
}

/**
 * A module's test settings, made from its folder (its vitest.config.ts gives `import.meta.dirname`): what
 * sdk/testConfig.ts hands on. It stops the run, saying why in a sentence, on another Node than the pinned one and on a
 * folder joinProblem refuses, before any test is run.
 */
export function moduleTestConfig(folder: string): Record<string, unknown> {
  requirePinnedNode();
  const problem = joinProblem(folder);
  if (problem !== null) {
    console.error(problem);
    process.exit(1);
  }
  testModulesFromEnvironment();
  return { ...moduleTestSettings(folder) };
}
