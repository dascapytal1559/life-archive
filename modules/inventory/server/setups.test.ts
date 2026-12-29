// The inventory's setups as the store keeps them (store.ts, setupRules.ts), on made-up things: the step that adds them
// gives every correction kept before it the four facts as none; a setup set at once, each thing changed a correction
// and a thing not listed leaving it; the rules its links keep on every write, refused with nothing kept; places held to
// their bounds, to a thousandth and in one order; his words of a setup beside it, no taste note; and an erased thing's
// cable taken out of what plugged into it, a correction of each.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openModuleDatabase } from "life-archive/sdk/server.ts";
import type { Place } from "../wire.ts";
import { linkProblem, placesOf } from "./setupRules.ts";
import { INVENTORY_SCHEMA, Inventory, InventoryRefused, NO_SETUP, type NewItem } from "./store.ts";

let root: string;
let db: DatabaseSync;
let inventory: Inventory;
const filing = { by: "a-test", now: 1_000, toldAt: 900, why: null };

const thing = (what: string): NewItem => ({ what, brand: null, model: null, domain: "tech", status: "owned", owner: null, ...NO_SETUP, words: null });
const spot = (across: number, back: number, wide = 0.1): Place[] => [{ across, back, wide }];
const refusal = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof InventoryRefused) return error.message;
    throw error;
  }
  throw new Error("it was not refused");
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-setups-"));
  db = openModuleDatabase(join(root, "inventory.sqlite"), INVENTORY_SCHEMA).db;
  inventory = new Inventory(db);
  inventory.add([thing("laptop"), thing("dock"), thing("screen"), thing("speakers"), thing("lamp")], [], filing);
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

/** The desk: the laptop at the top, the dock on it, the screen and the speaker pair on the dock. */
const desk = () =>
  inventory.setSetup(
    "desk",
    [
      { item: 1, into: null, via: null, at: spot(0.9, 0.5) },
      { item: 2, into: 1, via: "Thunderbolt 4", at: spot(0.64, 0.36) },
      { item: 3, into: 2, via: "DisplayPort", at: [{ across: 0.5, back: 0.1, wide: 0.38, up: 0.18 }] },
      { item: 4, into: 2, via: "3.5 mm audio", at: [...spot(0.2, 0.1), ...spot(0.8, 0.1)] },
    ],
    "the made-up desk, all on the dock",
    filing,
  );

/** Where the step that adds setups stands among the migrations; the one after it adds the owner. */
const SETUPS_STEP = INVENTORY_SCHEMA.migrations.findIndex((step) => step.includes("ADD COLUMN setup"));

describe("the steps that add setups and the owner", () => {
  it("gives each correction kept before it the new facts as none, so every correction has one shape", async () => {
    const file = join(root, "older.sqlite");
    const older = openModuleDatabase(file, { ...INVENTORY_SCHEMA, migrations: INVENTORY_SCHEMA.migrations.slice(0, SETUPS_STEP) }).db;
    older.prepare("INSERT INTO item (what, domain, status, told_at, status_told_at, added_at, added_by) VALUES ('kettle', 'kitchen', 'owned', 1, 1, 1, 'a-test')").run();
    older
      .prepare("INSERT INTO item_edit (item_id, before_json, after_json, told_at, edited_at, edited_by) VALUES (1, ?, ?, 1, 1, 'a-test')")
      .run(JSON.stringify({ what: "kettle", brand: null, model: null, domain: "kitchen", status: "wanted" }), JSON.stringify({ what: "kettle", brand: null, model: null, domain: "kitchen", status: "owned" }));
    older.close();
    const now = openModuleDatabase(file, INVENTORY_SCHEMA).db;
    try {
      const [edit] = new Inventory(now).edits(1);
      expect(edit!.before).toEqual({ what: "kettle", brand: null, model: null, domain: "kitchen", status: "wanted", owner: null, setup: null, into: null, via: null, at: null });
      expect(edit!.after).toEqual({ what: "kettle", brand: null, model: null, domain: "kitchen", status: "owned", owner: null, setup: null, into: null, via: null, at: null });
      expect(new Inventory(now).item(1)).toMatchObject({ owner: null, setup: null, into: null, via: null, at: null });
    } finally {
      now.close();
    }
  });
});

describe("a setup", () => {
  it("is set at once, each thing changed a correction with it as it was, his words of it kept beside it and no taste note", () => {
    const set = desk();
    expect(set.changes.map((change) => [change.before.id, change.changed])).toEqual([
      [1, ["setup", "at"]],
      [2, ["setup", "into", "via", "at"]],
      [3, ["setup", "into", "via", "at"]],
      [4, ["setup", "into", "via", "at"]],
    ]);
    expect(inventory.item(4)).toMatchObject({ setup: "desk", into: 2, via: "3.5 mm audio", at: [{ across: 0.2, back: 0.1, wide: 0.1 }, { across: 0.8, back: 0.1, wide: 0.1 }] });
    expect(inventory.edits(2).at(-1)!.before).toMatchObject({ setup: null, into: null, via: null, at: null });
    const [setup] = inventory.setups();
    expect(setup!.setup).toBe("desk");
    expect(setup!.items.map((item) => item.id)).toEqual([1, 2, 3, 4]);
    expect(setup!.said.map((one) => one.words)).toEqual(["the made-up desk, all on the dock"]);
    expect(inventory.saying(set.said!)).toMatchObject({ item: null, setup: "desk" });
    expect(inventory.taste()).toEqual([]);
    expect(inventory.count()).toEqual({ owned: 5, wanted: 0, gone: 0, others: 0, taste: 0, setups: 1 });
  });

  // A setup emptied of its things and words is no longer kept; its look must not come back if the name is used again.
  it("lists how a setup is drawn only while the setup holds a thing or a saying", () => {
    inventory.setSetup("desk", [{ item: 1, into: null, via: null, at: spot(0.9, 0.5) }], null, filing, { size: 0.5, view: "arranged", order: 1 });
    expect(inventory.setupLooks()).toEqual([{ setup: "desk", size: 0.5, view: "arranged", order: 1 }]);
    inventory.setSetup("desk", [], null, filing);
    expect(inventory.setups()).toEqual([]);
    expect(inventory.setupLooks()).toEqual([]);
  });

  // His ask that every setup be a list unless he says otherwise (the inventory page's Setups tab, 24 December 2026).
  it("draws a setup as a list, as wide as a desk and in no place of the order, until told otherwise, and keeps each part of its look apart", () => {
    inventory.setSetup("coffee", [{ item: 5, into: null, via: null, at: null }], null, filing);
    expect(inventory.setupLooks()).toEqual([{ setup: "coffee", size: 1, view: "list", order: null }]);
    inventory.setSetup("coffee", [{ item: 5, into: null, via: null, at: null }], null, filing, { size: 0.5 });
    const set = inventory.setSetup("coffee", [{ item: 5, into: null, via: null, at: null }], null, filing, { order: 2 });
    expect(set.look).toEqual({ before: { size: 0.5, view: "list", order: null }, after: { size: 0.5, view: "list", order: 2 } });
    expect(inventory.setSetup("coffee", [{ item: 5, into: null, via: null, at: null }], null, filing, { size: 1, order: null }).look!.after).toEqual({ size: 1, view: "list", order: null });
    expect(db.prepare("SELECT count(*) AS n FROM setup_look").get()).toEqual({ n: 0 });
  });

  it("set again leaves what is as it was, takes out what is not listed, its cable and places with it, and changes nothing it is given as it is", () => {
    desk();
    const again = inventory.setSetup(
      "desk",
      [
        { item: 1, into: null, via: null, at: spot(0.9, 0.5) },
        { item: 2, into: 1, via: "Thunderbolt 4", at: spot(0.64, 0.36) },
        { item: 3, into: 2, via: "DisplayPort", at: [{ across: 0.5, back: 0.1, wide: 0.38, up: 0.18 }] },
      ],
      null,
      filing,
    );
    expect(again.changes.map((change) => [change.before.id, change.changed])).toEqual([[4, ["setup", "into", "via", "at"]]]);
    expect(again.said).toBeNull();
    expect(inventory.item(4)).toMatchObject(NO_SETUP);
    expect(inventory.setSetup("desk", [{ item: 1, into: null, via: null, at: spot(0.9, 0.5) }, { item: 2, into: 1, via: "Thunderbolt 4", at: spot(0.64, 0.36) }, { item: 3, into: 2, via: "DisplayPort", at: [{ across: 0.5, back: 0.1, wide: 0.38, up: 0.18 }] }], null, filing).changes).toEqual([]);
  });

  it("keeps nothing of a setting that would leave a link broken, or names a thing that is not kept or names one twice", () => {
    desk();
    const before = db.prepare("SELECT count(*) AS n FROM item_edit").get();
    for (const [things, says] of [
      [[{ item: 5, into: 5, via: null, at: null }], "cannot plug into itself"],
      [[{ item: 5, into: 99, via: null, at: null }], "item 5 plugs into item 99, which is not kept"],
      [[{ item: 5, into: null, via: "USB", at: null }], "has a cable"],
      [[{ item: 99, into: null, via: null, at: null }], "there is no inventory item 99"],
      [[{ item: 5, into: null, via: null, at: null }, { item: 5, into: null, via: null, at: null }], "listed twice"],
      [[{ item: 5, into: 2, via: "USB", at: null }], 'item 5 is in setup "studio" but item 2, which it plugs into, is in "desk"'],
      [[{ item: 2, into: null, via: null, at: null }], "item 3 is in setup \"desk\" but item 2, which it plugs into, is in \"studio\""],
    ] as const) {
      expect(refusal(() => inventory.setSetup("studio", things as never, "made-up words", filing))).toContain(says);
    }
    expect(refusal(() => inventory.setSetup("desk", [{ item: 1, into: 3, via: null, at: null }, { item: 2, into: 1, via: null, at: null }, { item: 3, into: 2, via: null, at: null }], null, filing))).toContain("plugs round into itself");
    expect(db.prepare("SELECT count(*) AS n FROM item_edit").get()).toEqual(before);
    expect(inventory.setups().map((one) => one.setup)).toEqual(["desk"]);
    expect(inventory.item(5)).toMatchObject(NO_SETUP);
  });

  it("keeps a thing's links on a correction too: a place needs a setup, and leaving a setup may not strand what plugs into it", () => {
    desk();
    const lamp = inventory.item(5)!;
    expect(refusal(() => inventory.update(5, { ...lamp, at: spot(0.1, 0.1) }, null, filing))).toBe("item 5 has a place on a desk but is in no setup");
    const dock = inventory.item(2)!;
    expect(refusal(() => inventory.update(2, { ...dock, ...NO_SETUP }, null, filing))).toContain('but item 2, which it plugs into, is in none');
    // Gone, a host keeps its facts, and what plugged into it still plugs into it (the page draws it loose).
    expect(inventory.update(2, { ...dock, status: "gone" }, null, filing)!.changed).toEqual(["status"]);
    expect(inventory.item(3)!.into).toBe(2);
  });

  it("erased, a thing's cable comes out of what plugged into it, a correction of each", () => {
    desk();
    expect(inventory.remove({ item: 2 }, filing)).toEqual({ item: 2, unplugged: [3, 4] });
    for (const id of [3, 4]) {
      expect(inventory.item(id)).toMatchObject({ setup: "desk", into: null, via: null });
      expect(inventory.edits(id).at(-1)).toMatchObject({ before: { into: 2 }, after: { into: null, via: null } });
    }
    expect(db.prepare("SELECT why FROM item_edit WHERE item_id = 3 ORDER BY id DESC LIMIT 1").get()).toEqual({ why: "item 2, which it plugged into, was erased" });
  });

  it("is placed by the page's Arrange as a correction of its places alone, for a thing in a setup only", () => {
    desk();
    const moved = inventory.place(2, spot(0.6, 0.3), filing)!;
    expect(moved.edit).not.toBeNull();
    expect(moved.after.at).toEqual(spot(0.6, 0.3));
    expect(inventory.place(2, spot(0.6, 0.3), filing)!.edit).toBeNull();
    expect(refusal(() => inventory.place(5, spot(0.6, 0.3), filing))).toBe("item 5 is in no setup, so it has no desk to stand on");
    expect(inventory.place(99, spot(0.6, 0.3), filing)).toBeNull();
  });
});

describe("a thing's places", () => {
  const read = (value: unknown) => placesOf(value, (why) => new InventoryRefused(why));

  it("are one to four, each its across, back and wide in their bounds, with up and tall when it has them, to a thousandth and in one order", () => {
    expect(read([{ wide: 0.12345, back: 0.5, across: 0.25, tall: 0.75 }])).toEqual([{ across: 0.25, back: 0.5, wide: 0.123, tall: 0.75 }]);
    expect(JSON.stringify(read([{ tall: 1, up: 0.2, wide: 0.1, back: 0, across: 1 }]))).toBe('[{"across":1,"back":0,"wide":0.1,"up":0.2,"tall":1}]');
    for (const [value, says] of [
      [null, "a list of 1 to 4"],
      [[], "a list of 1 to 4"],
      [Array.from({ length: 5 }, () => ({ across: 0.5, back: 0.5, wide: 0.1 })), "a list of 1 to 4"],
      [[{ across: 0.5, back: 0.5 }], "place 1's wide is missing"],
      [[{ across: -0.1, back: 0.5, wide: 0.1 }], "place 1's across is -0.1: it is a number from 0 to 1"],
      [[{ across: 0.5, back: 0.5, wide: 0.01 }], "wide is 0.01: it is a number from 0.02 to 1"],
      [[{ across: 0.5, back: 0.5, wide: 0.1, tall: 9 }], "tall is 9"],
      [[{ across: 0.5, back: 0.5, wide: 0.1, up: Number.NaN }], "up is null"],
      [[{ across: 0.5, back: 0.5, wide: 0.1, height: 1 }], 'has "height", which a place has not'],
      [["here"], "place 1 is not a place"],
    ] as const) {
      expect(() => read(value), JSON.stringify(value)).toThrow(says);
    }
  });

  it("are refused by the store as it writes them, so no caller writes one out of bounds", () => {
    expect(refusal(() => inventory.setSetup("desk", [{ item: 1, into: null, via: null, at: [{ across: 3, back: 0.5, wide: 0.1 }] }], null, filing))).toContain("across is 3");
    expect(refusal(() => inventory.add([{ ...thing("mic"), setup: "desk", at: [] }], [], filing))).toContain("a list of 1 to 4");
  });
});

describe("a setup's links", () => {
  it("hold when each thing plugs into another kept in its setup, never itself or round into itself, a cable only with a link and a place only in a setup", () => {
    const links = (rows: Array<[number, string | null, number | null, string | null, Place[] | null]>) => rows.map(([id, setup, into, via, at]) => ({ id, setup, into, via, at }));
    expect(linkProblem(links([[1, "desk", null, null, null], [2, "desk", 1, "USB", spot(0.5, 0.5)]]))).toBeNull();
    expect(linkProblem(links([[1, "desk", 2, null, null], [2, "desk", 1, null, null]]))).toContain("plugs round into itself");
    expect(linkProblem(links([[1, null, null, null, spot(0.5, 0.5)]]))).toContain("has a place on a desk but is in no setup");
    expect(linkProblem(links([[1, "desk", null, null, null], [2, null, 1, null, null]]))).toContain("plugs into item 1 but is in no setup");
  });
});
