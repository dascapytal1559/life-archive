// The Inventory page's routes (http.ts) over a folder of the test's own with the made-up inventory (fixtures/): the
// items as the page draws them, those owned first, then wanted, then gone, each with its picture's address and source or
// none, its setup, what it plugs into by what and where it stands, and never a word he said; each picture's file byte
// for byte, as its own type, which the browser may keep for good and must not guess another of; nothing at a name that
// is no picture file's or a picture that is not there; nothing at all for another site's page; and the page's one
// write, a thing's places on its desk (Arrange), kept as a correction by the page, from the page alone.

import { readFile, rm, mkdtemp } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Context, serve } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_PICTURES, madeUpPictureUrl, writeMadeUpInventory } from "../fixtures/inventory.ts";
import inventoryModule from "../module.ts";
import { INVENTORY_API, ITEMS_URL, itemName, placesUrl, type InventoryItem, type ItemsAnswer } from "../wire.ts";
import { BY_THE_PAGE, inventoryRoute } from "./http.ts";
import { Inventory } from "./store.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let port: number;

interface Answer { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }
function call(path: string, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }, method = "GET", body?: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

/** The page's own PUT of item `id`'s places: same-origin, its Origin this server, a JSON body. */
const put = (id: number, body: unknown, headers: Record<string, string> = {}) =>
  call(placesUrl(id), { "sec-fetch-site": "same-origin", origin: `http://127.0.0.1:${port}`, "content-type": "application/json", ...headers }, "PUT", JSON.stringify(body));

const itemsOf = (answer: Answer): InventoryItem[] => (JSON.parse(answer.body.toString("utf8")) as ItemsAnswer).items;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-http-"));
  life = await testingLifeArchive(root, inventoryModule);
  await writeMadeUpInventory(life.module.db!, root);
  server = createServer(serve(Context.empty(), inventoryRoute(life.module.db!, root)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  life.close();
  await rm(root, { recursive: true, force: true });
});

describe("the Inventory page's routes", () => {
  it("answer every item as the page draws it, owned first, then wanted, then gone, with its picture or none, and never his words", async () => {
    const answer = await call(ITEMS_URL);
    expect(answer.status).toBe(200);
    const { items } = JSON.parse(answer.body.toString("utf8")) as ItemsAnswer;
    expect(items.map((item) => [itemName(item), item.status, item.picture === null ? null : item.picture.source])).toEqual([
      ["Examplecraft R5 induction", "owned", madeUpPictureUrl("rice-cooker")],
      ["Samplewares carbon steel 28 cm", "owned", madeUpPictureUrl("frying-pan")],
      ["Fictimotors 2015 sport", "owned", null],
      ["Samplemotive 2022 city", "owned", null],
      ["Samplebyte 14 M2", "owned", null],
      ["Fictiport D9", "owned", null],
      ["Examplevision 32 4K", "owned", null],
      ["Sampletone S5", "owned", null],
      ["Fictikeys K75", "owned", null],
      ["Samplebyte glide", "owned", null],
      ["Examplecraft M1 cardioid", "owned", null],
      ["chef's knife", "wanted", null],
      ["Velosample road bike", "gone", null],
    ]);
    const laptop = items.find((item) => item.what === "laptop")!;
    expect(items.find((item) => item.what === "docking station")).toMatchObject({ setup: "desk", into: laptop.id, via: "Thunderbolt 4", at: [{ across: 0.64, back: 0.36, wide: 0.1, tall: 0.5 }] });
    expect(items.find((item) => item.what.startsWith("studio speakers"))!.at).toHaveLength(2);
    expect(items[0]).toMatchObject({ setup: null, into: null, via: null, at: null });
    expect(items[0]!.picture).toEqual({ url: expect.stringMatching(new RegExp(`^${INVENTORY_API}/pictures/[0-9a-f]{64}\\.png$`)), source: madeUpPictureUrl("rice-cooker") });
    expect(answer.body.toString("utf8")).not.toMatch(/never burns|everyday pan|made-up words|buy once|made-up desk/);
  });

  it("answer a picture's file byte for byte, as its own type, which the browser may keep for good", async () => {
    const { items } = JSON.parse((await call(ITEMS_URL)).body.toString("utf8")) as ItemsAnswer;
    const picture = await call(items[1]!.picture!.url);
    expect(picture.status).toBe(200);
    expect(picture.headers["content-type"]).toBe("image/png");
    expect(picture.headers["x-content-type-options"]).toBe("nosniff");
    expect(picture.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(picture.body.equals(await readFile(MADE_UP_PICTURES.fryingPan))).toBe(true);
  });

  it("answer nothing at a name that is no picture file's, a picture that is not there, or another way than GET", async () => {
    expect((await call(`${INVENTORY_API}/pictures/..%2Finventory.sqlite`)).status).toBe(404);
    expect((await call(`${INVENTORY_API}/pictures/${"0".repeat(64)}.png`)).status).toBe(404);
    expect((await call(`${INVENTORY_API}/models/${"0".repeat(64)}.glb`)).status).toBe(404);
    expect((await call(`${INVENTORY_API}/elsewhere`)).status).toBe(404);
    expect((await call(ITEMS_URL, { "sec-fetch-site": "same-origin" }, "DELETE")).status).toBe(404);
  });

  it("answer another site's page nothing", async () => {
    const { items } = JSON.parse((await call(ITEMS_URL)).body.toString("utf8")) as ItemsAnswer;
    expect((await call(ITEMS_URL, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await call(items[0]!.picture!.url, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("set a thing's places from the page, kept as a correction by the page, each place to a thousandth, and none again for its undo", async () => {
    const dock = itemsOf(await call(ITEMS_URL)).find((item) => item.what === "docking station")!;
    const moved = await put(dock.id, { at: [{ across: 0.61234, back: 0.3, wide: 0.12, tall: 0.5 }] });
    expect(moved.status).toBe(200);
    expect(itemsOf(moved).find((item) => item.id === dock.id)!.at).toEqual([{ across: 0.612, back: 0.3, wide: 0.12, tall: 0.5 }]);
    const edits = new Inventory(life.module.db!).edits(dock.id);
    expect(edits.at(-1)).toMatchObject({ by: BY_THE_PAGE, before: { at: dock.at }, after: { at: [{ across: 0.612, back: 0.3, wide: 0.12, tall: 0.5 }] } });
    // The same places again change nothing, and keep no correction.
    expect((await put(dock.id, { at: [{ across: 0.612, back: 0.3, wide: 0.12, tall: 0.5 }] })).status).toBe(200);
    expect(new Inventory(life.module.db!).edits(dock.id)).toHaveLength(edits.length);
    const back = await put(dock.id, { at: dock.at });
    expect(itemsOf(back).find((item) => item.id === dock.id)!.at).toEqual(dock.at);
    const mouse = itemsOf(back).find((item) => item.what === "mouse")!;
    expect(itemsOf(await put(mouse.id, { at: null })).find((item) => item.id === mouse.id)!.at).toBeNull();
  });

  it("refuse a place that is not one, a thing in no setup or none at all, and a write that is not the page's own", async () => {
    const items = itemsOf(await call(ITEMS_URL));
    const dock = items.find((item) => item.what === "docking station")!;
    const cooker = items.find((item) => item.what === "rice cooker")!;
    const said = async (answer: Promise<Answer>) => {
      const got = await answer;
      return [got.status, (JSON.parse(got.body.toString("utf8")) as { error?: string }).error ?? ""] as const;
    };
    expect(await said(put(dock.id, { at: [{ across: 2, back: 0.3, wide: 0.1 }] }))).toEqual([400, expect.stringContaining("place 1's across is 2: it is a number from 0 to 1")]);
    expect(await said(put(dock.id, { at: [] }))).toEqual([400, expect.stringContaining("a list of 1 to 4")]);
    expect(await said(put(dock.id, { at: [{ across: 0.5, back: 0.5, wide: 0.1, height: 3 }] }))).toEqual([400, expect.stringContaining('"height"')]);
    expect(await said(put(dock.id, { places: [] }))).toEqual([400, expect.stringContaining("say the thing's places")]);
    expect(await said(put(cooker.id, { at: [{ across: 0.5, back: 0.5, wide: 0.1 }] }))).toEqual([400, expect.stringContaining("is in no setup")]);
    expect((await put(999, { at: [{ across: 0.5, back: 0.5, wide: 0.1 }] })).status).toBe(404);
    expect((await put(dock.id, { at: null }, { "content-type": "text/plain" })).status).toBe(400);
    expect((await call(placesUrl(dock.id), { "sec-fetch-site": "same-origin", "content-type": "application/json" }, "PUT", JSON.stringify({ at: null }))).status).toBe(403);
    expect((await put(dock.id, { at: null }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await put(dock.id, { at: null }, { origin: "http://elsewhere.example" })).status).toBe(403);
    expect((await call(placesUrl(dock.id))).status).toBe(405);
    expect(itemsOf(await call(ITEMS_URL)).find((item) => item.id === dock.id)!.at).toEqual(dock.at);
  });
});
