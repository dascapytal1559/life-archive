// This Mac's demo override (override.ts), on a made-up archive alone: read when it is there and refused when it is
// wrong; the real data it names is that of a module that declares it (a made-up one here), a snapshot taken now
// ("today") or one taken before; the owner's settings it names are read as the archive keeps them (the rail's order with only the repository's pages, never a private module's place) or put in by the module
// they are a part of; without it, none. Its finding the shipped modules' parts by the loader is
// shipped/tools/demo/override.test.ts's.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoSource, OVERRIDE_FILE, overrideReal, overrideWorkspace, readOverride, repositoryAspects } from "./override.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { railOrderFile } from "../../server/viewer/railOrder.ts";
import type { DemoModule } from "./realData.ts";
import { snapshotFile, storeIn, takeSnapshot, today } from "./snapshot.ts";

let scratch: string;
let archive: string;
const write = (value: unknown) => writeFileSync(join(archive, OVERRIDE_FILE), typeof value === "string" ? value : JSON.stringify(value));

/** A made-up module whose real data a demo may take (its store, garden.sqlite), and one that declares none. */
const STORE = "garden.sqlite";
const MADE_UP: DemoModule[] = [
  { id: "garden", definition: { demo: { record: async () => {}, real: { store: STORE, reaches: { calendar: true } } } } },
  { id: "shed", definition: { demo: { record: async () => {} } } },
];

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-override-"));
  archive = join(scratch, "archive");
  mkdirSync(join(archive, "modules", "garden"), { recursive: true });
  const db = new DatabaseSync(storeIn(archive, "garden", STORE));
  db.exec("CREATE TABLE bed (name TEXT); INSERT INTO bed VALUES ('tomatoes');");
  db.close();
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("this Mac's demo override", () => {
  it("is none without its file, and takes no real data then", async () => {
    expect(readOverride(archive, ["garden"])).toBeNull();
    expect(await overrideReal(archive, null, MADE_UP)).toEqual([]);
    expect(await demoSource(archive, {}, [], () => {}, MADE_UP)).toEqual({});
  });

  it("names a module's real data by a snapshot's day or today, of a module that declares it, and nothing else", () => {
    write({ real: { garden: "today" } });
    expect(readOverride(archive, ["garden"])).toEqual({ real: { garden: "today" } });
    write({ real: { garden: "2026-03-15" } });
    expect(readOverride(archive, ["garden"])).toEqual({ real: { garden: "2026-03-15" } });
    write({ real: {} });
    expect(readOverride(archive, ["garden"])).toEqual({});
    write({ real: { shed: "today" } });
    expect(() => readOverride(archive, ["garden"])).toThrow(/names shed: a demo can take only garden from the real data/);
    expect(() => readOverride(archive, [])).toThrow(/a demo can take only nothing from the real data/);
    write({ real: { garden: "latest" } });
    expect(() => readOverride(archive, ["garden"])).toThrow(/"garden" is "today" or a snapshot's day/);
    write({ garden: "today" });
    expect(() => readOverride(archive, ["garden"])).toThrow(/no "real" object nor "workspace" list \(such as \{"real": \{"garden": "today"\}/);
    write({ real: "garden" });
    expect(() => readOverride(archive, ["garden"])).toThrow(/"real" is an object/);
    write("{");
    expect(() => readOverride(archive, ["garden"])).toThrow(/does not read as JSON/);
    rmSync(join(archive, OVERRIDE_FILE));
  });

  it("names the owner's settings it takes, and nothing else", () => {
    write({ real: { garden: "today" }, workspace: ["rail", "garden", "rail"] });
    expect(readOverride(archive, ["garden"])).toEqual({ real: { garden: "today" }, workspace: ["rail", "garden"] });
    write({ workspace: ["garden"] });
    expect(readOverride(archive, ["garden"])).toEqual({ workspace: ["garden"] });
    write({ workspace: ["rail", "Not a name"] });
    expect(() => readOverride(archive, ["garden"])).toThrow(/"workspace" is a list/);
    write({ workspace: "rail" });
    expect(() => readOverride(archive, ["garden"])).toThrow(/"workspace" is a list/);
    rmSync(join(archive, OVERRIDE_FILE));
  });

  it("reads the rail it names as the archive keeps it, without a private module's place, and has each module named put its own part in", async () => {
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    // A module's part: a made-up one, writing what it took from the archive into the made-up folder.
    const parts = new Map([["garden", async (from: string, folder: string) => writeFileSync(join(folder, "garden.json"), JSON.stringify({ from }))]]);
    expect(await overrideWorkspace(archive, null, [], log, parts)).toBeUndefined();
    expect(await overrideWorkspace(archive, { real: { garden: "today" } }, [], log, parts)).toBeUndefined();
    // Nothing kept yet: the rail's own order, said so.
    expect((await overrideWorkspace(archive, { workspace: ["rail", "garden"] }, [], log, parts))?.pages).toEqual({ modules: ["garden"] });
    expect(lines).toEqual([expect.stringMatching(/keeps no rail order yet/)]);
    writeFileSync(railOrderFile(archive), JSON.stringify({ order: ["events", "nursery", "garden", "nursery-log", "beehive"] }));
    const taken = await overrideWorkspace(archive, { workspace: ["rail", "garden"] }, ["events", "garden", "beehive"], log, parts);
    expect(taken).toMatchObject({ names: ["rail", "garden"], pages: { rail: ["events", "garden", "beehive"], modules: ["garden"] } });
    const folder = join(scratch, "made-up");
    mkdirSync(folder, { recursive: true });
    await taken!.place(folder);
    expect(JSON.parse(readFileSync(join(folder, "garden.json"), "utf8"))).toEqual({ from: archive });
    // A repository's own pages, whether or not a private module is installed here: no nursery's.
    const checkout = join(scratch, "checkout");
    const install = (id: string, pages: unknown) => {
      mkdirSync(join(checkout, "modules", id), { recursive: true });
      writeFileSync(join(checkout, "modules", id, "package.json"), JSON.stringify({ name: "made-up", private: true, lifeArchive: { pages } }));
    };
    install("garden", [{ key: "garden", order: 1 }]);
    install("nursery", [{ key: "nursery" }, { key: "nursery-log" }]);
    // Where no list says which modules are first-party, it says nothing rather than let a private page through,
    // whatever git tracks (the private one here).
    execFileSync("git", ["init", "-q"], { cwd: checkout });
    execFileSync("git", ["add", "modules/nursery/package.json"], { cwd: checkout });
    expect(() => repositoryAspects(checkout)).toThrow(/\.gitignore is not there/);
    writeFileSync(join(checkout, FIRST_PARTY_FILE), firstPartyText(["garden"]));
    expect(repositoryAspects(checkout)).toEqual(["events", "garden"]);
    expect((await overrideWorkspace(archive, { workspace: ["rail"] }, repositoryAspects(checkout), log, parts))?.pages).toEqual({ rail: ["events", "garden"] });
    await expect(overrideWorkspace(archive, { workspace: ["rail", "theme"] }, [], log, parts)).rejects.toThrow(/names "theme": a demo can take only rail, garden/);
  });

  it("takes today's snapshot for today, uses a day's that was taken, and refuses one that was not", async () => {
    const now = await overrideReal(archive, { real: { garden: "today" } }, MADE_UP);
    expect(now).toEqual([{ id: "garden", day: today(), store: STORE, snapshot: snapshotFile(archive, "garden", today()) }]);
    expect(existsSync(now[0]!.snapshot)).toBe(true);
    await takeSnapshot(archive, "garden", STORE, "2026-03-15");
    expect(await overrideReal(archive, { real: { garden: "2026-03-15" } }, MADE_UP)).toEqual([{ id: "garden", day: "2026-03-15", store: STORE, snapshot: snapshotFile(archive, "garden", "2026-03-15") }]);
    await expect(overrideReal(archive, { real: { garden: "2026-03-14" } }, MADE_UP)).rejects.toThrow(/npm run snapshot:garden/);
    expect(await overrideReal(archive, {}, MADE_UP)).toEqual([]);
  });

  it("is what a build takes by its flags: --real-<id> alone, else the override unless --no-override, else nothing", async () => {
    const snapshot = await takeSnapshot(archive, "garden", STORE, "2026-03-16");
    const real = [{ id: "garden", day: "2026-03-16", store: STORE, snapshot }];
    writeFileSync(railOrderFile(archive), JSON.stringify({ order: ["garden", "events"] }));
    const source = (flags: Parameters<typeof demoSource>[1]) => demoSource(archive, flags, ["events", "garden"], () => {}, MADE_UP);
    expect(await source({})).toEqual({});
    write({ real: { garden: "2026-03-16" }, workspace: ["rail"] });
    expect(await source({})).toMatchObject({ real, workspace: { names: ["rail"], pages: { rail: ["garden", "events"] } } });
    expect(await source({ noOverride: true })).toEqual({});
    expect(await source({ real: { garden: "2026-03-16" }, noOverride: true })).toEqual({ real });
    expect(await source({ real: { garden: "2026-03-16" } })).toEqual({ real });
    expect(await source({ real: {} })).toMatchObject({ real });
    await expect(source({ real: { garden: "2026-03-13" } })).rejects.toThrow(/npm run snapshot:garden/);
    await expect(source({ real: { shed: "2026-03-16" } })).rejects.toThrow(/no module "shed" whose real data a demo may take/);
    rmSync(join(archive, OVERRIDE_FILE));
  });
});
