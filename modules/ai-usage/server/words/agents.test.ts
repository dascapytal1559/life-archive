// Looking back at the agents' door (agents.ts), served by the door itself over a folder of the test's own and driven by
// the official MCP client: a key granted nothing finds an earlier exchange of its own conversations in one search and
// reads it in one more, with when it was said, each read kept in the trail with the agent and its reason. Made-up
// sessions only.

import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ModuleLive, ModuleStore } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { projectFolder, readSession } from "../../connectors/llm-sessions/read.ts";
import type { AiUsageEvent } from "../../events.ts";
import aiUsage from "../../module.ts";
import { imported } from "../../testing/imports.ts";
import { copiesFolder } from "../folders.ts";
import { transcriptsAgents } from "./agents.ts";

const ASSISTANT = "/home/sample/Projects/assistant";
const PRAM = "The fold-flat pram is the smallest folded, about the size of a cabin bag.";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let albert: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-transcripts-agents-"));
  life = await testingLifeArchive(root, {
    ...aiUsage,
    // The module as it is, with the assistant's own folder named as the settings would name it.
    agents: ({ folder, contentLog }: ModuleStore & ModuleLive) => transcriptsAgents({ folder, contentLog, own: (agent) => (agent === "albert" ? [ASSISTANT] : []) }),
  } as never);
  // An earlier conversation of the assistant's, as the llm-sessions connector keeps and reads it.
  const id = "assistant-1";
  let n = 0;
  const line = (time: string, entry: Record<string, unknown>) => ({ isSidechain: false, cwd: ASSISTANT, sessionId: id, entrypoint: "cli", version: "2.1.300", timestamp: new Date(`${time}+11:00`).toISOString(), uuid: `e-${n++}`, ...entry });
  const content = Buffer.from([
    line("2026-11-29T20:00:00", { type: "user", origin: { kind: "human" }, message: { role: "user", content: "Which pram folds the smallest?" } }),
    line("2026-11-29T20:00:05", { type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: PRAM }] } }),
  ].map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  const file = join(copiesFolder(root), "claude-code", projectFolder(ASSISTANT), `${id}.jsonl`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  const read = readSession(file, content, ASSISTANT, () => {});
  if (typeof read === "string") throw new Error(read);
  const device: AiUsageEvent = { kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" };
  imported(life, [device, { ...read.event, device: device.key }, ...read.turns]);
  const door = testingDoor(life);
  albert = door.keys.add("albert", [], Date.now());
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

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n"), isError: result.isError === true };
}

describe("looking back at the agents' door", () => {
  it("is offered to every key, and finds an earlier exchange in one search and one read, with when it was said", async () => {
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${albert}` } } }));
    expect((await client.listTools()).tools.map(({ name }) => name).filter((name) => name.startsWith("ai_usage_")).sort()).toEqual(["ai_usage_transcripts_read", "ai_usage_transcripts_search"]);
    const why = "what was the pram you suggested";
    const found = JSON.parse((await call(client, "ai_usage_transcripts_search", { words: "pram", why })).text);
    expect(found).toMatchObject({ searched: { conversations: "own", folders: [ASSISTANT] }, terms: ["pram"], matched: 2, hits: [{ role: "reply", at: "2026-11-29T20:00:05+11:00" }] });
    const read = JSON.parse((await call(client, "ai_usage_transcripts_read", { turn: found.hits[0].turn, why })).text);
    expect(read.turns).toEqual([
      { turn: found.hits[0].answers, role: "prompt", at: "2026-11-29T20:00:00+11:00", text: "Which pram folds the smallest?" },
      { turn: found.hits[0].turn, role: "reply", at: "2026-11-29T20:00:05+11:00", text: PRAM },
    ]);
    expect(await call(client, "ai_usage_transcripts_search", { words: "what was our", why })).toMatchObject({ isError: true, text: expect.stringContaining("the topic's own words") });
    expect(await call(client, "ai_usage_transcripts_read", { turn: 999_999, why })).toMatchObject({ isError: true, text: expect.stringContaining("no turn 999999") });
    // His words are optional: a read without them answers the same, and the trail keeps it with none.
    const unasked = JSON.parse((await call(client, "ai_usage_transcripts_read", { turn: found.hits[0].turn })).text);
    expect(unasked.turns).toEqual(read.turns);
    const trail = life.archive.contentLog.list({ limit: 10 }).filter((row) => row.reader === "albert");
    expect(trail.map((row) => [row.surface, row.what, row.why])).toEqual([["mcp", "ai_usage_transcripts_read", null], ["mcp", "ai_usage_transcripts_read", why], ["mcp", "ai_usage_transcripts_search", why]]);
    // The call log keeps the calls, never what was read.
    expect(JSON.stringify(life.archive.coreDb.prepare("SELECT * FROM mcp_call").all())).not.toContain("cabin bag");
    await client.close();
  });
});
