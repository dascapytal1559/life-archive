// The modules' own test environment (testingEnv.ts): each installed module's testing-data/env.json gathered as one,
// read through the server's list of modules (one in the checkout's modules/ and one kept in a folder of its own beside
// it alike, and none of a folder that is no module), read strictly, and refused in a sentence that names the file
// where a module sets a variable of the core's own list or two modules set one variable to two values. A made-up
// checkout in a folder of the test's own.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { coreTestEnv, MODULE_TESTING_ENV, modulesTestEnv, readTestingEnv } from "./testingEnv.ts";

const base = mkdtempSync(join(tmpdir(), "life-archive-testing-env-test-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let made = 0;

/** A folder holding a package.json and, when given, a module's own test environment (an object, or the file's text). */
function folderWith(folder: string, packageJson: unknown, env?: unknown): string {
  mkdirSync(dirname(join(folder, MODULE_TESTING_ENV)), { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify(packageJson));
  if (env !== undefined) writeFileSync(join(folder, MODULE_TESTING_ENV), typeof env === "string" ? env : JSON.stringify(env));
  return folder;
}

/** A made-up checkout whose modules/ holds a module for each of `modules`, by id, with that test environment (none for undefined). */
function checkout(modules: Record<string, unknown>): string {
  const root = join(base, `checkout-${++made}`);
  mkdirSync(join(root, "modules"), { recursive: true });
  for (const [id, env] of Object.entries(modules)) folderWith(join(root, "modules", id), { name: `life-archive-${id}`, lifeArchive: true }, env);
  return root;
}

describe("the modules' own test environment", () => {
  it("is each installed module's own file as one, and nothing for a module that keeps none", () => {
    const root = checkout({ hedgerow: { HEDGEROW_CUT: "late", HEDGEROW_HEIGHT: "2" }, rockery: undefined, orchard: { ORCHARD_ROWS: "" } });
    expect(modulesTestEnv(root)).toEqual({ HEDGEROW_CUT: "late", HEDGEROW_HEIGHT: "2", ORCHARD_ROWS: "" });
    expect(modulesTestEnv(checkout({}))).toEqual({});
  });

  it("holds none of a folder that is no module, though it keeps such a file", () => {
    const root = checkout({ hedgerow: { HEDGEROW_CUT: "late" } });
    folderWith(join(root, "modules", "leftovers"), { name: "leftovers" }, { STRAY: "yes" });
    expect(modulesTestEnv(root)).toEqual({ HEDGEROW_CUT: "late" });
  });

  it("holds that of a module kept beside the checkout, beside the checkout's own", () => {
    const root = checkout({ hedgerow: { HEDGEROW_CUT: "late" } });
    const thicket = folderWith(join(base, "a clone of thicket"), { name: "@someone/life-archive-thicket", lifeArchive: true }, { THICKET_PATHS: "3" });
    expect(modulesTestEnv(root, [thicket])).toEqual({ HEDGEROW_CUT: "late", THICKET_PATHS: "3" });
  });

  it("lets two modules set one variable to the same words", () => {
    expect(modulesTestEnv(checkout({ hedgerow: { GARDEN_ZONE: "Australia/Hobart" }, orchard: { GARDEN_ZONE: "Australia/Hobart" } }))).toEqual({ GARDEN_ZONE: "Australia/Hobart" });
  });

  it("refuses two modules that set one variable to two values, naming both files", () => {
    const root = checkout({ hedgerow: { GARDEN_ZONE: "Australia/Hobart" }, orchard: { GARDEN_ZONE: "Australia/Perth" } });
    const [first, second] = ["hedgerow", "orchard"].map((id) => join(root, "modules", id, MODULE_TESTING_ENV));
    expect(() => modulesTestEnv(root)).toThrow(
      `${second} sets GARDEN_ZONE to "Australia/Perth" and ${first} sets it to "Australia/Hobart", and the tests run in one environment, so two modules may not set one variable to two values: make the two agree, or give each a variable of its own.`,
    );
  });

  it("refuses a module's variable that the core's own list sets, or that says where a run's modules are", () => {
    for (const name of [...Object.keys(coreTestEnv("/made-up/settings.json")), "LIFE_ARCHIVE_MODULES", "LIFE_ARCHIVE_MODULES_BESIDE"]) {
      const root = checkout({ hedgerow: { [name]: "its own" } });
      expect(() => modulesTestEnv(root)).toThrow(
        `${join(root, "modules", "hedgerow", MODULE_TESTING_ENV)} sets ${name}, which the core's own test environment sets (server/fixtures/testingEnv.ts), and a module does not change the core's test environment: take ${name} out of that file.`,
      );
    }
  });

  it("is read strictly: a file that is not JSON, no object, no variable's name or no words is refused by name", () => {
    const shape = `write it as an object of the variables that module's tests run with, each a name and its words, such as { "TIDE_STATION": "made-up" }.`;
    const file = (env: unknown): string => join(folderWith(join(base, `module-${++made}`), { name: "life-archive-hedgerow", lifeArchive: true }, env), MODULE_TESTING_ENV);
    const [notJson, list, badName, number, nothing] = [file("{ HEDGEROW_CUT: late }"), file(["HEDGEROW_CUT"]), file({ "HEDGEROW-CUT": "late" }), file({ HEDGEROW_HEIGHT: 2 }), file({ HEDGEROW_CUT: null })];
    expect(() => readTestingEnv(notJson)).toThrow(new RegExp(`^${notJson.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} cannot be read as JSON \\(.+\\): write it as an object`));
    expect(() => readTestingEnv(list)).toThrow(`${list} holds no object: ${shape}`);
    expect(() => readTestingEnv(badName)).toThrow(`${badName} names "HEDGEROW-CUT", which is no variable's name (letters, digits and _, no digit first): ${shape}`);
    expect(() => readTestingEnv(number)).toThrow(`${number} gives HEDGEROW_HEIGHT 2, where a variable's value is words: ${shape}`);
    expect(() => readTestingEnv(nothing)).toThrow(`${nothing} gives HEDGEROW_CUT null, where a variable's value is words: ${shape}`);
    // And so is a checkout whose module keeps one: nothing of it is half read.
    const root = checkout({ hedgerow: { HEDGEROW_HEIGHT: 2 } });
    expect(() => modulesTestEnv(root)).toThrow(`${join(root, "modules", "hedgerow", MODULE_TESTING_ENV)} gives HEDGEROW_HEIGHT 2`);
  });
});
