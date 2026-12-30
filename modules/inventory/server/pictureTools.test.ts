// The inventory's picture tools (pictureTools.ts), served by the agents' door itself over a folder of the test's own and
// driven by the official MCP client, with made-up items and a made-up maker's site on 127.0.0.1: the key albert, granted
// write:inventory as the inventory's other writes are, has both tools and a facts key neither; a picture from a web
// address is downloaded once and kept, its address with it, shown on the page's items and in inventory_list; a second
// replaces it, the first's file gone, its undo the call that gives the first back; inventory_picture_remove takes it away
// with its file; what is no picture (a web page, an SVG, a site's 404) is refused, saying why, and nothing is kept; and a
// picture from his email comes from the mail (made up here), refused saying so where the archive has no key to it, its
// source the message and the image; and so, in sourceTools.test.ts, does a photo he sent an agent.

import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { type Mail, MailFailed } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_PICTURES } from "../fixtures/inventory.ts";
import inventoryModule from "../module.ts";
import { itemsAnswer } from "./http.ts";
import { picturesFolder } from "./pictures.ts";
import { pictureTools } from "./pictureTools.ts";
import { Inventory, NO_SETUP } from "./store.ts";

let root: string;
let life: TestingLifeArchive;
let door: Server;
let maker: Server;
let url: string;
let site: string;
let albert: string;
let reader: string;
let cooker: Buffer;
let pan: Buffer;
/** What the made-up maker's site was asked, path by path. */
const asked: string[] = [];

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-pictures-"));
  life = await testingLifeArchive(root, inventoryModule);
  const inventory = new Inventory(life.module.db!);
  const filing = { by: "a-test", now: Date.now(), toldAt: Date.now() };
  inventory.add(
    [
      { what: "rice cooker", brand: "Examplecraft", model: "R5", domain: "kitchen", status: "owned", owner: null, ...NO_SETUP, words: null },
      { what: "hatchback", brand: "Fictimotors", model: "2015 sport", domain: "car", status: "owned", owner: null, ...NO_SETUP, words: null },
    ],
    [],
    filing,
  );
  cooker = await readFile(MADE_UP_PICTURES.riceCooker);
  pan = await readFile(MADE_UP_PICTURES.fryingPan);
  maker = createServer((req, res) => {
    asked.push(req.url ?? "");
    const answers: Record<string, [number, string, string | Buffer]> = {
      "/products/cooker.png": [200, "image/png", cooker],
      "/products/pan.png": [200, "image/png", pan],
      "/products/cooker": [200, "text/html", "<!doctype html><html><body>a made-up maker's product page</body></html>"],
      "/products/drawing.png": [200, "image/png", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    };
    const [status, type, body] = answers[req.url ?? ""] ?? [404, "text/plain", "not found"];
    res.writeHead(status, { "content-type": type }).end(body);
  });
  maker.listen(0, "127.0.0.1");
  await once(maker, "listening");
  site = `http://127.0.0.1:${(maker.address() as AddressInfo).port}`;
  const opened = testingDoor(life);
  albert = opened.keys.add("albert", ["write:inventory"], Date.now());
  reader = opened.keys.add("tester", [], Date.now());
  door = createServer((req, res) => void opened.handler(req, res));
  door.listen(0, "127.0.0.1");
  await once(door, "listening");
  url = `http://127.0.0.1:${(door.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  door?.close();
  maker?.close();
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

interface Given {
  item: number;
  picture: { from: string; type: string; bytes: number };
  replaced?: { from: string };
  undo: string;
}

const kept = () => readdir(picturesFolder(root)).catch(() => [] as string[]);
const pageItem = (id: number) => itemsAnswer(new Inventory(life.module.db!)).items.find((item) => item.id === id)!;

describe("an item's picture at the agents' door", () => {
  it("is given by albert's key, granted write:inventory, and by no facts key", async () => {
    const writer = await connect(albert);
    expect((await writer.listTools()).tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["inventory_picture", "inventory_picture_remove"]));
    await writer.close();
    const facts = await connect(reader);
    const names = (await facts.listTools()).tools.map((tool) => tool.name);
    expect(names).not.toContain("inventory_picture");
    expect(names).not.toContain("inventory_picture_remove");
    await facts.close();
  });

  it("is downloaded once from a web address and kept, with the address it came from", async () => {
    const client = await connect(albert);
    const given = await answer<Given>(client, "inventory_picture", { item: 1, url: `${site}/products/cooker.png` });
    expect(given).toEqual({ item: 1, picture: { from: `${site}/products/cooker.png`, type: "image/png", bytes: cooker.byteLength }, undo: 'inventory_picture_remove with {"item":1}' });
    expect(asked.filter((path) => path === "/products/cooker.png")).toHaveLength(1);
    const files = await kept();
    expect(files).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.png$/)]);
    expect((await readFile(join(picturesFolder(root), files[0]!))).equals(cooker)).toBe(true);
    expect(pageItem(1).picture).toEqual({ url: expect.stringContaining(`/pictures/${files[0]}`), source: `${site}/products/cooker.png` });
    const listed = await answer<{ items: Array<{ item: number; picture: string | null }> }>(client, "inventory_list", {});
    expect(listed.items.map((item) => [item.item, item.picture])).toEqual([[2, null], [1, `${site}/products/cooker.png`]]);
    await client.close();
  });

  it("is replaced by another, the first's file gone, its undo the call that gives the first back", async () => {
    const client = await connect(albert);
    const given = await answer<Given>(client, "inventory_picture", { item: 1, url: `${site}/products/pan.png` });
    expect(given.replaced).toMatchObject({ from: `${site}/products/cooker.png` });
    expect(given.undo).toBe(`inventory_picture with {"item":1,"url":"${site}/products/cooker.png"}`);
    const files = await kept();
    expect(files).toHaveLength(1);
    expect((await readFile(join(picturesFolder(root), files[0]!))).equals(pan)).toBe(true);
    await client.close();
  });

  it("is taken away with its file, its undo giving it back; and refused where there is none", async () => {
    const client = await connect(albert);
    const removed = await answer<{ item: number; removed: { from: string }; undo: string }>(client, "inventory_picture_remove", { item: 1 });
    expect(removed).toMatchObject({ item: 1, removed: { from: `${site}/products/pan.png` }, undo: `inventory_picture with {"item":1,"url":"${site}/products/pan.png"}` });
    expect(await kept()).toEqual([]);
    expect(pageItem(1).picture).toBeNull();
    for (const [args, says] of [
      [{ item: 1 }, "item 1 has no picture"],
      [{ item: 99 }, "there is no inventory item 99"],
    ] as const) {
      const refused = await call(client, "inventory_picture_remove", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(says);
    }
    await client.close();
  });

  it("refuses what is no picture, saying why, and keeps nothing", async () => {
    const client = await connect(albert);
    for (const [args, says] of [
      [{ item: 2, url: `${site}/products/cooker` }, "cannot be a picture: it is a web page, not a picture"],
      [{ item: 2, url: `${site}/products/drawing.png` }, "cannot be a picture: it is an SVG"],
      [{ item: 2, url: `${site}/products/gone.png` }, "could not be downloaded: 127.0.0.1"],
      [{ item: 2, url: "ftp://example.com/pan.png" }, "is not a web address (http or https)"],
      [{ item: 2 }, "give one source: a `url`, a `mail` message and its `image`, or an `attached_photo` he sent you"],
      [{ item: 2, url: `${site}/products/pan.png`, mail: 3, image: 1 }, "give one source"],
      [{ item: 2, url: `${site}/products/pan.png`, attached_photo: 1 }, "give one source"],
      [{ item: 2, mail: 3 }, "needs both the message (`mail`) and the image in it (`image`)"],
      [{ item: 99, url: `${site}/products/pan.png` }, "there is no inventory item 99"],
    ] as const) {
      const refused = await call(client, "inventory_picture", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(says);
    }
    expect(await kept()).toEqual([]);
    expect(pageItem(2).picture).toBeNull();
    await client.close();
  });

  it("refuses one from his email with no key to the mail, or a photo he sent while that module is off, saying so", async () => {
    vi.stubEnv("MAIL_AXI_KEY_FILE", "");
    vi.stubEnv("LIFE_ARCHIVE_NO_ENV_FILE", "1");
    onTestFinished(() => void vi.unstubAllEnvs());
    const client = await connect(albert);
    for (const [args, says] of [
      [{ item: 2, mail: 7, image: 2 }, "no key to the mail is named here"],
      [{ item: 2, attached_photo: 1 }, "the attached photos module is not on in this archive, so no picture can come from a photo he sent"],
    ] as const) {
      const refused = await call(client, "inventory_picture", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(says);
    }
    expect(pageItem(2).picture).toBeNull();
    await client.close();
  });

  it("keeps each call in the call log by its item and where its picture came from", () => {
    const calls = life.archive.coreDb.prepare("SELECT tool, arguments_json FROM mcp_call WHERE tool IN ('inventory_picture', 'inventory_picture_remove') ORDER BY id").all() as Array<{ tool: string; arguments_json: string }>;
    expect(JSON.parse(calls[0]!.arguments_json)).toEqual({ op: "inventory_picture", item: 1, url: `${site}/products/cooker.png` });
    expect(calls.map((one) => JSON.parse(one.arguments_json).op)).toEqual(calls.map((one) => one.tool));
  });
});

describe("a picture from his email", () => {
  /** Made-up mail: message 7 holds IMG_0001.PNG and IMG_0002.HEIC, any other is not there, and none is answered for 500. */
  const mail: Mail = {
    search: () => Effect.die("the inventory searches no mail"),
    words: () => Effect.die("the inventory reads no message"),
    attachment: () => Effect.die("the inventory asks for no attachment"),
    image: (message, image) => {
      const failed = (words: string, unanswered = false) => Effect.fail(new MailFailed({ message: words, unanswered }));
      if (message === 500) return failed("the mail service does not answer", true);
      if (message !== 7) return failed(`there is no message ${message}`);
      if (image === 1) return Effect.succeed({ name: "IMG_0001.PNG", content: new Uint8Array(cooker) });
      if (image === 2) return Effect.succeed({ name: "IMG_0002.HEIC", content: new Uint8Array(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(16)])) });
      return failed(`message ${message} has no image ${image}: it has 2`);
    },
  };
  /** The tool's answer, or its refusal's words. */
  const run = (input: Record<string, unknown>): Promise<unknown> =>
    Effect.runPromise(
      (pictureTools(new Inventory(life.module.db!), root, mail)[0]!.run(input as never, { agent: "albert", grants: ["write:inventory"] }) as Effect.Effect<unknown, Error>).pipe(
        Effect.match({ onFailure: (error) => ({ refused: error.message }), onSuccess: (value) => value }),
      ),
    );

  it("is kept from the message and the image named", async () => {
    expect(await run({ item: 2, mail: 7, image: 1 })).toEqual({
      item: 2,
      picture: { from: "his email: message 7, image 1 (IMG_0001.PNG)", type: "image/png", bytes: cooker.byteLength },
      undo: 'inventory_picture_remove with {"item":2}',
    });
    expect(pageItem(2).picture?.source).toBe("his email: message 7, image 1 (IMG_0001.PNG)");
    expect(new Inventory(life.module.db!).picture(2)?.source).toEqual({ mail: 7, image: 1, name: "IMG_0001.PNG" });
  });

  it("refuses an image that is not there, or one no browser draws, keeping the one it had", async () => {
    expect(await run({ item: 2, mail: 7, image: 9 })).toEqual({ refused: "no picture given: message 7 has no image 9: it has 2" });
    expect(await run({ item: 2, mail: 8, image: 1 })).toEqual({ refused: "no picture given: there is no message 8" });
    expect(await run({ item: 2, mail: 500, image: 1 })).toEqual({ refused: "the picture could not be kept: the mail service does not answer" });
    expect(await run({ item: 2, mail: 7, image: 2 })).toEqual({ refused: expect.stringContaining("image 2 of message 7 (IMG_0002.HEIC) cannot be a picture: it is a HEIC picture") });
    expect(pageItem(2).picture?.source).toBe("his email: message 7, image 1 (IMG_0001.PNG)");
  });

  it("is given back by its undo after a picture from the web replaced it", async () => {
    expect(((await run({ item: 2, url: `${site}/products/pan.png` })) as Given).undo).toBe('inventory_picture with {"item":2,"mail":7,"image":1}');
  });
});
