// The one-time move of the database the module kept while it was called Gear (gearMove.ts): the first open with this
// code finds modules/gear/gear.sqlite and makes it modules/inventory/inventory.sqlite, every row with it, the
// write-ahead log folded in first; it refuses while another connection has the old file open, moving nothing; it does
// nothing where there is nothing to move or the new file is there already; and it leaves the old folder when something
// else is in it. SUNSET(sunset-la-inventory-page): goes with gearMove.ts once the data has moved.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moduleDatabaseFile, openModuleDatabase } from "life-archive/sdk/server.ts";
import { testingLifeArchive } from "life-archive/sdk/testing.ts";
import inventoryModule from "../module.ts";
import { gearDatabaseFile, moveGearOnce } from "./gearMove.ts";
import { INVENTORY, INVENTORY_DATABASE, INVENTORY_SCHEMA, Inventory } from "./store.ts";

let root: string;
const said: string[] = [];
const say = (line: string) => void said.push(line);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-gear-move-"));
  said.length = 0;
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A database as Gear kept it: the first five steps of the schema (Gear's own), in WAL mode, with a made-up item filed. Answers its connection, still open. */
function gearDatabase(): DatabaseSync {
  const file = gearDatabaseFile(root);
  mkdirSync(dirname(file), { recursive: true });
  const db = openModuleDatabase(file, { file: "gear.sqlite", migrations: SCHEMA_AS_GEAR }).db;
  // Written as Gear wrote them, its own columns alone (the inventory's later steps add more).
  db.prepare("INSERT INTO item (what, brand, model, domain, status, told_at, status_told_at, added_at, added_by) VALUES ('rice cooker', 'Examplecraft', NULL, 'kitchen', 'owned', 1, 1, 1, 'testing')").run();
  db.prepare("INSERT INTO said (item_id, words, told_at, added_at, added_by) VALUES (1, 'made-up words', 1, 1, 'testing'), (NULL, 'made-up taste', 1, 1, 'testing')").run();
  return db;
}

/** Gear's schema: the inventory's first five steps, before the 3D models' table. */
const SCHEMA_AS_GEAR = INVENTORY_SCHEMA.migrations.slice(0, 5);

const inventoryFile = () => moduleDatabaseFile(root, INVENTORY, INVENTORY_DATABASE);

describe("the move of the database it had as Gear", () => {
  it("makes gear.sqlite inventory.sqlite with every row, its log folded in, and removes the old folder left empty", () => {
    const db = gearDatabase();
    db.close();
    moveGearOnce(inventoryFile(), root, say);
    expect(existsSync(gearDatabaseFile(root))).toBe(false);
    expect(existsSync(dirname(gearDatabaseFile(root)))).toBe(false);
    expect(said).toEqual([`moved the inventory's database from ${gearDatabaseFile(root)}, where it was kept while the module was called Gear, to ${inventoryFile()}, and removed ${dirname(gearDatabaseFile(root))}, now empty`]);
    const moved = openModuleDatabase(inventoryFile(), INVENTORY_DATABASE, { folder: root }).db;
    try {
      const inventory = new Inventory(moved);
      expect(inventory.items().map((item) => [item.id, item.what, item.said.map((one) => one.words)])).toEqual([[1, "rice cooker", ["made-up words"]]]);
      expect(inventory.taste().map((one) => one.words)).toEqual(["made-up taste"]);
      expect(inventory.pictures().size).toBe(0);
    } finally {
      moved.close();
    }
  });

  it("refuses while another connection has the old database open, moving nothing", () => {
    const db = gearDatabase();
    try {
      expect(() => moveGearOnce(inventoryFile(), root, say)).toThrow(/is open in another process .*so it was not moved: stop that process, then start again/);
      expect(existsSync(gearDatabaseFile(root))).toBe(true);
      expect(existsSync(inventoryFile())).toBe(false);
      expect(said).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("does nothing where the inventory's database is there already, or there is no Gear to move", async () => {
    moveGearOnce(inventoryFile(), root, say);
    expect(await readdir(root)).toEqual([]);
    gearDatabase().close();
    mkdirSync(dirname(inventoryFile()), { recursive: true });
    writeFileSync(inventoryFile(), "");
    moveGearOnce(inventoryFile(), root, say);
    expect(existsSync(gearDatabaseFile(root))).toBe(true);
    moveGearOnce(":memory:", root, say);
    expect(said).toEqual([]);
  });

  it("leaves the old folder, saying so, when something else is in it", () => {
    gearDatabase().close();
    writeFileSync(join(dirname(gearDatabaseFile(root)), "made-up note.txt"), "a made-up note");
    moveGearOnce(inventoryFile(), root, say);
    expect(existsSync(inventoryFile())).toBe(true);
    expect(said[0]).toMatch(/still holds made-up note\.txt, left as it is$/);
  });

  it("runs as the module's database is first opened, so the archive's start finds the inventory as it was", async () => {
    gearDatabase().close();
    const life = await testingLifeArchive(root, inventoryModule);
    try {
      expect(new Inventory(life.module.db!).items().map((item) => item.what)).toEqual(["rice cooker"]);
      expect(existsSync(gearDatabaseFile(root))).toBe(false);
    } finally {
      life.close();
    }
  });
});
