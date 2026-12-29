// Friend map's reads at the agents' door (agents.ts), served by the door itself (server/mcp/) on made-up people and
// driven by the official MCP client: any key reads a person's note and drafts (friend_map_people) and their hangouts
// and calls with his notes on them (friend_map_catch_ups), and lists the facts of their messages, never a word of one
// (friend_map_messages); only a key granted content reads the messages he approved, exactly those by number and a
// reaction's emoji only when named (friend_map_messages_content), each read kept in the trail with his words, and a
// number that names nothing reads nothing.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayKey, transaction } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import friendMapModule from "../module.ts";
import { friendMapOf, type FriendMap } from "./friendMap.ts";
import { ImportSession } from "./write.ts";
import type { ImportedEvent } from "../events.ts";

let root: string;
let life: TestingLifeArchive;
let friendMap: FriendMap;
let server: Server;
let url: string;
let factsKey: string;
let readerKey: string;
let otherModuleKey: string;

const AT = Date.parse("2026-10-01T09:00:00Z");
const DAY = dayKey(AT);

const account = (key: string, displayName = key, isSelf = false): ImportedEvent => ({ kind: "account", key, keyKind: "name", displayName, isSelf });
const message = (id: string, conversation: string, sender: string, minutes: number, text: string): ImportedEvent => ({
  kind: "message", id, idKind: "platform", conversation, sender, isFromSelf: sender === "Me", sentAt: AT + minutes * 60_000, type: "text", text, raw: {},
});

const idOf = (name: string) => (friendMap.db.prepare("SELECT id FROM person WHERE name = ?").get(name) as { id: number }).id;
const messageOf = (platformId: string) => (friendMap.db.prepare("SELECT id FROM message WHERE platform_message_id = ?").get(platformId) as { id: number }).id;
const accountOf = (name: string) => (friendMap.db.prepare("SELECT id FROM import_person WHERE display_name = ?").get(name) as { id: number }).id;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-friend-map-reads-"));
  life = await testingLifeArchive(root, friendMapModule);
  friendMap = friendMapOf(life.module.context as never);
  // Ada Example on Messenger: three messages, the second with a picture and Ada's reaction to it; Bea Example in another chat.
  transaction(friendMap.db, () => {
    const source = Number(friendMap.db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('messenger', 'test', 'export', 'test', 0, 'ok')").run().lastInsertRowid);
    const session = new ImportSession(friendMap.db, "messenger", source, "export");
    for (const event of [
      account("Me", "Me", true), account("Ada Example"), account("Bea Example"),
      { kind: "conversation", id: "ada", type: "direct", members: ["Me", "Ada Example"] },
      { kind: "conversation", id: "bea", type: "direct", members: ["Me", "Bea Example"] },
      message("a1", "ada", "Ada Example", 0, "made-up hello"),
      message("a2", "ada", "Me", 5, "made-up picture"),
      { kind: "attachment", message: "a2", ordinal: 0, type: "image" },
      { kind: "reaction", message: "a2", actor: "Ada Example", emoji: "😀" },
      message("a3", "ada", "Ada Example", 10, "made-up goodbye"),
      message("b1", "bea", "Bea Example", 0, "made-up other chat"),
    ] satisfies ImportedEvent[]) session.apply(event);
  });
  friendMap.people.runRules();
  friendMap.people.setNote(idOf("Ada Example"), "Met at the made-up book club");
  friendMap.people.drafts.add(idOf("Ada Example"), "Coffee soon?");
  friendMap.people.addCatchUp({ day: DAY, time: "18:00", hours: 2, note: "Dinner, talked about the trip", personIds: [idOf("Ada Example")], others: 1 });
  friendMap.people.addCall({ people: [{ personId: idOf("Ada Example"), accountId: accountOf("Ada Example") }], day: DAY, time: "20:00", minutes: 30, note: "Planned the trip" });
  const door = testingDoor(life);
  factsKey = door.keys.add("tester", [], Date.now());
  readerKey = door.keys.add("reader", ["content:friend-map"], Date.now());
  // Content granted for another module's tools, and every write: still no read of his chats.
  otherModuleKey = door.keys.add("elsewhere", ["content:rituals", "write"], Date.now());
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

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

const trail = () => life.archive.contentLog.list({ limit: 10 }).filter((row) => row.what === "friend_map_messages_content");

describe("his notes, at any key", () => {
  it("answers a person's note and drafts with them (friend_map_people)", async () => {
    const client = await connect(factsKey);
    const ada = JSON.parse((await call(client, "friend_map_people", { name: "ada example" })).text) as { people: Array<Record<string, unknown>> };
    expect(ada.people[0]).toMatchObject({ name: "Ada Example", note: "Met at the made-up book club", drafts: ["Coffee soon?"] });
    await client.close();
  });

  it("answers their hangouts and calls with his notes on them, and anyone's hangouts over some days (friend_map_catch_ups)", async () => {
    const client = await connect(factsKey);
    const ada = JSON.parse((await call(client, "friend_map_catch_ups", { person: idOf("Ada Example") })).text) as Record<string, unknown>;
    expect(ada).toMatchObject({
      person: idOf("Ada Example"), name: "Ada Example",
      hangouts: [{ day: DAY, time: "18:00", hours: 2, trip: null, people: [{ person: idOf("Ada Example"), name: "Ada Example", involvement: 100 }], others: 1, note: "Dinner, talked about the trip" }],
      calls: [{ day: DAY, time: "20:00", minutes: 30, platform: "messenger", logged: true, note: "Planned the trip" }],
    });
    const anyone = JSON.parse((await call(client, "friend_map_catch_ups", { from: DAY, to: DAY })).text) as Record<string, unknown>;
    expect(anyone).toMatchObject({ from: DAY, to: DAY, hangouts: [{ note: "Dinner, talked about the trip" }] });
    expect(anyone).not.toHaveProperty("calls");
    expect(JSON.parse((await call(client, "friend_map_catch_ups", { from: "2020-01-01", to: "2020-01-31" })).text)).toMatchObject({ hangouts: [] });
    expect(await call(client, "friend_map_catch_ups", { person: 999_999 })).toMatchObject({ isError: true, text: expect.stringMatching(/no person 999999/) });
    expect(await call(client, "friend_map_catch_ups", { from: DAY, to: "2020-01-01" })).toMatchObject({ isError: true, text: expect.stringMatching(/to is before from/) });
    await client.close();
  });

  it("reads its days as the archive's: a hangout and a call in the small hours after an evening are that evening's, answered so (friend_map_catch_ups)", async () => {
    const bea = idOf("Bea Example");
    // Kept on the 3rd's date, at 00:40 and 01:10: the night of the 2nd.
    friendMap.people.addCatchUp({ day: "2026-10-03", time: "00:40", hours: 1, note: "Late made-up karaoke", personIds: [bea], others: 0 });
    friendMap.people.addCall({ people: [{ personId: bea, accountId: accountOf("Bea Example") }], day: "2026-10-03", time: "01:10", minutes: 15, note: "Home safe" });
    const client = await connect(factsKey);
    const read = async (args: Record<string, unknown>) => JSON.parse((await call(client, "friend_map_catch_ups", args)).text) as { hangouts: Array<{ note: string; day: string; time: string }>; calls?: Array<{ day: string; time: string }> };
    const second = await read({ person: bea, from: "2026-10-02", to: "2026-10-02" });
    expect(second.hangouts.map(({ note, day, time }) => ({ note, day, time }))).toEqual([{ note: "Late made-up karaoke", day: "2026-10-02", time: "00:40" }]);
    expect(second.calls?.map(({ day, time }) => ({ day, time }))).toEqual([{ day: "2026-10-02", time: "01:10" }]);
    const third = await read({ person: bea, from: "2026-10-03", to: "2026-10-03" });
    expect([third.hangouts, third.calls]).toEqual([[], []]);
    expect((await read({ from: "2026-10-02", to: "2026-10-02" })).hangouts.map((h) => h.note)).toEqual(["Late made-up karaoke"]);
    await client.close();
  });
});

describe("his messages", () => {
  it("lists the facts of someone's messages to any key, never a word of one, an emoji or a file (friend_map_messages)", async () => {
    const client = await connect(factsKey);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("friend_map_messages");
    expect(tools).not.toContain("friend_map_messages_content");
    const listed = await call(client, "friend_map_messages", { person: idOf("Ada Example"), from: DAY });
    expect(listed.isError).toBe(false);
    expect(listed.text).not.toMatch(/made-up|😀/);
    const facts = JSON.parse(listed.text) as { messages: Array<Record<string, unknown>>; more: boolean };
    expect(facts.more).toBe(false);
    expect(facts.messages.map((m) => m.message)).toEqual([messageOf("a1"), messageOf("a2"), messageOf("a3")]);
    expect(facts.messages[1]).toMatchObject({ platform: "messenger", fromSelf: true, type: "text", length: "made-up picture".length, files: ["image"], reactions: [{ account: accountOf("Ada Example"), actor: "Ada Example" }] });
    const first = JSON.parse((await call(client, "friend_map_messages", { person: idOf("Ada Example"), from: DAY, limit: 1 })).text) as { messages: unknown[]; more: boolean };
    expect(first).toMatchObject({ messages: [expect.anything()], more: true });
    expect(await call(client, "friend_map_messages", { person: idOf("Ada Example"), from: DAY, to: "2020-01-01" })).toMatchObject({ isError: true, text: expect.stringMatching(/to is before from/) });
    await client.close();
  });

  it("reads exactly the messages he approved to a key granted content, each read kept in the trail with his words, and nothing for a number naming nothing (friend_map_messages_content)", async () => {
    const client = await connect(readerKey);
    // His words are asked for.
    expect(await call(client, "friend_map_messages_content", { messages: [messageOf("a1")] })).toMatchObject({ isError: true });
    const why = "yes, read the hello and her reaction";
    const read = JSON.parse((await call(client, "friend_map_messages_content", { messages: [messageOf("a2"), messageOf("a1")], reactions: [{ message: messageOf("a2"), account: accountOf("Ada Example") }], why })).text) as { messages: Array<Record<string, unknown>>; reactions: Array<Record<string, unknown>> };
    expect(read.messages.map((m) => m.text).sort()).toEqual(["made-up hello", "made-up picture"]);
    expect(read.messages.find((m) => m.text === "made-up picture")).toMatchObject({ fromSelf: true, files: ["image"] });
    expect(read.reactions).toEqual([expect.objectContaining({ message: messageOf("a2"), account: accountOf("Ada Example"), emoji: "😀" })]);
    expect(JSON.stringify(read)).not.toMatch(/goodbye|other chat/);
    expect(trail()[0]).toMatchObject({ surface: "mcp", reader: "reader", scope: { messages: [messageOf("a1"), messageOf("a2")].sort((a, b) => a - b).join(","), reactions: `${messageOf("a2")}:${accountOf("Ada Example")}` }, why });
    // A number that names nothing: nothing read, the reaction not asked for not read either.
    const missing = await call(client, "friend_map_messages_content", { messages: [messageOf("a3"), 999_999], why: "and the last one" });
    expect(missing).toMatchObject({ isError: true, text: expect.stringMatching(/nothing read: .*999999/) });
    expect(missing.text).not.toMatch(/goodbye/);
    expect(await call(client, "friend_map_messages_content", { messages: [], why: "nothing" })).toMatchObject({ isError: true, text: expect.stringMatching(/nothing read/) });
    // A reaction that names nothing: nothing read, the message beside it neither.
    const noReaction = await call(client, "friend_map_messages_content", { messages: [messageOf("a3")], reactions: [{ message: messageOf("a1"), account: accountOf("Ada Example") }], why: "and her reaction" });
    expect(noReaction).toMatchObject({ isError: true, text: expect.stringMatching(/nothing read: a reaction by account \d+ on message \d+ is not in the archive/) });
    expect(noReaction.text).not.toMatch(/goodbye/);
    // The call is kept in the trail, as every content call is, answered or refused (docs/agents.md's "What it keeps").
    expect(trail().filter((row) => row.why === "and her reaction")).toHaveLength(1);
    await client.close();
  });

  it("never offers or answers the read to a key not granted content for friend map, and keeps no read of its call", async () => {
    const before = trail().length;
    for (const key of [factsKey, otherModuleKey]) {
      const client = await connect(key);
      const tools = (await client.listTools()).tools.map((t) => t.name);
      expect(tools).toContain("friend_map_messages");
      expect(tools).not.toContain("friend_map_messages_content");
      await expect(client.callTool({ name: "friend_map_messages_content", arguments: { messages: [messageOf("a1")], why: "read it" } })).rejects.toThrow(/friend_map_messages_content not found/);
      await client.close();
    }
    expect(trail()).toHaveLength(before);
  });
});
