// The inventory's own test: the module loads as the server loads it, writes its made-up inventory into its database
// (two of its items with their made-up pictures, kept in its folder of the archive's), pushes nothing into the
// calendar, names everything another module could meet by its id, keeps all of it open, and its Inventory table lists
// the items' facts (never his words) from its own database, the made-up desk's setup, what each plugs into and by what.

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NO_FILTERS, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import inventoryModule from "./module.ts";
import { picturesFolder } from "./server/pictures.ts";
import { INVENTORY, Inventory } from "./server/store.ts";
import { INVENTORY_TAB } from "./server/tab.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${INVENTORY}-`));
  life = await testingLifeArchive(root, inventoryModule);
  await inventoryModule.fixtures!.write(root, { folder: root, db: life.module.db! });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("keeps its made-up inventory in its own database, two items with made-up pictures, and pushes nothing into the calendar", async () => {
  expect(inventoryModule.database?.file).toBe(`${INVENTORY}.sqlite`);
  const pictures = new Inventory(life.module.db!).pictures();
  expect([...pictures.keys()]).toEqual([1, 2]);
  expect((await readdir(picturesFolder(root))).sort()).toEqual([...pictures.values()].map((picture) => picture.file).sort());
  expect(life.archive.calendar.sink.rowsOf(INVENTORY)).toEqual([]);
  expect(inventoryModule.calendar ?? []).toEqual([]);
});

it("names everything another module could meet by its own id, its reads facts and its writes write:inventory's", () => {
  const tools = life.module.answers.agents!.tools;
  expect(tools.map((tool) => [tool.name, tool.access])).toEqual([
    ["inventory_add", "write"],
    ["inventory_update", "write"],
    ["inventory_remove", "write"],
    ["inventory_list", "facts"],
    ["inventory_profile", "facts"],
    ["inventory_setup", "write"],
    ["inventory_picture", "write"],
    ["inventory_picture_remove", "write"],
  ]);
  expect(inventoryModule.tabs?.map((tab) => tab.spec.kind)).toEqual([INVENTORY]);
  expect(inventoryModule.commands).toBeUndefined();
  expect(inventoryModule.privacy?.sensitive ?? []).toEqual([]);
  expect(inventoryModule.privacy?.sensitiveGuards ?? []).toEqual([]);
});

it("lists each item's facts in its Inventory table, read from its own database, and never his words", () => {
  const answer = INVENTORY_TAB.rows(life.reads(), NO_FILTERS, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null });
  expect(answer.total).toBe(13);
  const cells = answer.rows.map((row) => row.cells);
  expect(cells.map((c) => [c.what, c.domain, c.status, c.owner, c.setup, c.into, c.via])).toEqual([
    ["road bike", "outdoors", "Gone", null, null, null, null],
    ["rice cooker", "kitchen", "Owned", null, null, null, null],
    ["frying pan", "kitchen", "Owned", null, null, null, null],
    ["chef's knife", "kitchen", "Wanted", null, null, null, null],
    ["hatchback", "car", "Owned", null, null, null, null],
    ["small hatchback", "car", "Owned", "Mira", null, null, null],
    ["laptop", "tech", "Owned", null, "desk", null, null],
    ["docking station", "tech", "Owned", null, "desk", "Samplebyte 14 M2", "Thunderbolt 4"],
    ["screen", "tech", "Owned", null, "desk", "Fictiport D9", "DisplayPort"],
    ["studio speakers (pair)", "tech", "Owned", null, "desk", "Fictiport D9", "3.5 mm audio"],
    ["keyboard", "tech", "Owned", null, "desk", "Fictiport D9", "USB"],
    ["mouse", "tech", "Owned", null, "desk", "Samplebyte 14 M2", "Bluetooth"],
    ["microphone", "tech", "Owned", null, "desk", "Fictiport D9", "USB"],
  ]);
  expect(cells.find((c) => c.what === "road bike")!.sayings).toBe(2);
  expect(JSON.stringify(answer)).not.toMatch(/never burns|everyday pan|hers, not mine|made-up words|made-up desk/);
  const facets = INVENTORY_TAB.facets(life.reads(), NO_FILTERS);
  expect(facets.domain!.map((v) => [v.value, v.count])).toEqual([["tech", 7], ["kitchen", 3], ["car", 2], ["outdoors", 1]]);
  expect(facets.setup!.map((v) => [v.value, v.label, v.count])).toEqual([["desk", "desk", 7], ["", "None", 6]]);
  expect(INVENTORY_TAB.rows(life.reads(), { ...NO_FILTERS, choices: { setup: [""] } }, { offset: 0, limit: 100, sort: "when", direction: "asc", after: null }).total).toBe(6);
  const detail = INVENTORY_TAB.detail(life.reads(), answer.rows[1]!.id);
  expect(detail.row.cells.what).toBe("rice cooker");
});
