// The archive's copy of the rail's order (railOrder.ts), over a made-up folder: none until the console sends one, then
// the last one sent, kept in the folder; anything but an order, and a request from another site, refused. And the
// console's side (viewer/console/railCopy.ts): it sends each order, and never from the demo.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "../jsonApi.ts";
import { archiveServer } from "../archive/server.ts";
import { RAIL_ORDER_API, railOrderIn } from "../../viewer/railWire.ts";
import { sendRailOrder } from "../../viewer/console/railCopy.ts";
import { railOrderFile, railOrderRoute, readRailOrder } from "./railOrder.ts";

let folder: string;
let server: Server;
let origin: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "life-archive-rail-order-"));
  const context = await Effect.runPromise(Effect.context<never>());
  const unavailable = () => {
    throw new Error("not this route");
  };
  server = archiveServer({ hosts: [], viewer: { api: unavailable, page: unavailable, railOrder: serve(context, railOrderRoute(folder)) } });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(folder, { recursive: true, force: true });
});

const put = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${origin}${RAIL_ORDER_API}`, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("the archive's copy of the rail's order", () => {
  it("is none until one is sent, then the last one sent, kept in the archive's folder", async () => {
    expect(await (await fetch(`${origin}${RAIL_ORDER_API}`)).json()).toEqual({ order: null });
    expect(existsSync(railOrderFile(folder))).toBe(false);
    expect((await put({ order: ["garden", "events"] })).status).toBe(200);
    expect((await put({ order: ["events", "orchard", "garden"] })).status).toBe(200);
    expect(await (await fetch(`${origin}${RAIL_ORDER_API}`)).json()).toEqual({ order: ["events", "orchard", "garden"] });
    expect(JSON.parse(readFileSync(railOrderFile(folder), "utf8"))).toEqual({ order: ["events", "orchard", "garden"] });
    expect((await put({ order: null })).status).toBe(200);
    expect(readRailOrder(folder)).toEqual({ order: null });
  });

  it("refuses anything but an order, another site's request, and any other method", async () => {
    expect((await put({ order: ["Not A Key"] })).status).toBe(400);
    expect((await put({ order: "events" })).status).toBe(400);
    expect((await put("{")).status).toBe(400);
    expect((await put({ order: ["events"] }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await fetch(`${origin}${RAIL_ORDER_API}`, { method: "POST" })).status).toBe(405);
    expect(readRailOrder(folder)).toEqual({ order: null });
  });

  it("reads a file that does not read as none, and a key twice once", () => {
    writeFileSync(railOrderFile(folder), "{");
    expect(readRailOrder(folder)).toEqual({ order: null });
    expect(railOrderIn({ order: ["events", "garden", "events"] })).toEqual({ order: ["events", "garden"] });
    expect(railOrderIn([])).toBeNull();
  });
});

describe("the console's copy", () => {
  it("is sent as a PUT of the order, and never from the demo", () => {
    const sent: Array<[string, RequestInit | undefined]> = [];
    const send = (async (url: string, init?: RequestInit) => {
      sent.push([url, init]);
      return new Response("{}");
    }) as typeof fetch;
    sendRailOrder(["events", "garden"], send, false);
    sendRailOrder(null, send, false);
    sendRailOrder(["events"], send, true);
    expect(sent.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [RAIL_ORDER_API, "PUT", '{"order":["events","garden"]}'],
      [RAIL_ORDER_API, "PUT", '{"order":null}'],
    ]);
  });
});
