// The inventory's tools at the agents' door (agents.ts), served by the door itself (server/mcp/) over a folder of the
// test's own and driven by the official MCP client, with made-up inventory: a facts key reads but never writes; a key
// granted write:inventory files items and taste notes with his words verbatim and when he told them, refuses the same
// item twice (kept, or listed twice in one message) unless asked, corrects an item in place (marking it gone among it) with an undo that puts it back, adds his
// further words beside the earlier ones, and erases an item (its picture's file with it) or a saying for good;
// inventory_profile groups it all by domain and status with his taste; and the call log keeps no word of his.

import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_PICTURES } from "../fixtures/inventory.ts";
import inventoryModule from "../module.ts";
import { keepPicture, picturesFolder } from "./pictures.ts";
import { Inventory } from "./store.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let factsKey: string;
let writerKey: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-agents-"));
  life = await testingLifeArchive(root, inventoryModule);
  const door = testingDoor(life);
  factsKey = door.keys.add("tester", [], Date.now());
  writerKey = door.keys.add("albert", ["write:inventory"], Date.now());
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as Array<{ type: string; text?: string }>;
  return { text: content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
}

async function answer<T>(client: Client, name: string, args: Record<string, unknown>): Promise<T> {
  const got = await call(client, name, args);
  expect(got.isError, got.text).toBe(false);
  return JSON.parse(got.text) as T;
}

interface ItemAnswer {
  item: number;
  what: string;
  brand: string | null;
  model: string | null;
  domain: string;
  status: string;
  told: string;
  status_told?: string;
  said: Array<{ said: number; words: string; told: string }>;
}

const TOLD = "2026-11-20T17:12:00+11:00";

describe("the inventory at the agents' door", () => {
  it("is read by a facts key, which cannot write, and start_here says what it is and what it needs", async () => {
    const client = await connect(factsKey);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(["inventory_list", "inventory_profile"]));
    expect(tools).not.toContain("inventory_add");
    expect(tools).not.toContain("inventory_update");
    expect(tools).not.toContain("inventory_remove");
    expect(tools).not.toContain("inventory_picture");
    expect(tools).not.toContain("inventory_picture_remove");
    const guide = (await call(client, "start_here", {})).text;
    expect(guide).toContain("`inventory_add` (a write, needs `write:inventory` (or `write`)");
    expect(guide).toContain("The owner's inventory and taste");
    await client.close();
  });

  it("files items and taste notes from one message, his words verbatim, all told when his message arrived", async () => {
    const client = await connect(writerKey);
    const filed = await answer<{ filed: { items: ItemAnswer[]; taste: Array<{ said: number; words: string; told: string }> }; undo: string }>(client, "inventory_add", {
      told: TOLD,
      items: [
        { what: "  hatchback ", brand: "Fictimotors", model: "2015 sport", domain: " Car ", words: "  I drive a made-up 2015 hatchback\r\n" },
        { what: "rice cooker", brand: "Examplecraft", model: "R5", domain: "kitchen" },
        { what: "chef's knife", domain: "kitchen", status: "wanted", words: "something premium for filleting" },
      ],
      taste: ["splurge on things I touch every day"],
    });
    expect(filed.filed.items.map((i) => [i.item, i.what, i.brand, i.model, i.domain, i.status])).toEqual([
      [1, "hatchback", "Fictimotors", "2015 sport", "car", "owned"],
      [2, "rice cooker", "Examplecraft", "R5", "kitchen", "owned"],
      [3, "chef's knife", null, null, "kitchen", "wanted"],
    ]);
    expect(filed.filed.items[0]!.said).toEqual([{ said: 1, words: "I drive a made-up 2015 hatchback", told: "2026-11-20T17:12:00+11:00" }]);
    expect(filed.filed.items[1]!.said).toEqual([]);
    expect(filed.filed.items.every((i) => i.told === "2026-11-20T17:12:00+11:00" && i.status_told === undefined)).toBe(true);
    expect(filed.filed.taste).toEqual([{ said: 3, words: "splurge on things I touch every day", told: "2026-11-20T17:12:00+11:00" }]);
    expect(filed.undo).toBe("inventory_remove with item 1; inventory_remove with item 2; inventory_remove with item 3; inventory_remove with said 3 (on his word only)");
    await client.close();
  });

  it("refuses the same item again, whatever its case, unless anyway; and files nothing of a call it refuses", async () => {
    const client = await connect(writerKey);
    const again = await call(client, "inventory_add", { items: [{ what: "frying pan", domain: "kitchen" }, { what: "Rice  Cooker", brand: "examplecraft", model: "r5", domain: "kitchen" }] });
    expect(again.isError).toBe(true);
    expect(again.text).toContain("nothing filed: item 2 is already \"Examplecraft R5 rice cooker\" (owned)");
    for (const [args, says] of [
      [{}, "give items, taste notes or both"],
      [{ items: [{ what: " ", domain: "kitchen" }] }, "item 1 says nothing of what it is"],
      [{ items: [{ what: "pan", domain: "kitchen/pans" }] }, "is not a short word"],
      [{ items: [{ what: "pan", domain: "kitchen", words: "x".repeat(4001) }] }, "at most 4000 characters"],
      [{ taste: ["fine"], told: "yesterday" }, "is not an instant"],
      [{ taste: ["fine"], told: "2099-01-01T00:00:00+11:00" }, "still to come"],
    ] as const) {
      const refused = await call(client, "inventory_add", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(says);
    }
    const listed = await answer<{ items: ItemAnswer[] }>(client, "inventory_list", {});
    expect(listed.items.map((i) => i.what)).toEqual(["hatchback", "rice cooker", "chef's knife"]);
    const twice = await answer<{ filed: { items: ItemAnswer[] } }>(client, "inventory_add", { items: [{ what: "rice cooker", brand: "Examplecraft", model: "R5", domain: "kitchen" }], anyway: true });
    expect(twice.filed.items[0]!.item).toBe(4);
    expect(await answer(client, "inventory_remove", { item: 4 })).toEqual({ erased: { item: 4 } });
    await client.close();
  });

  it("refuses an item listed twice in one message, whatever its case, files nothing of it, unless anyway; a gone one does not count, and two different items go in", async () => {
    const client = await connect(writerKey);
    const kettle = { what: "kettle", brand: "Examplecraft", model: "K1", domain: "kitchen" };
    for (const second of [kettle, { ...kettle, what: " KETTLE ", brand: "examplecraft", model: "k1" }]) {
      const twice = await call(client, "inventory_add", { items: [kettle, { what: "toaster", domain: "kitchen" }, second] });
      expect(twice.isError).toBe(true);
      expect(twice.text).toContain('nothing filed: items 1 and 3 of this message are the same "Examplecraft K1 kettle"');
    }
    expect((await answer<{ items: ItemAnswer[] }>(client, "inventory_list", {})).items.map((i) => i.what)).toEqual(["hatchback", "rice cooker", "chef's knife"]);

    // A gone item before it, or two different items, are no repeat.
    const fine = await answer<{ filed: { items: ItemAnswer[] } }>(client, "inventory_add", { items: [{ ...kettle, status: "gone" }, kettle, { ...kettle, model: "K2" }] });
    expect(fine.filed.items.map((i) => [i.item, i.model, i.status])).toEqual([[4, "K1", "gone"], [5, "K1", "owned"], [6, "K2", "owned"]]);
    for (const item of [6, 5, 4]) await answer(client, "inventory_remove", { item });

    const both = await answer<{ filed: { items: ItemAnswer[] } }>(client, "inventory_add", { items: [kettle, kettle], anyway: true });
    expect(both.filed.items.map((i) => i.item)).toEqual([4, 5]);
    for (const item of [5, 4]) await answer(client, "inventory_remove", { item });
    await client.close();
  });

  it("corrects an item in place, marks it gone with his words beside the earlier ones, and its undo puts it back", async () => {
    const client = await connect(writerKey);
    const gone = await answer<{ item: ItemAnswer; changed: string[]; undo: string }>(client, "inventory_update", { item: 1, status: "gone", words: "sold the hatchback", told: "2026-11-21T09:00:00+11:00" });
    expect(gone.changed).toEqual(["status", "words"]);
    expect(gone.item).toMatchObject({ item: 1, status: "gone", told: "2026-11-20T17:12:00+11:00", status_told: "2026-11-21T09:00:00+11:00" });
    expect(gone.item.said.map((s) => s.words)).toEqual(["I drive a made-up 2015 hatchback", "sold the hatchback"]);
    expect(gone.undo).toBe(`inventory_update with {"item":1,"status":"owned"}; inventory_remove with said ${gone.item.said[1]!.said} (on his word only)`);
    const corrected = await answer<{ item: ItemAnswer; changed: string[]; undo: string }>(client, "inventory_update", { item: 2, model: "", brand: "Examplecraft-pro" });
    expect(corrected.changed).toEqual(["brand", "model"]);
    expect(corrected.item).toMatchObject({ brand: "Examplecraft-pro", model: null });
    expect(corrected.undo).toBe('inventory_update with {"item":2,"brand":"Examplecraft","model":"R5"}');
    const undone = await answer<{ item: ItemAnswer }>(client, "inventory_update", { item: 2, brand: "Examplecraft", model: "R5" });
    expect(undone.item).toMatchObject({ brand: "Examplecraft", model: "R5" });
    expect(life.module.db!.prepare("SELECT count(*) AS n FROM item_edit").get()).toEqual({ n: 3 });
    for (const [args, says] of [
      [{ item: 99, status: "gone" }, "there is no inventory item 99"],
      [{ item: 2 }, "give what changes"],
      [{ item: 2, brand: "Examplecraft" }, "give what changes"],
      [{ item: 2, what: "" }, "cannot be cleared"],
    ] as const) {
      const refused = await call(client, "inventory_update", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(says);
    }
    await client.close();
  });

  it("answers the profile grouped by domain and status, with his taste, and lists by domain or status", async () => {
    const client = await connect(factsKey);
    const profile = await answer<{ domains: Array<{ domain: string; owned: ItemAnswer[]; wanted: ItemAnswer[]; gone: ItemAnswer[] }>; taste: Array<{ words: string }>; counts: Record<string, number>; reading: string }>(client, "inventory_profile", {});
    expect(profile.domains.map((d) => [d.domain, d.owned.map((i) => i.what), d.wanted.map((i) => i.what), d.gone.map((i) => i.what)])).toEqual([
      ["car", [], [], ["hatchback"]],
      ["kitchen", ["rice cooker"], ["chef's knife"], []],
    ]);
    expect(profile.taste.map((t) => t.words)).toEqual(["splurge on things I touch every day"]);
    expect(profile.counts).toEqual({ owned: 1, wanted: 1, gone: 1, others: 0, taste: 1, setups: 0 });
    expect(profile.reading).toContain("owned is his inventory as it stands");
    const kitchen = await answer<{ domains: Array<{ domain: string }>; taste: unknown[] }>(client, "inventory_profile", { domain: "Kitchen" });
    expect(kitchen.domains.map((d) => d.domain)).toEqual(["kitchen"]);
    expect(kitchen.taste).toHaveLength(1);
    const none = await answer<{ none: string }>(client, "inventory_profile", { domain: "apparel" });
    expect(none.none).toBe("no item in apparel; the domains kept: kitchen, car");
    const wanted = await answer<{ items: ItemAnswer[]; domains: unknown }>(client, "inventory_list", { status: "wanted" });
    expect(wanted.items.map((i) => i.what)).toEqual(["chef's knife"]);
    expect(wanted.domains).toEqual([{ domain: "kitchen", items: 2 }, { domain: "car", items: 1 }]);
    await client.close();
  });

  it("keeps someone else's thing apart from his own in the profile, while one that is his alone, or names no owner, is his", async () => {
    const client = await connect(writerKey);
    type Owned = ItemAnswer & { owner?: string };
    const profile = async () => {
      const answered = await answer<{ domains: Array<{ owned: Owned[]; others: Owned[] }>; counts: Record<string, number> }>(client, "inventory_profile", { domain: "cycling" });
      const [cycling] = answered.domains;
      return { owned: cycling!.owned.map((i) => [i.what, i.owner]), others: cycling!.others.map((i) => [i.what, i.owner]), counted: [answered.counts.owned, answered.counts.others] };
    };
    const filed = await answer<{ filed: { items: Owned[] } }>(client, "inventory_add", {
      items: [{ what: "e-bike", domain: "cycling" }, { what: "helmet", domain: "cycling", owner: "Me" }, { what: "small e-bike", domain: "cycling", owner: " Mira " }],
    });
    const [bike, , small] = filed.filed.items;
    expect(await profile()).toEqual({ owned: [["e-bike", undefined], ["helmet", "me"]], others: [["small e-bike", "Mira"]], counted: [3, 1] });
    const set = await answer<{ changed: string[]; undo: string }>(client, "inventory_update", { item: bike!.item, owner: "Mira" });
    expect([set.changed, set.undo]).toEqual([["owner"], `inventory_update with {"item":${bike!.item},"owner":""}`]);
    expect((await profile()).others).toEqual([["e-bike", "Mira"], ["small e-bike", "Mira"]]);
    await answer(client, "inventory_update", { item: small!.item, owner: "" });
    expect(await profile()).toEqual({ owned: [["helmet", "me"], ["small e-bike", undefined]], others: [["e-bike", "Mira"]], counted: [3, 1] });
    for (const item of filed.filed.items) await answer(client, "inventory_remove", { item: item.item });
    await client.close();
  });

  it("erases a saying or an item for good, its words and corrections with it, only by number", async () => {
    const client = await connect(writerKey);
    const before = await answer<{ items: ItemAnswer[] }>(client, "inventory_list", { domain: "car" });
    const sold = before.items[0]!.said[1]!.said;
    // The hatchback has a picture: erased, its file goes with it.
    const kept = await keepPicture(root, await readFile(MADE_UP_PICTURES.fryingPan), "a made-up picture");
    new Inventory(life.module.db!).setPicture(1, { ...kept, source: { url: "https://example.com/made-up/hatchback.png" }, setAt: Date.now(), setBy: "a-test" });
    expect(await readdir(picturesFolder(root))).toHaveLength(1);
    expect(await answer(client, "inventory_remove", { said: sold })).toEqual({ erased: { said: sold, of: 1 } });
    expect(await answer(client, "inventory_remove", { item: 1 })).toEqual({ erased: { item: 1 } });
    const db = life.module.db!;
    expect(db.prepare("SELECT count(*) AS n FROM said WHERE item_id = 1").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM item_edit WHERE item_id = 1").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM picture WHERE item_id = 1").get()).toEqual({ n: 0 });
    expect(await readdir(picturesFolder(root))).toEqual([]);
    for (const [args, says] of [
      [{}, "one of the two"],
      [{ item: 1, said: 3 }, "one of the two"],
      [{ item: 1 }, "there is no inventory item 1"],
      [{ said: 999 }, "there is no inventory saying 999"],
    ] as const) {
      const refused = await call(client, "inventory_remove", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(says);
    }
    await client.close();
  });

  it("keeps each write in the call log by its op, numbers and fields, never his words", () => {
    const calls = life.archive.coreDb.prepare("SELECT tool, arguments_json FROM mcp_call WHERE tool IN ('inventory_add', 'inventory_update', 'inventory_remove')").all() as Array<{ tool: string; arguments_json: string }>;
    expect(calls.length).toBeGreaterThan(5);
    for (const one of calls) {
      expect(one.arguments_json).not.toMatch(/hatchback|splurge|premium|Mira|Fictimotors|Examplecraft/);
      expect(JSON.parse(one.arguments_json)).toMatchObject({ op: one.tool });
    }
    const first = calls.find((one) => one.tool === "inventory_add")!;
    expect(JSON.parse(first.arguments_json)).toEqual({ op: "inventory_add", items: 3, taste: 1, domains: "car,kitchen" });
  });
});
