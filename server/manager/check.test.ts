// Whether a module would run on this life archive (check.ts): its two gates on made-up modules, what the command
// prints, and the three the stage is held to, written into a temporary checkout and checked for real by this
// checkout's own TypeScript: one in range that compiles, one out of range, and one in range that does not compile.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SDK_MAJOR, SDK_VERSION } from "../../src/sdkVersion.ts";
import { parseRange } from "../../src/versionRange.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "../modules/installed.ts";
import { REPO } from "../dataHome.ts";
import { installedModules, MODULES_DIR, type BrokenModule, type FoundModule } from "../modules/installed.ts";
import { checkModule, checkText, passed } from "./check.ts";
import type { Typechecked } from "./typecheck.ts";

const found = (id: string, sdk?: string, version?: string): FoundModule => ({ id, folder: `/made-up/modules/${id}`, mark: "ready", lines: {}, ...(sdk ? { sdk: parseRange(sdk)! } : {}), ...(version ? { version } : {}) });
const compiles = (): Typechecked => ({ ok: true, output: "", seconds: 0.44 });

describe("the two gates", () => {
  it("pass a module that says a range this SDK is in and compiles, saying both", () => {
    const checked = checkModule(found("pond", "^1.0.0", "1.2.0"), { sdk: "1.4.0", compile: compiles });
    expect(checked).toEqual({ id: "pond", version: "1.2.0", runsHere: { pass: true, words: "it says SDK ^1.0.0, and this life archive's is 1.4.0" }, compiles: { pass: true, words: "in 0.4 s" } });
    expect(passed(checked)).toBe(true);
  });

  it("stop at the first for one outside its range, with the loader's own sentence, and never try the second", () => {
    let tried = 0;
    const checked = checkModule(found("pond", "^2.0.0"), { sdk: "1.4.0", compile: () => (tried++, compiles()) });
    expect(checked.runsHere).toEqual({ pass: false, words: "/made-up/modules/pond/package.json says it runs on SDK ^2.0.0, and this life archive's SDK is 1.4.0: update the life archive" });
    expect(checked.compiles).toBeNull();
    expect(tried).toBe(0);
    expect(passed(checked)).toBe(false);
  });

  it("stop at the first for one whose manifest could not be read, with why", () => {
    const broken: BrokenModule = { id: "pond", folder: "/made-up/modules/pond", stage: "manifest", problem: "/made-up/modules/pond/package.json could not be read" };
    expect(checkModule(broken, { compile: compiles })).toEqual({ id: "pond", runsHere: { pass: false, words: broken.problem }, compiles: null });
  });

  it("pass the first for one that says no range, taken as written for this SDK and told so, and still try the second", () => {
    const checked = checkModule(found("pond"), { sdk: "1.4.0", compile: compiles });
    expect(checked.runsHere.pass).toBe(true);
    expect(checked.runsHere.words).toMatch(/^it says no range of the SDK's versions it runs on, so it is taken as written for this one, 1\.4\.0/);
    expect(checked.compiles?.pass).toBe(true);
  });

  it("fail the second for one that does not compile, with TypeScript's own lines, typechecking its folder against the checkout", () => {
    const asked: Array<{ root: string; include: readonly string[] }> = [];
    const output = "modules/pond/module.ts(2,24): error TS2305: Module has no exported member 'gardenHose'.";
    const checked = checkModule(found("pond", "^1.0.0"), { root: "/made-up/", sdk: "1.4.0", compile: (what) => (asked.push(what), { ok: false, output, seconds: 0.5 }) });
    expect(asked).toEqual([{ root: "/made-up/", include: ["/made-up/modules/pond"] }]);
    expect(checked.compiles).toEqual({ pass: false, words: "TypeScript refuses it, in 0.5 s", output });
    expect(passed(checked)).toBe(false);
  });

  it("say to install the life archive when TypeScript cannot find the SDK by its name: the checkout has no link to itself, and the module is not at fault", () => {
    const output = "modules/pond/module.ts(2,30): error TS2307: Cannot find module 'life-archive/sdk/server.ts' or its corresponding type declarations.";
    const checked = checkModule(found("pond", "^1.20.0"), { root: "/made-up/", sdk: "1.20.0", compile: () => ({ ok: false, output, seconds: 0.5 }) });
    expect(checked.compiles).toEqual({
      pass: false,
      words: "TypeScript cannot find the SDK by its name (life-archive/sdk/…): run npm install at the life archive's root, which links it, then check again, in 0.5 s",
      output,
    });
    // A package of the module's own it cannot find is the module's to mend.
    const other = checkModule(found("pond", "^1.20.0"), { root: "/made-up/", sdk: "1.20.0", compile: () => ({ ok: false, output: "error TS2307: Cannot find module 'life-archive-charts'.", seconds: 0.5 }) });
    expect(other.compiles?.words).toBe("TypeScript refuses it, in 0.5 s");
  });
});

describe("a module whose listed packages are not installed", () => {
  let root: string;
  const put = (path: string, content: unknown): void => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  };
  const at = (id: string): FoundModule => ({ id, folder: join(root, MODULES_DIR, id), mark: "ready", lines: {} });
  const refused = (): Typechecked => ({ ok: false, output: "modules/orchard/server/press.ts(1,22): error TS2307: Cannot find module 'ladder' or its corresponding type declarations.", seconds: 0.5 });

  beforeAll(() => {
    // A made-up checkout: the pond is one of the root's workspaces, the orchard a first-party module that is none
    // (its packages in its own folder), the heron a private module. Each lists a package; only the pond's is installed.
    root = mkdtempSync(join(tmpdir(), "life-archive-module-check-packages-"));
    put("package.json", { name: "made-up-core", workspaces: ["modules/pond", "modules/reed"] });
    writeFileSync(join(root, FIRST_PARTY_FILE), firstPartyText(["orchard", "pond", "reed"]));
    put("modules/pond/package.json", { name: "life-archive-pond", lifeArchive: true, dependencies: { lantern: "^1.0.0" } });
    put("node_modules/lantern/package.json", { version: "1.0.0" });
    put("modules/orchard/package.json", { name: "life-archive-orchard", lifeArchive: true, dependencies: { ladder: "^2.0.0", "@grove/press": "^1.0.0" } });
    put("modules/reed/package.json", { name: "life-archive-reed", lifeArchive: true, dependencies: { kettle: "^1.0.0" } });
    put("modules/heron/package.json", { name: "life-archive-heron", lifeArchive: true, dependencies: { trowel: "^1.0.0" } });
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("is told so first where it does not compile, in one sentence with the command that installs them, before TypeScript's own lines", () => {
    const checked = checkModule(at("orchard"), { root, sdk: "1.4.0", compile: refused });
    expect(checked.compiles).toEqual({
      pass: false,
      words: "install its packages, then check again: its package.json lists @grove/press and ladder, which are not installed where its code would find them: npm install at the root installs the packages of each module the root's package.json names among its workspaces, and any other module installs its own in its folder (npm install --ignore-scripts --legacy-peer-deps there). Until then TypeScript refuses it, in 0.5 s",
      output: refused().output,
    });
    expect(checkText([checked]).split("\n").slice(0, 4)).toEqual([
      "orchard",
      "  says it runs here  yes: it says no range of the SDK's versions it runs on, so it is taken as written for this one, 1.4.0 (docs/modules.md's \"The SDK's version\")",
      `  compiles here      no: ${checked.compiles!.words}`,
      `    ${refused().output}`,
    ]);
    // A workspace of the root's is installed by the root's install; any other module in its own folder.
    expect(checkModule(at("reed"), { root, compile: refused }).compiles?.words).toBe("install its packages, then check again: its package.json lists kettle, which is not installed where its code would find it: npm install at the root installs the packages of each module the root's package.json names among its workspaces. Until then TypeScript refuses it, in 0.5 s");
    expect(checkModule(at("heron"), { root, compile: refused }).compiles?.words).toBe(
      "install its packages, then check again: its package.json lists trowel, which is not installed where its code would find it: npm install at the root installs the packages of each module the root's package.json names among its workspaces, and any other module installs its own in its folder (npm install --ignore-scripts --legacy-peer-deps there). Until then TypeScript refuses it, in 0.5 s",
    );
  });

  it("is not said of one whose packages are installed, which TypeScript refuses for its own code, nor of one that compiles", () => {
    expect(checkModule(at("pond"), { root, compile: refused }).compiles?.words).toBe("TypeScript refuses it, in 0.5 s");
    put("modules/orchard/node_modules/ladder/package.json", { version: "2.0.0" });
    put("modules/orchard/node_modules/@grove/press/package.json", { version: "1.0.0" });
    expect(checkModule(at("orchard"), { root, compile: refused }).compiles?.words).toBe("TypeScript refuses it, in 0.5 s");
    expect(checkModule(at("heron"), { root, compile: compiles }).compiles).toEqual({ pass: true, words: "in 0.4 s" });
  });

  it("is told, of a module kept in a folder of its own outside the checkout, that the join installs them there: it finds a package in its own folder alone", () => {
    const beside = mkdtempSync(join(tmpdir(), "life-archive-module-check-beside-"));
    try {
      const folder = join(beside, "life-archive-moss");
      mkdirSync(folder);
      // Lantern is installed at the checkout's root, where a module outside it does not look.
      writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "life-archive-moss", lifeArchive: true, dependencies: { lantern: "^1.0.0" } }));
      expect(checkModule({ id: "moss", folder, mark: "ready", lines: {} }, { root, compile: refused }).compiles?.words).toBe(
        `install its packages, then check again: its package.json lists lantern, which is not installed where its code would find it: a module kept in a folder of its own has its packages installed there by the join (node ${join(root, "tools/module/cli.ts")} link, run in that folder). Until then TypeScript refuses it, in 0.5 s`,
      );
    } finally {
      rmSync(beside, { recursive: true, force: true });
    }
  });
});

describe("what the check prints", () => {
  const pond = checkModule(found("pond", "^1.0.0", "1.2.0"), { sdk: "1.4.0", compile: compiles });
  const later = checkModule(found("herb-bed", "^2.0.0", "2.0.0"), { sdk: "1.4.0", compile: compiles });
  const moss = checkModule(found("moss", "^1.0.0"), { sdk: "1.4.0", compile: () => ({ ok: false, output: "modules/moss/module.ts(2,24): error TS2305: no exported member 'gardenHose'.\nmodules/moss/module.ts(3,1): error TS2769: No overload matches this call.", seconds: 0.5 }) });

  it("is each module with its two gates, TypeScript's lines under one that does not compile, and how many would not run", () => {
    expect(checkText([pond, later, moss])).toBe(
      [
        "pond 1.2.0",
        "  says it runs here  yes: it says SDK ^1.0.0, and this life archive's is 1.4.0",
        "  compiles here      yes: in 0.4 s",
        "herb-bed 2.0.0",
        "  says it runs here  no: /made-up/modules/herb-bed/package.json says it runs on SDK ^2.0.0, and this life archive's SDK is 1.4.0: update the life archive",
        "  compiles here      not tried",
        "moss",
        "  says it runs here  yes: it says SDK ^1.0.0, and this life archive's is 1.4.0",
        "  compiles here      no: TypeScript refuses it, in 0.5 s",
        "    modules/moss/module.ts(2,24): error TS2305: no exported member 'gardenHose'.",
        "    modules/moss/module.ts(3,1): error TS2769: No overload matches this call.",
        "",
        "2 of the 3 checked would not run on this life archive: herb-bed, moss.",
        "",
      ].join("\n"),
    );
  });

  it("says so when every one would run, and when there is none", () => {
    expect(checkText([pond])).toMatch(/\n\nEvery module checked would run on this life archive \(1\)\.\n$/);
    expect(checkText([])).toBe("No module is installed here.\n");
  });
});

describe("three made-up modules in a checkout, checked for real", () => {
  let root: string;
  /** A module in the temporary checkout: its manifest and a module.ts that imports this checkout's SDK, as one under modules/ does by a relative path. */
  const install = (id: string, sdk: string, code: string) => {
    const folder = join(root, MODULES_DIR, id);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "package.json"), JSON.stringify({ name: `life-archive-${id}`, private: true, version: "1.0.0", lifeArchive: { sdk } }));
    writeFileSync(join(folder, "module.ts"), `import { defineModule${code.includes("gardenHose") ? ", gardenHose" : ""} } from ${JSON.stringify(join(REPO, "sdk/server.ts"))};\n${code}\n`);
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "life-archive-module-check-"));
    install("pond", `^${SDK_VERSION}`, `export default defineModule({ id: "pond" });`);
    install("herb-bed", `^${SDK_MAJOR + 1}.0.0`, `export default defineModule({ id: "herb-bed" });`);
    install("moss", `^${SDK_MAJOR}.0.0`, `gardenHose();\nexport default defineModule({ id: "moss" });`);
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("passes the one in range that compiles, stops the one out of range at its range, and fails the one in range that does not compile", () => {
    const checked = installedModules(root).map((module) => checkModule(module));
    expect(checked.map((module) => [module.id, module.version, module.runsHere.pass, module.compiles?.pass ?? null])).toEqual([
      ["herb-bed", "1.0.0", false, null],
      ["moss", "1.0.0", true, false],
      ["pond", "1.0.0", true, true],
    ]);
    expect(checked[0]!.runsHere.words).toContain(`says it runs on SDK ^${SDK_MAJOR + 1}.0.0, and this life archive's SDK is ${SDK_VERSION}: update the life archive`);
    expect(checked[1]!.compiles?.output).toMatch(/module\.ts\(\d+,\d+\): error TS\d+: .*gardenHose/);
    expect(checked.map(passed)).toEqual([false, false, true]);
  }, 60_000);
});
