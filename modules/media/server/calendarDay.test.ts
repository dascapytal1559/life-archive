// calendar_day at the archive's MCP door with the media module on, on its made-up films and books, through the core's
// door as the server builds it (sdk/testing.ts's testingDoor) and the official MCP client: the kinds the module
// declares (../calendarKinds.ts, module.ts's `calendar`) list a day's Films, Books and Listening tables, in that
// order, and say nothing of their own beside them.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { BOOKS, FILMS, LISTENING } from "../calendarKinds.ts";
import media from "../module.ts";
import { BOOK_KIND, FILM_KIND, MEDIA } from "./db.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let key: string;
/** A day of a made-up film watched, and one of a made-up book read, by the calendar's own rows. */
let filmDay: string;
let bookDay: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "media-calendar-day-"));
  life = await testingLifeArchive(root, media);
  await media.fixtures!.write(root, life.module.context as never);
  life.archive.calendar.rebuild();
  const rows = life.archive.calendar.sink.rowsOf(MEDIA);
  filmDay = rows.find((row) => row.kind === FILM_KIND)!.day;
  bookDay = rows.find((row) => row.kind === BOOK_KIND)!.day;
  const door = testingDoor(life);
  key = door.keys.add("tester", [], Date.now());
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

/** calendar_day's answer for `asked`, as an agent's client reads it. */
async function dayOf(asked: string): Promise<Record<string, unknown> & { tables: Array<{ table: string; count: number }> }> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  const result = await client.callTool({ name: "calendar_day", arguments: { day: asked } });
  await client.close();
  return JSON.parse((result.content as Array<{ text: string }>).map((c) => c.text).join("\n"));
}

/** Each table calendar_day lists for `asked`, with how many rows it has that day. */
const tablesOf = async (asked: string) => (await dayOf(asked)).tables.map((table) => [table.table, table.count] as const);

describe("calendar_day with the media module on", () => {
  it("is declared by the module, as its page declares it: Films, Books and Listening, 8th, 9th and after", () => {
    expect(media.calendar).toEqual([FILMS, BOOKS, LISTENING]);
  });

  it("lists a day's Films, Books and Listening tables, in that order, and says nothing of its own beside them", async () => {
    expect(Object.keys(await dayOf(filmDay))).toEqual(["day", "runs", "tables"]);
    expect((await tablesOf(filmDay)).find(([table]) => table === "Films")![1]).toBeGreaterThan(0);
    expect((await tablesOf(bookDay)).find(([table]) => table === "Books")![1]).toBeGreaterThan(0);
    expect(await tablesOf("2001-01-01")).toEqual([["Films", 0], ["Books", 0], ["Listening", 0]]);
  });
});
