// A session opened from a row's drawer (http.ts's session pages, at CONTENT_API/llm, the module's mount) over made-up
// Claude Code sessions the llm-sessions connector imported, through the archive's server's door: from its start or a
// little before a turn, then any page by its offset, each reply with its tool calls among its words, every page kept in
// the trail of content reads with the surface viewer, and nothing read for a request it refuses.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CONTENT_API } from "life-archive/sdk/server.ts";
import type { SessionPage } from "../wire.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { PROJECT, SESSIONS, TEXTS, writeLlmSessionsFixture } from "../fixtures/llm-sessions.ts";
import aiUsage from "../module.ts";
import { served, type Served } from "../testing/served.ts";

let dir: string;
let life: TestingLifeArchive;
let server: Served;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-ai-usage-sessions-"));
  const store = join(dir, "claude-projects");
  await writeLlmSessionsFixture(store);
  life = await testingLifeArchive(join(dir, "data"), aiUsage);
  await life.archive.host.setEnabled("llm-sessions", true);
  await life.archive.importHistory("llm-sessions", store, { settings: { projects: [PROJECT] } });
  server = await served(life);
});

afterAll(async () => {
  await server.close();
  life.close();
  await rm(dir, { recursive: true, force: true });
});

// The trail is the core's, in the calendar's file.
beforeEach(() => void life.archive.calendarDb.exec("DELETE FROM content_read"));

const eventOf = (nativeId: string) => (life.module.db!.prepare("SELECT id FROM event WHERE native_id = ?").get(nativeId) as { id: number }).id;
const trail = () => life.archive.contentLog.list().map(({ surface, reader, what, scope, reads }) => ({ surface, reader, what, scope, reads }));

describe("an LLM session opened from an event's drawer", () => {
  it("opens a session at its start, each reply with its tool calls among its words", async () => {
    const talk = eventOf(SESSIONS.talk);
    const page = await server.get<SessionPage>(`${CONTENT_API}/llm/${talk}/session`);
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ session: { event: talk, project: PROJECT, app: "Claude Code" }, total: 7, offset: 0, focus: null });
    expect(page.body.turns.map((t) => [t.role, t.parts])).toEqual([
      ["prompt", [{ type: "text", text: TEXTS.p1 }]],
      ["reply", [{ type: "tool", name: "Bash", input: "ls" }, { type: "text", text: TEXTS.r1a }, { type: "text", text: TEXTS.r1b }]],
      ["prompt", [{ type: "text", text: TEXTS.p2 }]],
      ["reply", [{ type: "text", text: TEXTS.r2 }]],
      ["reply", [{ type: "text", text: TEXTS.r3 }]],
      ["prompt", [{ type: "text", text: TEXTS.p3 }]],
      ["prompt", [{ type: "text", text: TEXTS.p4 }]],
    ]);
    expect(page.body.turns[2].images).toBe(1);
    expect(trail()).toEqual([{ surface: "viewer", reader: null, what: "event-content", scope: { event: talk, kind: "llm_session" }, reads: 1 }]);
  });

  it("opens a turn's session a little before it, then any page by its offset, all one row of the trail", async () => {
    const talk = eventOf(SESSIONS.talk);
    const r3 = eventOf(`${SESSIONS.talk.slice(-4)}-r3`);
    const around = await server.get<SessionPage>(`${CONTENT_API}/llm/${r3}/session`);
    expect([around.body.offset, around.body.focus, around.body.turns.map((t) => t.event)[2]]).toEqual([2, r3, r3]);
    const start = await server.get<SessionPage>(`${CONTENT_API}/llm/${r3}/session?offset=0`);
    expect([start.body.offset, start.body.focus, start.body.turns.length]).toEqual([0, null, 7]);
    expect(trail()).toEqual([{ surface: "viewer", reader: null, what: "event-content", scope: { event: talk, kind: "llm_session", from: r3 }, reads: 2 }]);
  });

  it("says when the session's copy is not as it was imported, and refuses what it cannot read", async () => {
    expect((await server.get(`${CONTENT_API}/llm/${eventOf(SESSIONS.talk)}/session?offset=-1`)).status).toBe(400);
    expect((await server.get(`${CONTENT_API}/llm/999999/session`)).status).toBe(404);
    const continued = eventOf(SESSIONS.continued);
    // The copy is in the module's folder: a new archive keeps its copies there (folders.ts).
    const file = join(dir, "data", "modules", "ai-usage", "llm", "claude-code", "-home-sample-Projects-firstmate", `${SESSIONS.continued}.jsonl`);
    await writeFile(file, "");
    const moved = await server.get<{ error: string }>(`${CONTENT_API}/llm/${continued}/session`);
    expect(moved.status).toBe(409);
    expect(moved.body.error).toMatch(/is not as it was imported/);
    expect(trail()).toEqual([]);
  });
});
