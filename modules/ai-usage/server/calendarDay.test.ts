// calendar_day at the archive's MCP door with the AI usage module on, on a made-up session, through the core's door as
// the server builds it (sdk/testing.ts's testingDoor) and the official MCP client: the AI usage kind the module declares
// (calendarKind.ts, module.ts's `calendar`) says a day's AI usage under aiUsage, in the place it had
// while it was the core's (4th by its order, so the answer has the same keys in the same order as before the module),
// and the day's LLM table lists its sessions, which the Events calendar reads as no card.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { AiUsageEvent } from "../events.ts";
import { AGENTS } from "../calendarKind.ts";
import aiUsage from "../module.ts";
import { imported } from "../testing/imports.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let key: string;

const at = (text: string) => Date.parse(`${text}+11:00`);

/** A made-up session of one prompt of the captain's and its reply, on 1 March 2026 (by the calendar's 06:00 days). */
function session(dir: string): AiUsageEvent[] {
  const prompt = at("2026-03-01T10:00:00");
  return [
    { kind: "llm-session", id: "made-up-1", entrypoint: "cli", project: "/home/sample/Projects/garden-planner", file: join(dir, "made-up-1.jsonl"), startedAt: prompt, endedAt: prompt + 9_000, bytes: 400 },
    { kind: "llm-turn", id: "p1", session: "made-up-1", role: "prompt", at: prompt, chars: 12, line: 1, offset: 0, length: 100 },
    { kind: "llm-turn", id: "p1-reply", session: "made-up-1", role: "reply", answers: "human", replyTo: "p1", at: prompt + 5_000, endAt: prompt + 9_000, chars: 40, line: 2, offset: 100, length: 300 },
  ];
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "ai-usage-calendar-day-"));
  life = await testingLifeArchive(join(root, "data"), aiUsage);
  imported(life, session(root));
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

describe("calendar_day with the AI usage module on", () => {
  it("is declared by the module, as its page declares it: the AI usage kind, 4th", () => {
    expect(aiUsage.calendar).toEqual([AGENTS]);
    expect(AGENTS).toMatchObject({ kind: "llm", label: "AI usage", order: 4 });
  });

  it("says a day's AI usage under aiUsage, in its kind's place (4th: before the other modules' kinds' keys)", async () => {
    const day = await dayOf("2026-03-01");
    // The module alone: friend map's keys (messages, messaged), which stood before it, are friend map's to say, and the
    // rituals key, which follows it, is the rituals module's (modules/rituals/server/calendarDay.test.ts), absent with
    // rituals off.
    expect(Object.keys(day)).toEqual(["day", "runs", "aiUsage", "tables"]);
    expect(day.aiUsage).toEqual({ tokens: 0, prompts: 1, clicks: 0, text: "1 prompt" });
    expect((await dayOf("2026-03-02")).aiUsage).toEqual({ tokens: 0, prompts: 0, clicks: 0, text: "" });
  });

  it("lists the day's LLM table, its sessions alone, though the Events calendar draws none of them", async () => {
    const day = await dayOf("2026-03-01");
    expect(day.tables.map((table) => [table.table, table.count])).toEqual([["LLM", 1]]);
    expect(AGENTS.cards?.shown).toBe("none");
  });
});
