// The check that the core names no module (coreNames.ts), on made-up ids, and on the repository: every code file of
// the core's, read for the ids of the modules this repository ships, with what is left listed and why; and the root's
// package.json, made up and the repository's, whose scripts run no file under modules/.

import { describe, expect, it } from "vitest";
import { coreNameProblems, namingsIn, readRootPackage, repositoryCoreNameProblems, rootScriptProblems, uncommented } from "./coreNames.ts";

/** Two made-up modules: one whose id is a plain word, one whose id is not. */
const IDS = ["pond", "herb-bed"];

describe("code without its comments", () => {
  it("blanks a comment of each sort, line for line, and keeps the code around it", () => {
    const code = ['const a = 1; // the pond', "/* the herb-bed,", "   on two lines */ const b = 2;", "<!-- pond --><p>text</p>"].join("\n");
    // Each comment's characters become spaces, so what follows one keeps its column.
    expect(uncommented(code).split("\n").map((line) => line.trimEnd())).toEqual(["const a = 1;", "", `${" ".repeat("   on two lines */".length)} const b = 2;`, `${" ".repeat("<!-- pond -->".length)}<p>text</p>`]);
  });

  it("never begins a comment inside a string, a template or a regular expression", () => {
    const code = ['const address = "http://x/pond"; const path = `a/*b*/c`;', "const comment = /\\/\\/ x/.test(line); // gone"].join("\n");
    expect(uncommented(code).split("\n").map((line) => line.trimEnd())).toEqual(['const address = "http://x/pond"; const path = `a/*b*/c`;', "const comment = /\\/\\/ x/.test(line);"]);
  });

  it("ends a quote at its line's end, so an apostrophe in a page's text hides no line after it", () => {
    expect(uncommented("<p>don't</p>\nconst a = 1; // gone").split("\n")).toEqual(["<p>don't</p>", "const a = 1; " + " ".repeat(7)]);
  });
});

describe("where code names a module", () => {
  const found = (code: string) => namingsIn(code, IDS).map(({ line, id }) => `${line} ${id}`);

  it("is a string that is its id, in any quotes, and no longer string that only holds the word", () => {
    expect(found(['const on = ["pond"];', "const one = 'pond';", "const two = `pond`;", 'const words = "the pond is deep";', "const pond = 1;"].join("\n"))).toEqual(["1 pond", "2 pond", "3 pond"]);
  });

  it("is a path into its folder, and not into one whose name only begins with its id", () => {
    expect(found(['import("../../modules/pond/module.ts");', 'const file = "modules/herb-bed/viewer.tsx";', 'const other = "modules/pond-life/module.ts";', 'const more = "modules/ponds";'].join("\n"))).toEqual(["1 pond", "2 herb-bed"]);
  });

  it("is an id that is no plain word wherever it stands as a whole word, a longer name that begins with it among them", () => {
    expect(found(['const address = "/life-archive/herb-bed/api";', 'const folder = "herb-bed-backups-";', "const key = `write:herb-bed`;", 'const other = "herb-beds";'].join("\n"))).toEqual(["1 herb-bed", "2 herb-bed", "3 herb-bed"]);
  });

  it("is nothing a comment says, which may explain by example", () => {
    expect(found(['// the "pond" module, modules/pond/module.ts, and herb-bed', "/* \"herb-bed\" */ const a = 1; // 'pond'"].join("\n"))).toEqual([]);
  });

  it("is said once a line for each module the line names, with the line as written", () => {
    expect(namingsIn('  const both = ["pond", "herb-bed", "pond"];', IDS)).toEqual([
      { line: 1, id: "pond", text: 'const both = ["pond", "herb-bed", "pond"];' },
      { line: 1, id: "herb-bed", text: 'const both = ["pond", "herb-bed", "pond"];' },
    ]);
  });
});

describe("what is wrong with the core's names", () => {
  const naming = (id: string) => ({ line: 3, id, text: `"${id}"` });

  it("is a naming the list does not hold, said with its file, line and what to do", () => {
    const problems = coreNameProblems({ namings: new Map([["server/water.ts", [naming("pond")]]]), exceptions: {} });
    expect(problems).toEqual(['server/water.ts:3 names the pond module ("pond"): the core names none. A test takes a made-up module as its example; a test of the modules this repository ships goes in shipped/.']);
  });

  it("is nothing where the list holds the file with that id, and still a problem for another id in the same file", () => {
    const namings = new Map([["server/moved.ts", [naming("pond"), naming("herb-bed")]]]);
    expect(coreNameProblems({ namings, exceptions: { "server/moved.ts": { names: ["pond", "herb-bed"], why: "a one-time move" } } })).toEqual([]);
    expect(coreNameProblems({ namings, exceptions: { "server/moved.ts": { names: ["pond"], why: "a one-time move" } } })).toHaveLength(1);
  });

  it("is an entry nothing needs any more, so the list only shrinks", () => {
    const exceptions = { "server/moved.ts": { names: ["pond", "herb-bed"], why: "a one-time move" }, "server/gone.ts": { names: ["pond"], why: "a path a job runs" } };
    expect(coreNameProblems({ namings: new Map([["server/moved.ts", [naming("pond")]]]), exceptions })).toEqual([
      "server/gone.ts no longer names the pond module: remove it from core-names.json.",
      "server/moved.ts no longer names the herb-bed module: remove it from core-names.json.",
    ]);
  });
});

describe("what is wrong with the root's package.json", () => {
  const WHAT_TO_DO = "the root names no module's file. A module's command is the cli.ts in its own folder, run by npm run module -- <id> [its arguments].";

  it("is a script that runs a file under modules/, however it reaches it, said with its name and what to do", () => {
    const problems = rootScriptProblems({
      scripts: {
        start: "node server/main.ts",
        pond: "node --no-warnings modules/pond/cli.ts",
        fill: "node --no-warnings ./modules/pond/cli.ts fill --deep",
        "herb-bed": "npm --prefix modules/herb-bed run water",
        module: "node --no-warnings server/moduleCommand.ts",
      },
    });
    expect(problems).toEqual([
      `package.json's script pond runs a file of a module's (modules/pond/cli.ts): ${WHAT_TO_DO}`,
      `package.json's script fill runs a file of a module's (modules/pond/cli.ts): ${WHAT_TO_DO}`,
      `package.json's script herb-bed runs a file of a module's (modules/herb-bed): ${WHAT_TO_DO}`,
    ]);
  });

  it("is nothing a script's name says, nor a path into node_modules/, nor the core's own files about modules", () => {
    const scripts = { "snapshot:pond": "node --no-warnings tools/demo/realPond.ts", modules: "node --no-warnings server/manager/cli.ts", lint: "node node_modules/.bin/lint server/modules/loader.ts" };
    expect(rootScriptProblems({ scripts })).toEqual([]);
    expect(rootScriptProblems({})).toEqual([]);
  });

  it("lets its workspaces by: each names a module's folder", () => {
    expect(rootScriptProblems({ scripts: { start: "node server/main.ts" }, workspaces: ["modules/pond", "modules/herb-bed"] })).toEqual([]);
  });
});

describe("the repository", () => {
  it("names no module in a code file of the core's, but where core-names.json says why, and runs no module's file from package.json", () => {
    expect(repositoryCoreNameProblems()).toEqual([]);
    expect(rootScriptProblems(readRootPackage())).toEqual([]);
    // The check read scripts: an empty list would pass on nothing.
    expect(Object.keys(readRootPackage().scripts ?? {})).toContain("module");
  });
});
