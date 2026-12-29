// The LLM table (llmTab.ts) and its drawer (../calendar.ts's agentsOwner) over two made-up sessions, through the
// archive's server's door as the Events page asks them: every session, prompt and reply, its filters, chart and facets,
// a row's drawer, and the conversation it opens named by the module's event, never by the calendar's own id. Beside it,
// that the Tables list the module's four tables as its own, each in its place, and that a row none of them has is refused.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FacetsAnswer, KindsAnswer, RowDetail, RowsAnswer, VolumeAnswer } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { AiUsageEvent, LlmTurnEvent } from "../../events.ts";
import aiUsage from "../../module.ts";
import { imported } from "../../testing/imports.ts";
import { served, type Served } from "../../testing/served.ts";
import { AI_USAGE } from "../folders.ts";

let dir: string;
let life: TestingLifeArchive;
let server: Served;

const at = (date: string, time: string) => Date.parse(`${date}T${time}:00+11:00`);

/**
 * Two made-up LLM sessions on 6 March: one in a terminal in garden-planner (a prompt of 40 characters, its reply of 900
 * that used 3 tools, and a notification's reply of 120), one run by a program in recipe-box (a prompt and its reply).
 */
const LLM_EVENTS: AiUsageEvent[] = (() => {
  const t = (time: string) => at("2026-03-06", time);
  const turn = (id: string, session: string, role: "prompt" | "reply", time: string, chars: number, more: Partial<LlmTurnEvent> = {}): LlmTurnEvent =>
    ({ kind: "llm-turn", id, session, role, at: t(time), model: "claude-opus-5-5", chars, line: 1, offset: 0, length: 10, ...more });
  return [
    { kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" },
    { kind: "llm-session", id: "s1", entrypoint: "cli", device: "computer:sample-mac", project: "/home/sample/Projects/garden-planner", file: "/home/sample/s1.jsonl",
      version: "2.1.0", model: "claude-opus-5-5", startedAt: t("09:00"), endedAt: t("09:30"), bytes: 5000 },
    turn("p1", "s1", "prompt", "09:00", 40),
    turn("r1", "s1", "reply", "09:01", 900, { answers: "human", replyTo: "p1", endAt: t("09:05"), toolCalls: 3 }),
    turn("r2", "s1", "reply", "09:20", 120, { answers: "task-notification", endAt: t("09:21") }),
    { kind: "llm-session", id: "s2", entrypoint: "sdk-cli", project: "/home/sample/Projects/recipe-box", file: "/home/sample/s2.jsonl", startedAt: t("14:00"), endedAt: t("14:02"), bytes: 800 },
    turn("p2", "s2", "prompt", "14:00", 10, { model: undefined }),
    turn("r3", "s2", "reply", "14:01", 50, { answers: "human", replyTo: "p2", endAt: t("14:02"), model: undefined }),
  ];
})();

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-ai-usage-llm-tab-"));
  life = await testingLifeArchive(join(dir, "data"), aiUsage);
  imported(life, LLM_EVENTS);
  server = await served(life);
});

afterAll(async () => {
  await server.close();
  life.close();
  await rm(dir, { recursive: true, force: true });
});

async function json<T>(path: string): Promise<T> {
  const { status, body } = await server.get<T>(path);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

const get = <T>(kind: string, route: string, query = "") => json<T>(`/life-archive/api/${kind}/${route}${query ? `?${query}` : ""}`);
const cellsOf = (answer: RowsAnswer, ...keys: string[]) => answer.rows.map((row) => keys.map((key) => row.cells[key]));

describe("the module's tables", () => {
  it("are listed as the module's, and refuse a row they do not have", async () => {
    const { kinds } = await json<KindsAnswer>("/life-archive/api/kinds");
    expect(kinds.map((k) => [k.kind, k.module])).toEqual([["llm", AI_USAGE], ["prompts", AI_USAGE], ["agent-sessions", AI_USAGE], ["llm-tags", AI_USAGE]]);
    for (const kind of ["llm", "prompts", "agent-sessions", "llm-tags"]) {
      expect((await server.get(`/life-archive/api/${kind}/row?id=999999`)).status, kind).toBe(404);
      expect((await server.get(`/life-archive/api/${kind}/row`)).status, kind).toBe(400);
    }
  });

  it("sit where the captain has had them: after friend map's chats, calls and hangouts (1 to 3), before its people and tags (8, 9)", () => {
    expect(Object.fromEntries(aiUsage.tabs!.map((t) => [t.spec.kind, t.order]))).toEqual({ llm: 4, prompts: 5, "agent-sessions": 6, "llm-tags": 7 });
  });
});

describe("the LLM tab", () => {
  it("lists every session, prompt and reply, newest first, a session's characters its turns'", async () => {
    const answer = await get<RowsAnswer>("llm", "rows");
    expect(answer.total).toBe(7);
    expect(cellsOf(answer, "kind", "how", "project", "model", "chars")).toEqual([
      ["Reply", "To a prompt", "recipe-box", null, 50],
      ["Prompt", "—", "recipe-box", null, 10],
      ["Session", "Run by a program", "recipe-box", null, 60],
      ["Reply", "To a notification", "garden-planner", "claude-opus-5-5", 120],
      ["Reply", "To a prompt", "garden-planner", "claude-opus-5-5", 900],
      ["Prompt", "—", "garden-planner", "claude-opus-5-5", 40],
      ["Session", "In a terminal", "garden-planner", "claude-opus-5-5", 1060],
    ]);
    expect(answer.rows[4].cells.length).toBe(240);
    expect(answer.rows[0].cells.session).toMatchObject({ filter: "session", label: "recipe-box · 2026-03-06" });
  });

  it("filters by kind, how, project and session, and charts events or characters, split by kind", async () => {
    expect((await get<RowsAnswer>("llm", "rows", "kind=llm_prompt")).total).toBe(2);
    expect((await get<RowsAnswer>("llm", "rows", "how=task-notification")).total).toBe(1);
    expect((await get<RowsAnswer>("llm", "rows", `project=${encodeURIComponent("/home/sample/Projects/recipe-box")}`)).total).toBe(3);
    const { facets } = await get<FacetsAnswer>("llm", "facets");
    expect(facets.session.map((f) => [f.label, f.count])).toEqual([["garden-planner · 2026-03-06", 4], ["recipe-box · 2026-03-06", 3]]);
    expect(facets.project.map((f) => f.label)).toEqual(["garden-planner", "recipe-box"]);
    const session = facets.session[0].value;
    expect((await get<RowsAnswer>("llm", "rows", `session=${session}`)).total).toBe(4);
    const unseen = await get<FacetsAnswer>("llm", "facets", `session=${session}&kind=llm_session&how=sdk-cli`);
    expect(unseen.facets.session.find((f) => f.value === session)).toEqual({ value: session, label: "garden-planner · 2026-03-06", count: 0 });
    expect((await get<VolumeAnswer>("llm", "volume", "measure=characters")).total).toBe(40 + 900 + 120 + 10 + 50);
    const byKind = await get<VolumeAnswer>("llm", "volume", "split=kind");
    expect(byKind.series.map((x) => x.label)).toEqual(["Session", "Prompt", "Reply"]);
    expect(byKind.buckets[0].parts).toEqual([2, 2, 3]);
  });

  it("opens a session in the drawer, with its turns, file and device, and the way to the rest of it", async () => {
    const { rows: [session] } = await get<RowsAnswer>("llm", "rows", "kind=llm_session&project=%2Fhome%2Fsample%2FProjects%2Fgarden-planner");
    const detail = await get<RowDetail>("llm", "row", `id=${session.id}`);
    expect(Object.fromEntries(detail.more.map((f) => [f.label, f.value]))).toMatchObject({
      App: "Claude Code", Prompts: 1, Replies: 2, "Its file's size": "5,000 bytes", "Session file": "/home/sample/s1.jsonl", Device: "sample-mac",
    });
    expect(detail.views[0]).toMatchObject({ label: "This session", kind: "llm", filters: { choices: { session: [expect.any(String)] } } });
  });

  it("opens the conversation of a row by the module's event, never by the calendar's own id", async () => {
    // The module's rows pushed again, the last first, so the calendar's ids are not the event index's by chance (with
    // the module's rows alone in the calendar, a rebuild would give them the same ids again).
    const rows = life.archive.calendar.expected().get(AI_USAGE)!;
    life.archive.calendar.sink.replace(AI_USAGE, []);
    life.archive.calendar.sink.push(AI_USAGE, [...rows].reverse());
    expect(life.archive.calendar.drift()).toEqual([]);
    const eventOf = (calendarId: string) => {
      const { origin, native_id } = life.reads().calendar.prepare("SELECT origin, native_id FROM event WHERE id = ?").get(Number(calendarId)) as { origin: string; native_id: string };
      return (life.module.db!.prepare("SELECT id FROM event WHERE origin = ? AND native_id = ?").get(origin, native_id) as { id: number }).id;
    };
    const answer = await get<RowsAnswer>("llm", "rows");
    expect(answer.rows.length).toBe(7);
    for (const row of answer.rows) {
      const event = eventOf(row.id);
      expect(event).not.toBe(Number(row.id));
      expect((await get<RowDetail>("llm", "row", `id=${row.id}`)).content).toBe(event);
    }
  });
});
