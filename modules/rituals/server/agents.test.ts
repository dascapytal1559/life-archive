// Rituals' tools at the archive's MCP door (agents.ts), on a made-up archive with rituals' made-up store, through the
// core's door as the server builds it (sdk/testing.ts's testingDoor) and the official MCP client: a key with no grant
// is offered rituals' reads (open, its words among them), a day's rituals are answered as facts without a word of the
// owner's, the reads are kept in the call log and not the trail, and a granted key writes through ritualctl to the
// store, its answer the record's facts alone. The door's own rules are the core's tests' (server/mcp/mcp.test.ts).

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isoAt, wallClock } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import rituals from "../module.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let gKey: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "rituals-door-"));
  const dataDir = join(root, "data");
  await rituals.fixtures!.write(dataDir, { folder: join(dataDir, "modules", "rituals") });
  life = await testingLifeArchive(dataDir, rituals);
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], Date.now());
  gKey = keys.add("g", ["content:rituals", "write:rituals"], Date.now());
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

/** A client connected with `key`, in the 2025 era (`legacy`) or the 2026-07-28 one (`modern`). */
async function connect(key: string, era: "legacy" | "modern" = "legacy"): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

/** A tool's answer, as text, and whether it was an error. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

describe("rituals' tools at the agents' door", () => {
  it("offer a key with no grant rituals' reads (open, its words among them), and not its write", async () => {
    const client = await connect(factsKey);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["start_here", "calendar_day", "rituals_status", "rituals_help", "rituals_read", "call_tool"]);
    const guide = await call(client, "start_here");
    expect(guide.text).toContain("`rituals_read` (a read, open to every key)");
    expect(guide.text).toContain("`rituals_write` (a write, needs `write:rituals` (or `write`): this key does not, so the tool is not offered to you)");
    await client.close();
  });

  it("answer a day's rituals as facts, without a word of the owner's, and calendar_day has rituals' habits done", async () => {
    const client = await connect(factsKey);
    const status = await call(client, "rituals_status");
    expect(status.isError).toBe(false);
    const answer = JSON.parse(status.text) as { day: { habits: Record<string, { status: string }>; required_and_reminder_items: Array<Record<string, unknown>>; full_completion: { complete: boolean } } };
    expect(Object.keys(answer.day.habits).sort()).toEqual(["diary", "fruit", "lights_out", "wall_sit", "water", "yoga"]);
    expect(typeof answer.day.full_completion.complete).toBe("boolean");
    for (const item of answer.day.required_and_reminder_items) expect(item).not.toHaveProperty("text");
    expect(status.text).not.toMatch(/source_text|"notes"/);
    const day = JSON.parse((await call(client, "calendar_day")).text) as { tables: Array<{ table: string }> };
    // The core's agents' sessions, and rituals' habits done: the card tables of the modules on.
    expect(day.tables.map((t) => t.table)).toEqual(["Rituals"]);
    await client.close();
  });

  it("give every key rituals' reads, in the call log and not the trail, and a granted key its writes through ritualctl", async () => {
    const trailBefore = life.archive.contentLog.list({ limit: 1 })[0];
    const reader = await connect(factsKey);
    const read = await call(reader, "rituals_read", { request: { op: "ritual_attachments", ritual: "evening" } });
    expect(read.isError).toBe(false);
    expect(JSON.parse(read.text)).toHaveProperty("records");
    // An agent still passing the captain's words, as the old content grant asked, is answered all the same.
    expect((await call(reader, "rituals_read", { request: { op: "ritual_attachments", ritual: "evening" }, why: "what is on tonight's list?" })).isError).toBe(false);
    expect((await call(reader, "rituals_read", { request: { op: "nope" } })).isError).toBe(true);
    await reader.close();
    expect(keys.calls({ agent: "tester", last: 3 }).map(({ tool, access, ok, arguments: args }) => ({ tool, access, ok, args }))).toEqual([
      { tool: "rituals_read", access: "facts", ok: false, args: { op: "nope" } },
      { tool: "rituals_read", access: "facts", ok: true, args: { op: "ritual_attachments", ritual: "evening" } },
      { tool: "rituals_read", access: "facts", ok: true, args: { op: "ritual_attachments", ritual: "evening" } },
    ]);
    expect(life.archive.contentLog.list({ limit: 1 })[0]).toEqual(trailBefore);

    const client = await connect(gKey, "modern");
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("rituals_write");
    const now = Date.now();
    const status = JSON.parse((await call(client, "rituals_status")).text) as { active_date: string };
    // 06:00 on active_date is always inside that ritual day and never in the future, even across a 06:00 rollover.
    const received = isoAt(wallClock(status.active_date, "06:00"));
    const write = await call(client, "rituals_write", {
      request: { op: "workout_add", record: { date: status.active_date, type: "bike", details: "made-up ride for the door's test", started_at: null, ended_at: received, basis: "message_received" }, request_id: `door-test-${now}:workout:1`, source_text: `Made-up words. Source ID door-test-${now}. Received at ${received}.` },
    });
    expect(write.isError).toBe(false);
    expect(JSON.parse(write.text)).toMatchObject({ record: { id: expect.stringMatching(/^w_/), date: status.active_date }, revision: expect.any(Number), replayed: false });
    expect(write.text).not.toContain("made-up ride");
    const refused = await call(client, "rituals_write", { request: { op: "rituals", from: status.active_date, to: status.active_date } });
    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/is a read: use rituals_read/) });
    await client.close();

    const calls = keys.calls({ agent: "g", last: 10 });
    expect(calls[0]).toMatchObject({ tool: "rituals_write", module: "rituals", access: "write", ok: false, error: "ToolRefused", arguments: { op: "rituals" } });
    expect(calls[1]).toMatchObject({ tool: "rituals_write", ok: true, arguments: { op: "workout_add", request_id: `door-test-${now}:workout:1` } });
    expect(JSON.stringify(calls)).not.toContain("made-up ride");
  }, 30_000);

  it("answer a write with its facts alone, never the record's words, which rituals_read answers, and replay a retry", async () => {
    const writeOnly = keys.add("writer", ["write:rituals"], Date.now());
    const client = await connect(writeOnly);
    const now = Date.now();
    const status = JSON.parse((await call(client, "rituals_status")).text) as { active_date: string };
    const trailBefore = life.archive.contentLog.list({ limit: 1 })[0];
    const request = {
      op: "ritual_put",
      date: status.active_date,
      patch: { water: true, notes: "made-up note for the write-only test" },
      events: [{ habit: "water", done_at: null, basis: "unknown" }],
      request_id: `door-test-${now}:put:1`,
      source_text: `Made-up words. Source ID door-test-${now}. Received at ${isoAt(now)}.`,
    };
    const write = await call(client, "rituals_write", { request });
    expect(write.isError).toBe(false);
    expect(JSON.parse(write.text)).toMatchObject({ record: { date: status.active_date }, revision: expect.any(Number), replayed: false });
    expect(write.text).not.toMatch(/made-up note|water|notes/);
    // An identical retry replays, still without the record.
    const again = await call(client, "rituals_write", { request });
    expect(JSON.parse(again.text)).toMatchObject({ replayed: true });
    expect(again.text).not.toMatch(/made-up note|water/);
    // A write reads nothing, so it leaves no row in the trail.
    expect(life.archive.contentLog.list({ limit: 1 })[0]).toEqual(trailBefore);
    await client.close();
  }, 30_000);

  it("take a record out through rituals_remove alone, which sends the removals and nothing else, so a tool that erases is named so", async () => {
    const client = await connect(gKey);
    const now = Date.now();
    const id = `made-up-door-item-${now}`;
    const said = (step: string) => ({ request_id: `door-test-${now}:${step}`, source_text: `Made-up words. Source ID door-test-${now}. Received at ${isoAt(now)}.` });
    const add = { op: "attachment_add", record: { id, ritual: "evening", text: "Made-up check", start_date: "2026-10-03", end_date: "2026-10-09", role: "required_check" }, ...said("add") };
    expect(await call(client, "rituals_remove", { request: add })).toMatchObject({ isError: true, text: expect.stringMatching(/"attachment_add" is a write: use rituals_write/) });
    expect((await call(client, "rituals_write", { request: add })).isError).toBe(false);
    const items = JSON.parse((await call(client, "rituals_read", { request: { op: "ritual_attachments", ritual: "evening" } })).text) as { records: Array<{ id: string; revision: number }> };
    const revision = items.records.find((item) => item.id === id)!.revision;
    const remove = { op: "attachment_remove", id, expected_revision: revision, reason: "Made-up: he asked for it gone", ...said("remove") };
    expect(await call(client, "rituals_write", { request: remove })).toMatchObject({ isError: true, text: expect.stringMatching(/"attachment_remove" is a removal: use rituals_remove/) });
    expect(await call(client, "rituals_read", { request: remove })).toMatchObject({ isError: true, text: expect.stringMatching(/is a removal: use rituals_remove/) });
    const removed = await call(client, "rituals_remove", { request: remove });
    expect(removed.isError).toBe(false);
    expect(removed.text).not.toContain("Made-up check");
    const left = JSON.parse((await call(client, "rituals_read", { request: { op: "ritual_attachments", ritual: "evening" } })).text) as { records: Array<{ id: string }> };
    expect(left.records.map((item) => item.id)).not.toContain(id);
    await client.close();
    // The newest call first: the read after the removal, then the removal.
    expect(keys.calls({ agent: "g", last: 2 })[1]).toMatchObject({ tool: "rituals_remove", access: "write", ok: true, arguments: { op: "attachment_remove", id } });
    // rituals_help names every removal rituals_remove takes, each one rituals_write refuses as a removal.
    const helped = await connect(gKey);
    const { note } = JSON.parse((await call(helped, "rituals_help")).text) as { note: string };
    const named = /removals: ([a-z_, ]+)\)/.exec(note)![1]!.split(", ");
    expect(named.toSorted()).toEqual(["attachment_remove", "habit_event_remove", "habit_remove", "target_entry_remove"]);
    for (const op of named) expect(await call(helped, "rituals_write", { request: { op } })).toMatchObject({ isError: true, text: expect.stringMatching(/is a removal: use rituals_remove/) });
    await helped.close();
  }, 30_000);
});
