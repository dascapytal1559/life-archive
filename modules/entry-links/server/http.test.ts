// The attached links' routes (http.ts) over a folder of the test's own with the module's made-up links
// (fixtures/links.ts): a day's and an entry's links as facts, to the archive's own pages alone.

import { mkdtemp, rm } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, Context, dayKey, serve } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { writeMadeUpLinks } from "../fixtures/links.ts";
import entryLinksModule from "../module.ts";
import { ENTRY_LINKS_API, type LinksAnswer } from "../wire.ts";
import { entryLinksRoute } from "./http.ts";
import { LinkStore } from "./store.ts";

const NOW = Date.parse("2026-12-05T01:00:00Z");

let root: string;
let life: TestingLifeArchive;
let server: Server;
let port: number;
// The made-up journal's day, as the fixture attaches to it (the date before today's).
const day = addDays(dayKey(NOW), -1);

function call(path: string, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }, method = "GET"): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-entry-links-http-"));
  life = await testingLifeArchive(root, entryLinksModule);
  writeMadeUpLinks(life.module.db!, NOW);
  server = createServer(serve(Context.empty(), entryLinksRoute(new LinkStore(life.module.db!, life.module.context.calendar))));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  life.close();
  await rm(root, { recursive: true, force: true });
});

describe("the attached links' routes", () => {
  it("answer a day's links as facts: the made-up talk (with his words and its title) and recipe (its title alone), each with its site", async () => {
    const answer = await call(`${ENTRY_LINKS_API}/day?day=${day}`);
    expect(answer.status).toBe(200);
    const { links } = JSON.parse(answer.body) as LinksAnswer;
    expect(links.map((l) => [l.id, l.url, l.site, l.caption, l.title, l.attachedBy, l.to])).toEqual([
      [1, "https://www.example.com/watch?v=made-up-moon-talk", "example.com", "The talk on the moons we watched after dinner", "A made-up talk on icy moons", "testing-data", { day }],
      [2, "https://example.org/articles/made-up-bread", "example.org", null, "A made-up recipe for sourdough", "testing-data", { day }],
    ]);
    expect(JSON.parse((await call(`${ENTRY_LINKS_API}/entry?module=logbook&origin=logbook&native_id=entry%2F1`)).body)).toEqual({ links: [] });
  });

  it("refuse what is no day or entry, another site's page, and anything but a look", async () => {
    expect((await call(`${ENTRY_LINKS_API}/day?day=yesterday`)).status).toBe(400);
    expect((await call(`${ENTRY_LINKS_API}/entry?module=logbook`)).status).toBe(400);
    expect((await call(`${ENTRY_LINKS_API}/day?day=${day}`, { "sec-fetch-site": "same-origin", origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await call(`${ENTRY_LINKS_API}/day?day=${day}`, {}, "POST")).status).toBe(405);
    expect((await call(`${ENTRY_LINKS_API}/links`)).status).toBe(404);
  });
});
