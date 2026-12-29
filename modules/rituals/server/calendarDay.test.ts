// calendar_day at the archive's MCP door with the rituals module on, on its made-up store, through the core's door as
// the server builds it (sdk/testing.ts's testingDoor) and the official MCP client: the Rituals kind the module declares
// (../calendarKind.ts, module.ts's `calendar`) says a day's rituals under `rituals`, rituals' own day summary as its day
// row in the calendar holds it (null for a day it does not show), in the place the key had while the kind was the
// core's (6th by its order, before the tables), and lists the day's Rituals table. With rituals off the answer has no
// `rituals` key: that is the other modules' tests' (modules/ai-usage/server/calendarDay.test.ts,
// modules/friend-map/calendarDay.test.ts).

import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { RITUALS } from "../calendarKind.ts";
import { writeMadeUpRituals } from "../fixtures/rituals.ts";
import rituals from "../module.ts";
import { RITUAL_DAY } from "../wire.ts";
import { dayRows } from "./calendar.ts";
import { readRitualsNow, ritualsRoot } from "./view.ts";

/** A Wednesday afternoon in Melbourne: the made-up store's open day is the 4th, its evenings the four weeks before. */
const NOW = Date.parse("2026-11-04T03:00:00Z");
/** A closed day of the made-up store's. */
const DAY = "2026-11-02";

let root: string;
let folder: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let key: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "rituals-calendar-day-"));
  folder = join(root, "data");
  await mkdir(folder, { recursive: true });
  await writeMadeUpRituals(ritualsRoot(folder), NOW);
  life = await testingLifeArchive(folder, rituals);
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

/** calendar_day's answer for `day`, as an agent's client reads it. */
async function dayOf(day: string): Promise<Record<string, unknown> & { tables: Array<{ table: string; count: number }> }> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  const result = await client.callTool({ name: "calendar_day", arguments: { day } });
  await client.close();
  return JSON.parse((result.content as Array<{ text: string }>).map((c) => c.text).join("\n"));
}

describe("calendar_day with the rituals module on", () => {
  it("is declared by the module, as its page declares it: the Rituals kind, 6th", () => {
    expect(rituals.calendar).toEqual([RITUALS]);
    expect(RITUALS).toMatchObject({ kind: "habits", label: "Rituals", order: 6 });
  });

  it("says a day's rituals under rituals, rituals' own day summary as its day row holds it, in its kind's place before the tables", async () => {
    const answer = await dayOf(DAY);
    // The module alone: the other modules' keys (friend map's messages and messaged, the agents' agentMessages), which
    // stood before it, are theirs to say.
    expect(Object.keys(answer)).toEqual(["day", "runs", "rituals", "tables"]);
    const row = dayRows(readRitualsNow(folder)!).find((day) => day.day === DAY)!;
    expect(row.kind).toBe(RITUAL_DAY);
    expect(answer.rituals).toEqual(row.summary);
    expect(answer.rituals).toMatchObject({ done: expect.any(Array), notDone: expect.any(Array), notYet: expect.any(Array), held: expect.any(Object) });
  });

  it("says a day rituals does not show as no rituals, under the same key", async () => {
    expect(await dayOf("2001-01-01")).toMatchObject({ rituals: null });
  });

  it("lists the day's Rituals table, the habits done that day, and no other", async () => {
    const day = await dayOf(DAY);
    expect(day.tables.map((table) => table.table)).toEqual(["Rituals"]);
    expect(day.tables[0]!.count).toBeGreaterThan(0);
    expect((await dayOf("2001-01-01")).tables.map((table) => [table.table, table.count])).toEqual([["Rituals", 0]]);
  });
});
