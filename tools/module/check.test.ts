// The check of a module kept in a folder of its own (check.ts), on the made-up module tide-pool
// (tools/module/tide-pool) copied to a temporary folder outside this checkout and
// joined to it: every part passing, and each part failing in turn, with what it prints; then the rules every module
// keeps, each broken in turn by a file of the folder's own and let by, where a list can, by the list in the folder. The
// links in the copy's node_modules lead into this checkout, which is only read.

import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { checkFolder, checkLines, folderPassed } from "./check.ts";
import { FolderRefused } from "./folder.ts";
import { link } from "./link.ts";

const PLACE = realpathSync(mkdtempSync(join(tmpdir(), "life-archive-module-check-")));
afterAll(() => rmSync(PLACE, { recursive: true, force: true }));

let made = 0;

/** The tide pool in a folder of its own, joined to this checkout, with `manifest` over its package.json's lifeArchive and `files` beside its own. */
function tidePool(manifest: Record<string, unknown> = {}, files: Record<string, string> = {}): string {
  const folder = join(PLACE, `beside-${++made}`, "life-archive-tide-pool");
  cpSync(join(REPO, "tools/module/tide-pool"), folder, { recursive: true });
  const own = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { lifeArchive: Record<string, unknown> };
  writeFileSync(join(folder, "package.json"), `${JSON.stringify({ ...own, lifeArchive: { ...own.lifeArchive, ...manifest } }, null, 2)}\n`);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(folder, path), text);
  expect(link(folder, { offline: true }).problems.filter((problem) => !problem.includes("kettle"))).toEqual([]);
  return folder;
}

describe("the check of a module in a folder of its own", () => {
  it("passes a joined module at every part", () => {
    const folder = tidePool();
    // The join wrote the settings file that imports sdk/testConfig.ts.
    expect(readFileSync(join(folder, "vitest.config.ts"), "utf8")).toContain("life-archive/sdk/testConfig.ts");
    const said = checkFolder(folder);
    expect(folderPassed(said)).toBe(true);
    expect(said.checked).toMatchObject({ id: "tide-pool", version: "1.0.0", runsHere: { pass: true }, compiles: { pass: true } });
    expect(said.packages.pass).toBe(true);
    const lines = checkLines(said);
    expect(lines[0]).toBe("tide-pool 1.0.0");
    expect(lines[1]).toBe(`  says it runs here  yes: it says SDK ^5.0.0, and this life archive's is ${SDK_VERSION}`);
    expect(lines[2]).toMatch(/^ {2}compiles here {6}yes: in \d+\.\d s$/);
    expect(lines[3]).toBe("  its packages       yes: it lists each package it uses once, where it belongs, each is installed where its code would find it, and it brings no copy of one of the core's.");
    expect(lines.slice(4, 10)).toEqual([
      "  its files' size    yes: every code file is within 1000 lines, or within its ceiling in its oversized-files.json",
      "  its style tokens   yes: every stylesheet draws with the tokens, or bypasses them no more than its ceiling in its token-bypasses.json",
      "  its touch sizes    yes: no stylesheet sizes a box by the pointer (a touch screen's controls are drawn as a desk's), but what its touch-sizes.json lists",
      "  the seam           yes: its pages reach the UI library through the seam alone, and write no widget's role by hand beyond its widget-roles.json",
      "  its rewards        yes: it uses the reward register nowhere but where its feel-rewards.json names a reward",
      "  the machine        yes: it runs no macOS program without asking the platform, none of the core's, and no test starts a program a machine may not have, but what its machine-exceptions.json lets by",
    ]);
    // The tide pool is no module of this project's own, so no licence and no pin are asked of it; the join wrote its settings.
    expect(lines[10]).toBe("  what it carries    yes: no licence (asked of this project's own modules alone), no .node-version (asked of this project's own modules alone) and settings that take the SDK's (tsconfig.json, vitest.config.ts)");
    expect(lines.slice(11)).toEqual(["", "tide-pool would run on this life archive."]);
  });

  it("holds the folder's own files to the rules every module keeps, by the lists in the folder, and says each by its own path", () => {
    // The library's name, put together here so this file's own text imports nothing of it.
    const library = ["@ui", "sdk"].join("-");
    const compile = () => ({ ok: true, output: "", seconds: 0 });
    const folder = tidePool({}, {
      "long.ts": "export {};\n".repeat(1001),
      "loud.css": ".loud { color: #fff }\n",
      "bounce.css": ".bounce { transition-timing-function: var(--c-ease-reward) }\n",
      "finger.css": "@media (pointer: coarse) { .finger { min-height: 44px } }\n",
      "reach.ts": `import "${library}/core";\n`,
      // Put together here too, so the machine check does not read this test as one that starts the program.
      "keys.ts": `await run("${["/usr/bin", "security"].join("/")}", ["-i"]);\n`,
      // What its own .gitignore leaves out is no file of its repository, and is not read.
      ".gitignore": "node_modules/\n/scratch.ts\n",
      "scratch.ts": "export {};\n".repeat(2000),
    });
    const broken = checkFolder(folder, { compile });
    expect(folderPassed(broken)).toBe(false);
    expect(broken.rules["its files' size"]).toMatchObject({ pass: false, words: "a problem", output: expect.stringMatching(/^long\.ts has 1001 lines, over the 1000-line limit: /) });
    expect(broken.rules["its style tokens"]).toMatchObject({ pass: false, output: expect.stringMatching(/^loud\.css has 1 declaration that bypass the tokens: /) });
    expect(broken.rules["its touch sizes"]).toMatchObject({ pass: false, output: expect.stringMatching(/^finger\.css:1 sets min-height of `\.finger` by the pointer \(@media \(pointer: coarse\)\): /) });
    expect(broken.rules["the seam"]).toMatchObject({ pass: false, output: expect.stringMatching(new RegExp(`^reach\\.ts imports ${library}/core: only the seam \\(viewer/ui/\\) imports the library`)) });
    expect(broken.rules["its rewards"]).toMatchObject({ pass: false, output: expect.stringMatching(/^bounce\.css uses the reward register at line 1 \(--c-ease-reward\), and feel-rewards\.json names no reward there\. /) });
    expect(broken.rules["the machine"]).toMatchObject({ pass: false, words: "2 problems", output: expect.stringMatching(/^keys\.ts runs a macOS program \(1: security\) without asking the platform: .*\nkeys\.ts runs 1: security itself: /) });
    expect(checkLines(broken).at(-1)).toBe("tide-pool would run on this life archive, but breaks a rule every module keeps: see its files' size, its style tokens, its touch sizes, the seam, its rewards, the machine.");

    // Its own lists let by what they name, by its path from its own folder; no list lets an import of the library by.
    writeFileSync(join(folder, "oversized-files.json"), `${JSON.stringify({ "long.ts": 1001 })}\n`);
    writeFileSync(join(folder, "token-bypasses.json"), `${JSON.stringify({ "loud.css": 1 })}\n`);
    writeFileSync(join(folder, "touch-sizes.json"), `${JSON.stringify({ "finger.css": { why: "a made-up reason", sets: [".finger { min-height }"] } })}\n`);
    writeFileSync(join(folder, "feel-rewards.json"), `${JSON.stringify([{ file: "bounce.css", action: "a made-up reward", approved: "2026-11-20", words: "made-up words", uses: ["--c-ease-reward"] }])}\n`);
    writeFileSync(join(folder, "machine-exceptions.json"), `${JSON.stringify({ "keys.ts": { rules: ["unasked", "moduleCalls"], why: "a made-up reason" } })}\n`);
    const listed = checkFolder(folder, { compile });
    expect([listed.rules["its files' size"].pass, listed.rules["its style tokens"].pass, listed.rules["its touch sizes"].pass, listed.rules["its rewards"].pass, listed.rules["the machine"].pass, listed.rules["the seam"].pass]).toEqual([true, true, true, true, true, false]);
    expect(folderPassed(listed)).toBe(false);
    expect(checkLines(listed).at(-1)).toBe("tide-pool would run on this life archive, but breaks a rule every module keeps: see the seam.");

    // A list's entry nothing needs any more fails, as it does in the repository's own check.
    rmSync(join(folder, "long.ts"));
    expect(checkFolder(folder, { compile }).rules["its files' size"].output).toBe("long.ts is no longer a code file in the repository: remove it from oversized-files.json.");
  });

  it("fails one that does not say it runs here, and tries none of its code", () => {
    const said = checkFolder(tidePool({ sdk: "^6.0.0" }));
    expect(folderPassed(said)).toBe(false);
    expect(said.checked.runsHere.pass).toBe(false);
    expect(said.checked.compiles).toBeNull();
    const lines = checkLines(said);
    expect(lines[1]).toMatch(/^ {2}says it runs here {2}no: .*package\.json says it runs on SDK \^6\.0\.0, and this life archive's SDK is /);
    expect(lines[2]).toBe("  compiles here      not tried");
    // The rules are held all the same: they read its files, and run none of its code.
    expect(lines[4]).toMatch(/^ {2}its files' size {4}yes: /);
    expect(lines.at(-1)).toBe("tide-pool would not run on this life archive as it is: see says it runs here, compiles here.");
  });

  it("fails one whose code does not compile against this core, in TypeScript's own lines", () => {
    const said = checkFolder(tidePool({}, { "depth.ts": 'export const depth: number = "deep";\n' }));
    expect(folderPassed(said)).toBe(false);
    expect(said.checked.compiles).toMatchObject({ pass: false });
    expect(said.checked.compiles!.output).toMatch(/depth\.ts\(1,14\): error TS2322/);
    expect(said.packages.pass).toBe(true);
    expect(checkLines(said).at(-1)).toBe("tide-pool would not run on this life archive as it is: see compiles here.");
  });

  it("fails, as the loader would, one written for an earlier major, though its range admits this one, and tries none of its code", () => {
    const said = checkFolder(tidePool({ sdk: ">=4.0.0" }));
    expect(said.checked.runsHere.pass).toBe(false);
    expect(said.checked.runsHere.words).toMatch(/package\.json says it runs on SDK >=4\.0\.0, so it was written for SDK 4, and this life archive's SDK is [\d.]+, another major version: update the module$/);
    expect(said.checked.compiles).toBeNull();
  });

  it("fails one whose packages are not as the packages check holds them, or that is not joined", () => {
    const unlisted = checkFolder(tidePool({}, { "brew.ts": 'import "kettle";\n' }));
    expect(unlisted.packages).toMatchObject({ pass: false, words: "the packages check finds a problem" });
    expect(unlisted.packages.output).toBe("brew.ts imports kettle, which neither tide-pool's package.json nor the root's lists: a module lists in its own package.json each package only it uses, and takes the rest from the core.");
    const folder = tidePool();
    rmSync(join(folder, "node_modules"), { recursive: true });
    const unjoined = checkFolder(folder, { compile: () => ({ ok: true, output: "", seconds: 0 }) });
    expect(unjoined.packages.pass).toBe(false);
    expect(unjoined.packages.output).toMatch(/has no link to the life archive \(node_modules\/life-archive\)/);
    expect(folderPassed(unjoined)).toBe(false);
    // And where its code was tried and did not compile, the second gate says why it cannot there, and how to join:
    // the manager's own words would say to install the life archive, which is no help for a folder beside it.
    const tried = checkFolder(folder, { compile: () => ({ ok: false, output: "module.ts(6,40): error TS2307: Cannot find module 'life-archive/sdk/server.ts' or its corresponding type declarations.", seconds: 0.2 }) });
    expect(tried.checked.compiles?.pass).toBe(false);
    expect(tried.checked.compiles?.words).toBe(`it is not joined to this life archive, so TypeScript finds neither the SDK nor the core's packages from its folder: run node ${join(REPO, "tools", "module", "cli.ts")} link there, then check again`);
  });

  it("says a module whose package.json gives it no id at its first part, and refuses a folder that is no module or not there", () => {
    const folder = tidePool();
    writeFileSync(join(folder, "package.json"), `${JSON.stringify({ lifeArchive: true })}\n`);
    const said = checkFolder(folder);
    expect(said.checked.runsHere).toMatchObject({ pass: false });
    expect(said.checked.runsHere.words).toMatch(/has no name, and a module kept outside modules\/ takes its id from it/);
    expect(folderPassed(said)).toBe(false);
    writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: "life-archive-tide-pool" })}\n`);
    expect(() => checkFolder(folder)).toThrow(FolderRefused);
    expect(() => checkFolder(folder)).toThrow(/is no module's folder: .* says nothing of the life archive/);
    expect(existsSync(join(PLACE, "nowhere"))).toBe(false);
    expect(() => checkFolder(join(PLACE, "nowhere"))).toThrow(`No folder at ${join(PLACE, "nowhere")}`);
  });
});
