// No module this repository ships names a file by where the module sits in the checkout: not a file of the core's by
// a path that climbs out of the module's own folder (`new URL("../../../server/archive/cli.ts", import.meta.url)`; the
// SDK hands the core's commands on by name, server/commandFiles.ts), and not a file of its own as the checkout's root
// and then `modules/<id>/…` (`join(REPO, "modules/pond/cli.ts")`; it names its own from the file that names it). Either
// points nowhere once the module is kept in a folder of its own beside a checkout, which byName.test.ts holds its
// imports ready for. Nor does a script of its package.json name a path that climbs out of its folder (`npm --prefix
// ../.. run …`): the life archive's command for a module's folder has a name (`life-archive-module`, the root's `bin`,
// tools/module/cli.ts), which npm finds from a module's folder in the checkout and the join links into one beside it.
//
// Held on the code's text, as byName.test.ts and sdk/sdk.test.ts hold imports: a path is found where it is used as
// one. The words `modules/<id>/…` in a privacy line or a message say where a thing is in the archive's folder or point
// a reader at a file, and trip nothing; nor does the file a module's written document is declared by (its `documents`:
// `modules/<id>/docs/…`, its address in a life archive, which the core resolves), nor a path that climbs to where
// nothing is (a test's probe of a name that must be refused).

import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { firstPartyModules, installedModules } from "../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

/** A quoted relative path, with no hole of a template in it. */
const RELATIVE = /(["'`])((?:\.\.?\/)+[^"'`\n$]*)\1/g;
/**
 * The checkout's root, by the names the modules give it (the SDK's REPO, and `repo` where a job is handed it), joined
 * to `modules`: by join or resolve, in a template, or as a URL's base.
 */
const FROM_ROOT = [
  /\b(?:join|resolve)\(\s*(?:REPO|repo)\s*,\s*(["'`])modules(?:\1|\/)/g,
  /\$\{(?:REPO|repo)\}\/?modules\//g,
  /new URL\(\s*["'`](?:\.\/)?modules\//g,
];

/** The line of `text` that `index` is on, from 1; null when that line is a comment's. */
function codeLine(text: string, index: number): number | null {
  const line = text.slice(0, index).split("\n").length;
  return /^\s*(?:\/\/|\*|\/\*)/.test(text.split("\n")[line - 1]!) ? null : line;
}

/**
 * Where the code `text` of `file`, a file of the module in `own`, names a path by the module's place: each as its line
 * and what is wrong. `there` says whether anything is at a path (the disk's, or a test's own).
 */
function byPlace(file: string, text: string, own: string, there: (path: string) => boolean = existsSync): string[] {
  const found: Array<{ line: number; what: string }> = [];
  for (const match of text.matchAll(RELATIVE)) {
    const target = resolve(dirname(file), match[2]!);
    const line = codeLine(text, match.index);
    if (line === null || target === own || target.startsWith(own + sep) || !there(target)) continue;
    found.push({ line, what: `names ${match[2]}, which is outside its module's folder: take the core's through the SDK (life-archive/sdk/…), by name` });
  }
  for (const pattern of FROM_ROOT) {
    for (const match of text.matchAll(pattern)) {
      const line = codeLine(text, match.index);
      if (line !== null) found.push({ line, what: "names a file under modules/ from the checkout's root: name the module's own file from the file that names it (import.meta.url, import.meta.dirname)" });
    }
  }
  return found.sort((a, b) => a.line - b.line).map(({ line, what }) => `${line} ${what}`);
}

/** A path that climbs out of the folder a script is run in, as a word of a command or the value of an option: `..`, `../..`, `../core/tools`. */
const CLIMBS = /(?:^|[\s"'=:])\.\.(?=$|[\s"'/])/;

/** The scripts of a package.json's `scripts` that name a path out of the module's folder, each as its name and what is wrong. */
function scriptsByPlace(scripts: Readonly<Record<string, unknown>> = {}): string[] {
  return Object.entries(scripts)
    .filter(([, command]) => typeof command === "string" && CLIMBS.test(command))
    .map(([name]) => `the script "${name}" names a path that climbs out of its module's folder (../): name the life archive's command for a module's folder, life-archive-module, which is found from wherever the folder is`);
}

describe("the modules this repository ships", () => {
  const shipped = new Set(FIRST_PARTY);
  const modules = installedModules().filter((module) => shipped.has(module.id));

  it("name no file by where the module sits: none of the core's by a path out of its folder, none of its own from the checkout's root", () => {
    expect(modules.map((module) => module.id)).toEqual([...shipped].sort());
    const wrong: string[] = [];
    let read = 0;
    for (const module of modules) {
      const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}", { cwd: module.folder, exclude: (path) => /(?:^|\/)node_modules(?:\/|$)/.test(path) }).sort();
      read += files.length;
      for (const name of files) {
        const file = join(module.folder, name);
        for (const problem of byPlace(file, readFileSync(file, "utf8"), module.folder)) wrong.push(`${relative(REPO, file)}:${problem}`);
      }
    }
    expect(read).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  it("name no path out of the module's folder in a script of their package.json", () => {
    const wrong: string[] = [];
    let scripts = 0;
    for (const module of modules) {
      const written = (JSON.parse(readFileSync(join(module.folder, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }).scripts;
      scripts += Object.keys(written ?? {}).length;
      for (const problem of scriptsByPlace(written)) wrong.push(`${relative(REPO, join(module.folder, "package.json"))}: ${problem}`);
    }
    if (modules.length === shipped.size && shipped.size > 0) expect(scripts).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
    // Held by a reading that finds a path out of the folder wherever a command takes one, and not two dots among words.
    const found = scriptsByPlace({
      demo: "npm --prefix ../.. run build:demo -- --modules pond --open events/pond",
      up: "node ../../tools/module/cli.ts check",
      out: "life-archive-module demo --out=../pond-demo",
      parent: "ls ..",
      named: "life-archive-module demo --open events/pond",
      own: "node ./cli.ts --from ./fixtures --note 'wait... then go'",
    });
    expect(found.map((problem) => /^the script "(\w+)"/.exec(problem)![1])).toEqual(["demo", "up", "out", "parent"]);
  });

  it("is held by a reading that finds a path used as one, and not the words", () => {
    const own = "/checkout/modules/pond";
    const file = `${own}/server/job.ts`;
    const there = (path: string) => ["/checkout/server/archive/cli.ts", "/checkout", `${own}/cli.ts`].includes(path);
    const text = [
      `const CLI = fileURLToPath(new URL("../../../server/archive/cli.ts", import.meta.url));`,
      `const ROOT = fileURLToPath(new URL("../../../", import.meta.url));`,
      `const OWN = fileURLToPath(new URL("../cli.ts", import.meta.url));`,
      `// const OLD = new URL("../../../server/archive/cli.ts", import.meta.url);`,
      `expect(await file("../../../package.json")).toBeNull();`,
      `const script = join(REPO, "modules/pond/cli.ts");`,
      `const program = [node, join(repo, "modules", "pond", "cli.ts")];`,
      "const said = `${REPO}modules/pond/cli.ts`;",
      `const url = new URL("modules/pond/cli.ts", root);`,
      `const words = ["the pond's readings, kept in modules/pond/pond.sqlite", "see modules/pond/README.md"];`,
      `await put(join(dataDir, "modules", "pond", "pond.sqlite"));`,
      // A written document's file is the module's address in a life archive, which the core resolves: no path the module joins.
      `const documents = [{ file: "modules/pond/docs/pond.md", text: pondMarkdown }];`,
    ].join("\n");
    expect(byPlace(file, text, own, there).map((problem) => Number(problem.split(" ")[0]))).toEqual([1, 2, 6, 7, 8, 9]);
  });
});
