// The environment the tests and the testing data are reckoned in, whatever the machine's is: the core's own list
// (coreTestEnv), and beside it each installed module's own, which the module keeps in its own folder
// (testing-data/env.json there: an object of names to words, the variables its tests run with), where it keeps its
// made-up settings too (testingSettings.ts). The modules are the server's own list (modules/installed.ts's
// installedModules: the checkout's, and each kept in a folder of its own beside it), as the made-up settings' are, so
// a run has the environment of every module its processes load and of no other: the root's run of every module the
// checkout has, a module's run from a folder of its own of that module and whatever the life archive it is joined to
// holds. So the core's list names no module's variable, and a checkout without a module has none of its environment.
//
// A module's file is read strictly, and a run is refused, in a sentence that names the file, where a module sets a
// variable the core's list sets (a module does not change the core's test environment) or two modules set one
// variable to two values (the tests run in one environment). It imports nothing that reads the settings:
// vitest.config.ts reads it before anything else is loaded.

import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installedModules, MODULES_BESIDE_ENV, MODULES_FOLDER_ENV } from "../modules/installed.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** A module's own test environment, from its folder: beside its made-up settings. */
export const MODULE_TESTING_ENV = "testing-data/env.json";

/**
 * The core's own list: the environment the tests, and every process they start, run in, whatever the machine's is,
 * with `settingsFile` the made-up settings (testingSettings.ts).
 */
export function coreTestEnv(settingsFile: string): Record<string, string> {
  return {
    // Left unset, the archive's address is the running server's (dataHome.ts), and any test whose CLI asks for the live
    // connectors' state would ask the real one. Nothing listens on port 1, and a test that starts a server names its own.
    LIFE_ARCHIVE_URL: "http://127.0.0.1:1",
    // Likewise the archive's folder: left unset it is the real one in the captain's copy, so it is one that cannot be made.
    LIFE_ARCHIVE_DATA: "/nonexistent/life-archive-data",
    // The core's made-up settings and each installed module's own section, as one file (testingSettings.ts).
    LIFE_ARCHIVE_SETTINGS: settingsFile,
    LIFE_ARCHIVE_MODEL: "sample-model",
    // Likewise Infinitary's command, which .env.local may name: no test's note reaches the real app.
    INFINITARY_AXI: "off",
    // Likewise the big local models' lock (modelTurn.ts): left unset it is the machine's in the captain's copy (its
    // .env.local), on which a test's stand-in model would wait behind the very test run it is part of. A file of the
    // tests' own instead, which runs at once share for a moment at most.
    MODELS_LOCK: join(tmpdir(), "life-archive-tests-models.lock"),
    // Every node a test starts strips the types of each .ts file it loads and compiles it again; Node's compile cache
    // keeps that work on disk, a run's processes sharing it, which takes about an eighth off a full run's CPU. Node
    // checks each entry against the file's content and keeps a folder for each Node version, so a cache left from an
    // older file is never used. It sits in this checkout's node_modules/.cache, which git ignores, and is rebuilt
    // whenever it is deleted.
    NODE_COMPILE_CACHE: TEST_COMPILE_CACHE,
  };
}

/** Node's compile cache for every process the tests start (coreTestEnv): this checkout's own, under node_modules/.cache. */
export const TEST_COMPILE_CACHE = join(ROOT, "node_modules", ".cache", "node-compile-cache");

/**
 * The names no module's file may set: the core's own list, and the two by which a run is told where its modules are
 * (installed.ts), which the test settings of a module kept beside the checkout set themselves.
 */
const CORE_NAMES: ReadonlySet<string> = new Set([...Object.keys(coreTestEnv("")), MODULES_FOLDER_ENV, MODULES_BESIDE_ENV]);

/** A variable's name as a shell takes one. */
const isName = (text: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(text);

/**
 * A module's own test environment as its file `file` holds it. Read strictly: throws a plain Error, naming the file
 * and what is wrong, for one that is not JSON, is no object, names what is no variable's name, or gives one anything
 * but words (a number or a switch is written as its words: "3", "off").
 */
export function readTestingEnv(file: string): Record<string, string> {
  const shape = `write it as an object of the variables that module's tests run with, each a name and its words, such as { "TIDE_STATION": "made-up" }`;
  let written: unknown;
  try {
    written = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} cannot be read as JSON (${(error as Error).message}): ${shape}.`);
  }
  if (typeof written !== "object" || written === null || Array.isArray(written)) throw new Error(`${file} holds no object: ${shape}.`);
  for (const [name, value] of Object.entries(written)) {
    if (!isName(name)) throw new Error(`${file} names ${JSON.stringify(name)}, which is no variable's name (letters, digits and _, no digit first): ${shape}.`);
    if (typeof value !== "string") throw new Error(`${file} gives ${name} ${JSON.stringify(value)}, where a variable's value is words: ${shape}.`);
  }
  return written as Record<string, string>;
}

/**
 * The own test environment of every module installed for the checkout at `root`, as one: each one's
 * MODULE_TESTING_ENV, where it keeps one, in the ids' order. `beside` are the folders of the modules kept beside the
 * checkout: those named for this checkout (installed.ts's besideFolders), unless given. Throws a plain
 * Error, in one sentence that names the file, for a file that does not read (readTestingEnv), a variable the core's
 * own list sets, and one two modules set to two values.
 */
export function modulesTestEnv(root = ROOT, beside?: readonly string[]): Record<string, string> {
  const env: Record<string, string> = {};
  const setBy = new Map<string, string>();
  for (const { folder } of installedModules(root, {}, beside)) {
    const file = join(folder, MODULE_TESTING_ENV);
    if (!existsSync(file)) continue;
    for (const [name, value] of Object.entries(readTestingEnv(file))) {
      if (CORE_NAMES.has(name)) throw new Error(`${file} sets ${name}, which the core's own test environment sets (server/fixtures/testingEnv.ts), and a module does not change the core's test environment: take ${name} out of that file.`);
      const first = setBy.get(name);
      if (first !== undefined && env[name] !== value) {
        throw new Error(`${file} sets ${name} to ${JSON.stringify(value)} and ${first} sets it to ${JSON.stringify(env[name])}, and the tests run in one environment, so two modules may not set one variable to two values: make the two agree, or give each a variable of its own.`);
      }
      env[name] = value;
      if (first === undefined) setBy.set(name, file);
    }
  }
  return env;
}
