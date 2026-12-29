// A module's real snapshot and what keeps a build made with it off the web (snapshot.ts, realData.ts), on a made-up
// store alone (a made-up module's, made here; a shipped module's own, by its fixtures, is shipped/tools/demo/'s): the
// snapshot is a whole copy that leaves the store as it was, taken only of a module that declares real data; a build's
// mark is refused by the check, saying what the build holds; and nothing of it may be written inside git.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { emptyDictionary } from "../../server/privacyScan/dictionary.ts";
import { PrivacyScanner } from "../../server/privacyScan/scan.ts";
import { SETTINGS_FILE } from "../../server/settings.ts";
import { checkDemo } from "./check.ts";
import { asFreshInstall } from "./record.ts";
import { insideGit, REAL_DATA_MARK, realBuildOut, realDataOf, realDataWhat, type DemoModule } from "./realData.ts";
import { namedModules } from "./realRituals.ts";
import { tableCounts as counts } from "./tableCounts.ts";
import { placeSnapshot, realData, realOf, snapshotFile, snapshotOf, storeIn, takeSnapshot, today } from "./snapshot.ts";

let scratch: string;
let archive: string;
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** A made-up module whose real data a demo may hold (its store, data/garden.sqlite), and one that declares none. */
const STORE = join("data", "garden.sqlite");
const MADE_UP: DemoModule[] = [
  { id: "garden", definition: { demo: { record: async () => {}, real: { store: STORE, reaches: { calendar: true } } } } },
  { id: "shed", definition: { demo: { record: async () => {} } } },
];

/** A made-up garden store with a few rows in the folder `folder`. */
function writeGarden(folder: string): string {
  const file = storeIn(folder, "garden", STORE);
  mkdirSync(join(file, ".."), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE bed (name TEXT); INSERT INTO bed VALUES ('tomatoes'), ('beans');");
  db.close();
  return file;
}

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-snapshot-"));
  archive = join(scratch, "archive");
  writeGarden(archive);
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("a module's snapshot", () => {
  it("is of a module that declares real data, its store where it declares it", () => {
    expect(realOf("garden", MADE_UP).store).toBe(STORE);
    expect(() => realOf("shed", MADE_UP)).toThrow(/no module "shed" whose real data a demo may take: garden can/);
    expect(storeIn(archive, "garden", STORE)).toBe(join(archive, "modules", "garden", "data", "garden.sqlite"));
  });

  it("is a whole copy of the store, dated, in the archive's folder, and leaves the store as it was", async () => {
    const store = storeIn(archive, "garden", STORE);
    const before = sha(store);
    const file = await takeSnapshot(archive, "garden", STORE, "2026-03-15");
    expect(file).toBe(snapshotFile(archive, "garden", "2026-03-15"));
    expect(file).toBe(join(archive, "demo-snapshots", "garden-2026-03-15.sqlite3"));
    expect(sha(store)).toBe(before);
    expect(existsSync(`${file}.partial`)).toBe(false);
    expect(counts(file)).toEqual(counts(store));
    expect(counts(file)).toEqual({ bed: 2 });
    expect(snapshotOf(archive, "garden", "2026-03-15")).toBe(file);
  });

  it("is refused with no store, or a day that is not one; a build names only a snapshot taken", async () => {
    await expect(takeSnapshot(join(scratch, "no-archive"), "garden", STORE, "2026-03-15")).rejects.toThrow(/no garden store/);
    await expect(takeSnapshot(archive, "garden", STORE, "../x")).rejects.toThrow(/YYYY-MM-DD/);
    expect(() => snapshotOf(archive, "garden", "2026-03-14")).toThrow(/npm run snapshot:garden takes today's/);
    expect(() => snapshotOf(archive, "garden", "latest")).toThrow(/--real-garden names a snapshot by its day, YYYY-MM-DD/);
    expect(today(new Date(2026, 10, 3, 23, 59))).toBe("2026-11-03");
  });

  it("is a day's snapshot taken before, or today's taken now where the override asks", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-05T01:00:00Z"));
    try {
      expect(await realData(archive, { garden: "2026-03-15" }, MADE_UP, { take: false })).toEqual([{ id: "garden", day: "2026-03-15", store: STORE, snapshot: snapshotFile(archive, "garden", "2026-03-15") }]);
      const now = await realData(archive, { garden: "today" }, MADE_UP, { take: true });
      expect(now).toEqual([{ id: "garden", day: today(), store: STORE, snapshot: snapshotFile(archive, "garden", today()) }]);
      expect(existsSync(now[0]!.snapshot)).toBe(true);
      await expect(realData(archive, { shed: "2026-03-15" }, MADE_UP, { take: false })).rejects.toThrow(/no module "shed"/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is refused for a store outside the module's own folder, reading, copying and deleting nothing", async () => {
    // Another module's store, which the escaping path names.
    const other = join(archive, "modules", "shed", "tools.sqlite");
    mkdirSync(join(other, ".."), { recursive: true });
    writeFileSync(other, "another module's");
    for (const store of ["../shed/tools.sqlite", "data/../../shed/tools.sqlite", other, "."]) {
      expect(() => storeIn(archive, "garden", store)).toThrow(/is not a file of its own folder \(modules\/garden\/\)/);
      await expect(takeSnapshot(archive, "garden", store, "2026-03-16")).rejects.toThrow(/is not a file of its own folder/);
      await expect(placeSnapshot({ id: "garden", day: "2026-03-15", snapshot: snapshotFile(archive, "garden", "2026-03-15"), store }, archive)).rejects.toThrow(/is not a file of its own folder/);
    }
    expect(readFileSync(other, "utf8")).toBe("another module's");
    expect(existsSync(snapshotFile(archive, "garden", "2026-03-16"))).toBe(false);
  });

  it("puts the snapshot in place of a made-up store, leaving none of its journal files", async () => {
    const folder = join(scratch, "replaced");
    const store = writeGarden(folder);
    writeFileSync(`${store}-journal`, "");
    const snapshot = snapshotFile(archive, "garden", "2026-03-15");
    await placeSnapshot({ id: "garden", day: "2026-03-15", snapshot, store: STORE }, folder);
    expect(sha(store)).toBe(sha(snapshot));
    expect(existsSync(`${store}-journal`)).toBe(false);
  });

  it("is of the module its npm script names (snapshot:<id>), or of those named after it", () => {
    expect(namedModules([], "snapshot:orchard")).toEqual(["orchard"]);
    expect(namedModules(["garden"], "snapshot:orchard")).toEqual(["garden"]);
    expect(namedModules([], "build:demo")).toEqual([]);
    expect(namedModules([], undefined)).toEqual([]);
  });
});

describe("a build with real data", () => {
  it("goes to the archive's folder by default, and never inside git", () => {
    expect(realBuildOut("/somewhere/archive", { orchard: "2026-03-15" })).toBe("/somewhere/archive/demo-builds/real-orchard-2026-03-15");
    expect(realBuildOut("/somewhere/archive", { garden: "2026-03-15", orchard: "2026-03-16" })).toBe("/somewhere/archive/demo-builds/real-garden-2026-03-15-orchard-2026-03-16");
    expect(realBuildOut("/somewhere/archive")).toBe("/somewhere/archive/demo-builds/workspace");
    expect(insideGit(join(REPO, "dist-demo"))).toBe(true);
    expect(insideGit(join(REPO, "not", "yet", "made"))).toBe(true);
    expect(insideGit(join(scratch, "outside"))).toBe(false);
    // A folder linked into a checkout is inside it, though the path as written has no .git above it.
    mkdirSync(join(scratch, "checkout", ".git"), { recursive: true });
    mkdirSync(join(scratch, "checkout", "sub"), { recursive: true });
    symlinkSync(join(scratch, "checkout", "sub"), join(scratch, "demos"));
    expect(insideGit(join(scratch, "demos", "real"))).toBe(true);
  });

  it("is refused by the check, which says what it holds", async () => {
    const out = join(scratch, "marked");
    mkdirSync(join(out, "demo-data"), { recursive: true });
    writeFileSync(join(out, "_headers"), "/*\n  X-Test: 1\n");
    const clean = { scanner: new PrivacyScanner(emptyDictionary()), archives: [] };
    expect(await checkDemo(out, clean)).toEqual([]);
    expect(realDataOf(out)).toBeNull();
    writeFileSync(join(out, REAL_DATA_MARK), JSON.stringify({ notice: "x", real: { garden: "2026-03-15" }, builtAt: "now" }));
    expect(realDataOf(out)?.real).toEqual({ garden: "2026-03-15" });
    expect(await checkDemo(out, clean)).toEqual([`${REAL_DATA_MARK}: built with real data (the garden snapshot of 2026-03-15): never publishable`]);
    // A mark from before modules declared their real data, its module named at its top, says the same.
    writeFileSync(join(out, REAL_DATA_MARK), JSON.stringify({ notice: "x", orchard: "2026-03-15", builtAt: "now" }));
    expect(await checkDemo(out, clean)).toEqual([`${REAL_DATA_MARK}: built with real data (the orchard snapshot of 2026-03-15): never publishable`]);
    // A mark that does not read is refused all the same.
    writeFileSync(join(out, REAL_DATA_MARK), "{");
    expect(await checkDemo(out, clean)).toEqual([`${REAL_DATA_MARK}: built with real data (real data of an unknown kind): never publishable`]);
    // So is one that reads as no mark: null, false, a number, a list.
    for (const text of ["null", "false", "0", "[]"]) {
      writeFileSync(join(out, REAL_DATA_MARK), text);
      expect(realDataOf(out), text).toMatchObject({ unreadable: true });
      expect(await checkDemo(out, clean), text).toEqual([`${REAL_DATA_MARK}: built with real data (real data of an unknown kind): never publishable`]);
    }
    writeFileSync(join(out, REAL_DATA_MARK), JSON.stringify({ notice: "x", workspace: ["rail", "garden"], builtAt: "now" }));
    expect(await checkDemo(out, clean)).toEqual([`${REAL_DATA_MARK}: built with real data (the owner's rail, garden settings): never publishable`]);
    expect(realDataWhat({ notice: "x", real: { garden: "2026-03-15" }, workspace: ["rail"], builtAt: "now" })).toBe("the garden snapshot of 2026-03-15 and the owner's rail settings");
  });
});

describe("the demo's settings", () => {
  it("say the ready pages, or every page, and switch a module on by name", () => {
    const folder = join(scratch, "settings");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, SETTINGS_FILE), JSON.stringify({ pages: "all", modules: { shed: false }, timeZone: "UTC" }));
    expect(asFreshInstall(folder)).toEqual({ pages: "all", modules: { shed: false } });
    expect(asFreshInstall(folder, "ready")).toEqual({ pages: "ready", modules: { shed: false } });
    expect(asFreshInstall(folder, "all", ["garden"])).toEqual({ pages: "all", modules: { shed: false, garden: true } });
    expect(JSON.parse(readFileSync(join(folder, SETTINGS_FILE), "utf8"))).toEqual({ pages: "all", modules: { shed: false, garden: true }, timeZone: "UTC" });
  });
});
