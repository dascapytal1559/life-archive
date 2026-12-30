// The warehouse's bookmarks (warehouse.ts's llm_file) on a made-up home of their own: a file is passed over when it is
// as bookmarked, unless what came of it can change with the file unchanged (RETRIED): a file that could not be read
// (a Codex .zst caught mid-write) and a connector's session read before the connector indexed it are read again every
// pass, and a Grok session is read again when any of its files changes, not only its chat history. And what a file
// read again takes out of the index: what an earlier reader misread in it, nothing else. And an index made when one
// Codex session's prompts were taken for another's, or one of its rollouts' replies for another's, or a forked
// subagent's session was left out, put right.

import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dayKey, type Db, openModuleDatabase } from "life-archive/sdk/server.ts";
import { calendarTokens } from "../calendarTokens.ts";
import { usageAnswer } from "../usage.ts";
import { AI_USAGE_DATABASE, openAiUsage } from "../db.ts";
import { EventWriter } from "../events.ts";
import { EMPTY_CONTEXT } from "./context.ts";
import { warehouseSources } from "./sources.ts";
import { retag, tagByHand } from "./tags.ts";
import { fileUsage } from "./t3Usage.ts";
import { importWarehouse, type ImportOptions } from "./warehouse.ts";

const jsonl = (entries: unknown[]) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
const at = (minute: number) => new Date(Date.UTC(2026, 10, 3, 9, minute)).toISOString();
const FIRSTMATE = "/home/sample/Projects/firstmate";

let root: string;
let home: string;
let dataDir: string;
let db: Db;

const write = (path: string, text: string | Buffer) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

const run = () =>
  Effect.runPromise(importWarehouse({
    db, dataDir, sources: warehouseSources(home, null), connector: { roots: [join(home, ".claude", "projects")], projects: [FIRSTMATE] }, lockDir: join(root, "lock"),
  }));

const outcomes = () => Object.fromEntries((db.prepare("SELECT path, outcome FROM llm_file").all() as Array<{ path: string; outcome: string }>).map((b) => [b.path.slice(home.length + 1), b.outcome]));

const grokFolder = () => join(home, ".grok", "sessions", "x", "g1");

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "llm-bookmarks-"));
  home = join(root, "home");
  dataDir = join(root, "data");
  db = openAiUsage(join(dataDir, "core.sqlite"));
  // firstmate's own session, the connector's, which the connector has not indexed yet.
  write(join(home, ".claude", "projects", "-home-sample-Projects-firstmate", "own2.jsonl"), jsonl([
    { sessionId: "own2", cwd: FIRSTMATE, entrypoint: "cli", version: "2.1.300", type: "user", uuid: "own2-u0", timestamp: at(0), message: { role: "user", content: "What is the fleet doing?" }, promptSource: "typed", origin: { kind: "human" } },
    { sessionId: "own2", cwd: FIRSTMATE, entrypoint: "cli", version: "2.1.300", type: "assistant", uuid: "own2-a0", timestamp: at(1), message: { id: "m0", model: "claude-opus-5-5", content: [{ type: "text", text: "Two tasks." }], usage: { input_tokens: 10, output_tokens: 5 } } },
  ]));
  // A Codex rollout rewritten as .zst, caught mid-write: not yet a whole frame.
  write(join(home, ".codex", "sessions", "2026", "11", "03", "rollout-2026-11-03-r2.jsonl.zst"), Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x00]));
  // A Grok CLI session, with no usage yet.
  write(join(grokFolder(), "summary.json"), JSON.stringify({ info: { id: "g1", cwd: "/home/sample/Projects/trail-map" }, created_at: at(0), updated_at: at(2) }));
  write(join(grokFolder(), "chat_history.jsonl"), jsonl([
    { type: "user", content: [{ type: "text", text: "Show each trail's climb." }] },
    { type: "assistant", content: "Here it is.", model_id: "grok-4.7-build" },
  ]));
});

afterAll(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe("the warehouse's bookmarks", () => {
  it("read again every pass a file that could not be read and a connector's session not measured yet, and nothing else", async () => {
    expect(await run()).toMatchObject({ files: 3, read: 3, indexed: 1, measured: 0 });
    expect(outcomes()).toMatchObject({
      ".claude/projects/-home-sample-Projects-firstmate/own2.jsonl": expect.stringMatching(/^not measured yet/),
      ".codex/sessions/2026/11/03/rollout-2026-11-03-r2.jsonl.zst": expect.stringMatching(/^could not be read/),
      ".grok/sessions/x/g1": "indexed",
    });
    expect(await run()).toMatchObject({ read: 2, indexed: 0 });
  });

  it("measure the connector's session once the connector has it, and then pass it over", async () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('claude-code', 'llm-sessions', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
    const writer = new EventWriter(db, "claude-code", source, {}, dataDir);
    writer.llmSession({ kind: "llm-session", id: "own2", entrypoint: "cli", project: FIRSTMATE, file: "/x/own2.jsonl", startedAt: Date.parse(at(0)), endedAt: Date.parse(at(1)), bytes: 10 });
    expect(await run()).toMatchObject({ read: 2, measured: 1 });
    expect(outcomes()[".claude/projects/-home-sample-Projects-firstmate/own2.jsonl"]).toBe("measured");
    // Only the unreadable .zst is read again now.
    expect(await run()).toMatchObject({ read: 1 });
  });

  it("read a Grok session again when its usage changes, its chat history as it was", async () => {
    const usage = join(grokFolder(), "usage.json");
    writeFileSync(usage, JSON.stringify({ session: { inputTokens: 900, outputTokens: 40, cachedReadTokens: 600, cacheCreationTokens: 0 } }));
    const later = new Date(Date.now() + 60_000);
    utimesSync(usage, later, later);
    expect(await run()).toMatchObject({ read: 2, indexed: 1 });
    const tokens = db.prepare("SELECT s.input_tokens FROM llm_session s JOIN event e ON e.detail = 'llm_session' AND e.detail_id = s.id WHERE e.native_id = 'g1'").get();
    expect(tokens).toEqual({ input_tokens: 900 });
  });
});

describe("a session's file read again", () => {
  // Codex sent its list of plugins as the user, and an earlier classifier took it for the owner's prompt: an index that
  // says who wrote what must drop it once the reader knows better, and never a turn someone did write.
  it("takes out the turns an earlier reader misread, and keeps those its lines no longer hold", async () => {
    const codex = join(root, "codex");
    const own = openAiUsage(join(root, "codex.sqlite"));
    const says = (minute: number, role: string, text: string) => ({ timestamp: at(minute), type: "response_item", payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] } });
    const rollout = (name: string, id: string, ...lines: unknown[]) =>
      write(join(codex, ".codex", "sessions", "2026", "11", "03", `rollout-${name}.jsonl`), jsonl([{ timestamp: at(0), type: "session_meta", payload: { id, timestamp: at(0), cwd: "/home/sample/Projects/recipe-box", originator: "codex-tui", source: "cli" } }, ...lines]));
    const read = (more: Partial<ImportOptions>) =>
      Effect.runPromise(importWarehouse({ db: own, dataDir, sources: warehouseSources(codex, null), connector: { roots: [], projects: [] }, lockDir: join(root, "lock"), again: true, ...more }));
    const turns = () => (own.prepare("SELECT native_id AS id FROM event WHERE detail = 'llm_turn' ORDER BY native_id").all() as Array<{ id: string }>).map((e) => e.id);
    try {
      rollout("plugins", "k1", says(1, "user", "<recommended_plugins>\nmade-up-plugin\n</recommended_plugins>"), says(2, "user", "Let me scale a recipe."), says(3, "assistant", "Scaled."));
      // One thread in two files, the second begun when it was gone on with.
      rollout("first", "k2", says(1, "user", "Sort the soups."), says(2, "assistant", "Sorted by season."));
      rollout("second", "k2", says(4, "user", "Which of them freeze well?"), says(5, "user", "List only those."), says(6, "assistant", "Three do."));
      // One its tool wrote again, shorter, after it was read.
      rollout("rewritten", "k3", says(1, "user", "Add a page for breads."), says(2, "assistant", "Added."), says(3, "user", "And one for cakes."), says(4, "assistant", "Added too."));
      await read({ classify: () => null });
      retag(own, EMPTY_CONTEXT);
      const before = turns();
      expect(before).toContain("k1:2");
      rollout("rewritten", "k3", says(1, "user", "Breads and cakes, in one page."));
      expect(await read({})).toMatchObject({ removed: 1 });
      expect(turns()).toEqual(before.filter((id) => id !== "k1:2"));
      expect(own.prepare("SELECT count(*) AS n FROM llm_tag WHERE target = 'turn' AND target_id NOT IN (SELECT id FROM llm_turn)").get()).toEqual({ n: 0 });
      expect(own.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      own.close();
    }
  });
});

describe("Codex sessions that each count their prompts from one", () => {
  // The owner's ask is every LLM session's use in the warehouse. Codex up to 0.150 called the first prompt of every
  // session item-1, and the index, holding one row to an id, kept the first session's and dropped the rest.
  it("each have their own, a reply answering its own session's, in an index that held one for them all", async () => {
    const codex = join(root, "counted");
    const file = join(root, "counted.sqlite");
    const [first, second] = ["019e2000-1000-7000-8000-000000000001", "019e2000-2000-7000-8000-000000000002"];
    const session = (id: string, minute: number, words: string, answer: string) =>
      write(join(codex, ".codex", "sessions", "2026", "11", "03", `rollout-2026-11-03T09-0${minute}-00-${id}.jsonl`), jsonl([
        { timestamp: at(minute), type: "session_meta", payload: { id, timestamp: at(minute), cwd: "/home/sample/Projects/recipe-box", originator: "codex-tui", cli_version: "0.108.0", source: "cli" } },
        { timestamp: at(minute), type: "event_msg", payload: { type: "item_completed", thread_id: id, item: { type: "UserMessage", id: "item-1", content: [{ type: "text", text: words }] } } },
        { timestamp: at(minute + 1), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: answer }] } },
      ]));
    session(first, 1, "Let me scale a recipe.", "Scaled.");
    session(second, 4, "Sort the soups.", "Sorted by season.");
    const read = (own: Db) => Effect.runPromise(importWarehouse({ db: own, dataDir, sources: warehouseSources(codex, null), connector: { roots: [], projects: [] }, lockDir: join(root, "lock") }));
    const prompts = (own: Db) => own.prepare("SELECT id, native_id AS native, size FROM event WHERE kind = 'llm_prompt' ORDER BY at").all() as Array<{ id: number; native: string; size: number }>;

    // The index as it was before the ids were told apart: the second session's prompt dropped, its reply answering the
    // first's, and the captain's own tag on the one there is.
    const before = openModuleDatabase(file, { ...AI_USAGE_DATABASE, migrations: AI_USAGE_DATABASE.migrations.slice(0, 6) }).db;
    await read(before);
    const kept = prompts(before)[0]!;
    before.prepare("UPDATE llm_turn SET reply_to = (SELECT detail_id FROM event WHERE id = ?) WHERE role = 'reply'").run(kept.id);
    before.prepare("DELETE FROM llm_turn WHERE role = 'prompt' AND id <> (SELECT detail_id FROM event WHERE id = ?)").run(kept.id);
    before.prepare("DELETE FROM event WHERE kind = 'llm_prompt' AND id <> ?").run(kept.id);
    before.prepare("UPDATE event SET native_id = 'item-1' WHERE id = ?").run(kept.id);
    tagByHand(before, kept.id, "device", "phone", "sent from the phone");
    before.close();

    const own = openAiUsage(file);
    try {
      await read(own);
      expect(prompts(own)).toEqual([
        { id: kept.id, native: `${first}:item-1`, size: "Let me scale a recipe.".length },
        { id: expect.any(Number), native: `${second}:item-1`, size: "Sort the soups.".length },
      ]);
      expect(own.prepare(
        `SELECT s.native_id AS session, p.native_id AS answers FROM llm_turn r JOIN event s ON s.detail = 'llm_session' AND s.detail_id = r.session_id
         JOIN event p ON p.detail = 'llm_turn' AND p.detail_id = r.reply_to WHERE r.role = 'reply' ORDER BY s.at`,
      ).all()).toEqual([{ session: first, answers: `${first}:item-1` }, { session: second, answers: `${second}:item-1` }]);
      expect(own.prepare("SELECT e.id, g.value FROM llm_tag g JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = g.target_id WHERE g.target = 'turn' AND g.rule = 'hand'").all()).toEqual([{ id: kept.id, value: "phone" }]);
    } finally {
      own.close();
    }
  });
});

describe("a Codex session gone on with in further rollouts", () => {
  // The owner's ask is that every prompt and reply of a session in several files is found. Known by the session's id and
  // their line, two rollouts' replies on the same line were one row, the later over the earlier, with its tokens.
  it("has a row for each reply, those on the same line of two of them too, in an index that held one for both", async () => {
    const codex = join(root, "further");
    const file = join(root, "further.sqlite");
    const session = "019e3000-1000-7000-8000-000000000001";
    const [second, third] = ["019e3000-2000-7000-8000-000000000002", "019e3000-3000-7000-8000-000000000003"];
    const rollout = (own: string | null, minute: number, words: string, answer: string, output: number) =>
      write(join(codex, ".codex", "sessions", "2026", "11", "03", `rollout-2026-11-03T09-${minute}-00-${session}${own ? `_${own}` : ""}.jsonl`), jsonl([
        { timestamp: at(minute), type: "session_meta", payload: { id: session, timestamp: at(minute), cwd: "/home/sample/Projects/recipe-box", originator: "codex-tui", cli_version: "0.160.0", source: "cli" } },
        { timestamp: at(minute), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: words }] } },
        { timestamp: at(minute + 1), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: answer }] } },
        { timestamp: at(minute + 1), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: output } } } },
      ]));
    rollout(null, 10, "Let me scale a recipe.", "Scaled.", 11);
    rollout(second, 20, "Sort the soups.", "Sorted by season.", 22);
    rollout(third, 30, "Which freeze well?", "Three do.", 33);
    const read = (own: Db) => Effect.runPromise(importWarehouse({ db: own, dataDir, sources: warehouseSources(codex, null), connector: { roots: [], projects: [] }, lockDir: join(root, "lock") }));
    const turns = (own: Db) => own.prepare("SELECT e.native_id AS id, e.size, t.output_tokens AS output FROM event e JOIN llm_turn t ON e.detail = 'llm_turn' AND e.detail_id = t.id ORDER BY e.at").all();

    // The index as it was before the rollouts were told apart: the last one's turns alone, under the session's id.
    const before = openModuleDatabase(file, { ...AI_USAGE_DATABASE, migrations: AI_USAGE_DATABASE.migrations.slice(0, 7) }).db;
    await read(before);
    before.exec(`CREATE TEMP TABLE over AS SELECT detail_id AS turn FROM event WHERE detail = 'llm_turn' AND native_id NOT GLOB '${third}:*'`);
    before.exec("DELETE FROM llm_tag WHERE target = 'turn' AND target_id IN (SELECT turn FROM over); DELETE FROM event WHERE detail = 'llm_turn' AND detail_id IN (SELECT turn FROM over)");
    before.exec("DELETE FROM llm_turn WHERE role = 'reply' AND id IN (SELECT turn FROM over); DELETE FROM llm_turn WHERE id IN (SELECT turn FROM over)");
    before.exec(`UPDATE event SET native_id = replace(native_id, '${third}', '${session}') WHERE detail = 'llm_turn'`);
    expect(turns(before)).toEqual([{ id: `${session}:2`, size: 18, output: null }, { id: `${session}:3`, size: 9, output: 33 }]);
    before.close();

    const own = openAiUsage(file);
    try {
      await read(own);
      expect(turns(own)).toEqual([
        { id: `${session}:2`, size: "Let me scale a recipe.".length, output: null }, { id: `${session}:3`, size: "Scaled.".length, output: 11 },
        { id: `${second}:2`, size: "Sort the soups.".length, output: null }, { id: `${second}:3`, size: "Sorted by season.".length, output: 22 },
        { id: `${third}:2`, size: "Which freeze well?".length, output: null }, { id: `${third}:3`, size: "Three do.".length, output: 33 },
      ]);
      // The session row used to count only the rollout read last, even when all three replies had rows.
      const summary = () => own.prepare(`SELECT e.at, e.at_end, s.input_tokens AS input, s.output_tokens AS output
        FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND e.detail_id = s.id`).all();
      const span = { at: Date.parse(at(10)), at_end: Date.parse(at(31)) };
      expect(summary()).toEqual([{ ...span, input: 300, output: 66 }]);
      rollout(null, 10, "Let me scale a recipe.", "Scaled to four servings.", 18);
      expect(await read(own)).toMatchObject({ read: 1, removed: 0 });
      expect(summary()).toEqual([{ ...span, input: 300, output: 73 }]);
    } finally {
      own.close();
    }
  });
});

// The Agent sessions row must count all its files. A resumed Claude history can also belong to another session:
// summing only the turns still linked to this row loses it; adding the files or counting the row on the page doubles it.
it("repairs a bookmarked Claude session with shared history and counts each reply once on the usage page and calendar", async () => {
  const folder = join(root, "resumed");
  const database = join(root, "resumed.sqlite");
  const profiles = join(folder, "profiles");
  const project = "-home-sample-Projects-workshop";
  const exchange = (sessionId: string, minute: number, prompt: string, answer: string, input: number) => {
    const base = { sessionId, cwd: "/home/sample/Projects/workshop", entrypoint: "cli" };
    return [
      { ...base, type: "user", uuid: `p${minute}`, timestamp: at(minute), message: { role: "user", content: prompt } },
      { ...base, type: "assistant", uuid: `r${minute}`, timestamp: at(minute + 1), message: {
        id: `m${minute}`, model: "claude-opus-5-5", content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }, { type: "text", text: answer }],
        usage: { input_tokens: input, cache_read_input_tokens: 500, cache_creation_input_tokens: 80, output_tokens: 20 },
      } },
    ];
  };
  const shared = exchange("bench", 0, "Which wood for the frame?", "Oak.", 200);
  const next = exchange("shelf", 1440, "Which wood for the shelf?", "Ash.", 300);
  const homeFile = (id: string) => join(folder, ".claude", "projects", project, `${id}.jsonl`);
  const profileFile = join(profiles, "work", "projects", project, "shelf.jsonl");
  // T3 knows the first reply as bench. One resumption kept that id, another rewrote the same lines with its own.
  write(homeFile("bench-resumed"), jsonl(shared));
  const copied = shared.map((entry) => ({ ...entry, sessionId: "shelf" }));
  write(homeFile("shelf"), jsonl([...copied, ...next, { type: "cost-state", timestamp: at(1445), totalCostUSD: 0.19 }]));
  write(profileFile, jsonl([...copied, { type: "cost-state", timestamp: at(2), totalCostUSD: 0.08 }]));
  const read = (index: Db, again = false) => Effect.runPromise(importWarehouse({
    db: index, dataDir, sources: warehouseSources(folder, profiles), connector: { roots: [], projects: [] }, lockDir: join(root, "lock"), again,
  }));
  const before = openModuleDatabase(database, { ...AI_USAGE_DATABASE, migrations: AI_USAGE_DATABASE.migrations.slice(0, 8) }).db;
  await read(before);
  before.prepare("UPDATE event SET at_end = ? WHERE native_id = 'shelf'").run(Date.parse(at(2)));
  before.exec("UPDATE llm_session SET input_tokens = 780, output_tokens = 20, cost_usd = 0.08 WHERE id = (SELECT detail_id FROM event WHERE native_id = 'shelf')");
  before.close();
  const index = openAiUsage(database);
  try {
    const summary = () => index.prepare(`SELECT e.at, e.at_end, e.day, s.input_tokens, s.output_tokens, s.cache_read_tokens, s.cache_write_tokens, s.tool_calls, s.cost_usd
      FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND e.detail_id = s.id WHERE e.native_id = 'shelf'`).get();
    const whole = { at: Date.parse(at(0)), at_end: Date.parse(at(1445)), day: dayKey(Date.parse(at(0))), input_tokens: 1660, output_tokens: 40,
      cache_read_tokens: 1000, cache_write_tokens: 160, tool_calls: 2, cost_usd: 0.19 };
    await read(index);
    expect(summary()).toEqual(whole);
    expect(await read(index)).toMatchObject({ read: 0 });
    await read(index, true);
    expect(summary()).toEqual(whole);
    const now = Date.parse(at(1446));
    fileUsage(index, [{ at: Date.parse(at(1)), provider: "claude", model: "claude-opus-5-5", session: "bench", input: 200,
      cacheRead: 500, cacheWrite: 80, output: 20, costUsd: 0.08, origin: null, final: true }], { since: whole.day, until: whole.day });
    const page = usageAnswer(index, { days: 2, today: dayKey(now), now });
    expect(page.days.map((d) => d.providers.map((p) => p.tokens))).toEqual([
      [{ input: 200, output: 20, cacheRead: 500, cacheWrite: 80 }], [{ input: 300, output: 20, cacheRead: 500, cacheWrite: 80 }],
    ]);
    expect([...calendarTokens(index).values()]).toEqual([800, 900]);
  } finally {
    index.close();
  }
});

// Intent: the AI usage index shows forked subagents' sessions, no token or prompt counted twice with the parent's.
it("brings in the forked subagents an index left out, each from its brief, and counts the parent's message in the parent alone", async () => {
  const folder = join(root, "forked");
  const database = join(root, "forked.sqlite");
  const base = { sessionId: "beds", cwd: "/home/sample/Projects/garden-planner", entrypoint: "cli", version: "2.1.300" };
  const said = (uuid: string, minute: number, id: string, content: unknown[], input: number, output: number) => ({
    ...base, type: "assistant", uuid, timestamp: at(minute),
    message: { id, model: "claude-opus-5-5", role: "assistant", content, usage: { input_tokens: input, cache_read_input_tokens: 5000, cache_creation_input_tokens: 300, output_tokens: output } },
  });
  const call = (n: number) => ({ type: "tool_use", id: `call${n}`, name: "Agent", input: { subagent_type: "fork", prompt: `Check bed ${n}.` } });
  const result = (n: number, text: string) => ({ type: "tool_result", tool_use_id: `call${n}`, content: [{ type: "text", text }] });
  const user = (uuid: string, minute: number, content: unknown) => ({ ...base, type: "user", uuid, timestamp: at(minute), message: { role: "user", content } });
  const session = join(folder, ".claude", "projects", "-home-sample-Projects-garden-planner", "beds");
  // One message calls both forks, so each file opens with a copy of it.
  write(`${session}.jsonl`, jsonl([
    user("beds-u0", 0, "Check both beds for frost."), said("beds-a0", 1, "call-both", [call(1)], 20, 700), said("beds-a1", 1, "call-both", [call(2)], 20, 700),
    user("beds-t1", 2, [result(1, "Started.")]), user("beds-t2", 2, [result(2, "Started.")]), said("beds-a2", 9, "both-done", [{ type: "text", text: "Both are safe." }], 4, 40),
  ]));
  const forks = [1, 2].map((n) => {
    const file = join(session, "subagents", `agent-bed${n}.jsonl`);
    const own = (entry: Record<string, unknown>) => ({ ...entry, isSidechain: true, agentId: `bed${n}` });
    write(file, jsonl([
      { type: "fork-context-ref", agentId: `bed${n}`, parentSessionId: "beds", parentLastUuid: "beds-u0", contextLength: 1 },
      own(said(`bed${n}-copy`, 1, "call-both", [call(n)], 20, 700)),
      own(user(`bed${n}-brief`, 2, [result(n, "Fork started."), { type: "text", text: `<fork-boilerplate>\nYou are a fork.\n</fork-boilerplate>\nCheck bed ${n}.` }])),
      own(said(`bed${n}-a0`, 3, `bed${n}-look`, [{ type: "tool_use", id: `look${n}`, name: "Bash", input: { command: "ls" } }], 6, 50)),
      own(user(`bed${n}-t0`, 4, [{ type: "tool_result", tool_use_id: `look${n}`, content: "bed.txt" }])),
      own(said(`bed${n}-a1`, 5, `bed${n}-safe`, [{ type: "text", text: "It is safe." }], 2, 30)),
    ]));
    return file;
  });
  const before = openModuleDatabase(database, { ...AI_USAGE_DATABASE, migrations: AI_USAGE_DATABASE.migrations.slice(0, 10) }).db;
  for (const file of forks) {
    const { size, mtimeMs } = statSync(file);
    before.prepare("INSERT INTO llm_file (path, origin, size, mtime_ms, session, outcome, read_at) VALUES (?, 'claude-code', ?, ?, NULL, 'sessions with no turn, left out', 0)").run(file, size, mtimeMs);
  }
  before.close();
  const index = openAiUsage(database);
  try {
    const read = () => Effect.runPromise(importWarehouse({ db: index, dataDir, sources: warehouseSources(folder, null, join(folder, "none")), connector: { roots: [], projects: [] }, lockDir: join(root, "lock") }));
    expect(await read()).toMatchObject({ files: 3, indexed: 3, leftOut: {} });
    expect(await read()).toMatchObject({ read: 0 });
    const sessions = index.prepare(`SELECT e.native_id AS id, e.at, s.input_tokens AS input, s.output_tokens AS output, s.tool_calls AS tools,
        (SELECT group_concat(te.native_id, ' ') FROM (SELECT x.id FROM llm_turn x WHERE x.session_id = s.id ORDER BY x.line) t JOIN event te ON te.detail = 'llm_turn' AND te.detail_id = t.id) AS turns
      FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id ORDER BY e.native_id`).all();
    expect(sessions).toEqual([
      { id: "beds", at: Date.parse(at(0)), input: 10_624, output: 740, tools: 2, turns: "beds-u0 beds-a0" },
      { id: "beds/agent-bed1", at: Date.parse(at(2)), input: 10_608, output: 80, tools: 1, turns: "bed1-brief bed1-a0" },
      { id: "beds/agent-bed2", at: Date.parse(at(2)), input: 10_608, output: 80, tools: 1, turns: "bed2-brief bed2-a0" },
    ]);
    const now = Date.parse(at(10));
    const page = usageAnswer(index, { days: 1, today: dayKey(now), now });
    expect(page.days.map((d) => d.providers.map((p) => p.tokens))).toEqual([[{ input: 40, output: 900, cacheRead: 30_000, cacheWrite: 1_800 }]]);
    expect([...calendarTokens(index).values()]).toEqual([32_740]);
  } finally {
    index.close();
  }
});

describe("the warehouse's sources", () => {
  it("take no Claude Code profiles unless a folder of them is named, and each one in it when it is", () => {
    const named = (sources: ReturnType<typeof warehouseSources>) => sources.filter((s) => s.kind === "claude").map((s) => s.account);
    expect(named(warehouseSources(home, null))).toEqual(["claude"]);
    const profiles = join(root, "profiles");
    mkdirSync(join(profiles, "work", "projects"), { recursive: true });
    mkdirSync(join(profiles, "not-one"), { recursive: true });
    expect(named(warehouseSources(home, profiles))).toEqual(["claude", "work"]);
  });
});
