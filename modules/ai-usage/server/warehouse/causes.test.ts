// The work-cause import end to end on made-up records: a T3 database of the test's own (the captain's phone prompt
// in firstmate's thread, the worker it launched, an unstamped prompt with a delegation), a made-up firstmate home, and
// the tools' sessions in a core of the test's own. What it keeps, by native ids and never a word of a message; that it
// keeps it after T3 and firstmate forget it; and the warehouse's token totals split by the prompt that started the work,
// adding up to the totals as they were.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "life-archive/sdk/server.ts";
import { openAiUsage } from "../db.ts";
import { EventWriter } from "../events.ts";
import { attribute, type CauseGraph, partition, type PromptOrigin } from "./attribution.ts";
import { importCauses } from "./causes.ts";
import { readContext } from "./context.ts";
import { readClaudeSession } from "./claude.ts";
import { firstmateProvenance, readFirstmate, readFirstmateCauses } from "./firstmate.ts";
import { t3Database } from "../../testing/t3Database.ts";
import { indexSession } from "./warehouse.ts";

const at = (minute: number, second = 0) => new Date(Date.UTC(2026, 10, 3, 9, minute, second)).toISOString();
const ms = (minute: number, second = 0) => Date.parse(at(minute, second));
/** Words in every made-up message: no row the import writes may hold them. */
const WORDS = "please scale the soup recipe";

let root: string;
let db: Db;
let fmHome: string;

const PHONE_CAUSE = { threadId: "thread-main", runId: "run-1", messageId: "m-phone" };

/** The made-up T3: firstmate's thread, a prompt from the captain's phone; the worker it launched for it; a thread of his own. */
function fullT3(insert: (table: string, row: Record<string, unknown>) => void, { withWorker = true } = {}): void {
  const thread = (id: string, payload: Record<string, unknown>) => insert("threads", { thread_id: id, payload_json: { id, createdAt: at(0), ...payload } });
  const run = (id: string, threadId: string, provider: string | null, prompt: string, minute: number) =>
    insert("runs", { run_id: id, thread_id: threadId, provider_thread_id: provider, requested_at: at(minute), payload_json: { userMessageId: prompt, startedAt: at(minute, 1) } });
  const message = (id: string, threadId: string, runId: string | null, minute: number, payload: Record<string, unknown>) =>
    insert("messages", { message_id: id, thread_id: threadId, run_id: runId, role: "user", created_at: at(minute), payload_json: { id, text: WORDS, ...payload } });
  const turn = (id: string, threadId: string, provider: string, attempt: string, minute: number, native: Record<string, unknown>, usage: string | null) =>
    insert("provider_turns", { provider_turn_id: id, thread_id: threadId, provider_thread_id: provider, run_attempt_id: attempt, status: "completed", started_at: at(minute, 1), completed_at: at(minute, 50),
      payload_json: { nativeTurnRef: native, ...(usage ? { turnTokenUsage: { usageStatus: usage, outputTokens: 5 } } : {}) } });

  thread("thread-main", { createdBy: "user", creationSource: "web" });
  insert("provider_threads", { provider_thread_id: "pt-main", thread_id: "thread-main", driver: "claudeAgent", payload_json: { nativeThreadRef: { driver: "claudeAgent", nativeId: "main-sess" } } });
  message("m-phone", "thread-main", "run-1", 0, { createdBy: "user", creationSource: "web", origin: { surface: "web", deviceType: "mobile" } });
  run("run-1", "thread-main", "pt-main", "m-phone", 0);
  insert("run_attempts", { attempt_id: "att-1", run_id: "run-1" });
  turn("ptn-1", "thread-main", "pt-main", "att-1", 0, { driver: "claudeAgent", nativeId: "cursor-1", strength: "weak" }, "complete");

  if (withWorker) {
    thread("mcp:worker-1", { createdBy: "agent", creationSource: "mcp", crewOf: "thread-main", causedBy: PHONE_CAUSE });
    insert("provider_threads", { provider_thread_id: "pt-w", thread_id: "mcp:worker-1", driver: "claudeAgent", payload_json: { nativeThreadRef: { driver: "claudeAgent", nativeId: "w-sess" } } });
    // The brief names its cause; the steer after it does not, so its thread's counts.
    message("m-brief", "mcp:worker-1", "run-2", 10, { createdBy: "agent", creationSource: "mcp", origin: { surface: "mcp", deviceType: "bot" }, causedBy: PHONE_CAUSE });
    run("run-2", "mcp:worker-1", "pt-w", "m-brief", 10);
    insert("run_attempts", { attempt_id: "att-2", run_id: "run-2" });
    turn("ptn-2", "mcp:worker-1", "pt-w", "att-2", 10, { driver: "claudeAgent", nativeId: "cursor-2", strength: "weak" }, "partial");
    message("m-steer", "mcp:worker-1", "run-3", 20, { createdBy: "agent", creationSource: "mcp" });
    run("run-3", "mcp:worker-1", "pt-w", "m-steer", 20);
    insert("run_attempts", { attempt_id: "att-3", run_id: "run-3" });
    turn("ptn-3", "mcp:worker-1", "pt-w", "att-3", 20, { driver: "claudeAgent", nativeId: "cursor-3", strength: "weak" }, null);
  }

  // His own thread, an unstamped web prompt and one more that joined its run; the run delegated a thread.
  thread("thread-own", { createdBy: "user", creationSource: "web" });
  insert("provider_threads", { provider_thread_id: "pt-own", thread_id: "thread-own", driver: "codex", payload_json: { nativeThreadRef: { driver: "codex", nativeId: "own-sess" } } });
  message("m-web", "thread-own", "run-4", 30, { createdBy: "user", creationSource: "web" });
  message("m-joined", "thread-own", "run-4", 31, { createdBy: "user", creationSource: "web" });
  run("run-4", "thread-own", "pt-own", "m-web", 30);
  insert("run_attempts", { attempt_id: "att-4", run_id: "run-4" });
  turn("ptn-4", "thread-own", "pt-own", "att-4", 30, { driver: "codex", nativeId: "codex-turn-4", strength: "strong" }, "unavailable");
  thread("thread:delegated-task:d1", { createdBy: "agent", creationSource: "mcp" });
  insert("subagents", { subagent_id: "sub-1", thread_id: "thread-own", run_id: "run-4", child_thread_id: "thread:delegated-task:d1", origin: "app_owned", started_at: at(32) });
  insert("subagents", { subagent_id: "sub-native", thread_id: "thread-own", run_id: "run-4", child_thread_id: "thread:native", origin: "provider_native", started_at: at(33) });
}

/** A Claude Code session's lines: each prompt at its minute, a reply a minute later using 10 tokens in and 5 out. */
function claudeLines(id: string, minutes: number[]): Buffer {
  const base = { sessionId: id, cwd: "/home/sample/Projects/recipe-box", entrypoint: "sdk-ts", version: "2.1.300" };
  return Buffer.from(minutes.flatMap((minute, i) => [
    { ...base, type: "user", uuid: `${id}-u${i}`, timestamp: at(minute, 3), promptSource: "sdk", message: { role: "user", content: WORDS } },
    { ...base, type: "assistant", uuid: `${id}-a${i}`, timestamp: at(minute + 1), message: { id: `${id}-m${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }], usage: { input_tokens: 10, output_tokens: 5 } } },
  ]).map((e) => JSON.stringify(e)).join("\n") + "\n");
}

const write = (path: string, text: string) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "llm-causes-"));
  db = openAiUsage(join(root, "core.sqlite"));
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('llm', 'llm-warehouse', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
  const writer = new EventWriter(db, "claude-code", source, {}, root);
  writer.device({ kind: "device", key: "computer:test", name: "test", deviceKind: "computer" });
  // own-sess is Codex's in T3, but its file is read as Claude's here: the import matches by the session's id, whatever its tool.
  for (const [id, minutes] of [["main-sess", [0]], ["w-sess", [10, 20]], ["own-sess", [30]], ["terminal-sess", [40]]] as const) {
    const session = readClaudeSession(`${id}.jsonl`, claudeLines(id, [...minutes]), { account: "claude", tally: () => {} });
    if (typeof session === "string") throw new Error(session);
    indexSession(db, writer, session, "computer:test");
  }

  t3Database(join(root, "t3.sqlite"), (insert) => fullT3(insert));
  t3Database(join(root, "t3-forgot.sqlite"), (insert) => fullT3(insert, { withWorker: false }));

  fmHome = join(root, "firstmate");
  const cause = JSON.stringify(PHONE_CAUSE);
  write(join(fmHome, "state", "garden-frost.meta"), `kind=ship\nt3_thread_id=mcp:worker-1\ncaused_by=${cause}\n`);
  write(join(fmHome, "data", "garden-frost", "launch-brief.md"), "# Task\n");
  write(join(fmHome, "state", "garden-frost.inbox", "handled", "1.msg"), `seq=1\nbody-terminator=1\ncaused-by=${cause}\n--\n${WORDS}\n`);
  // A record with no cause in its header, whose body only looks like one: nothing kept.
  write(join(fmHome, "state", "garden-frost.inbox", "2.msg"), `seq=2\n--\ncaused-by=${cause}\n`);
  // A record with no `--` at all: its lines may be its body, so none is read as its header.
  write(join(fmHome, "state", "garden-frost.inbox", "3.msg"), `seq=3\ncaused-by=${cause}\n`);
  write(join(fmHome, "state", "inbox", "handled", "1793000000-AbCdEf.note"), `id=1793000000-AbCdEf\nat=2026-11-03T09:05:00Z\nsource=text\ncaused-by=${cause}\n--\n${WORDS}\n`);
  write(join(fmHome, "state", "inbox", "1793000001-GhIjKl.note"), `id=1793000001-GhIjKl\nat=2026-11-03T09:06:00Z\nsource=text\ncaused-by=not a cause\n--\n${WORDS}\n`);
});

afterAll(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const rows = (sql: string) => db.prepare(sql).all() as Array<Record<string, unknown>>;

describe("the work-cause import", () => {
  it("keeps T3's prompts, provider turns and causes, and firstmate's, matching each prompt that ran to the tool's", () => {
    const result = importCauses(db, { t3File: join(root, "t3.sqlite"), provenance: firstmateProvenance(fmHome), now: () => 1000 });
    // The prompt that joined a run is its run's session's too, matchable, though the tool's file here has no prompt for it.
    expect(result).toMatchObject({ prompts: 5, turns: 4, matched: 4, matchable: 5, problems: [] });
    expect(result.causes).toEqual({ "t3 thread": 1, "t3 message": 1, "t3 delegation": 1, "firstmate task": 1, "firstmate steer": 1, "firstmate note": 1 });

    expect(rows("SELECT message, session, turn, match_method, confidence, crew FROM llm_t3_prompt ORDER BY message")).toEqual([
      { message: "m-brief", session: "w-sess", turn: "w-sess-u0", match_method: "session-time", confidence: "inferred", crew: 1 },
      { message: "m-joined", session: "own-sess", turn: null, match_method: null, confidence: null, crew: 0 },
      { message: "m-phone", session: "main-sess", turn: "main-sess-u0", match_method: "session-time", confidence: "inferred", crew: 0 },
      { message: "m-steer", session: "w-sess", turn: "w-sess-u1", match_method: "session-time", confidence: "inferred", crew: 1 },
      { message: "m-web", session: "own-sess", turn: "own-sess-u0", match_method: "session-time", confidence: "inferred", crew: 0 },
    ]);
    expect(rows("SELECT provider_turn, run, prompt, session, native_turn, native_strength, usage_status FROM llm_t3_turn ORDER BY provider_turn")).toEqual([
      { provider_turn: "ptn-1", run: "run-1", prompt: "m-phone", session: "main-sess", native_turn: "cursor-1", native_strength: "weak", usage_status: "complete" },
      { provider_turn: "ptn-2", run: "run-2", prompt: "m-brief", session: "w-sess", native_turn: "cursor-2", native_strength: "weak", usage_status: "partial" },
      { provider_turn: "ptn-3", run: "run-3", prompt: "m-steer", session: "w-sess", native_turn: "cursor-3", native_strength: "weak", usage_status: "absent" },
      { provider_turn: "ptn-4", run: "run-4", prompt: "m-web", session: "own-sess", native_turn: "codex-turn-4", native_strength: "strong", usage_status: "unavailable" },
    ]);
    expect(rows("SELECT source, effect, effect_id, effect_thread, cause_thread, cause_run, cause_message, method, confidence FROM llm_cause ORDER BY source, effect")).toEqual([
      { source: "firstmate", effect: "note", effect_id: "1793000000-AbCdEf", effect_thread: null, cause_thread: "thread-main", cause_run: "run-1", cause_message: "m-phone", method: "recorded", confidence: "exact" },
      { source: "firstmate", effect: "steer", effect_id: "garden-frost/1", effect_thread: "mcp:worker-1", cause_thread: "thread-main", cause_run: "run-1", cause_message: "m-phone", method: "recorded", confidence: "exact" },
      { source: "firstmate", effect: "task", effect_id: "garden-frost", effect_thread: "mcp:worker-1", cause_thread: "thread-main", cause_run: "run-1", cause_message: "m-phone", method: "recorded", confidence: "exact" },
      // Its run had two prompts, so which one caused it is not sure.
      { source: "t3", effect: "delegation", effect_id: "sub-1", effect_thread: "thread:delegated-task:d1", cause_thread: "thread-own", cause_run: "run-4", cause_message: "m-web", method: "delegation", confidence: "inferred" },
      { source: "t3", effect: "message", effect_id: "m-brief", effect_thread: "mcp:worker-1", cause_thread: "thread-main", cause_run: "run-1", cause_message: "m-phone", method: "recorded", confidence: "exact" },
      { source: "t3", effect: "thread", effect_id: "mcp:worker-1", effect_thread: "mcp:worker-1", cause_thread: "thread-main", cause_run: "run-1", cause_message: "m-phone", method: "recorded", confidence: "exact" },
    ]);
  });

  it("never keeps a word of a message", () => {
    for (const table of ["llm_t3_prompt", "llm_t3_turn", "llm_cause"]) {
      for (const row of rows(`SELECT * FROM ${table}`)) expect(JSON.stringify(row)).not.toContain("soup");
    }
  });

  it("keeps what T3 and firstmate have forgotten, and brings up to date what they still have", () => {
    rmSync(join(fmHome, "state", "garden-frost.meta"));
    importCauses(db, { t3File: join(root, "t3-forgot.sqlite"), provenance: firstmateProvenance(fmHome), now: () => 2000 });
    expect(rows("SELECT message, last_seen FROM llm_t3_prompt WHERE message IN ('m-brief', 'm-phone') ORDER BY message")).toEqual([{ message: "m-brief", last_seen: 1000 }, { message: "m-phone", last_seen: 2000 }]);
    expect(rows("SELECT effect, first_seen, last_seen FROM llm_cause WHERE effect IN ('task', 'thread') ORDER BY effect")).toEqual([{ effect: "task", first_seen: 1000, last_seen: 1000 }, { effect: "thread", first_seen: 1000, last_seen: 1000 }]);
    // Still matched: the tool's sessions are the archive's, and so are T3's prompts now.
    expect(rows("SELECT count(*) AS n FROM llm_t3_prompt WHERE turn IS NOT NULL")).toEqual([{ n: 4 }]);
  });

  it("takes a prompt's device from the run it belongs to when the message has no stamp, as the tag rules do", () => {
    const file = join(root, "t3-run-stamp.sqlite");
    t3Database(file, (insert) => {
      insert("threads", { thread_id: "thread-run", payload_json: { id: "thread-run", createdAt: at(50) } });
      insert("provider_threads", { provider_thread_id: "pt-run", thread_id: "thread-run", driver: "claudeAgent", payload_json: { nativeThreadRef: { driver: "claudeAgent", nativeId: "run-sess" } } });
      const runOf: Record<string, string | null> = { "m-unstamped": "run-stamped", "m-joined-run": "run-stamped", "m-own-stamp": "run-own", "m-no-run-id": null };
      for (const [id, minute] of [["m-unstamped", 50], ["m-joined-run", 51], ["m-own-stamp", 52], ["m-no-run-id", 53]] as const) {
        const origin = id === "m-own-stamp" ? { origin: { surface: "desktop", deviceType: "desktop" } } : {};
        insert("messages", { message_id: id, thread_id: "thread-run", run_id: runOf[id], role: "user", created_at: at(minute), payload_json: { id, text: WORDS, createdBy: "user", creationSource: "web", ...origin } });
      }
      insert("runs", { run_id: "run-stamped", thread_id: "thread-run", provider_thread_id: "pt-run", requested_at: at(50), payload_json: { startedAt: at(50, 1), userMessageId: "m-unstamped", origin: { surface: "web", deviceType: "mobile" } } });
      insert("runs", { run_id: "run-own", thread_id: "thread-run", provider_thread_id: "pt-run", requested_at: at(52), payload_json: { startedAt: at(52, 1), userMessageId: "m-own-stamp", origin: { surface: "web", deviceType: "mobile" } } });
      insert("runs", { run_id: "run-no-id", thread_id: "thread-run", provider_thread_id: "pt-run", requested_at: at(53), payload_json: { startedAt: at(53, 1), userMessageId: "m-no-run-id", origin: { surface: "desktop", deviceType: "tablet" } } });
    });
    const expected = [
      { message: "m-joined-run", session: "run-sess", surface: "web", device_type: "mobile" },
      { message: "m-no-run-id", session: "run-sess", surface: "desktop", device_type: "tablet" },
      { message: "m-own-stamp", session: "run-sess", surface: "desktop", device_type: "desktop" },
      { message: "m-unstamped", session: "run-sess", surface: "web", device_type: "mobile" },
    ];
    const core = openAiUsage(join(root, "core-run-stamp.sqlite"));
    try {
      importCauses(core, { t3File: file, provenance: null });
      expect(core.prepare("SELECT message, session, surface, device_type FROM llm_t3_prompt ORDER BY message").all()).toEqual(expected);
    } finally {
      core.close();
    }
    const tagged = (readContext({ t3File: file, provenance: null }).t3.messagesOfSession.get("run-sess") ?? [])
      .map((m) => ({ message: m.id, session: "run-sess", surface: m.surface ?? null, device_type: m.deviceType ?? null }))
      .sort((a, b) => a.message.localeCompare(b.message));
    expect(tagged).toEqual(expected);
  });

  it("says why T3 could not be read, and keeps the orchestrator's causes all the same", () => {
    writeFileSync(join(root, "not-t3.sqlite"), "not a database");
    const result = importCauses(db, { t3File: join(root, "not-t3.sqlite"), provenance: firstmateProvenance(fmHome) });
    expect(result.problems).toEqual([expect.stringContaining("could not be read")]);
    expect(result.causes).toEqual({ "firstmate steer": 1, "firstmate note": 1 });
    expect(importCauses(db, { t3File: null, provenance: null })).toMatchObject({ prompts: 0, causes: {}, problems: [] });
  });
});

describe("attribution", () => {
  it("splits the warehouse's token totals by the prompt that started the work, adding up to them, the unattributed shown", () => {
    const { control, unmeasured, buckets } = partition(db);
    expect(control).toEqual({ input: 50, output: 25 });
    expect(unmeasured).toBe(0);
    expect(buckets).toEqual([
      // The worker's brief and steer count to the phone prompt firstmate was given, via the crew's thread.
      { origin: "phone", basis: "stamp", via: "crew", confidence: "inferred", input: 20, output: 10, replies: 2 },
      { origin: "phone", basis: "stamp", confidence: "inferred", input: 10, output: 5, replies: 1 },
      // An unstamped web prompt may be either device: never upgraded.
      { origin: "unknown", basis: "unstamped", confidence: "inferred", input: 10, output: 5, replies: 1 },
      { origin: "unattributed", basis: "not-t3", input: 10, output: 5, replies: 1 },
    ]);
    const sum = buckets.reduce((a, b) => ({ input: a.input + b.input, output: a.output + b.output }), { input: 0, output: 0 });
    expect(sum).toEqual(control);
  });

  const agent: PromptOrigin = { createdBy: "agent", creationSource: "mcp", surface: null, deviceType: null, notification: false, scheduled: false, crew: false };
  const graphOf = (prompts: Record<string, PromptOrigin & { thread: string }>, causes: Record<string, string>, confidence: "exact" | "inferred" = "exact"): CauseGraph => ({
    prompt: (m) => prompts[m],
    causeOfMessage: (m) => (causes[m] ? { message: causes[m], confidence } : undefined),
    causeOfThread: () => undefined,
  });

  it("stops at a cycle or a missing cause, leaving the agent's own origin", () => {
    const cycle = graphOf({ a: { ...agent, thread: "t" }, b: { ...agent, thread: "t" } }, { a: "b", b: "a" });
    expect(attribute("a", cycle)).toEqual({ origin: "agent", basis: "sender", confidence: "exact", hops: 0 });
    expect(attribute("a", graphOf({ a: { ...agent, thread: "t" } }, { a: "gone" }))).toMatchObject({ origin: "agent", hops: 0 });
    expect(attribute("nowhere", cycle)).toBeUndefined();
  });

  it("follows a chain of agents to a computer prompt, as sure as its least sure link", () => {
    const desk = { ...agent, createdBy: "user", creationSource: "web", surface: "desktop", deviceType: "desktop", thread: "t0" };
    const chain = graphOf({ a: { ...agent, thread: "t2", crew: true }, b: { ...agent, thread: "t1" }, c: desk }, { a: "b", b: "c" }, "inferred");
    expect(attribute("a", chain)).toEqual({ origin: "computer", basis: "stamp", via: "crew", confidence: "inferred", hops: 2 });
  });
});

describe("firstmate's records", () => {
  it("keep a task's T3 thread as T3 names it, its mcp: prefix and all", () => {
    write(join(fmHome, "state", "garden-frost.meta"), "t3_thread_id=mcp:worker-1\n");
    expect(readFirstmate(fmHome).taskOfThread.get("mcp:worker-1")).toBe("garden-frost");
    expect(readFirstmateCauses(fmHome).map((c) => c.effect).sort()).toEqual(["note", "steer"]);
  });
});
