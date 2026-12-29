// calendar_day at the archive's MCP door with friend map on, on a made-up Messenger export imported through the host,
// through the core's door as the server builds it (sdk/testing.ts's testingDoor) and the official MCP client: the kinds
// the module declares (calendarKinds.ts, module.ts's `calendar`) say a day's messages and whom he messaged under
// messages and messaged, first, and list the day's Calls and Hangouts tables, so the answer has the same keys in the
// same order as while the kinds were the core's. Friend map alone is loaded, and the core declares no kind, so nothing
// follows it: the `rituals` key is the rituals module's (modules/rituals/server/calendarDay.test.ts), absent with
// rituals off, and no other module's table is listed without its module. The tool's description and the core's word of
// the calendar say what friend map's kinds bring, in their own words, and nothing of another module's (the whole
// sentence with every shipped module on is shipped/server/mcp/calendarDay.test.ts's).

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor } from "life-archive/sdk/testing.ts";
import { CALLS, HANGOUTS, MESSAGES } from "./calendarKinds.ts";
import { sampleMessengerExport } from "./fixtures/exports.ts";
import friendMap from "./module.ts";
import { openTestArchive, type TestArchive } from "./testing/archive.ts";

let root: string;
let archive: TestArchive;
let server: Server;
let url: string;
let key: string;
/** The busiest day of the import, by the calendar's own day rows. */
let day: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "friend-map-calendar-day-"));
  const dataDir = join(root, "data");
  archive = await openTestArchive(dataDir);
  await archive.host.setEnabled("messenger-export", true);
  await archive.importHistory("messenger-export", await sampleMessengerExport(dataDir));
  day = (archive.calendarDb.prepare("SELECT day FROM event WHERE kind = 'messages' ORDER BY summary ->> '$.messages' DESC, day LIMIT 1").get() as { day: string }).day;
  const door = testingDoor(archive.life);
  key = door.keys.add("tester", [], Date.now());
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  archive?.close();
  await rm(root, { recursive: true, force: true });
});

/** A client of the door, connected with the test's key. */
async function connected(): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

/** calendar_day's answer for `asked`, as an agent's client reads it. */
async function dayOf(asked: string): Promise<Record<string, unknown> & { tables: Array<{ table: string; count: number }> }> {
  const client = await connected();
  const result = await client.callTool({ name: "calendar_day", arguments: { day: asked } });
  await client.close();
  return JSON.parse((result.content as Array<{ text: string }>).map((c) => c.text).join("\n"));
}

describe("calendar_day with friend map on", () => {
  it("is declared by the module, as its page declares it: Messages, Calls and Hangouts, first to third", () => {
    expect(friendMap.calendar).toEqual([MESSAGES, CALLS, HANGOUTS]);
  });

  it("says a day's messages and whom he messaged first, among the keys the answer had while the kinds were the core's", async () => {
    const answer = await dayOf(day);
    // No rituals key: it is the rituals module's, said only while rituals is on.
    expect(Object.keys(answer)).toEqual(["day", "runs", "messages", "messaged", "tables"]);
    expect(answer.messages).toBeGreaterThan(0);
    const messaged = answer.messaged as Array<{ name: string; messages: number }>;
    expect(messaged.length).toBeGreaterThan(0);
    expect(messaged.map((who) => who.messages)).toEqual(messaged.map((who) => who.messages).toSorted((a, b) => b - a));
    expect(Object.keys(messaged[0]!)).toEqual(["name", "messages"]);
  });

  it("lists the day's Calls and Hangouts tables, in that order, and says a day with nothing as nothing", async () => {
    expect((await dayOf(day)).tables.map((table) => table.table)).toEqual(["Calls", "Hangouts"]);
    const quiet = await dayOf("2001-01-01");
    expect(quiet).toMatchObject({ messages: 0, messaged: [] });
    expect(quiet.tables.map((table) => [table.table, table.count])).toEqual([["Calls", 0], ["Hangouts", 0]]);
  });

  it("is described in friend map's words alone: a day's messages and whom with, its calls and hangouts", async () => {
    const client = await connected();
    const tool = (await client.listTools()).tools.find((t) => t.name === "calendar_day");
    expect(tool?.description).toBe(
      "One day of the calendar, 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone, as the Events calendar shows it: how many messages and with whom, and each call and hangout, with its time and the people in it by name. Each row of a table carries its `entry` (its module, origin and native_id in the calendar), which a tool that attaches something to an entry (photos of it, say) takes as it is, and its `where` once he has said where it happened (its place's name, area and Google Maps link). Facts only: no message text.",
    );
    const guide = await client.callTool({ name: "start_here", arguments: {} });
    expect((guide.content as Array<{ text: string }>)[0]!.text).toContain(
      "what each module that is on adds to it, every day's messages (how many, with whom), calls and hangouts among them.",
    );
    await client.close();
  });
});
