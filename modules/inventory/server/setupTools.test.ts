// The inventory's setups at the agents' door (setupTools.ts, and agents.ts's add, update, remove, list and profile),
// served by the door itself over a folder of the test's own and driven by the official MCP client, with a made-up desk:
// inventory_setup files a whole setup from one message, all or nothing, his words of it kept beside it, its answer the
// calls that put it back; set again, a thing it lists keeps what it is not given and one it leaves out leaves; add and
// update give one thing its place in a setup, a move to another or none taking its cable and places with it; the
// profile and the list read every setup; an erased host's things plug into nothing; a facts key cannot write a setup;
// how a setup is drawn and the order of its things are kept and put back; and the call log keeps the setup's name and
// things' numbers, never his words.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import inventoryModule from "../module.ts";
import type { Place } from "../wire.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let factsKey: string;
let writerKey: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-setup-tools-"));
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

/** Each call an undo names ("inventory_setup with {...}; inventory_remove with said 3 (on his word only)"), as a tool and its arguments. */
function undoCalls(undo: string): Array<{ tool: string; args: Record<string, unknown> }> {
  return [...undo.matchAll(/(inventory_\w+) with (\{.*?\})(?=; inventory_| \(|$)/g)].map((match) => ({ tool: match[1]!, args: JSON.parse(match[2]!) as Record<string, unknown> }));
}

interface Thing {
  item: number;
  name: string;
  status: string;
  into: number | null;
  via: string | null;
  at: Place[] | null;
}

interface SetupAnswer {
  setup: { setup: string; things: Thing[] };
  changed: Array<{ item: number; changed: string[] }>;
  left: number[];
  said?: number;
  undo?: string;
}

const spot = (across: number, back: number, wide = 0.1): Place[] => [{ across, back, wide }];

/** The made-up desk as an agent files it from his message: laptop 1 at the top, dock 2 on it, screen 3 and speaker pair 4 on the dock, mouse 5 on the laptop by Bluetooth. */
const DESK = {
  setup: "Desk",
  told: "2026-12-09T19:40:00+11:00",
  things: [
    { item: 1, at: spot(0.92, 0.5, 0.14) },
    { item: 2, into: 1, via: "Thunderbolt 4", at: spot(0.64, 0.36) },
    { item: 3, into: 2, via: "DisplayPort", at: [{ across: 0.5, back: 0.1, wide: 0.38, up: 0.18 }] },
    { item: 4, into: 2, via: "3.5 mm audio", at: [...spot(0.19, 0.1), ...spot(0.8, 0.1)] },
    { item: 5, into: 1, via: "Bluetooth" },
  ],
  words: "my made-up laptop docked, the screen and the speakers on the dock, the mouse on the laptop",
};

describe("setups at the agents' door", () => {
  it("files a whole setup from one message, his words of it beside it, and answers the calls that put it back", async () => {
    const client = await connect(writerKey);
    await answer(client, "inventory_add", {
      items: [
        { what: "laptop", brand: "Samplebyte", model: "14 M2", domain: "tech" },
        { what: "docking station", brand: "Fictiport", model: "D9", domain: "tech" },
        { what: "screen", brand: "Examplevision", model: "32 4K", domain: "tech" },
        { what: "studio speakers (pair)", brand: "Sampletone", model: "S5", domain: "tech" },
        { what: "mouse", brand: "Samplebyte", model: "glide", domain: "tech" },
      ],
    });
    const set = await answer<SetupAnswer>(client, "inventory_setup", DESK);
    expect(set.setup.setup).toBe("desk");
    expect(set.setup.things.map((thing) => [thing.item, thing.name, thing.into, thing.via, thing.at?.length ?? 0])).toEqual([
      [1, "Samplebyte 14 M2", null, null, 1],
      [2, "Fictiport D9", 1, "Thunderbolt 4", 1],
      [3, "Examplevision 32 4K", 2, "DisplayPort", 1],
      [4, "Sampletone S5", 2, "3.5 mm audio", 2],
      [5, "Samplebyte glide", 1, "Bluetooth", 0],
    ]);
    expect(set.changed.map((one) => one.item)).toEqual([1, 2, 3, 4, 5]);
    expect(set.left).toEqual([]);
    expect(set.undo).toBe(`inventory_setup with {"setup":"desk","things":[]}; inventory_remove with said ${set.said} (on his word only)`);
    const profile = await answer<{ setups: Array<{ setup: string; things: Thing[]; said: Array<{ words: string; told: string }> }>; counts: Record<string, number> }>(client, "inventory_profile", {});
    expect(profile.setups.map((one) => [one.setup, one.things.length, one.said.map((said) => [said.words, said.told])])).toEqual([["desk", 5, [[DESK.words, DESK.told]]]]);
    expect(profile.counts).toMatchObject({ owned: 5, taste: 0, setups: 1 });
    const listed = await answer<{ items: Array<{ item: number; setup?: string; into?: number | null; via?: string | null; at?: Place[] | null }> }>(client, "inventory_list", {});
    expect(listed.items.find((item) => item.item === 2)).toMatchObject({ setup: "desk", into: 1, via: "Thunderbolt 4", at: spot(0.64, 0.36) });
    await client.close();
  });

  it("set again keeps what a thing is not given, takes out a thing left out, and its undo puts the setup back as it was", async () => {
    const client = await connect(writerKey);
    // The dock and the pair given without their places keep them; the mouse is left out.
    const again = await answer<SetupAnswer>(client, "inventory_setup", { setup: "desk", things: [{ item: 1 }, { item: 2, into: 1 }, { item: 3, into: 2, via: "HDMI" }, { item: 4, into: 2 }] });
    expect(again.changed).toEqual([{ item: 3, changed: ["via"] }, { item: 5, changed: ["setup", "into", "via"] }]);
    expect(again.left).toEqual([5]);
    expect(again.setup.things.find((thing) => thing.item === 2)).toMatchObject({ via: "Thunderbolt 4", at: spot(0.64, 0.36) });
    const [put] = undoCalls(again.undo!);
    expect(put!.tool).toBe("inventory_setup");
    const undone = await answer<SetupAnswer>(client, put!.tool, put!.args);
    expect(undone.changed).toEqual([{ item: 3, changed: ["via"] }, { item: 5, changed: ["setup", "into", "via"] }]);
    expect(undone.setup.things.find((thing) => thing.item === 5)).toMatchObject({ into: 1, via: "Bluetooth", at: null });
    // A thing moved from another setup is put back there by the second call.
    const moved = await answer<SetupAnswer>(client, "inventory_setup", { setup: "studio", things: [{ item: 5 }] });
    const calls = undoCalls(moved.undo!);
    expect(calls.map((one) => [one.tool, one.args.setup])).toEqual([["inventory_setup", "studio"], ["inventory_setup", "desk"]]);
    for (const one of calls) await answer(client, one.tool, one.args);
    const profile = await answer<{ setups: Array<{ setup: string; things: Thing[] }> }>(client, "inventory_profile", {});
    expect(profile.setups.map((one) => [one.setup, one.things.map((thing) => thing.item)])).toEqual([["desk", [1, 2, 3, 4, 5]]]);
    await client.close();
  });

  // His asks that his coffee counter be drawn smaller than his desk, and that his setups be the Inventory page's main
  // view, each a list unless he says (only his desk arranged), in his order: each kept, read back, and put back by the undo.
  it("keeps how a setup is drawn (its size, view and place in the order), its undo putting back what it had", async () => {
    type Drawn = { size: number; view: string; order: number | null };
    type LookAnswer = SetupAnswer & { setup: Drawn; drawn?: { before: Drawn; after: Drawn } };
    const client = await connect(writerKey);
    const all = [1, 2, 3, 4, 5].map((item) => ({ item }));
    const set = await answer<LookAnswer>(client, "inventory_setup", { setup: "desk", things: all, size: 0.5, view: "arranged", order: 1 });
    expect(set.changed).toEqual([]);
    expect(set.drawn).toEqual({ before: { size: 1, view: "list", order: null }, after: { size: 0.5, view: "arranged", order: 1 } });
    expect(set.setup).toMatchObject({ size: 0.5, view: "arranged", order: 1 });
    const profile = await answer<{ setups: Array<{ setup: string } & Drawn> }>(client, "inventory_profile", {});
    expect(profile.setups.map((one) => [one.setup, one.size, one.view, one.order])).toEqual([["desk", 0.5, "arranged", 1]]);
    const calls = undoCalls(set.undo!);
    expect(calls.map((one) => [one.tool, one.args.size, one.args.view, one.args.order, (one.args.things as unknown[]).length])).toEqual([["inventory_setup", 1, "list", null, 5]]);
    const undone = await answer<LookAnswer>(client, calls[0]!.tool, calls[0]!.args);
    expect(undone.changed).toEqual([]);
    expect(undone.drawn).toEqual({ before: { size: 0.5, view: "arranged", order: 1 }, after: { size: 1, view: "list", order: null } });
    // Only what a call changed rides on its undo: here the order alone.
    const moved = await answer<LookAnswer>(client, "inventory_setup", { setup: "desk", things: all, order: 3 });
    expect(undoCalls(moved.undo!).map((one) => [one.args.order, "view" in one.args, "size" in one.args])).toEqual([[null, false, false]]);
    await client.close();
  });

  // His ask that his coffee station's list run in his order ("nitro press the grinder and then the coffee machine"):
  // a setup's things keep the order given, read back so, and the undo of a new order alone puts the old one back.
  it("keeps its things in the order given, and its undo puts back the order it had", async () => {
    type OrderAnswer = SetupAnswer & { reordered?: boolean };
    const client = await connect(writerKey);
    const turned = await answer<OrderAnswer>(client, "inventory_setup", { setup: "desk", things: [5, 4, 3, 2, 1].map((item) => ({ item })) });
    expect(turned.changed).toEqual([]);
    expect(turned.reordered).toBe(true);
    expect(turned.setup.things.map((thing) => thing.item)).toEqual([5, 4, 3, 2, 1]);
    const profile = await answer<{ setups: Array<{ setup: string; things: Thing[] }> }>(client, "inventory_profile", {});
    expect(profile.setups.map((one) => [one.setup, one.things.map((thing) => thing.item)])).toEqual([["desk", [5, 4, 3, 2, 1]]]);
    const [put] = undoCalls(turned.undo!);
    const undone = await answer<OrderAnswer>(client, put!.tool, put!.args);
    expect(undone.reordered).toBe(true);
    expect(undone.setup.things.map((thing) => thing.item)).toEqual([1, 2, 3, 4, 5]);
    const same = await answer<OrderAnswer>(client, "inventory_setup", { setup: "desk", things: [1, 2, 3, 4, 5].map((item) => ({ item })) });
    expect([same.reordered, same.undo]).toEqual([undefined, undefined]);
    await client.close();
  });

  it("refuses a setup that would not hold, keeping nothing of it", async () => {
    const client = await connect(writerKey);
    for (const [args, says] of [
      [{ setup: " ", things: [] }, "say the setup's name"],
      [{ setup: "desk/2", things: [] }, "is not a short word"],
      [{ setup: "desk", things: [{ item: 99 }] }, "there is no inventory item 99"],
      [{ setup: "desk", things: [{ item: 1, into: 1 }] }, "cannot plug into itself"],
      [{ setup: "desk", things: [{ item: 1, at: [{ across: 2, back: 0.5, wide: 0.1 }] }] }, "across is 2"],
      [{ setup: "studio", things: [{ item: 2 }] }, 'item 3 is in setup "desk" but item 2, which it plugs into, is in "studio"'],
      [{ setup: "desk", things: [1, 2, 3, 4, 5].map((item) => ({ item })), size: 0.1 }, "a setup's size is a share of the widest"],
      [{ setup: "desk", things: [1, 2, 3, 4, 5].map((item) => ({ item })), order: 1.5 }, "a setup's order is a whole number from 1"],
    ] as const) {
      const refused = await call(client, "inventory_setup", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(`nothing set: `);
      expect(refused.text).toContain(says);
    }
    const profile = await answer<{ setups: Array<{ setup: string; things: Thing[] }> }>(client, "inventory_profile", {});
    expect(profile.setups.map((one) => [one.setup, one.things.length])).toEqual([["desk", 5]]);
    await client.close();
  });

  it("gives one thing its place in a setup on add and update, a move out of it taking its cable and places with it", async () => {
    const client = await connect(writerKey);
    const added = await answer<{ filed: { items: Array<{ item: number; setup?: string; into?: number; via?: string }> } }>(client, "inventory_add", {
      items: [{ what: "microphone", brand: "Examplecraft", model: "M1", domain: "tech", setup: "desk", into: 2, via: "USB", at: spot(0.07, 0.46, 0.065) }],
    });
    expect(added.filed.items[0]).toMatchObject({ item: 6, setup: "desk", into: 2, via: "USB" });
    const out = await answer<{ item: { setup?: string }; changed: string[]; undo: string }>(client, "inventory_update", { item: 6, setup: "" });
    expect(out.changed).toEqual(["setup", "into", "via", "at"]);
    expect(out.item.setup).toBeUndefined();
    expect(out.undo).toBe('inventory_update with {"item":6,"setup":"desk","into":2,"via":"USB","at":[{"across":0.07,"back":0.46,"wide":0.065}]}');
    const [back] = undoCalls(out.undo);
    expect((await answer<{ item: { setup?: string; at?: Place[] } }>(client, back!.tool, back!.args)).item).toMatchObject({ setup: "desk", at: spot(0.07, 0.46, 0.065) });
    const unplugged = await answer<{ changed: string[] }>(client, "inventory_update", { item: 6, into: null });
    expect(unplugged.changed).toEqual(["into", "via"]);
    const refused = await call(client, "inventory_update", { item: 2, setup: "" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("but item 2, which it plugs into, is in none");
    await client.close();
  });

  it("erases a host, what plugged into it plugging into nothing after", async () => {
    const client = await connect(writerKey);
    await answer(client, "inventory_update", { item: 6, into: 2, via: "USB" });
    expect(await answer(client, "inventory_remove", { item: 2 })).toEqual({ erased: { item: 2 }, unplugged: [3, 4, 6] });
    const profile = await answer<{ setups: Array<{ things: Thing[] }> }>(client, "inventory_profile", {});
    expect(profile.setups[0]!.things.filter((thing) => [3, 4, 6].includes(thing.item)).map((thing) => [thing.into, thing.via])).toEqual([[null, null], [null, null], [null, null]]);
    await client.close();
  });

  it("is not written by a facts key, and the call log keeps the setup's name and things, never his words", async () => {
    const client = await connect(factsKey);
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("inventory_setup");
    await client.close();
    const calls = life.archive.coreDb.prepare("SELECT arguments_json FROM mcp_call WHERE tool = 'inventory_setup'").all() as Array<{ arguments_json: string }>;
    expect(calls.length).toBeGreaterThan(3);
    for (const one of calls) expect(one.arguments_json).not.toMatch(/made-up laptop|Thunderbolt|Bluetooth/);
    expect(JSON.parse(calls[0]!.arguments_json)).toEqual({ op: "inventory_setup", setup: "desk", items: "1,2,3,4,5" });
  });
});
