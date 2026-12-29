// What `npm run modules -- list` says (list.ts), on made-up modules: which are on in an archive by the loader's own
// rule, each one's version, the broken with why, one that is off and would not run here, a switch that names nothing, and
// where a module kept beside the checkout is kept.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseRange } from "../../src/versionRange.ts";
import { installedModules, type BrokenModule, type FoundModule } from "../modules/installed.ts";
import { listModules, listText } from "./list.ts";

const lines = { name: "Garden", tracks: "What they planted, and when.", suggestWhen: ["keep a garden diary"], needs: ["a garden"] };
const found = (id: string, mark: FoundModule["mark"], given: FoundModule["lines"] = lines, version?: string): FoundModule => ({ id, folder: `/made-up/modules/${id}`, mark, lines: given, pages: [], ...(version ? { version } : {}) });
const FILES = { settingsFile: "/made-up/settings.json" };

/** The list's text for `modules` in an archive with these switches and pages, on SDK 1.4.0. */
const text = (modules: ReadonlyArray<FoundModule | BrokenModule>, switches: Record<string, boolean> = {}, pages: "added" | "ready" | "all" = "added") =>
  listText(listModules(modules, { switches, pages, sdk: "1.4.0" }), FILES);

describe("the modules' list", () => {
  it("says which are on in this archive by the loader's own rule, each with the version it states, and how to switch one", () => {
    const modules = [found("garden", "ready", lines, "1.2.0"), found("weeds", "unfinished", lines, "0.3.0"), found("notes", "base", { name: "Notes", tracks: "Their notes." }, "1.0.0"), found("own", null, {})];
    const fresh = text(modules);
    expect(fresh).toContain("The base, on in every archive: Events, Notes.");
    expect(fresh).toMatch(/^ {2}off +garden +1\.2\.0 +Garden: What they planted, and when\.$/m);
    expect(fresh).toMatch(/^ {2}off +weeds +0\.3\.0 +Garden \(unfinished\): /m);
    // One that states no version has none said, and its words stand in the same column as the others'.
    expect(fresh).toMatch(/^ {2}on +own +a private module \(docs\/modules\.md\)$/m);
    const column = (row: RegExp, words: string) => fresh.split("\n").find((line) => row.test(line))!.indexOf(words);
    expect(column(/^ {2}on +own /, "a private module")).toBe(column(/^ {2}off +garden /, "Garden:"));
    expect(fresh).toContain("To switch one on or off: npm run modules -- on <id> (or off <id>), which writes its switch into /made-up/settings.json; then restart the archive's server.");
    expect(fresh).toContain("This life archive's SDK is 1.4.0: npm run modules -- check says whether each module here would run on it.");
    expect(text(modules, { garden: true })).toMatch(/^ {2}on +garden /m);
    expect(text(modules, {}, "ready")).toMatch(/^ {2}on +garden /m);
    expect(text(modules, { notes: false }, "all")).toContain("Events, Notes (switched off here).");
  });

  it("lists one that is on and says a range of the SDK this one is outside as broken, as the loader has it; and tells one that is off it would not run", () => {
    const modules = [{ ...found("garden", "ready"), sdk: parseRange("^2.0.0")! }, { ...found("weeds", "unfinished"), sdk: parseRange("^1.0.0")! }];
    const on = text(modules, { garden: true, weeds: true });
    expect(on).toMatch(/^Broken, so off:\n {2}broken +garden +.*garden\/package\.json says it runs on SDK \^2\.0\.0, and this life archive's SDK is 1\.4\.0: update the life archive$/m);
    expect(on).not.toMatch(/^ {2}on +garden /m);
    expect(on).toMatch(/^ {2}on +weeds /m);
    // Switched off, it is off, whatever its range: the loader never asks. The list says what switching it on would meet.
    const off = text(modules);
    expect(off).toMatch(/^ {2}off +garden +Garden: What they planted, and when\. \(it would not run here: .*says it runs on SDK \^2\.0\.0, and this life archive's SDK is 1\.4\.0: update the life archive\)$/m);
    expect(off).not.toContain("Broken, so off:");
  });

  it("lists one whose manifest could not be read as broken, with why, and one whose lines are missing, which the loader still switches on", () => {
    const modules = [found("bare", "ready", {}), found("sketch", "unfinished", { name: "Sketch" }), { id: "garbled", folder: "/made-up/modules/garbled", stage: "manifest" as const, problem: "/made-up/modules/garbled/package.json could not be read" }];
    const said = text(modules, { bare: true });
    expect(said).toMatch(/^ {2}on +bare +bare: its package\.json's lifeArchive says nothing of what it tracks$/m);
    expect(said).toMatch(/^ {2}off +sketch +Sketch \(unfinished\): /m);
    expect(said).toMatch(/^Broken, so off:\n {2}broken +garbled +\/made-up\/modules\/garbled\/package\.json could not be read$/m);
  });

  it("says a switch that names no module here, which switches nothing", () => {
    const modules = [found("garden", "ready")];
    expect(text(modules, { gardn: true, garden: true })).toContain(`The settings' modules name "gardn", of a module this checkout does not have, so it switches nothing here.`);
    expect(text(modules, { gardn: true, wedes: false })).toContain(`name "gardn", "wedes", of a module this checkout does not have, so they switch nothing here.`);
  });

  it("says where a module kept beside the checkout is kept, its folder, in the text and in the data, and nothing of the kind for one in modules/", () => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-list-beside-"));
    try {
      // A made-up checkout with the garden in its modules/, and the thicket and one that cannot be read kept beside it.
      const write = (folder: string, manifest: string) => {
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, "package.json"), manifest);
      };
      const checkout = join(root, "checkout");
      write(join(checkout, "modules", "garden"), JSON.stringify({ name: "life-archive-garden", version: "1.2.0", lifeArchive: { mark: "ready", ...lines } }));
      const thicket = join(root, "clones", "life-archive-thicket");
      write(thicket, JSON.stringify({ name: "life-archive-thicket", version: "0.4.0", lifeArchive: { mark: "ready", name: "Thicket", tracks: "What grows in the thicket.", suggestWhen: ["watch a thicket"], needs: [] } }));
      const garbled = join(root, "clones", "garbled");
      write(garbled, "{ not json");
      const list = listModules(installedModules(checkout, {}, [thicket, garbled]), { switches: { thicket: true }, pages: "added", sdk: "1.4.0" });
      expect(list.modules).toEqual([
        { id: "beside-2", state: "broken", mark: null, problem: expect.stringContaining("could not be read"), beside: garbled },
        { id: "garden", state: "off", mark: "ready", name: "Garden", tracks: lines.tracks, version: "1.2.0" },
        { id: "thicket", state: "on", mark: "ready", name: "Thicket", tracks: "What grows in the thicket.", version: "0.4.0", beside: thicket },
      ]);
      const said = listText(list, FILES);
      expect(said).toMatch(/^ {2}on +thicket +0\.4\.0 +Thicket: What grows in the thicket\.$/m);
      expect(said).toContain(
        ["", "Kept beside this checkout (LIFE_ARCHIVE_MODULES_BESIDE), each in a folder of its own, which its owner changes there:", `  beside-2  ${garbled}`, `  thicket   ${thicket}`, ""].join("\n"),
      );
      // With none kept beside, the list says nothing of it.
      expect(listText(listModules(installedModules(checkout, {}, []), { switches: {}, pages: "added", sdk: "1.4.0" }), FILES)).not.toContain("Kept beside");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is the same facts as data, for an agent: each module's state, version, range and why, and a switch that names nothing", () => {
    const modules = [{ ...found("garden", "ready", lines, "1.2.0"), sdk: parseRange("^2.0.0")!, experimental: true as const }, found("own", null, {})];
    const list = listModules(modules, { switches: { garden: true, gardn: true }, pages: "added", sdk: "1.4.0" });
    expect(list.sdk).toBe("1.4.0");
    expect(list.modules).toEqual([
      { id: "garden", state: "broken", mark: "ready", name: "Garden", tracks: lines.tracks, version: "1.2.0", sdk: "^2.0.0", problem: expect.stringContaining("update the life archive") },
      { id: "own", state: "on", mark: null },
    ]);
    expect(list.strangers).toEqual(["gardn"]);
  });
});
