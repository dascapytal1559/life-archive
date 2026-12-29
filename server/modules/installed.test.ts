// A module's manifest (installed.ts's manifestOf): its package.json's `lifeArchive`, read without importing the module,
// here its pages in the menu (`pages`), which the server tells the page (loader.ts's moduleMenuPages), a private
// module's, which may say its pages and no mark, and the range of the SDK's versions it runs on (`sdk`), which the
// loader holds it to; and a module's package.json read from its folder (installedModules): npm's own `version` beside
// the manifest, and a package.json this life archive cannot read judged by its range first; and a module's id, the one
// rule (isModuleId), with a folder whose name is no id passed over as no module. Made-up modules and pages throughout.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { parseRange } from "../../src/versionRange.ts";
import { absentFirstParty, FIRST_PARTY_FILE, firstPartyModules, firstPartyText, installedModules, isModuleId, manifestOf, pagesByModule, sdkOutside, statedVersion } from "./installed.ts";

const lines = { name: "Garden", tracks: "What they planted, and when." };

describe("a module's pages in its manifest", () => {
  it("are each its key and, if it says, where it would like to sit; an empty list when it says none, and left out when it says nothing of them", () => {
    expect(manifestOf({ mark: "ready", ...lines, pages: [{ key: "garden", order: 2 }, { key: "garden-shed" }] })).toEqual({
      mark: "ready", lines, pages: [{ key: "garden", order: 2 }, { key: "garden-shed" }],
    });
    expect(manifestOf({ mark: "ready", pages: [{ key: "pond", order: -1.5 }] })).toMatchObject({ pages: [{ key: "pond", order: -1.5 }] });
    expect(manifestOf({ mark: "base", pages: [] })).toMatchObject({ mark: "base", pages: [] });
    expect(manifestOf({ mark: "base" })).toEqual({ mark: "base", lines: {} });
    expect(manifestOf(true)).toEqual({ mark: null, lines: {} });
  });

  it("may be a private module's, which says no mark and is on, as one saying only true is", () => {
    expect(manifestOf({ pages: [{ key: "orchard" }] })).toEqual({ mark: null, lines: {}, pages: [{ key: "orchard" }] });
    expect(manifestOf({})).toEqual({ mark: null, lines: {} });
  });

  it("makes the manifest broken, saying what is wrong in plain words, when a page is not a page", () => {
    const wrong = (pages: unknown) => manifestOf({ mark: "ready", pages });
    expect(wrong("garden")).toBe(`its lifeArchive is not a module's: its pages are not a list (docs/modules.md's "Marks")`);
    expect(wrong({ key: "garden" })).toMatch(/its pages are not a list/);
    expect(wrong(["garden"])).toMatch(/its page 1 is not a page \(such as \{"key": "garden", "order": 2\}\)/);
    expect(wrong([{ key: "garden beds" }])).toMatch(/its page 1's key is "garden beds", not lower-case words joined by dashes/);
    expect(wrong([{ key: "Garden" }])).toMatch(/its page 1's key is "Garden", not lower-case words joined by dashes/);
    expect(wrong([{ order: 2 }])).toMatch(/its page 1's key is undefined, not lower-case words joined by dashes/);
    expect(wrong([{ key: "garden" }, { key: "garden", order: 1 }])).toMatch(/it names its page garden twice/);
    expect(wrong([{ key: "garden", order: "2" }])).toMatch(/its page garden's order is "2", not a number/);
    expect(wrong([{ key: "garden", order: null }])).toMatch(/its page garden's order is null, not a number/);
    expect(wrong([{ key: "garden", label: "Garden" }])).toMatch(/its page garden says "label", which nothing reads/);
    // A page of the console's is a step under /life-archive by its key, and /life-archive/pages is the modules' own pages'.
    expect(wrong([{ key: "pages" }])).toMatch(/its page pages's address would be \/life-archive\/pages, where the modules' pages of their own are served/);
    expect(wrong([{ key: "assets" }])).toMatch(/its page assets's address would be \/life-archive\/assets, where a built demo keeps its pages' files/);
    // Each folder of viewer/ Vite serves the console's own files from, at its name under /life-archive.
    for (const key of ["console", "demo", "maps", "skin", "sources", "ui"]) {
      expect(wrong([{ key }])).toMatch(new RegExp(`its page ${key}'s address would be /life-archive/${key}, from where Vite serves the console's own files`));
    }
    // Every fault at once, with the rest of what is wrong.
    expect(manifestOf({ mark: "done", pages: [{ key: "a-" }, { key: "b", order: "x" }] })).toBe(
      `its lifeArchive is not a module's: its mark is "done", not one of base, ready, unfinished; its page 1's key is "a-", not lower-case words joined by dashes; its page b's order is "x", not a number (docs/modules.md's "Marks")`,
    );
  });

  it("are told the page by module id, for those whose manifest states them, an empty list among them", () => {
    expect(pagesByModule([
      { id: "garden", folder: "/made-up/modules/garden", pages: [{ key: "garden", order: 2 }] },
      { id: "shed", folder: "/made-up/modules/shed", pages: [] },
      { id: "garbled", folder: "/made-up/modules/garbled" },
    ])).toEqual({ garden: [{ key: "garden", order: 2 }], shed: [] });
  });
});

describe("the range of the SDK's versions a module's manifest says it runs on", () => {
  it("is read as npm writes a range, beside the rest of the manifest", () => {
    expect(manifestOf({ sdk: "^1.0.0", mark: "ready", ...lines, pages: [] })).toEqual({ mark: "ready", lines, pages: [], sdk: parseRange("^1.0.0") });
    for (const sdk of ["^1.2.0", "^1.2", "~1.2.3", "1.x", "1.2.x", ">=1.2.0 <2.0.0", "1.2.3", "*", "^1.0.0 || ^2.0.0", "1.0.0 - 1.4"]) {
      expect(manifestOf({ sdk }), sdk).toEqual({ mark: null, lines: {}, sdk: parseRange(sdk) });
    }
    expect((manifestOf({ sdk: "^1.2.0" }) as { sdk: { text: string } }).sdk.text).toBe("^1.2.0");
  });

  it("is none when the manifest is true or says no sdk: a private module is taken as written for the SDK it finds", () => {
    expect(manifestOf(true)).toEqual({ mark: null, lines: {} });
    expect(manifestOf({ mark: "base" })).not.toHaveProperty("sdk");
    expect(manifestOf({})).toEqual({ mark: null, lines: {} });
  });

  it("makes the manifest broken, said as its other wrong lines are, when it is not a range this life archive reads", () => {
    const wrong = (sdk: unknown) => manifestOf({ sdk, mark: "ready" });
    expect(wrong("^1.0.0-beta.1")).toBe(`its lifeArchive is not a module's: its sdk is "^1.0.0-beta.1", not a range of versions this life archive reads (such as "^1.0.0") (docs/modules.md's "Marks")`);
    expect(wrong(1)).toMatch(/its sdk is 1, not a range of versions/);
    expect(wrong(true)).toMatch(/its sdk is true, not a range of versions/);
    expect(wrong(null)).toMatch(/its sdk is null, not a range of versions/);
    expect(wrong(["^1.0.0"])).toMatch(/its sdk is \["\^1\.0\.0"\], not a range of versions/);
    expect(wrong("")).toMatch(/its sdk is "", not a range of versions/);
    expect(wrong("latest")).toMatch(/its sdk is "latest", not a range of versions/);
    // With the rest of what is wrong, the sdk first, as the manifest's keys are read.
    expect(manifestOf({ sdk: "v1", mark: "done" })).toBe(
      `its lifeArchive is not a module's: its sdk is "v1", not a range of versions this life archive reads (such as "^1.0.0"); its mark is "done", not one of base, ready, unfinished (docs/modules.md's "Marks")`,
    );
  });
});

describe("a module's package.json, read from its folder", () => {
  const root = mkdtempSync(join(tmpdir(), "life-archive-installed-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  let made = 0;
  /** The module `id`, installed alone in a checkout of its own with `packageJson` as its package.json: what installedModules finds of it. */
  const found = (id: string, packageJson: unknown) => {
    const checkout = join(root, `checkout-${++made}`);
    mkdirSync(join(checkout, "modules", id), { recursive: true });
    writeFileSync(join(checkout, "modules", id, "package.json"), JSON.stringify(packageJson));
    const [module] = installedModules(checkout, {});
    return { module: module!, file: join(checkout, "modules", id, "package.json"), folder: join(checkout, "modules", id) };
  };

  it("is refused when it has a page half and says nothing of its pages: the server answers a page of the console's only at an address it knows", () => {
    const withViewer = (id: string, lifeArchive: unknown) => {
      const { folder } = found(id, { name: `life-archive-${id}`, lifeArchive });
      writeFileSync(join(folder, "viewer.tsx"), "export default {};\n");
      return installedModules(join(folder, "..", ".."), {})[0]!;
    };
    expect(withViewer("garden", true)).toMatchObject({ id: "garden", stage: "manifest", problem: expect.stringMatching(/says nothing of its pages, and it has a page half \(viewer\.tsx\): name them in its lifeArchive\.pages, as \[\{ "key": "garden" \}\], or \[\] for none/) });
    expect(withViewer("orchard", { sdk: "^5.0.0" })).toMatchObject({ id: "orchard", stage: "manifest" });
    expect(withViewer("pond", { pages: [] })).toMatchObject({ id: "pond", pages: [] });
    expect(withViewer("meadow", { pages: [{ key: "meadow" }] })).toMatchObject({ id: "meadow", pages: [{ key: "meadow" }] });
    // With no page half, saying nothing of them is still a module (a private one's `true`).
    expect(found("shed", { name: "life-archive-shed", lifeArchive: true }).module).not.toHaveProperty("stage");
  });

  it("carries its version, npm's own beside the manifest, and none for a module that states none", () => {
    expect(found("pond", { name: "pond", version: "1.4.2", lifeArchive: { mark: "ready", ...lines } }).module).toMatchObject({ id: "pond", mark: "ready", lines, version: "1.4.2" });
    expect(found("pond", { version: "0.0.0", lifeArchive: true }).module).toMatchObject({ mark: null, version: "0.0.0" });
    expect(found("pond", { lifeArchive: true }).module).not.toHaveProperty("version");
    // A version is no key of the manifest: one written there is a key nothing reads.
    expect(found("pond", { lifeArchive: { version: "1.0.0" } }).module).toMatchObject({ problem: expect.stringMatching(/it says "version", which nothing reads/) });
    // A folder whose package.json says it is no module is none, whatever its version.
    expect(installedModules(join(root, "none"), {})).toEqual([]);
    const none = join(root, "not-a-module");
    mkdirSync(join(none, "modules", "pond"), { recursive: true });
    writeFileSync(join(none, "modules", "pond", "package.json"), JSON.stringify({ version: "soon" }));
    expect(installedModules(none, {})).toEqual([]);
  });

  it("keeps its version as written, whatever npm's form, and never refuses a module for it: one that is no word is none stated", () => {
    for (const version of ["1.0.0-beta.1", "1.0", "v1.0.0", "2026.11.18"]) {
      expect(found("herb-bed", { version, lifeArchive: { mark: "ready" } }).module, version).toMatchObject({ id: "herb-bed", mark: "ready", version });
    }
    for (const version of [1, "", "1.0 next", null, ["1.0.0"]]) {
      const { module } = found("herb-bed", { version, lifeArchive: true });
      expect(module, String(version)).not.toHaveProperty("problem");
      expect(module, String(version)).not.toHaveProperty("version");
    }
    expect(["1.0.0", "1.0.0-beta.1", "", "1.0 next", 1, undefined].map(statedVersion)).toEqual(["1.0.0", "1.0.0-beta.1", undefined, undefined, undefined, undefined]);
  });

  it("is judged by its range first: one saying what this life archive cannot read, for an SDK this one is outside, is said so, as the loader says it of a sound one", () => {
    // A module for a later SDK, saying a key this one does not read: update the life archive, not "nothing reads it".
    const later = found("pond", { version: "2.0.0", lifeArchive: { sdk: "^9.0.0", mark: "ready", jobs: ["water"] } });
    expect(later.module).toEqual({ id: "pond", folder: later.folder, stage: "range", problem: `${later.file} says it runs on SDK ^9.0.0, and this life archive's SDK is ${SDK_VERSION}: update the life archive` });
    // The one sentence, the loader's (sdkOutside).
    expect((later.module as { problem: string }).problem).toBe(sdkOutside({ folder: later.folder, sdk: parseRange("^9.0.0")! }));
    // So for an SDK before this one (update the module).
    const earlier = found("pond", { lifeArchive: { sdk: "^0.1.0", jobs: [] } });
    expect(earlier.module).toMatchObject({ problem: `${earlier.file} says it runs on SDK ^0.1.0, and this life archive's SDK is ${SDK_VERSION}: update the module` });
  });

  it("keeps today's words for a wrong manifest whose range this SDK is inside, says none, or cannot be read", () => {
    for (const sdk of [">=1.0.0", undefined, "v1"]) {
      const { module, file } = found("pond", { lifeArchive: { ...(sdk === undefined ? {} : { sdk }), jobs: [] } });
      const read = sdk === undefined || sdk === ">=1.0.0" ? "" : `its sdk is "${sdk}", not a range of versions this life archive reads (such as "^1.0.0"); `;
      expect(module, String(sdk)).toMatchObject({ problem: `${file}: its lifeArchive is not a module's: ${read}it says "jobs", which nothing reads (docs/modules.md's "Marks")` });
    }
  });

  it("leaves a sound manifest outside its range found, for the loader to refuse only when it is on", () => {
    expect(found("pond", { version: "1.0.0", lifeArchive: { sdk: "^9.0.0", mark: "ready" } }).module).toMatchObject({ id: "pond", mark: "ready", sdk: parseRange("^9.0.0"), version: "1.0.0" });
  });
});

describe("a module's id", () => {
  it("is lower-case words of letters and digits joined by dashes, a letter first, and nothing else", () => {
    for (const id of ["pond", "herb-bed", "bed2", "bed-2", "a-b-c", "x"]) expect([id, isModuleId(id)]).toEqual([id, true]);
    for (const name of ["", "2bed", "0", "2048", ".pond", ".pond-dot", "Pond", "herbBed", "herb_bed", "herb bed", " pond", "pond ", "-pond", "pond-", "-", "herb--bed", "pond.", "pond/bed", "../pond", "ünïcödé", "pond\n"]) {
      expect([name, isModuleId(name)]).toEqual([name, false]);
    }
  });

  it("is what a folder must be named to be a module: one that is no id is passed over without a word, whatever it holds", () => {
    const checkout = mkdtempSync(join(tmpdir(), "life-archive-installed-ids-"));
    try {
      // Each folder holds a sound module's package.json; on a disk that ignores case, no two names differ by case alone.
      const sound = { name: "pond", version: "1.0.0", lifeArchive: { mark: "ready" } };
      for (const name of ["pond", "herb-bed", ".pond-dot", "Garden", "herb_bed", "herb bed", "-pond", "herb--bed"]) {
        mkdirSync(join(checkout, "modules", name), { recursive: true });
        writeFileSync(join(checkout, "modules", name, "package.json"), JSON.stringify(sound));
      }
      // One that cannot be read is broken only when its name is an id: a stray folder is not even read.
      mkdirSync(join(checkout, "modules", ".unread"));
      writeFileSync(join(checkout, "modules", ".unread", "package.json"), "{ not json");
      expect(installedModules(checkout, {}).map((module) => [module.id, "problem" in module])).toEqual([["herb-bed", false], ["pond", false]]);
    } finally {
      rmSync(checkout, { recursive: true, force: true });
    }
  });
});

describe("the first-party modules a checkout does not have", () => {
  it("counts a module's folder holding only what an install left behind as not there", () => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-absent-"));
    try {
      expect(firstPartyModules(root)).toEqual([]);
      expect(absentFirstParty(root)).toEqual([]);
      // Only a line that takes one module's whole folder back names it: not the ignore of all, nor a file's line.
      writeFileSync(join(root, FIRST_PARTY_FILE), `/modules/*\n!/modules/reed/notes.md\n${firstPartyText(["shed", "pond", "garden"])}`);
      expect(firstPartyModules(root)).toEqual(["garden", "pond", "shed"]);
      mkdirSync(join(root, "modules", "pond", "node_modules", "left-behind"), { recursive: true });
      mkdirSync(join(root, "modules", "garden"), { recursive: true });
      writeFileSync(join(root, "modules", "garden", "package.json"), JSON.stringify({ name: "life-archive-garden", lifeArchive: true }));
      expect(absentFirstParty(root)).toEqual(["pond", "shed"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
