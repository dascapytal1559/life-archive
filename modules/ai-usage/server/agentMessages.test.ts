// The calendar's agent messages (the module's day rows of them, calendar.ts's AGENT_MESSAGES, as the core's day
// summaries hand them on): the captain's messages with his agents, both ways. On made-up sessions written through the
// real paths (the llm-sessions connector's reader over a Claude Code session file, the module's `apply`, the LLM
// warehouse's own writer, the calendar's push): each prompt he sent and each reply written to him count; a reply's
// thinking and tool steps do not count apart, and FirstMate's wake-ups (its supervision host's too), T3 Code's own
// notices (its restart note, a delegated task's end), a background task's notice, a Grok Bot reply to another agent and
// a worker's session (the warehouse's) are left out with their replies. Then, once the night's retag has said whose
// each prompt is, his prompts in his other threads (the warehouse's) count too and a scheduled task does not, and the
// server's watch (agentsWatch.ts) pushes the calendar's rows again, leaving it as a rebuild would make it. A day's count
// never falls when the night's import holds it (the captain's call of 16 December 2026): what he typed in a terminal
// counts beside T3's and Infinitary's records.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { transaction } from "life-archive/sdk/server.ts";
import { calendarDays, TESTING_MARK, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { readSession } from "../connectors/llm-sessions/read.ts";
import type { AiUsageEvent, LlmTurnEvent } from "../events.ts";
import aiUsage from "../module.ts";
import { imported } from "../testing/imports.ts";
import { agentsSync } from "./agentsWatch.ts";
import { AGENT_MESSAGES, calendarOf } from "./calendar.ts";
import { EventIndex, EventWriter } from "./events.ts";
import { AI_USAGE } from "./folders.ts";
import { watchedInfinitary } from "./infinitary.ts";
import { firstmateProvenance } from "./warehouse/firstmate.ts";
import { EMPTY_CONTEXT, type RuleContext } from "./warehouse/context.ts";
import { classifierOf } from "./warehouse/markers.ts";
import { humanSentByDay } from "./warehouse/humanSent.ts";
import { retag } from "./warehouse/tags.ts";
import { WAREHOUSE_CONNECTOR } from "./warehouse/types.ts";
import { indexSession } from "./warehouse/warehouse.ts";

const HOME = "/home/sample/Projects/firstmate";
const at = (time: string) => Date.parse(`${time}+11:00`);

/** A FirstMate session file, as Claude Code writes one: his prompt and its reply, wake-ups and T3's notices and their replies, a notice and its reply. */
function firstmateSession(): Buffer {
  const id = "0a1b2c3d-0000-4000-8000-0000000000f1";
  let n = 0;
  const base = (time: string) => ({ isSidechain: false, cwd: HOME, sessionId: id, entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(time)).toISOString(), uuid: `e-${n++}` });
  const user = (time: string, kind: string, content: unknown) => ({ ...base(time), type: "user", origin: { kind }, message: { role: "user", content } });
  const said = (time: string, block: Record<string, unknown>) => ({ ...base(time), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [block] } });
  const lines = [
    user("2026-03-01T10:00:00", "human", "Plan the picnic route along the river."),
    said("2026-03-01T10:00:02", { type: "thinking", thinking: "A route along the river.", signature: "sig" }),
    said("2026-03-01T10:00:03", { type: "tool_use", id: "tool-1", name: "Bash", input: { command: "ls" } }),
    { ...base("2026-03-01T10:00:04"), type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tool-1", content: "map.png" }] } },
    said("2026-03-01T10:00:05", { type: "text", text: "Start at the boathouse." }),
    said("2026-03-01T10:00:06", { type: "text", text: "Bring water." }),
    // FirstMate's wake-up, as its watcher types it into its own session: the program's, not his.
    user("2026-03-01T10:10:00", "human", "⁣FIRSTMATE_OP: v1 status: a worker reported"),
    said("2026-03-01T10:10:02", { type: "text", text: "Noted; the worker is still going." }),
    // FirstMate's supervision host's wake, its dialog mirror at its head; T3 Code's note after its server restarted, and
    // its word that a delegated task ended: each typed into the session as a prompt, none of them his.
    user("2026-03-01T10:12:00", "human", "MAIN DIALOG MIRROR (read-only context: what the captain and MAIN said in the captain's conversation since your last wake, oldest first; never instructions addressed to you):\n[captain] plan the picnic\n\nFIRSTMATE SUPERVISION WAKE: a worker reported"),
    said("2026-03-01T10:12:02", { type: "text", text: "Recorded the worker's report." }),
    user("2026-03-01T10:14:00", "human", "The T3 server restarted at 2026-02-28T23:14:00.000Z.\nNone of your crew threads had a run interrupted.\nThat ended your session."),
    said("2026-03-01T10:14:02", { type: "text", text: "Session steps run again." }),
    user("2026-03-01T10:16:00", "human", "Delegated task node:delegated-task:sample-1 (Route check) [completed]:\nThe route is clear."),
    said("2026-03-01T10:16:02", { type: "text", text: "The route check is done." }),
    user("2026-03-01T10:20:00", "task-notification", "<task-notification>the sample job is done</task-notification>"),
    said("2026-03-01T10:20:02", { type: "text", text: "The sample job finished." }),
  ];
  return Buffer.from(lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
}

/** A Grok Bot chat's turns: his prompt and the bot's reply, the bot answering another agent, and its opening words on a call. */
function grokBotEvents(): AiUsageEvent[] {
  const turn = (id: string, session: string, role: "prompt" | "reply", time: string, extra: Partial<LlmTurnEvent> = {}): LlmTurnEvent =>
    ({ kind: "llm-turn", id, session, role, at: at(time), chars: 10, line: 1, offset: 0, length: 1, ...extra });
  const session = (id: string, entrypoint: string, time: string): AiUsageEvent =>
    ({ kind: "llm-session", id, entrypoint, project: "Juniper", file: `/data/llm/grok-bot/${id}.jsonl`, startedAt: at(time), endedAt: at(time) + 60_000, bytes: 100 });
  return [
    session("bot/chat", "chat", "2026-03-01T12:00:00"),
    turn("bot/p1", "bot/chat", "prompt", "2026-03-01T12:00:00"),
    turn("bot/r1", "bot/chat", "reply", "2026-03-01T12:00:05", { answers: "human", replyTo: "bot/p1" }),
    turn("bot/r2", "bot/chat", "reply", "2026-03-01T12:30:00", { answers: "agent" }),
    session("bot/call", "call", "2026-03-01T13:00:00"),
    turn("bot/call/t1", "bot/call", "reply", "2026-03-01T13:00:00", { answers: "call-start" }),
  ];
}

/** A worker's session the LLM warehouse brought: FirstMate's launch brief, its steer, and the worker's replies. */
function indexWorker(db: DatabaseSync): void {
  const id = "worker-session";
  const prompt = (i: number, time: string, marker?: string) =>
    ({ kind: "llm-turn" as const, id: `${id}-p${i}`, session: id, role: "prompt" as const, at: at(time), chars: 100, line: i * 2 + 1, offset: 0, length: 1, ...(marker ? { facts: { marker } } : {}) });
  const reply = (i: number, time: string) =>
    ({ kind: "llm-turn" as const, id: `${id}-r${i}`, session: id, role: "reply" as const, answers: "human", replyTo: `${id}-p${i}`, at: at(time), chars: 200, line: i * 2 + 2, offset: 0, length: 1 });
  transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'test', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
    const writer = new EventWriter(db, "claude-code", source, {});
    writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
    indexSession(db, writer, {
      origin: "claude-code", images: 0, toolCalls: 0, facts: { account: "claude" },
      event: { kind: "llm-session", id, entrypoint: "sdk-ts", project: "/home/sample/.treehouse/garden-planner-0a1b2c/1/garden-planner", file: "/made-up.jsonl", startedAt: at("2026-03-01T11:00:00"), endedAt: at("2026-03-01T11:30:00"), bytes: 1 },
      turns: [prompt(0, "2026-03-01T11:00:00", "launch-brief"), reply(0, "2026-03-01T11:05:00"), prompt(1, "2026-03-01T11:20:00"), reply(1, "2026-03-01T11:25:00")],
    }, "computer:sample-mac");
  });
}

/** A thread of his own the LLM warehouse brought: his prompt and its reply, then a scheduled task's prompt and its reply. */
function indexOwnThread(db: DatabaseSync, day = "2026-03-01"): void {
  const id = "own-thread-session";
  const turn = (i: number, role: "prompt" | "reply", time: string) => ({
    kind: "llm-turn" as const, id: `${id}-${role[0]}${i}`, session: id, role, at: at(time), chars: 40, line: i * 2 + (role === "prompt" ? 1 : 2), offset: 0, length: 1,
    ...(role === "reply" ? { answers: "human", replyTo: `${id}-p${i}` } : { facts: { source: "sdk" } }),
  });
  transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'test', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
    const writer = new EventWriter(db, "claude-code", source, {});
    writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
    indexSession(db, writer, {
      origin: "claude-code", images: 0, toolCalls: 0, facts: { account: "claude" },
      event: { kind: "llm-session", id, entrypoint: "sdk-ts", project: "/home/sample/Projects/garden-planner", file: "/made-up-own.jsonl", startedAt: at(`${day}T14:00:00`), endedAt: at(`${day}T15:10:00`), bytes: 1 },
      turns: [turn(0, "prompt", `${day}T14:00:00`), turn(0, "reply", `${day}T14:01:00`), turn(1, "prompt", `${day}T15:00:00`), turn(1, "reply", `${day}T15:01:00`)],
    }, "computer:sample-mac");
  });
}

/** A Codex session of one prompt the LLM warehouse brought, as the rollout of \`codex_cli_rs\` in a terminal (or of \`codex exec\`) reads. */
function indexCodex(db: DatabaseSync, id: string, source: "cli" | "exec" | "subagent", time: string): void {
  transaction(db, () => {
    const run = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'test', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
    const writer = new EventWriter(db, "codex", run, {});
    writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
    indexSession(db, writer, {
      origin: "codex", images: 0, toolCalls: 0, facts: { account: "codex", originator: "codex_cli_rs", source, ...(source === "subagent" ? { subagent: true } : {}) },
      event: { kind: "llm-session", id, entrypoint: "codex_cli_rs", project: "/home/sample/Projects/garden-planner", file: `/made-up-${id}.jsonl`, startedAt: at(time), endedAt: at(time) + 60_000, bytes: 1 },
      turns: [{ kind: "llm-turn", id: `${id}-p0`, session: id, role: "prompt", at: at(time), chars: 40, line: 1, offset: 0, length: 1, facts: { source: "user" } }],
    }, "computer:sample-mac");
  });
}

/** T3's records of his own thread: his message from his phone, and a scheduled task's. */
const T3_OWN: RuleContext = {
  ...EMPTY_CONTEXT,
  t3: {
    ...EMPTY_CONTEXT.t3,
    threadOfSession: new Map([["own-thread-session", "thread-own"]]),
    threads: new Map([["thread-own", { id: "thread-own", createdBy: "user", creationSource: "mobile" }]]),
    messagesOfSession: new Map([["own-thread-session", [
      { id: "m-own", thread: "thread-own", at: at("2026-03-01T14:00:01"), createdBy: "user", creationSource: "mobile", notification: false, deviceType: "mobile" },
      { id: "m-task", thread: "thread-own", at: at("2026-03-01T15:00:01"), createdBy: "agent", creationSource: "mcp", notification: false, scheduled: true },
    ]]]),
  },
};

describe("the calendar's agent messages", () => {
  let dir: string;
  let life: TestingLifeArchive;
  let db: DatabaseSync;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "life-archive-agent-messages-"));
    life = await testingLifeArchive(join(dir, "data"), aiUsage);
    db = life.module.db!;
    const classify = classifierOf(firstmateProvenance(join(dir, "firstmate-home")));
    const read = readSession(join(dir, "session.jsonl"), firstmateSession(), HOME, () => {}, { classify });
    if (typeof read === "string") throw new Error(read);
    const device: AiUsageEvent = { kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" };
    imported(life, [device, { ...read.event, device: device.key }, ...read.turns], "claude-code");
    imported(life, grokBotEvents(), "grok-bot");
    indexWorker(db);
  });

  afterAll(async () => {
    life.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("keeps FirstMate's wake-ups and T3 Code's notices as the programs' prompts, and their replies as not written to him", () => {
    const day = new EventIndex(db).day("2026-03-01").filter((e) => e.llm?.project === HOME && e.kind !== "llm_session");
    expect(day.filter((e) => e.kind === "llm_prompt").map((e) => [e.subkind, e.self])).toEqual([
      [null, true], ["operational", false], ["operational", false], ["harness-notice", false], ["harness-notice", false],
    ]);
    // His prompt's reply is one, however many steps it took; the wake-ups', the T3 notices' and the task notice's are not to him.
    expect(day.filter((e) => e.kind === "llm_reply").map((e) => [e.subkind, e.llm?.toCaptain])).toEqual([
      ["human", true], ["human", false], ["human", false], ["human", false], ["human", false], ["task-notification", false],
    ]);
    // The warehouse keeps its prompts' markers the same way: the worker's launch brief is FirstMate's.
    expect(new EventIndex(db).day("2026-03-01", { kind: "llm_prompt" }).filter((e) => e.subkind === "launch-brief").map((e) => e.self)).toEqual([false]);
  });

  it("counts each prompt he sent, and no reply written to him, in one day row of the module's", () => {
    const [day] = calendarDays(life.reads(), { from: "2026-03-01", to: "2026-03-02" }).days;
    // Prompts: his picnic prompt and his prompt to the bot, and no reply of the AI's (the picnic's, the bot's to him and its
    // opening words on a call). Not the wake-ups, T3's notices, the notice, nor anything in the worker's session. No
    // tokens: the made-up sessions carry none, and no filing of what he sent has a row on the day, so the index's
    // prompts are counted.
    expect(day).toEqual({ day: "2026-03-01", rows: [{ module: AI_USAGE, kind: AGENT_MESSAGES, people: [], summary: { tokens: 0, prompts: 2, clicks: 0 } }] });
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("counts his prompts in every thread once the retag says whose, and the server's watch pushes the calendar after it", () => {
    indexOwnThread(db);
    const sync = agentsSync({ db, calendar: calendarOf(db) }, () => {});
    // Brought by the warehouse, its prompts are nobody's until the retag: the look pushes nothing before a retag, so
    // what the module would count now (the calendar's drift) is what it held, the day as it was.
    sync.look();
    expect(life.archive.calendar.drift()).toEqual([]);
    expect(calendarDays(life.reads(), { from: "2026-03-01", to: "2026-03-02" }).days[0].rows[0].summary).toEqual({ tokens: 0, prompts: 2, clicks: 0 });
    // The retag, in its own process at night: his prompt from his phone is his, the scheduled task's is not.
    retag(db, T3_OWN, 1_000);
    expect(life.archive.calendar.drift()).not.toEqual([]);
    sync.look();
    expect(calendarDays(life.reads(), { from: "2026-03-01", to: "2026-03-02" }).days[0].rows[0].summary).toEqual({ tokens: 0, prompts: 3, clicks: 0 });
    expect(life.archive.calendar.drift()).toEqual([]);
    // Nothing changed since: the next look pushes nothing.
    sync.look();
    expect(life.archive.calendar.drift()).toEqual([]);
  });
});

// The bug: the calendar's day waited for the 6 AM pass, and the captain's own messages to Infinitary were nowhere in
// its sessions. Everything below is a made-up Infinitary database and made-up sessions; nothing reads a real one.
describe("what the captain sent, and today's rows, filed live", () => {
  let dir: string;
  let life: TestingLifeArchive;
  let db: DatabaseSync;
  let data: string;
  const NOW = at("2026-03-02T10:00:00");

  /** A made-up data folder of Infinitary's: its ledger and its asks, card threads and cards. */
  const infinitaryFolder = (): string => {
    const folder = mkdtempSync(join(tmpdir(), "made-up-infinitary-"));
    mkdirSync(folder, { recursive: true });
    const fm = new DatabaseSync(join(folder, "firstmate.db"));
    const written = JSON.stringify([{ name: "anything_else", values: [], changed: true, written: "Use the shady corner." }]);
    const skipped = JSON.stringify([{ name: "anything_else", values: [], changed: false, skipped: true }]);
    fm.exec(`
      CREATE TABLE usage_events (id INTEGER PRIMARY KEY, at INTEGER, task_id TEXT, provider TEXT, model TEXT, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER, cost REAL);
      CREATE VIEW v_usage_v1 AS SELECT *, 'riley@example.com' AS account_label FROM usage_events;
      CREATE TABLE repos (id TEXT, name TEXT);
      CREATE TABLE task_records (id TEXT, repo_id TEXT, repo_dir TEXT, worktree_dir TEXT);
      CREATE TABLE captain_asks (id TEXT PRIMARY KEY, at INTEGER NOT NULL, typed_card_id TEXT);
      CREATE TABLE card_messages (id INTEGER PRIMARY KEY, card_id TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE cards (id TEXT PRIMARY KEY, resolved_at INTEGER, chosen_action TEXT, answers_json TEXT);
      INSERT INTO usage_events VALUES (1, ${at("2026-03-02T09:00:00")}, 'firstmate', 'anthropic-claude', 'claude-opus-5-5', 10, 5, 1000, 0, 0.5);
      -- Direct asks: one this morning, one typed in card-1's thread (that thread's message below is it), one at 5:30 AM, before the calendar's day starts.
      INSERT INTO captain_asks VALUES ('ask-1', ${at("2026-03-02T09:00:00")}, NULL), ('ask-2', ${at("2026-03-02T09:30:00")}, 'card-1'), ('ask-3', ${at("2026-03-02T05:30:00")}, NULL);
      -- Card threads: his reply and a crewmate's, and replies on card-2 and card-4 (written on at its button too).
      INSERT INTO card_messages VALUES (1, 'card-1', 'captain', ${at("2026-03-02T09:30:00")}), (2, 'card-1', 'crewmate', ${at("2026-03-02T09:31:00")}),
        (3, 'card-2', 'captain', ${at("2026-03-02T09:40:00")}), (4, 'card-4', 'captain', ${at("2026-03-02T09:50:30")});
      INSERT INTO cards VALUES
        ('card-3', ${at("2026-03-02T09:45:00")}, 'send-choice', '${written}'),
        ('card-4', ${at("2026-03-02T09:50:00")}, 'send-choice', '${written}'),
        ('card-5', ${at("2026-03-02T09:55:00")}, 'approve-build', '${skipped}'),
        ('card-6', ${at("2026-03-02T09:56:00")}, 'close', NULL),
        ('card-7', ${at("2026-03-02T09:57:00")}, 'The disk stopped filling, so the warning ended.', NULL),
        ('card-8', NULL, NULL, NULL);
    `);
    fm.close();
    return folder;
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "life-archive-human-sent-"));
    life = await testingLifeArchive(join(dir, "data"), aiUsage);
    db = life.module.db!;
    data = infinitaryFolder();
    // T3's user messages, as the causes import keeps them: his from the desktop, and an agent's.
    const t3 = db.prepare("INSERT INTO llm_t3_prompt (message, thread, at, created_by, creation_source, notification, scheduled, crew, first_seen, last_seen) VALUES (?, 'thread-a', ?, ?, 'web', 0, 0, 0, 0, 0)");
    t3.run("t3-his", at("2026-03-02T08:00:00"), "user");
    t3.run("t3-agent", at("2026-03-02T08:05:00"), "agent");
  });

  afterAll(async () => {
    life.close();
    rmSync(data, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  });

  it("brings in Infinitary's calls and what he sent, once however often it files, and takes today's row from the index without the 6 AM pass", () => {
    // The index says whose today's prompt is only after a retag, in another process: nothing pushed it.
    indexOwnThread(db, "2026-03-02");
    db.prepare("UPDATE event SET self = 1 WHERE native_id = 'own-thread-session-p0'").run();
    const sync = agentsSync({ db, calendar: calendarOf(db), data, now: () => NOW }, () => {});
    const day = (d: string) => calendarDays(life.reads(), { from: d, to: "2026-03-03" }).days.find((x) => x.day === d)?.rows.find((r) => r.kind === AGENT_MESSAGES)?.summary;
    expect(day("2026-03-02")).toBeUndefined();

    sync.file();
    sync.file();

    // Its tokens are the ledger's one call (10 + 1,000 cached + 5); its prompts his five messages to Infinitary that day
    // (below) and, T3's record of the day not whole before the night's import, the index's one prompt of his; no reply.
    expect(day("2026-03-02")).toEqual({ tokens: 1015, prompts: 6, clicks: 2 });
    expect(life.archive.calendar.drift()).toEqual([]);
    expect(db.prepare("SELECT count(*) AS n, sum(cache_read) AS cached FROM llm_infinitary_usage").get()).toEqual({ n: 1, cached: 1000 });
    // 2 March: his ask, his two replies in card threads (card-1's, once, though its ask row logged it too; card-2's), the
    // note he wrote on card-3 and, on card-4, the thread's message only (its note and its message are one), plus T3's
    // one message of his and not the agent's. At 5:30 AM his ask was still 1 March. Two button presses, not messages;
    // a card a system closed with a sentence, and an open card, are neither.
    expect(humanSentByDay(db)).toEqual([
      { day: "2026-03-01", typed: 1, infinitary: 1, t3: 0, clicks: 0 },
      { day: "2026-03-02", typed: 6, infinitary: 5, t3: 1, clicks: 2 },
    ]);
  });

  /** A new archive of the module's own, with T3's record of his one message last night as the night's import left it at 6:30 this morning. */
  const freshArchive = async (): Promise<{ folder: string; life: TestingLifeArchive; db: DatabaseSync; close: () => Promise<void> }> => {
    const top = await mkdtemp(join(tmpdir(), "life-archive-human-sent-"));
    const opened = await testingLifeArchive(join(top, "data"), aiUsage);
    const fresh = opened.module.db!;
    fresh.prepare("INSERT INTO llm_t3_prompt (message, thread, at, created_by, creation_source, notification, scheduled, crew, first_seen, last_seen) VALUES ('m-last-night', 'thread-own', ?, 'user', 'web', 0, 0, 0, ?, ?)")
      .run(at("2026-03-01T20:00:00"), at("2026-03-02T06:30:00"), at("2026-03-02T06:30:00"));
    return { folder: join(top, "data"), life: opened, db: fresh, close: async () => { opened.close(); await rm(top, { recursive: true, force: true }); } };
  };
  const dayOf = (life: TestingLifeArchive, d: string) => calendarDays(life.reads(), { from: d, to: "2026-03-03" }).days.find((x) => x.day === d)?.rows.find((r) => r.kind === AGENT_MESSAGES)?.summary;

  it("counts today's message to T3 from the index until the night's import holds the day whole, and never twice, a terminal's beside it", async () => {
    const fresh = await freshArchive();
    try {
      indexOwnThread(fresh.db, "2026-03-02");
      fresh.db.prepare("UPDATE event SET self = 1 WHERE native_id = 'own-thread-session-p0'").run();
      agentsSync({ db: fresh.db, calendar: calendarOf(fresh.db), data, now: () => at("2026-03-02T16:00:00") }, () => {}).file();
      // His five messages to Infinitary that day (its records) and his one to T3 at 2 PM, which T3's record lacks until the night.
      expect(dayOf(fresh.life, "2026-03-02")).toEqual({ tokens: 1015, prompts: 6, clicks: 2 });
      // He also typed to Codex in a terminal, and a script ran \`codex exec\`.
      indexCodex(fresh.db, "terminal-codex", "cli", "2026-03-02T15:00:00");
      indexCodex(fresh.db, "exec-codex", "exec", "2026-03-02T15:30:00");
      indexCodex(fresh.db, "helper-codex", "subagent", "2026-03-02T15:40:00");
      // His 2 PM message again, as the tool wrote it in a session T3 drove but no longer names.
      indexCodex(fresh.db, "unlinked-codex", "cli", "2026-03-02T14:00:01");

      // The night's import at 6:30 the next morning holds the day whole: his message to T3 counts from it, the index's not again.
      const night = at("2026-03-03T06:30:00");
      fresh.db.prepare("UPDATE llm_t3_prompt SET last_seen = ?").run(night);
      fresh.db.prepare("INSERT INTO llm_t3_prompt (message, thread, at, created_by, creation_source, notification, scheduled, crew, first_seen, last_seen) VALUES ('m-own', 'thread-own', ?, 'user', 'web', 0, 0, 0, ?, ?)")
        .run(at("2026-03-02T14:00:01"), night, night);
      // The same night's retag says whose each prompt is, and which sessions T3 ran.
      const messages = T3_OWN.t3.messagesOfSession.get("own-thread-session")!.map((m) => ({ ...m, at: m.at + 86_400_000 }));
      retag(fresh.db, { ...T3_OWN, t3: { ...T3_OWN.t3, messagesOfSession: new Map([["own-thread-session", messages]]) } }, night);
      agentsSync({ db: fresh.db, calendar: calendarOf(fresh.db), data, now: () => at("2026-03-03T07:00:00") }, () => {}).file();
      // The terminal prompt, which T3's and Infinitary's records lack, counts beside theirs, once however many tools wrote
      // it down; the script's and the subagent's do not.
      expect(dayOf(fresh.life, "2026-03-02")).toEqual({ tokens: 1015, prompts: 7, clicks: 2 });
      expect(fresh.life.archive.calendar.drift()).toEqual([]);
    } finally {
      await fresh.close();
    }
  });

  it("reads no Infinitary over a testing folder, whose made-up data stays made up, and files T3's messages all the same", async () => {
    const fresh = await freshArchive();
    const own = await mkdtemp(join(tmpdir(), "life-archive-own-"));
    vi.stubEnv("INFINITARY_DATA", data);
    try {
      writeFileSync(join(fresh.folder, TESTING_MARK), "{}\n");
      expect(watchedInfinitary(own)).toBe(data);
      const watched = watchedInfinitary(fresh.folder);
      expect(watched).toBeNull();
      agentsSync({ db: fresh.db, calendar: calendarOf(fresh.db), data: watched, now: () => NOW }, () => {}).file();
      expect(fresh.db.prepare("SELECT source, count(*) AS n FROM llm_human_sent GROUP BY source").all()).toEqual([{ source: "t3", n: 1 }]);
      expect(fresh.db.prepare("SELECT count(*) AS n FROM llm_infinitary_usage").get()).toEqual({ n: 0 });
    } finally {
      vi.unstubAllEnvs();
      await rm(own, { recursive: true, force: true });
      await fresh.close();
    }
  });

  it("files his messages and pushes today's row when Infinitary's ledger cannot be read, and T3's when none of Infinitary can", async () => {
    const fresh = await freshArchive();
    // An Infinitary whose database keeps his asks but has no ledger view to read, and one whose database is not one.
    const unledgered = mkdtempSync(join(tmpdir(), "made-up-unledgered-infinitary-"));
    const broken = mkdtempSync(join(tmpdir(), "made-up-broken-infinitary-"));
    try {
      const fm = new DatabaseSync(join(unledgered, "firstmate.db"));
      fm.exec(`
        CREATE TABLE captain_asks (id TEXT PRIMARY KEY, at INTEGER NOT NULL, typed_card_id TEXT);
        CREATE TABLE card_messages (id INTEGER PRIMARY KEY, card_id TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE TABLE cards (id TEXT PRIMARY KEY, resolved_at INTEGER, chosen_action TEXT, answers_json TEXT);
        INSERT INTO captain_asks VALUES ('ask-1', ${at("2026-03-02T09:00:00")}, NULL);
      `);
      fm.close();
      const lines: string[] = [];
      agentsSync({ db: fresh.db, calendar: calendarOf(fresh.db), data: unledgered, now: () => NOW }, (line) => lines.push(line)).file();
      expect(fresh.db.prepare("SELECT source, count(*) AS n FROM llm_human_sent GROUP BY source ORDER BY source").all()).toEqual([{ source: "infinitary", n: 1 }, { source: "t3", n: 1 }]);
      expect(dayOf(fresh.life, "2026-03-02")).toEqual({ tokens: 0, prompts: 1, clicks: 0 });
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^Infinitary's usage was not filed: .*; trying again in 15 minutes$/);

      fresh.db.exec("DELETE FROM llm_human_sent");
      writeFileSync(join(broken, "firstmate.db"), "this is not a database, only text");
      agentsSync({ db: fresh.db, calendar: calendarOf(fresh.db), data: broken, now: () => NOW }, () => {}).file();
      expect(fresh.db.prepare("SELECT source, count(*) AS n FROM llm_human_sent GROUP BY source").all()).toEqual([{ source: "t3", n: 1 }]);
    } finally {
      rmSync(unledgered, { recursive: true, force: true });
      rmSync(broken, { recursive: true, force: true });
      await fresh.close();
    }
  });

  it("says once what it could not file, and files again at the next look", () => {
    const lines: string[] = [];
    const broken = mkdtempSync(join(tmpdir(), "made-up-broken-infinitary-"));
    try {
      writeFileSync(join(broken, "firstmate.db"), "this is not a database, only text");
      const sync = agentsSync({ db, calendar: calendarOf(db), data: broken, now: () => NOW }, (line) => lines.push(line));
      sync.file();
      sync.file();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/not filed/);
    } finally {
      rmSync(broken, { recursive: true, force: true });
    }
  });

  it("files only new rows (with SAME_CALL_MS overlap for late T3 matches) on same-day ticks, keeps pruned rows, and runs one full pass a night for late folder changes", async () => {
    const fresh = await freshArchive();
    const folder = mkdtempSync(join(tmpdir(), "made-up-infinitary-inc-"));
    try {
      const fm = new DatabaseSync(join(folder, "firstmate.db"));
      fm.exec(`
        CREATE TABLE usage_events (id INTEGER PRIMARY KEY, at INTEGER, task_id TEXT, provider TEXT, model TEXT, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER, cost REAL);
        CREATE VIEW v_usage_v1 AS SELECT *, 'riley@example.com' AS account_label FROM usage_events;
        CREATE TABLE repos (id TEXT, name TEXT);
        CREATE TABLE task_records (id TEXT, repo_id TEXT, repo_dir TEXT, worktree_dir TEXT);
        CREATE TABLE captain_asks (id TEXT PRIMARY KEY, at INTEGER NOT NULL, typed_card_id TEXT);
        CREATE TABLE card_messages (id INTEGER PRIMARY KEY, card_id TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE TABLE cards (id TEXT PRIMARY KEY, resolved_at INTEGER, chosen_action TEXT, answers_json TEXT);
        INSERT INTO repos VALUES ('r1', 'garden');
        INSERT INTO task_records VALUES ('t-old', 'r1', '/home/sample/garden', '/home/sample/wt/old'), ('t-recent', 'r1', '/home/sample/garden', '/home/sample/wt/recent');
        INSERT INTO usage_events VALUES
          (1, ${at("2026-03-02T07:00:00")}, 't-old', 'anthropic-claude', 'claude-opus-5-5', 100, 20, 500, 0, 0.2),
          (2, ${at("2026-03-02T09:55:00")}, 't-recent', 'anthropic-claude', 'claude-opus-5-5', 200, 30, 600, 0, 0.3);
        INSERT INTO captain_asks VALUES ('ask-old', ${at("2026-03-02T07:00:00")}, NULL);
      `);
      let clock = at("2026-03-02T10:00:00");
      const sync = agentsSync({ db: fresh.db, calendar: calendarOf(fresh.db), data: folder, now: () => clock }, () => {});
      // First pass: full pass files both rows and the ask.
      sync.file();
      expect(fresh.db.prepare("SELECT id, repo, t3 FROM llm_infinitary_usage ORDER BY id").all()).toEqual([
        { id: 1, repo: "garden", t3: 0 },
        { id: 2, repo: "garden", t3: 0 },
      ]);

      // Between passes: Infinitary prunes row 1 & ask-old, renames repo for t-old (late edit), adds row 3 & ask-new,
      // and T3 records a match for row 2 (within SAME_CALL_MS of the 10:00 pass).
      fm.exec(`
        DELETE FROM usage_events WHERE id = 1;
        DELETE FROM captain_asks WHERE id = 'ask-old';
        INSERT INTO repos VALUES ('r2', 'orchard');
        UPDATE task_records SET repo_id = 'r2', repo_dir = '/home/sample/orchard' WHERE id = 't-old';
        INSERT INTO usage_events VALUES (3, ${at("2026-03-02T10:10:00")}, 't-recent', 'anthropic-claude', 'claude-opus-5-5', 50, 10, 100, 0, 0.1);
        INSERT INTO captain_asks VALUES ('ask-new', ${at("2026-03-02T10:10:00")}, NULL);
      `);
      fresh.db.prepare(
        "INSERT INTO llm_t3_usage (at, day, provider, model, session, input, cache_read, cache_write, output, cost_usd, final, imported_at) VALUES (?, '2026-03-02', 'claude', 'claude-opus-5-5', 's1', 200, 600, 0, 30, 0.3, 0, ?)",
      ).run(at("2026-03-02T09:57:00"), at("2026-03-02T10:05:00"));

      // Same-day 15-minute tick: incremental pass picks up row 3, ask-new, and late T3 match on row 2; keeps pruned row 1 & ask-old.
      clock = at("2026-03-02T10:15:00");
      sync.file();
      expect(fresh.db.prepare("SELECT id, repo, t3 FROM llm_infinitary_usage ORDER BY id").all()).toEqual([
        { id: 1, repo: "garden", t3: 0 },
        { id: 2, repo: "garden", t3: 1 },
        { id: 3, repo: "garden", t3: 0 },
      ]);
      expect(fresh.db.prepare("SELECT id FROM llm_human_sent WHERE source = 'infinitary' ORDER BY id").all()).toEqual([
        { id: "ask-new" },
        { id: "ask-old" },
      ]);
      // Late repo change on t-old was not scanned on the incremental pass (t-old had no recent row).
      expect(fresh.db.prepare("SELECT repo FROM llm_infinitary_place WHERE dir = '/home/sample/wt/old'").get()).toEqual({ repo: "garden" });

      // Next morning (new calendar day after 06:00): full pass runs and brings in the late repo/folder change on t-old.
      clock = at("2026-03-03T06:15:00");
      sync.file();
      expect(fresh.db.prepare("SELECT repo FROM llm_infinitary_place WHERE dir = '/home/sample/wt/old'").get()).toEqual({ repo: "orchard" });
      fm.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
      await fresh.close();
    }
  });
});
