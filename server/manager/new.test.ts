// The template and `npm run modules -- new <id>`'s making of a module from it (new.ts), in this process, on a checkout
// of the test's own holding a copy of the template and on made-up archives' folders: the forms an id takes and how a
// copy replaces each; the template a copy can be whole of (its id in no other form, every file in its README, a
// range of the SDK that reads, the SDK imported by name); what a new module holds; and each refusal, with nothing written.
// newCommand.test.ts runs the command for real in a copy of the core, and the new module there.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { parseRange } from "../../src/versionRange.ts";
import { SETTINGS_FILES } from "../../tools/module/link.ts";
import { sdkImports } from "../fixtures/sdkImports.ts";
import { REPO } from "../dataHome.ts";
import { filesDescribed, formsOf, newModule, newProblem, NODE_VERSION_FILE, renamed, TEMPLATE_DIR, TEMPLATE_ID, templateFiles, templateProblems } from "./new.ts";

const work = mkdtempSync(join(tmpdir(), "life-archive-module-new-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const template = join(REPO, TEMPLATE_DIR);
const read = (path: string) => readFileSync(join(template, path), "utf8");

/** The Node the test's own checkouts say they run on: a made-up one, so a copy of it is told from this checkout's. */
const PINNED = "98.7.6\n";

/** A checkout of the test's own: the template, the Node it runs on, and an empty modules/. */
function checkout(name: string): string {
  const root = join(work, name);
  cpSync(template, join(root, TEMPLATE_DIR), { recursive: true });
  writeFileSync(join(root, NODE_VERSION_FILE), PINNED);
  mkdirSync(join(root, "modules"));
  return root;
}

/** A made-up archive's folder with no settings yet. */
function archive(name: string): string {
  const folder = join(work, `${name}-archive`);
  mkdirSync(folder);
  writeFileSync(join(folder, "settings.json"), "{}\n");
  return folder;
}

/** Every file under `folder`, by its path from there, with its text. */
const filesUnder = (folder: string): Map<string, string> => new Map(templateFiles(folder).map((path) => [path, readFileSync(join(folder, path), "utf8")]));

describe("an id's forms", () => {
  it("are the id, its words as an identifier, a constant and a row's kind, and as a name", () => {
    expect(formsOf("bird-log")).toEqual({ kebab: "bird-log", camel: "birdLog", pascal: "BirdLog", constant: "BIRD_LOG", snake: "bird_log", name: "Bird log" });
    expect(formsOf("pond")).toEqual({ kebab: "pond", camel: "pond", pascal: "Pond", constant: "POND", snake: "pond", name: "Pond" });
    expect(formsOf("tide-2b", "Tides, twice")).toMatchObject({ camel: "tide2b", pascal: "Tide2b", constant: "TIDE_2B", name: "Tides, twice" });
  });

  it("are each replaced by the same form, told apart by case and by what stands beside them", () => {
    const text = [`export const SAMPLE = "sample";`, `SAMPLE_TAB sampleEvents writeMadeUpSample <SampleView />`, `sample_entry modules/sample/sample.sqlite`, `# Sample`, `Sample's entries`].join("\n");
    expect(renamed(text, formsOf("bird-log", "Bird watching"))).toBe(
      [`export const BIRD_LOG = "bird-log";`, `BIRD_LOG_TAB birdLogEvents writeMadeUpBirdLog <BirdLogView />`, `bird_log_entry modules/bird-log/bird-log.sqlite`, `# Bird watching`, `Bird watching's entries`].join("\n"),
    );
  });

  it("are the only places the id may stand: a longer word that holds it, or another case, cannot be replaced", () => {
    expect(templateProblems("samples resample Samples SAMPLES sAmple")).toEqual([
      `line 1: "sample" in the middle of a word`,
      `line 1: "sample" in the middle of a word`,
      `line 1: "Sample" in the middle of a word`,
      `line 1: "SAMPLE" in the middle of a word`,
      `line 1: "sAmple", in no form of the id`,
    ]);
    expect(() => renamed("examples of samples", formsOf("pond"))).toThrow(`the template holds "sample" in the middle of a word, which a copy cannot replace`);
  });
});

describe("the template", () => {
  const files = templateFiles(template);

  it("holds its id in no place a copy cannot replace, in a file's name or its text", () => {
    const problems = files.flatMap((path) => [...templateProblems(path).map((problem) => `${path}'s name: ${problem}`), ...templateProblems(read(path)).map((problem) => `${path}, ${problem}`)]);
    expect(problems).toEqual([]);
    expect(files.length).toBeGreaterThan(5);
  });

  it("is copied under another id with no trace of its own, in any case", () => {
    const forms = formsOf("bird-log");
    const traces = files.flatMap((path) => [renamed(path, forms), ...renamed(read(path), forms).split("\n")].filter((text) => /sample/i.test(text)).map((text) => `${path}: ${text}`));
    expect(traces).toEqual([]);
  });

  it("says in its README what each file of a module made from it is for (its own, and the .node-version a new module is given), and names no other", () => {
    expect(files).not.toContain(NODE_VERSION_FILE);
    expect([...filesDescribed(read("README.md")).keys()].toSorted()).toEqual([...files, NODE_VERSION_FILE].toSorted());
  });

  it("carries the settings a module's folder holds for itself: the two files the join writes, as it writes them, and a .gitignore; no licence", () => {
    for (const [name, text] of Object.entries(SETTINGS_FILES)) expect(read(name), name).toBe(text);
    expect(read(".gitignore").split("\n")).toContain("node_modules/");
    expect(files).not.toContain("LICENSE");
  });

  it("imports the SDK by its name alone, and states the version, name and range a module states", () => {
    const manifest = JSON.parse(read("package.json")) as { name: string; version: string; lifeArchive: { sdk: string; mark?: string; pages: unknown[] } };
    expect(manifest).toMatchObject({ name: `life-archive-${TEMPLATE_ID}`, version: "0.0.0", lifeArchive: { pages: [] } });
    // A private module has no mark, and is on by being there.
    expect(manifest.lifeArchive.mark).toBeUndefined();
    expect(parseRange(manifest.lifeArchive.sdk)).not.toBeNull();
    // So a module made from it reads the same wherever its folder is.
    const imports = sdkImports(template, join(REPO, "sdk"));
    expect(imports.named.length).toBeGreaterThan(0);
    expect(imports.placed).toEqual([]);
  });
});

describe("a new module", () => {
  it("is the template under its id, in modules/<id>/ of the checkout, saying the SDK it is written against; and nothing else is written", () => {
    const root = checkout("made");
    const folder = archive("made");
    const made = newModule("bird-log", { root, archiveFolder: folder, name: "Bird watching" });
    expect(made.ok).toBe(true);
    const copy = filesUnder(join(root, "modules", "bird-log"));
    const forms = formsOf("bird-log", "Bird watching");
    expect([...copy.keys()].toSorted()).toEqual([...templateFiles(template).map((path) => renamed(path, forms)), NODE_VERSION_FILE].toSorted());
    // The Node it is written on is the checkout's, as the checkout's own file says it.
    expect(copy.get(NODE_VERSION_FILE)).toBe(PINNED);
    for (const path of templateFiles(template).filter((path) => path !== "package.json")) expect(copy.get(renamed(path, forms))).toBe(renamed(read(path), forms));
    const manifest = JSON.parse(copy.get("package.json")!) as { name: string; lifeArchive: { sdk: string; name: string } };
    expect(manifest).toMatchObject({ name: "life-archive-bird-log", lifeArchive: { sdk: `>=${SDK_VERSION}`, name: "Bird watching" } });
    // Nothing beside it in modules/, the dot-folder it was made in gone, and the archive's folder as it was.
    expect(readdirSync(join(root, "modules"))).toEqual(["bird-log"]);
    expect(readdirSync(folder)).toEqual(["settings.json"]);
    expect(readFileSync(join(folder, "settings.json"), "utf8")).toBe("{}\n");
  });

  it("says what it made, each file with what it is for, that it is private and on, and what to do next", () => {
    const made = newModule("tide-log", { root: checkout("said"), archiveFolder: archive("said") });
    const text = made.lines.join("\n");
    expect(made.lines[0]).toMatch(/^Made Tide log \(tide-log\) in modules\/tide-log\/, from the template in templates\/module\/:$/);
    expect(text).toMatch(/^ {2}module\.ts +its server half$/m);
    expect(text).toMatch(/^ {2}viewer\/TideLogView\.tsx +its tab$/m);
    expect(text).toContain("It is a private module: git ignores");
    expect(text).toContain("Nothing was written in the archive's folder: no switch.");
    expect(text).toMatch(/^ {2}npm run modules -- check tide-log +it says it runs here, and it compiles$/m);
    expect(text).toContain("npm run testing-data -- /tmp/life-archive-tide-log");
    expect(text).toContain("http://127.0.0.1:4651/life-archive/events/tide-log");
    expect(text).toContain("docs/writing-a-module.md");
  });
});

describe("a new module is refused, in a sentence, with nothing written", () => {
  const root = checkout("refused");
  mkdirSync(join(root, "modules", "moss"));
  const folder = archive("refused");
  mkdirSync(join(folder, "modules", "shed"), { recursive: true });

  it.each([
    ["Bird_Log", undefined, `"Bird_Log" is no module's id: lower-case words of letters and digits joined by dashes, a letter first (bird-log, say).`],
    ["owner", undefined, `"owner" is a key of the archive's own settings, so a module of that id could keep no settings of its own: name another id.`],
    ["list", undefined, `"list" is one of the module manager's own words, so npm run module -- list would read as the manager's: name another id.`],
    ["tide-log", `Tides "quoted"`, `The name "Tides "quoted"" will not do: up to 60 characters, none of them quotes, backslashes, braces, angle brackets, a dollar sign or a line's end.`],
    ["moss", undefined, `A module moss is in this checkout already (${join(root, "modules", "moss")}): name another id.`],
    ["shed", undefined, `The archive's folder holds data of a module shed already (${join(folder, "modules", "shed")}), which a new module of that id would open as its own: name another id, or take that folder away first if nothing in it is wanted.`],
  ])("%s", (id, name, words) => {
    expect(newProblem(id, { root, archiveFolder: folder, name })).toBe(words);
    expect(newModule(id, { root, archiveFolder: folder, name })).toEqual({ ok: false, lines: [words] });
    expect(readdirSync(join(root, "modules"))).toEqual(["moss"]);
    expect(readdirSync(folder).toSorted()).toEqual(["modules", "settings.json"]);
  });

  it("when the checkout has no template", () => {
    const bare = join(work, "bare");
    mkdirSync(join(bare, "modules"), { recursive: true });
    expect(newModule("tide-log", { root: bare, archiveFolder: archive("bare") })).toEqual({ ok: false, lines: [`There is no template in this checkout (${join(bare, TEMPLATE_DIR)}): nothing was made.`] });
    expect(readdirSync(join(bare, "modules"))).toEqual([]);
  });
});
