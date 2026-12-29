// A module kept in a folder of its own beside the checkout (installed.ts's MODULES_BESIDE_ENV): the list read from the
// environment or the checkout's .env.local, for this checkout alone and never where "these modules only" is said (MODULES_FOLDER_ENV); its id from
// its package.json's name, whatever its folder is called; one of the id of a module the checkout has in that one's
// place, said once as the modules load; the same id named twice broken, naming both folders; one with no usable id
// broken in a sentence; and one loaded by the loader from outside the checkout, finding the SDK by name through the
// link in its own folder; and one the environment names whose link leads to another life archive broken, saying where
// it leads. Made-up modules in folders of the test's own.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { REPO } from "../dataHome.ts";
import { besideFolders, idOfName, installedModules, joinedElsewhere, keptBeside, MODULES_BESIDE_ENV, MODULES_FOLDER_ENV, namedBeside, FIRST_PARTY_ONLY } from "./installed.ts";
import { loadListed } from "./loader.ts";

const root = mkdtempSync(join(tmpdir(), "life-archive-beside-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

let made = 0;
/** A folder of the test's own holding `packageJson` as its package.json (text is written as it is), named `name`: one module's folder, or a checkout's modules/<id>. */
function folderOf(name: string, packageJson: unknown, under = join(root, `kept-${++made}`)): string {
  const folder = join(under, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), typeof packageJson === "string" ? packageJson : JSON.stringify(packageJson));
  return folder;
}

/** A made-up checkout with the modules `ids` in its modules/, each a private module. */
function checkoutOf(...ids: string[]): string {
  const checkout = join(root, `checkout-${++made}`);
  mkdirSync(join(checkout, "modules"), { recursive: true });
  for (const id of ids) folderOf(id, { name: `life-archive-${id}`, version: "1.0.0", lifeArchive: true }, join(checkout, "modules"));
  return checkout;
}

describe("the folders named beside the checkout", () => {
  it("are read from the environment, joined as PATH's are, each once, for this checkout alone", () => {
    const [thicket, fernery] = [join(root, "clone of thicket"), join(root, "fernery")];
    expect(namedBeside({}, checkoutOf())).toEqual([]);
    expect(namedBeside({ [MODULES_BESIDE_ENV]: [thicket, "", fernery, thicket, " "].join(delimiter) })).toEqual([thicket, fernery]);
    vi.stubEnv(MODULES_BESIDE_ENV, [thicket, fernery].join(delimiter));
    expect(besideFolders()).toEqual([thicket, fernery]);
    expect(besideFolders(REPO)).toEqual([thicket, fernery]);
    // A root given by name keeps its own modules/ alone.
    expect(besideFolders(checkoutOf())).toEqual([]);
  });

  // The server and its commands find these folders with nothing exported, their paths in no file of the repository,
  // and testing data never loads what the real archive keeps.
  it("are read from the checkout's .env.local on the archive it names alone, the environment's first", () => {
    const checkout = checkoutOf();
    writeFileSync(join(checkout, ".env.local"), `LIFE_ARCHIVE_DATA=archive\n${MODULES_BESIDE_ENV}=../clone-of-thicket\n`);
    const thicket = join(checkout, "../clone-of-thicket");
    expect(namedBeside({}, checkout)).toEqual([thicket]);
    expect(namedBeside({ LIFE_ARCHIVE_DATA: join(checkout, "archive") }, checkout)).toEqual([thicket]);
    expect(namedBeside({ LIFE_ARCHIVE_DATA: join(root, "testing") }, checkout)).toEqual([]);
    expect(namedBeside({ [MODULES_BESIDE_ENV]: "" }, checkout)).toEqual([]);
    expect(namedBeside({ [MODULES_BESIDE_ENV]: join(root, "fernery") }, checkout)).toEqual([join(root, "fernery")]);
  });

  it("are not read where the environment says these modules only", () => {
    const only = join(checkoutOf("rockery"), "modules");
    const thicket = folderOf("clone", { name: "life-archive-thicket", lifeArchive: true });
    vi.stubEnv(MODULES_BESIDE_ENV, thicket);
    expect(installedModules().map((module) => module.id)).toContain("thicket");
    vi.stubEnv(MODULES_FOLDER_ENV, only);
    expect(besideFolders()).toEqual([]);
    expect(installedModules().map((module) => module.id)).toEqual(["rockery"]);
  });

  it("are neither of them read for a root given by name, which has its own modules/ alone", () => {
    const checkout = checkoutOf("hedgerow");
    vi.stubEnv(MODULES_BESIDE_ENV, folderOf("clone", { name: "life-archive-thicket", lifeArchive: true }));
    expect(installedModules(checkout, {}).map((module) => module.id)).toEqual(["hedgerow"]);
    vi.stubEnv(MODULES_FOLDER_ENV, join(checkoutOf("rockery"), "modules"));
    expect(installedModules(checkout, {}).map((module) => module.id)).toEqual(["hedgerow"]);
  });
});

describe("a module kept beside the checkout", () => {
  it("takes its id from its package.json's name, without a scope and without a life-archive- start, whatever its folder is called", () => {
    expect(["life-archive-thicket", "@someone/life-archive-herb-bed", "@someone/fernery", "rockery", "Life archive"].map(idOfName)).toEqual(["thicket", "herb-bed", "fernery", "rockery", "Life archive"]);
    const thicket = folderOf("a clone, by any name", { name: "@someone/life-archive-thicket", version: "0.3.0", lifeArchive: { mark: "ready" } });
    const fernery = folderOf("rockery", { name: "fernery", lifeArchive: true });
    const checkout = checkoutOf("hedgerow");
    expect(installedModules(checkout, {}, [thicket, fernery])).toEqual([
      { id: "fernery", folder: fernery, mark: null, lines: {}, beside: true },
      { id: "hedgerow", folder: join(checkout, "modules", "hedgerow"), mark: null, lines: {}, version: "1.0.0" },
      { id: "thicket", folder: thicket, mark: "ready", lines: {}, version: "0.3.0", beside: true },
    ]);
    expect(keptBeside("thicket", checkout, [thicket, fernery])).toBe(thicket);
    expect(keptBeside("hedgerow", checkout, [thicket, fernery])).toBeUndefined();
    // With no modules/ of its own at all, a checkout still has those kept beside it.
    expect(installedModules(join(root, "no-such-checkout"), {}, [thicket]).map((module) => module.id)).toEqual(["thicket"]);
  });

  it("takes the place of the checkout's own module of the same id, and says whose place it took", () => {
    const checkout = checkoutOf("hedgerow", "thicket");
    const thicket = folderOf("clone", { name: "life-archive-thicket", version: "2.0.0", lifeArchive: true });
    expect(installedModules(checkout, {}, [thicket])).toEqual([
      { id: "hedgerow", folder: join(checkout, "modules", "hedgerow"), mark: null, lines: {}, version: "1.0.0" },
      { id: "thicket", folder: thicket, mark: null, lines: {}, version: "2.0.0", beside: true, inPlaceOf: join(checkout, "modules", "thicket") },
    ]);
  });

  it("is broken at its manifest when the same id is named twice, naming both folders", () => {
    const first = folderOf("clone", { name: "life-archive-thicket", lifeArchive: true });
    const second = folderOf("another clone", { name: "@someone/thicket", lifeArchive: true });
    const checkout = checkoutOf("thicket");
    expect(installedModules(checkout, {}, [first, second])).toEqual([
      { id: "thicket", folder: first, beside: true, inPlaceOf: join(checkout, "modules", "thicket"), stage: "manifest", problem: `${MODULES_BESIDE_ENV} names two folders for the module thicket, ${first} and ${second}: a module is kept in one folder, so name one of them` },
    ]);
    // The same folder named twice is one folder.
    expect(installedModules(checkoutOf(), {}, [first, first]).map((module) => "problem" in module)).toEqual([false]);
  });

  it("is broken at its manifest, in a sentence, when its package.json gives no id, cannot be read, or says the folder is no module", () => {
    const problems = (packageJson: unknown) => {
      const folder = folderOf("clone", packageJson);
      const [module] = installedModules(checkoutOf(), {}, [folder]);
      return { module: module!, file: join(folder, "package.json") };
    };
    const unnamed = problems({ lifeArchive: true });
    expect(unnamed.module).toMatchObject({ id: "beside-1", beside: true, stage: "manifest", problem: `${unnamed.file} has no name, and a module kept outside modules/ takes its id from it (its name without a scope and without a life-archive- start)` });
    const misnamed = problems({ name: "Thicket notes", lifeArchive: true });
    expect(misnamed.module).toMatchObject({ id: "beside-1", stage: "manifest", problem: `${misnamed.file} names it "Thicket notes", which gives "Thicket notes", and that is no module's id (lower-case words of letters and digits joined by dashes, a letter first): a module kept outside modules/ takes its id from its name` });
    const garbled = problems("{ not json");
    expect(garbled.module).toMatchObject({ id: "beside-1", stage: "manifest", problem: expect.stringContaining(`${garbled.file} could not be read, and ${MODULES_BESIDE_ENV} names its folder as a module's: `) });
    const none = problems({ name: "life-archive-thicket" });
    expect(none.module).toMatchObject({ id: "thicket", stage: "manifest", problem: `${none.file} says nothing of the life archive ("lifeArchive"), so the folder ${MODULES_BESIDE_ENV} names holds no module` });
    // A folder that is not there is said too, never passed over: its owner named it.
    expect(installedModules(checkoutOf(), {}, [join(root, "no-such-clone")])).toMatchObject([{ id: "beside-1", stage: "manifest" }]);
    // What else its manifest says wrong is said as it is of any module, under its own id.
    expect(problems({ name: "life-archive-thicket", lifeArchive: { mark: "done" } }).module).toMatchObject({ id: "thicket", beside: true, stage: "manifest", problem: expect.stringContaining(`its mark is "done"`) });
  });

  it("is no part of the checkout: a build of the first-party modules alone holds none kept beside", () => {
    const thicket = folderOf("clone", { name: "life-archive-thicket", lifeArchive: true });
    vi.stubEnv(MODULES_BESIDE_ENV, thicket);
    expect(installedModules(REPO, {}).map((module) => module.id)).toContain("thicket");
    expect(installedModules(REPO, { [FIRST_PARTY_ONLY]: "1" }).map((module) => module.id)).not.toContain("thicket");
  });
});

describe("a module kept beside the checkout, loaded", () => {
  /** A made-up module's module.ts, importing the SDK by its name, as a module in a repository of its own does. */
  const moduleSource = (id: string) => `import { defineModule } from "life-archive/sdk/server.ts";\nexport default defineModule({ id: ${JSON.stringify(id)}, privacy: { heldBack: ["the ${id} module's held-back line"] } });\n`;

  /** A made-up module `id` in a folder of its own outside any checkout, with the link to this checkout by which it finds the SDK. */
  function clone(id: string, declares = id): string {
    const folder = folderOf(`clone-of-${id}`, { name: `life-archive-${id}`, version: "0.2.0", lifeArchive: true });
    writeFileSync(join(folder, "module.ts"), moduleSource(declares));
    mkdirSync(join(folder, "node_modules"));
    symlinkSync(REPO, join(folder, "node_modules", "life-archive"));
    return folder;
  }

  it("loads from its own folder with the checkout's own, and is said once to have taken the place of the checkout's own of its id", async () => {
    const checkout = checkoutOf("thicket");
    const thicket = clone("thicket");
    const fernery = clone("fernery");
    const told: string[] = [];
    const loaded = await loadListed(installedModules(checkout, {}, [thicket, fernery]), { warn: (line) => told.push(line) });
    expect(loaded.broken).toEqual([]);
    expect(loaded.on.map((module) => [module.id, module.folder, module.version, module.definition.id])).toEqual([["fernery", fernery, "0.2.0", "fernery"], ["thicket", thicket, "0.2.0", "thicket"]]);
    expect(told).toEqual([`the module thicket is taken from ${thicket}, which ${MODULES_BESIDE_ENV} names, in place of this checkout's own (${join(checkout, "modules", "thicket")})`]);
  });

  it("is broken at its manifest when the environment names it and its link leads to another life archive, saying where it leads and how to join it here", async () => {
    const here = clone("thicket");
    const another = join(root, "another-checkout");
    mkdirSync(another, { recursive: true });
    const elsewhere = folderOf("clone", { name: "life-archive-fernery", version: "0.2.0", lifeArchive: true });
    mkdirSync(join(elsewhere, "node_modules"));
    symlinkSync(another, join(elsewhere, "node_modules", "life-archive"));
    // One with no link at all is left as found: its code may reach the SDK another way.
    const unjoined = folderOf("clone", { name: "life-archive-rockery", lifeArchive: true });
    vi.stubEnv(MODULES_BESIDE_ENV, [here, elsewhere, unjoined].join(delimiter));
    const listed = installedModules().filter((module) => module.beside);
    expect(listed.map((module) => [module.id, "problem" in module])).toEqual([["fernery", true], ["rockery", false], ["thicket", false]]);
    const problem = `${elsewhere} is joined to another life archive: its link to the life archive (node_modules/life-archive) leads to ${realpathSync(another)}, not to this checkout (${REPO.replace(/\/$/, "")}), so its code would run on that one's SDK and packages. Join it here (node ${join(REPO, "tools", "module", "cli.ts")} link, run in that folder), or take it out of ${MODULES_BESIDE_ENV}`;
    expect(listed[0]).toEqual({ id: "fernery", folder: elsewhere, beside: true, stage: "manifest", problem });
    expect(joinedElsewhere({ id: "fernery", folder: elsewhere, mark: null, lines: {}, beside: true })).toMatchObject({ stage: "manifest", problem });
    // The loader says it broken and loads the rest; a command asking what the one folder holds reads it as it is, so it can be joined here.
    const loaded = await loadListed(listed.filter((module) => module.id !== "rockery"), { warn: () => {} });
    expect(loaded.broken).toEqual([{ id: "fernery", folder: elsewhere, beside: true, stage: "manifest", problem }]);
    expect(loaded.on.map((module) => module.id)).toEqual(["thicket"]);
    expect(installedModules(REPO, {}, [elsewhere]).filter((module) => module.beside)).toEqual([expect.objectContaining({ id: "fernery", folder: elsewhere, beside: true, mark: null })]);
  });

  it("is broken when its module.ts names another id than its package.json gives, said by what names it", async () => {
    const folder = clone("bog-garden", "rockery");
    const loaded = await loadListed(installedModules(checkoutOf(), {}, [folder]), { warn: () => {} });
    expect(loaded.broken).toEqual([{ id: "bog-garden", folder, stage: "declarations", problem: `${join(folder, "module.ts")} says it is module "rockery", but its package.json names it bog-garden` }]);
  });
});
