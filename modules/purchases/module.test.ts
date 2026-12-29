// The purchases module's own test: it loads as the server loads it, writes its made-up purchases, puts each placed one
// on the calendar and lists it in its table (the denied one on neither); every name of it that another module could
// meet holds its id; and its tools at the agents' door, over a made-up wallet: a facts key reads the rules and the
// purchases and is not offered a write, and a key granted write:purchases asks for a purchase.

import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MCP_PATH, NO_FILTERS, rowsOf, tabOf, testingLifeArchive, toolsDoor, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { Effect } from "life-archive/sdk/server.ts";
import purchasesModule from "./module.ts";
import { DEFAULT_RULES } from "./settings.ts";
import { purchasesAgents } from "./server/agents.ts";
import { PURCHASE_KIND } from "./server/calendar.ts";
import type { SpendAsk } from "./server/wallet.ts";
import { PURCHASES } from "./wire.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PURCHASES}-`));
  life = await testingLifeArchive(root, purchasesModule);
  await purchasesModule.fixtures!.write(root, { folder: root, db: life.module.db! });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("puts each made-up placed purchase on the calendar, and lists it in its table", () => {
  expect(life.archive.calendar.sink.rowsOf(PURCHASES).map((row) => row.kind)).toEqual([PURCHASE_KIND, PURCHASE_KIND]);
  const table = rowsOf(life.reads(), tabOf(purchasesModule.tabs!, PURCHASES), NO_FILTERS, { offset: 0, limit: 10, sort: "when", direction: "desc", after: null });
  expect(table.rows.map((row) => [row.cells.shop, row.cells.what, row.cells.total, row.cells.order])).toEqual([
    ["Made-up Electronics", "USB-C cable", "A$19.00", "ME-7730"],
    ["Made-up Coffee Supplies", "2 × Paper filters", "A$23.90", "MC-1042"],
  ]);
});

it("names everything another module could meet by its own id, so a module made from it claims none of its names", async () => {
  const its = (name: string) => name === PURCHASES || name.startsWith(`${PURCHASES}-`);
  expect(JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8")).name).toBe(`life-archive-${PURCHASES}`);
  expect(purchasesModule.database?.file).toBe(`${PURCHASES}.sqlite`);
  expect(purchasesModule.tabs!.map((tab) => tab.spec.kind).filter((kind) => !its(kind))).toEqual([]);
  expect(purchasesModule.calendar!.map((kind) => kind.kind).filter((kind) => !its(kind))).toEqual([]);
  const rowKinds = new Set(life.archive.calendar.sink.rowsOf(PURCHASES).map((row) => row.kind));
  expect([...rowKinds].filter((kind) => !kind.startsWith(`${PURCHASES}_`))).toEqual([]);
});

it("offers its writes only to a key granted them, and asks Link for a purchase within his rules", async () => {
  const asks: SpendAsk[] = [];
  const agents = purchasesAgents(life.module.context as never, {
    rules: () => ({ ...DEFAULT_RULES, ceiling: 40 }),
    connected: async () => true,
    alert: () => Effect.void,
    fill: async () => {
      throw new Error("no fill in this test");
    },
    wallet: {
      facts: async () => {
        throw new Error("not read here");
      },
      ask: async (ask) => (asks.push(ask), { id: `lsrq_door_${asks.length}`, status: "pending_approval", approvalUrl: "https://app.link.example/approve/door", cardLast4: null, nextAction: null }),
      read: async () => ({ id: "lsrq_door", status: "pending_approval", approvalUrl: null, cardLast4: null, nextAction: null }),
      card: async () => {
        throw new Error("no card in this test");
      },
      cancel: async () => {
        throw new Error("no cancel in this test");
      },
    },
  });
  const served: Server[] = [];
  const client = async (grants: string[]) => {
    const server = createServer((req, res) => void toolsDoor(PURCHASES, agents, { key: "made-up-key", agent: "tester", grants })(req, res));
    served.push(server);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const connected = new Client({ name: "purchases-test", version: "1.0.0" });
    await connected.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`), { requestInit: { headers: { authorization: "Bearer made-up-key" } } }));
    return connected;
  };
  const text = (result: Awaited<ReturnType<Client["callTool"]>>) => (result.content as Array<{ text: string }>)[0].text;
  try {
    const reader = await client([]);
    const offered = (await reader.listTools()).tools.map((tool) => tool.name);
    expect(offered).toContain("purchases_list");
    expect(offered).not.toContain("purchases_propose");
    const listed = JSON.parse(text(await reader.callTool({ name: "purchases_list", arguments: {} })));
    expect(listed).toMatchObject({ connected: true, rules: { ceiling: 40, currency: "AUD", dailyCount: 5, laterCharges: false }, leftToday: 5 });
    expect(listed.purchases.map((p: { shop: string; status: string }) => [p.shop, p.status])).toEqual([
      ["Made-up Books", "denied"],
      ["Made-up Electronics", "succeeded"],
      ["Made-up Coffee Supplies", "succeeded"],
    ]);

    const writer = await client(["write:purchases"]);
    const asked = await writer.callTool({
      name: "purchases_propose",
      arguments: {
        shop: "Made-up Tea House",
        checkout: "https://tea.example/checkout",
        items: [{ name: "Green tea, 100 g", quantity: 1, price: "18.50" }],
        total: "26.45",
        currency: "AUD",
        context: "A 100 g bag of green tea from Made-up Tea House, posted in three to five days, because the tin at home is nearly empty.",
        why: "Order more of that green tea.",
      },
    });
    expect(asked.isError).toBeFalsy();
    expect(JSON.parse(text(asked))).toMatchObject({ purchase: 4, total: "A$26.45", status: "pending_approval", approve: "https://app.link.example/approve/door" });
    expect(asks.map((ask) => ask.amount)).toEqual([2645]);

    // An order its gift card balance pays whole reaches the step through the door with what the gift card pays.
    const giftCardPaid = await writer.callTool({
      name: "purchases_propose",
      arguments: {
        shop: "Made-up Tea House",
        checkout: "https://tea.example/checkout",
        items: [{ name: "Oolong tea, 100 g", quantity: 1, price: "32.00" }],
        total: "32.00",
        giftCard: "32.00",
        currency: "AUD",
        context: "A 100 g bag of oolong tea from Made-up Tea House, posted in three to five days, paid with the gift card balance he holds there.",
        why: "Use the tea house gift card on the oolong.",
      },
    });
    expect(giftCardPaid.isError).toBeFalsy();
    expect(JSON.parse(text(giftCardPaid))).toMatchObject({ total: "A$32.00", giftCard: "A$32.00", due: "A$0.00" });
    expect(asks.map((ask) => ask.amount)).toEqual([2645, 3200]);
  } finally {
    for (const server of served) server.close();
  }
});
