// How the guard has its names from the modules (moduleNames.ts): each one's guardNames.ts found by its place, that of a
// module kept in a folder of its own beside the checkout too, the parts merged, none where no module keeps names, and every broken or nonsensical file refused, never passed over with
// fewer names, a module's data whose module the checkout lacks refused too, and a folder whose name is no module's id
// (installed.ts's isModuleId) never looked in, as installedModules
// lists no such folder. Made-up modules written into a folder of the test's own; friend map's own file is held beside it
// (modules/friend-map/guardNames.test.ts).

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installedModules, isModuleId, MODULES_BESIDE_ENV, MODULES_DIR, MODULES_FOLDER_ENV, namedBeside } from "../modules/installed.ts";
import { REPO } from "../dataHome.ts";
import { loadPrivateData } from "./dictionary.ts";
import { besideFor, GUARD_NAMES_FILE, guardParts, namesFiles, namesFolders, namesParts, NamesUnreadable, readNames } from "./moduleNames.ts";
import { emptyDictionary } from "./scan.ts";

let root: string;
let modules: string;
let archiveDir: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "life-archive-module-names-")));
  [modules, archiveDir] = [join(root, "modules"), join(root, "archive")];
  await mkdir(modules);
  await mkdir(archiveDir);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Writes a made-up module's guardNames.ts, its text as given, into the test's modules folder. The file. */
async function namesFile(id: string, text: string): Promise<string> {
  await mkdir(join(modules, id), { recursive: true });
  const file = join(modules, id, GUARD_NAMES_FILE);
  await writeFile(file, text);
  return file;
}

/** A module whose part is these names, said to come from `source`, when the archive's folder holds a file `marker`. */
const giving = (source: string, names: object, marker = "") =>
  `import { existsSync } from "node:fs";\nimport { join } from "node:path";\n` +
  `export const guardNames = (dir) => (${JSON.stringify(marker)} === "" || existsSync(join(dir, ${JSON.stringify(marker)})) ? { source: ${JSON.stringify(source)}, read: () => (${JSON.stringify(names)}) } : null);\n`;

/** What loading the modules of the test's modules folder throws, as the guard would say where and why. */
function refusal(): { where: string; message: string } {
  try {
    loadPrivateData(archiveDir, [modules]);
  } catch (error) {
    if (error instanceof NamesUnreadable) return { where: error.where, message: error.message };
    throw error;
  }
  throw new Error("the modules' names were read");
}

describe("the modules' names", () => {
  it("are found by each module's place, in order of its id, in this checkout's modules/ and the folder the environment names besides", async () => {
    const orchard = await namesFile("orchard", giving("the orchard's list", {}));
    const garden = await namesFile("garden", giving("the garden's list", {}));
    await mkdir(join(modules, "nothing-to-say"));
    await writeFile(join(modules, "README.md"), "Not a module.\n");
    expect(namesFiles([modules])).toEqual([garden, orchard]);
    expect(namesFiles([join(root, "no-such-folder")])).toEqual([]);

    expect(namesFolders({})).toEqual([join(REPO, MODULES_DIR)]);
    expect(namesFolders({ [MODULES_FOLDER_ENV]: modules })).toEqual([join(REPO, MODULES_DIR), modules]);
    expect(namesFolders({ [MODULES_FOLDER_ENV]: join(REPO, MODULES_DIR) })).toEqual([join(REPO, MODULES_DIR)]);
  });

  it("are found in the folder of each module kept beside the checkout too, whose data is then a module's that is here", async () => {
    const garden = await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    // One module's own folder, not named by its id, its guardNames.ts at its root.
    const thicket = join(root, "a clone of thicket");
    await mkdir(thicket);
    await writeFile(join(thicket, "package.json"), JSON.stringify({ name: "life-archive-thicket", lifeArchive: true }));
    await writeFile(join(thicket, GUARD_NAMES_FILE), giving("the thicket's list", { person_names: ["Bruno Placeholder"] }));
    expect(namesFiles([modules], [thicket])).toEqual([garden, join(thicket, GUARD_NAMES_FILE)]);
    expect(namesFiles([modules], [thicket, thicket, join(root, "no-such-clone")])).toEqual([garden, join(thicket, GUARD_NAMES_FILE)]);
    // The environment names them, whichever of its two variables is set: it can add names and never take one away.
    expect(namedBeside({ [MODULES_BESIDE_ENV]: thicket, [MODULES_FOLDER_ENV]: modules })).toEqual([thicket]);
    // Its data in the archive's folder is refused while no folder holds the module, and read once one kept beside does.
    await mkdir(join(archiveDir, "modules", "thicket"), { recursive: true });
    await writeFile(join(archiveDir, "modules", "thicket", "thicket.json"), "{}");
    expect(() => guardParts(archiveDir, [modules], [])).toThrow(/it holds the data of the thicket module, which this checkout does not have/);
    expect(guardParts(archiveDir, [modules], [thicket]).map((part) => part.source)).toEqual(["the garden's list", "the thicket's list"]);
    expect(readNames(guardParts(archiveDir, [modules], [thicket])).person_names).toEqual(["Ada Sample", "Bruno Placeholder"]);
  });

  // The kept setting can name a folder that only shares a module's name.
  it("do not count a folder beside the checkout that only has the module's package name", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    const namesake = join(root, "a namesake");
    await mkdir(namesake);
    await writeFile(join(namesake, "package.json"), JSON.stringify({ name: "life-archive-thicket" }));
    await mkdir(join(archiveDir, "modules", "thicket"), { recursive: true });
    await writeFile(join(archiveDir, "modules", "thicket", "thicket.json"), "{}");
    expect(() => guardParts(archiveDir, [modules], [namesake])).toThrow(/it holds the data of the thicket module/);
  });

  // A folder that is gone is listed under its place in the list, which is itself a valid id.
  it("do not count a folder that is not there as the module of the id it is listed under", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    await mkdir(join(archiveDir, "modules", "beside-1"), { recursive: true });
    await writeFile(join(archiveDir, "modules", "beside-1", "kept.json"), "{}");
    expect(() => guardParts(archiveDir, [modules], [join(root, "no-such-clone")])).toThrow(/it holds the data of the beside-1 module/);
  });

  // A build in a worktree, or on testing data, is still checked against the real archive's names.
  it("are asked of the folders each archive's own checkout keeps beside it, in a worktree and on testing data too", async () => {
    const checkout = join(root, "checkout");
    const worktree = join(root, "worktree");
    const kept = join(root, "a kept module");
    const testing = join(root, "testing archive");
    await mkdir(checkout);
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Ada Sample", "-c", "user.email=ada@example.com", ...args], { cwd: checkout });
    git("init", "--quiet");
    git("commit", "--quiet", "--allow-empty", "-m", "made up");
    git("worktree", "add", "--quiet", worktree);
    await writeFile(join(checkout, ".env.local"), `LIFE_ARCHIVE_DATA="${archiveDir}"\n${MODULES_BESIDE_ENV}="${kept}"\n`);
    for (const at of [checkout, worktree]) {
      expect(besideFor(archiveDir, { root: at, env: { LIFE_ARCHIVE_DATA: testing } })).toEqual([kept]);
      expect(besideFor(testing, { root: at, env: { LIFE_ARCHIVE_DATA: testing } })).toEqual([]);
    }
    // The worktree's own file names another archive and another folder, and nothing is exported.
    const practised = join(root, "a practised module");
    await writeFile(join(worktree, ".env.local"), `LIFE_ARCHIVE_DATA="${testing}"\n${MODULES_BESIDE_ENV}="${practised}"\n`);
    expect(besideFor(archiveDir, { root: worktree, env: {} })).toEqual([kept]);
    expect(besideFor(testing, { root: worktree, env: {} })).toEqual([practised]);
  });

  it("merge two modules' parts in order, each list's entries in order and each once, and say where each came from", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample", "Addy"], account_ids: [["telegram", "ada_fixture_77"]], tags: ["keep"] }));
    await namesFile("orchard", giving("the orchard's list", { person_names: ["Bruno Placeholder", "Ada Sample"], self_names: ["Quinn Testperson"], account_ids: [["telegram", "ada_fixture_77"], ["discord", "bruno.fixture"]] }));
    const data = loadPrivateData(archiveDir, [modules]);
    expect(data.sources).toEqual(["the garden's list", "the orchard's list"]);
    expect(data.dictionary).toEqual({
      ...emptyDictionary(),
      person_names: ["Ada Sample", "Addy", "Bruno Placeholder"],
      self_names: ["Quinn Testperson"],
      account_ids: [["telegram", "ada_fixture_77"], ["discord", "bruno.fixture"]],
      tags: ["keep"],
    });
    expect(Object.keys(data.dictionary!)).toEqual(Object.keys(emptyDictionary()));
  });

  it("are one module's part as it gives it, entry for entry and in order, when it is the only one", async () => {
    const part = {
      person_names: ["Ada Sample", "Addy"],
      self_names: ["Quinn Testperson"],
      account_names: ["Ada Sample", "Bruno Placeholder"],
      account_ids: [["telegram", "ada_fixture_77"], ["telegram", "user:9990001234"], ["telegram", "chat:4440001"]],
      self_account_ids: [["discord", "quinn.tester"]],
      group_titles: ["Sample Walkers"],
      tags: ["archive", "keep"],
      locations: ["Gold Coast"],
      person_text: ["Met at the made-up climbing gym"],
    };
    await namesFile("garden", giving("the garden's list", part));
    expect(readNames(namesParts(archiveDir, namesFiles([modules])))).toEqual(part);
  });

  it("are none, and said so, where no module keeps names in the archive's folder", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }, "garden.json"));
    expect(loadPrivateData(archiveDir, [modules])).toEqual({
      allowed: [],
      terms: [],
      note: `no private dictionary (no archive in ${archiveDir}), so only checked for phone numbers, emails, chat ids and host names`,
    });
    await writeFile(join(archiveDir, "garden.json"), "{}");
    expect(loadPrivateData(archiveDir, [modules]).dictionary?.person_names).toEqual(["Ada Sample"]);
  });

  it("are read afresh each time, never kept from the last", async () => {
    await namesFile("garden", `import { readFileSync } from "node:fs";\nimport { join } from "node:path";\nexport const guardNames = (dir) => ({ source: "the garden's list", read: () => ({ person_names: JSON.parse(readFileSync(join(dir, "names.json"), "utf8")) }) });\n`);
    await writeFile(join(archiveDir, "names.json"), JSON.stringify(["Ada Sample"]));
    expect(loadPrivateData(archiveDir, [modules]).dictionary?.person_names).toEqual(["Ada Sample"]);
    await writeFile(join(archiveDir, "names.json"), JSON.stringify(["Bruno Placeholder"]));
    expect(loadPrivateData(archiveDir, [modules]).dictionary?.person_names).toEqual(["Bruno Placeholder"]);
  });
});

describe("a folder whose name is no module's id", () => {
  /** A guardNames.ts that, loaded at all, writes the file `marker` and gives names. */
  const marking = (marker: string) =>
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "loaded");\n` +
    `export const guardNames = () => ({ source: ${JSON.stringify(marker)}, read: () => ({ person_names: ["Ada Sample"] }) });\n`;

  it("is never looked in: its guardNames.ts is not found, and so never loaded or run", async () => {
    const pond = await namesFile("pond", giving("the pond's list", { person_names: ["Bruno Placeholder"] }));
    const strays = [".pond-dot", "Garden", "herb_bed", "herb bed", "-pond", "herb--bed"];
    for (const name of strays) await namesFile(name, marking(join(root, `marker-${strays.indexOf(name)}`)));
    expect(namesFiles([modules])).toEqual([pond]);
    expect(loadPrivateData(archiveDir, [modules]).dictionary?.person_names).toEqual(["Bruno Placeholder"]);
    expect(strays.filter((_, at) => existsSync(join(root, `marker-${at}`)))).toEqual([]);
    // The marker is sound: the same file under an id is loaded, and runs.
    await namesFile("orchard", marking(join(root, "marker-orchard")));
    expect(loadPrivateData(archiveDir, [modules]).dictionary?.person_names).toEqual(["Ada Sample", "Bruno Placeholder"]);
    expect(existsSync(join(root, "marker-orchard"))).toBe(true);
  });

  it("is passed over by the same rule installedModules keeps: the folders looked in are the modules it lists, over the same names", async () => {
    // On a disk that ignores case, no two names differ by case alone.
    const names = ["pond", "herb-bed", "bed2", "2bed", "a-b-c", ".pond", ".pond-dot", "Garden", "herbBed", "herb_bed", "herb bed", " pond", "-pond", "pond-", "herb--bed", "pond.", "ünïcödé"];
    for (const name of names) {
      await namesFile(name, giving(`the list of ${name}`, {}));
      await writeFile(join(modules, name, "package.json"), JSON.stringify({ lifeArchive: { mark: "ready" } }));
    }
    const lookedIn = namesFiles([modules]).map((file) => file.slice(modules.length + 1, -GUARD_NAMES_FILE.length - 1));
    expect(lookedIn).toEqual(names.filter(isModuleId).sort());
    expect(lookedIn).toEqual(installedModules(root, {}).map((module) => module.id));
  });
});

describe("a module's guardNames.ts that is broken or gives nonsense", () => {
  it("is refused when it cannot be loaded or has no guardNames, saying which file", async () => {
    const unloadable = await namesFile("garden", "export const guardNames = (;\n");
    expect(refusal()).toMatchObject({ where: unloadable, message: expect.stringMatching(/^it could not be loaded: /) });
    await rm(join(modules, "garden"), { recursive: true });
    const nameless = await namesFile("orchard", `export const names = () => null;\n`);
    expect(refusal()).toEqual({ where: nameless, message: "it has no guardNames function" });
  });

  it("is refused when its guardNames throws or gives anything but null or a source and a read", async () => {
    const file = await namesFile("garden", `export const guardNames = () => { throw new Error("a made-up failure"); };\n`);
    expect(refusal()).toEqual({ where: file, message: "a made-up failure" });
    const nothing = { where: file, message: "its guardNames gave neither null nor a source and a read" };
    for (const [id, gives] of [["a", "undefined"], ["b", `{ source: "the garden's list" }`], ["c", `{ source: "", read: () => ({}) }`], ["d", "Promise.resolve(null)"], ["e", `[]`]]) {
      await rm(join(modules, "garden"), { recursive: true, force: true });
      await rm(join(modules, `garden-${id}`), { recursive: true, force: true });
      const each = await namesFile(`garden-${id}`, `export const guardNames = () => (${gives});\n`);
      expect(refusal()).toEqual({ ...nothing, where: each });
      await rm(join(modules, `garden-${id}`), { recursive: true });
    }
  });

  it("is refused, by its source, when its names cannot be read or are not the dictionary's lists", async () => {
    await namesFile("garden", `export const guardNames = () => ({ source: "the garden's list", read: () => { throw new Error("file is not a database"); } });\n`);
    expect(refusal()).toEqual({ where: "the garden's list", message: "file is not a database" });
    const cases: [string, string][] = [
      ["Promise.resolve({})", "its names are not an object of lists"],
      ["null", "its names are not an object of lists"],
      [`[["Ada Sample"]]`, "its names are not an object of lists"],
      [`new Map([["person_names", ["Ada Sample"]]])`, "its names are not an object of lists"],
      [`{ person_name: ["Ada Sample"] }`, `it gives "person_name", which the dictionary has no list of`],
      [`{ person_names: "Ada Sample" }`, "its person_names is not a list of strings"],
      [`{ person_names: ["Ada Sample", 3] }`, "its person_names is not a list of strings"],
      [`{ account_ids: ["ada_fixture_77"] }`, "its account_ids is not a list of [platform, id] pairs of strings"],
      [`{ self_account_ids: [["discord"]] }`, "its self_account_ids is not a list of [platform, id] pairs of strings"],
      [`{ account_ids: [["telegram", 9990001234]] }`, "its account_ids is not a list of [platform, id] pairs of strings"],
    ];
    for (const [at, [names, message]] of cases.entries()) {
      await rm(join(modules, at === 0 ? "garden" : `garden-${at - 1}`), { recursive: true });
      await namesFile(`garden-${at}`, `export const guardNames = () => ({ source: "the garden's list", read: () => (${names}) });\n`);
      expect(refusal()).toEqual({ where: "the garden's list", message });
    }
  });

  it("stops every module's names, a sound one's too, rather than give the rest", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    const broken = await namesFile("orchard", `export const guardNames = () => undefined;\n`);
    expect(refusal().where).toBe(broken);
  });
});

describe("a module's data in the archive's folder whose module is not in the checkout", () => {
  it("stops the check, saying whose data it is, rather than run it without the names it may keep", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    // The made-up pond module's data, its folder not in the checkout: a copy of the core and the garden alone.
    await mkdir(join(archiveDir, "modules", "pond"), { recursive: true });
    await writeFile(join(archiveDir, "modules", "pond", "pond.sqlite"), "");
    expect(refusal()).toEqual({
      where: join(archiveDir, "modules", "pond"),
      message: "it holds the data of the pond module, which this checkout does not have, so the names it may keep there cannot be read, and the check refuses until it can: name its folder in LIFE_ARCHIVE_MODULES_BESIDE or put it back in modules/, run the check from a checkout that has it, or, if nothing in that data is wanted, take modules/pond out of the archive's folder",
    });
  });

  it("is no matter once the module is in the checkout, with or without names of its own, nor an empty folder", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    await mkdir(join(archiveDir, "modules", "pond"), { recursive: true });
    await mkdir(join(archiveDir, "modules", "shed"), { recursive: true });
    await writeFile(join(archiveDir, "modules", "pond", "pond.sqlite"), "");
    // The pond module keeps no names (no guardNames.ts); the shed's folder in the archive's folder is empty.
    await mkdir(join(modules, "pond"));
    await writeFile(join(modules, "pond", "package.json"), JSON.stringify({ name: "life-archive-pond", lifeArchive: true }));
    expect(loadPrivateData(archiveDir, [modules]).dictionary?.person_names).toEqual(["Ada Sample"]);
  });

  it("still stops it when the checkout's folder of that module holds only what an install left behind, no code", async () => {
    await namesFile("garden", giving("the garden's list", { person_names: ["Ada Sample"] }));
    await mkdir(join(archiveDir, "modules", "pond"), { recursive: true });
    await writeFile(join(archiveDir, "modules", "pond", "pond.sqlite"), "");
    await mkdir(join(modules, "pond", "node_modules", "left-behind"), { recursive: true });
    expect(refusal().where).toBe(join(archiveDir, "modules", "pond"));
  });
});
