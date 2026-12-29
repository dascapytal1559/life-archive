// calendar_day at the archive's MCP door with the exercise module on, on its made-up workouts, through the core's door
// as the server builds it (sdk/testing.ts's testingDoor) and the official MCP client: the Workouts kind the module
// declares (../calendarKind.ts, module.ts's `calendar`) lists a day's Workouts table, which it did while the kind was
// the core's, and says nothing of its own beside it.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { WORKOUTS } from "../calendarKind.ts";
import exercise from "../module.ts";
import { EXERCISE } from "./db.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let key: string;
/** A day of the made-up workouts, by the calendar's own rows. */
let day: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "exercise-calendar-day-"));
  life = await testingLifeArchive(root, exercise);
  await exercise.fixtures!.write(root, life.module.context as never);
  life.archive.calendar.rebuild();
  day = life.archive.calendar.sink.rowsOf(EXERCISE).find((row) => row.kind === "workout")!.day;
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

describe("calendar_day with the exercise module on", () => {
  it("is declared by the module, as its page declares it: the Workouts kind, 5th", () => {
    expect(exercise.calendar).toEqual([WORKOUTS]);
  });

  it("lists a day's Workouts table, and says nothing of its own beside it", async () => {
    const answer = await dayOf(day);
    expect(Object.keys(answer)).toEqual(["day", "runs", "tables"]);
    expect(answer.tables.map((table) => table.table)).toEqual(["Workouts"]);
    expect(answer.tables[0]!.count).toBeGreaterThan(0);
    expect((await dayOf("2001-01-01")).tables.map((table) => [table.table, table.count])).toEqual([["Workouts", 0]]);
  });
});
