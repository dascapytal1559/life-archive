// The word index (db.ts, sync.ts) and looking back over it (search.ts, lookBack.ts), on made-up sessions written through
// the real paths: an assistant's conversation and another agent's, read by the llm-sessions connector's own reader
// from the archive's copies and imported through the module's `apply` (whose afterCommit keeps the index), a Codex
// rollout and a subagent's session the LLM warehouse indexed (kept by the full sync, as the night's pass runs it).
// Every word is made up.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setMeta, transaction } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { projectFolder, readSession } from "../../connectors/llm-sessions/read.ts";
import type { AiUsageEvent } from "../../events.ts";
import aiUsage from "../../module.ts";
import { imported } from "../../testing/imports.ts";
import { EventWriter } from "../events.ts";
import { copiesFolder } from "../folders.ts";
import { readClaudeSession } from "../warehouse/claude.ts";
import { readCodexSession } from "../warehouse/codex.ts";
import { WAREHOUSE_CONNECTOR } from "../warehouse/types.ts";
import { indexSession } from "../warehouse/warehouse.ts";
import { CHATS_LEFT_OUT, mayBeBy, readChats } from "./chatReads.ts";
import { isWhole, openWords, wordsFile } from "./db.ts";
import { LookBackRefused, lookBackRead, lookBackSearch, parseMoment } from "./lookBack.ts";
import { AROUND_CHARS, ASKING_WINDOW_MS, askingMoment, readSaid, searchSaid, searchTerms } from "./search.ts";
import { CREDENTIAL, stripCredentials } from "./secrets.ts";
import { syncWords } from "./sync.ts";

const ASSISTANT = "/home/sample/Projects/assistant";
const WORKSHOP = "/home/sample/Projects/workshop";
const at = (time: string) => Date.parse(`${time}+11:00`);
const KEY = "sk-ant-EXAMPLEexampleEXAMPLE0000";

const SAID = {
  cots: "What are the most popular cots in Australia?",
  cotsReply: "The three most asked for are the willow cot, the oak cot and the travel cot. I would pick the willow cot: it converts to a toddler bed.",
  key: `Use the key ${KEY} for the weather service.`,
  keyReply: "Done: the weather service is set up.",
  pram: "And a pram that folds small?",
  pramReply: "The fold-flat pram is the smallest folded, about the size of a cabin bag.",
  question: "what was our cot suggestion again",
  workshop: "Which screws fit the cot frame I am building?",
  workshopReply: "Use 30 mm wood screws with a pilot hole for each.",
};

/** A Claude Code session file, as it writes one: `turns` of a prompt and its reply (a tool call before its words), at the times given. */
function session(id: string, project: string, turns: Array<[time: string, prompt: string, reply: string | null]>): Buffer {
  let n = 0;
  const base = (time: string) => ({ isSidechain: false, cwd: project, sessionId: id, entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(time)).toISOString(), uuid: `${id}-e${n++}` });
  const lines = turns.flatMap(([time, prompt, reply]) => [
    { ...base(time), type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: prompt } },
    ...(reply === null ? [] : [
      { ...base(time), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [{ type: "tool_use", id: `tool-${n}`, name: "WebSearch", input: { query: "the tool's own words" } }] } },
      { ...base(time), type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tool-${n}`, content: "what the tool found, never indexed" }] } },
      { ...base(time), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: reply }] } },
    ]),
  ]);
  return Buffer.from(lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
}

/** Writes a session into the archive's copies, as the connector keeps it, and imports it as the connector would. */
function importSession(life: TestingLifeArchive, id: string, project: string, content: Buffer): string {
  const file = join(copiesFolder(life.module.context.folder), "claude-code", projectFolder(project), `${id}.jsonl`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  const read = readSession(file, content, project, () => {});
  if (typeof read === "string") throw new Error(read);
  const device: AiUsageEvent = { kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" };
  imported(life, [device, { ...read.event, device: device.key }, ...read.turns], "claude-code");
  return file;
}

/** A Codex rollout and a Claude Code subagent's session, indexed by the LLM warehouse from files outside the archive's folder. */
function indexWarehouse(db: DatabaseSync, dir: string): void {
  const rollout = join(dir, "rollout-2026-11-28T10-00-00-made-up.jsonl");
  const line = (time: string, type: string, payload: Record<string, unknown>) => JSON.stringify({ timestamp: new Date(at(time)).toISOString(), type, payload });
  writeFileSync(rollout, [
    line("2026-11-28T10:00:00", "session_meta", { id: "codex-made-up", cwd: WORKSHOP, originator: "codex-tui", cli_version: "0.99.0", timestamp: new Date(at("2026-11-28T10:00:00")).toISOString() }),
    line("2026-11-28T10:00:01", "turn_context", { model: "gpt-made-up" }),
    line("2026-11-28T10:00:02", "response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "Sand the cot rails before oiling?" }] }),
    line("2026-11-28T10:00:09", "response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text: "Yes: sand to 240 grit, then oil." }] }),
    "",
  ].join("\n"));
  const subagent = join(dir, "parent", "subagents", "agent-a1.jsonl");
  mkdirSync(dirname(subagent), { recursive: true });
  writeFileSync(subagent, session("parent/agent-a1", WORKSHOP, [["2026-11-28T11:00:00", "Look up cot sizes.", "A cot mattress is 130 by 70 cm."]]).toString().replaceAll('"isSidechain":false', '"isSidechain":true'));
  transaction(db, () => {
    const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'made-up', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
    const codex = readCodexSession(rollout, readFileSync(rollout), { tally: () => {} });
    const helper = readClaudeSession(subagent, readFileSync(subagent), { account: "claude", subagent: true, tally: () => {} });
    if (typeof codex === "string" || typeof helper === "string") throw new Error("the made-up sessions were not read");
    for (const read of [codex, helper]) {
      const writer = new EventWriter(db, read.origin, source, {});
      writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
      indexSession(db, writer, read, "computer:sample-mac");
    }
  });
}

/** The event of a turn whose words are `text`. */
const turnOf = (words: DatabaseSync, text: string) => (words.prepare("SELECT event FROM said WHERE text = ?").get(stripCredentials(text)) as { event: number }).event;

describe("the word index", () => {
  let dir: string;
  let life: TestingLifeArchive;
  let db: DatabaseSync;
  let words: DatabaseSync;
  let folder: string;
  let assistantFile: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "life-archive-words-"));
    life = await testingLifeArchive(join(dir, "data"), aiUsage);
    db = life.module.db!;
    folder = life.module.context.folder;
    assistantFile = importSession(life, "assistant-1", ASSISTANT, session("assistant-1", ASSISTANT, [
      ["2026-11-30T00:07:00", SAID.cots, SAID.cotsReply],
      ["2026-11-30T00:20:00", SAID.key, SAID.keyReply],
      ["2026-11-30T00:30:00", SAID.pram, SAID.pramReply],
    ]));
    importSession(life, "assistant-2", ASSISTANT, session("assistant-2", ASSISTANT, [["2026-11-30T16:12:00", SAID.question, null]]));
    importSession(life, "workshop-1", WORKSHOP, session("workshop-1", WORKSHOP, [["2026-11-29T09:00:00", SAID.workshop, SAID.workshopReply]]));
    indexWarehouse(db, dir);
    words = openWords(wordsFile(folder));
  });

  afterAll(async () => {
    words?.close();
    life.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("keeps each prompt and reply as said, as the live imports touch them, never a tool's words, its credentials stripped", () => {
    // The connectors' sessions are in it already: the imports' afterCommit kept them.
    const texts = (words.prepare("SELECT text FROM said WHERE origin = 'claude-code' AND unread IS NULL ORDER BY at, session, position").all() as Array<{ text: string }>).map((r) => r.text);
    expect(texts).toEqual([SAID.workshop, SAID.workshopReply, SAID.cots, SAID.cotsReply, stripCredentials(SAID.key), SAID.keyReply, SAID.pram, SAID.pramReply, SAID.question]);
    expect(stripCredentials(SAID.key)).toBe(`Use the key ${CREDENTIAL} for the weather service.`);
    expect(readFileSync(wordsFile(folder)).includes(KEY)).toBe(false);
    expect(texts.join(" ")).not.toContain("never indexed");
    // A reply names the prompt it answers.
    const reply = words.prepare("SELECT pair FROM said WHERE event = ?").get(turnOf(words, SAID.cotsReply)) as { pair: number };
    expect(reply.pair).toBe(turnOf(words, SAID.cots));
  });

  it("keeps the warehouse's sessions on its full sync, by each tool's own reader, and leaves a subagent's out", () => {
    const counts = syncWords(db, words, folder);
    expect(counts).toMatchObject({ read: 4, unread: 2, removed: 0 });
    expect(words.prepare("SELECT origin, role, text, unread FROM said WHERE origin = 'codex' OR unread IS NOT NULL ORDER BY at, position").all()).toEqual([
      { origin: "codex", role: "prompt", text: "Sand the cot rails before oiling?", unread: null },
      { origin: "codex", role: "reply", text: "Yes: sand to 240 grit, then oil.", unread: null },
      { origin: "claude-code", role: "prompt", text: null, unread: "a subagent's session, left out" },
      { origin: "claude-code", role: "reply", text: null, unread: "a subagent's session, left out" },
    ]);
    // Nothing changed since: nothing is read again, the subagent's left out for good.
    expect(syncWords(db, words, folder)).toMatchObject({ read: 0, removed: 0 });
  });

  it("reads a session whose tool has deleted its file from the archive's copy of it, as the warehouse does", () => {
    const tool = join(dir, "tool", "kayak.jsonl");
    const content = session("kayak", WORKSHOP, [["2026-11-27T08:00:00", "Which kayak paddle length?", "A 220 cm paddle suits a touring kayak."]]);
    mkdirSync(dirname(tool), { recursive: true });
    writeFileSync(tool, content);
    transaction(db, () => {
      const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'made-up', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
      const read = readClaudeSession(tool, content, { account: "claude", tally: () => {} });
      if (typeof read === "string") throw new Error(read);
      const writer = new EventWriter(db, read.origin, source, {});
      writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
      indexSession(db, writer, read, "computer:sample-mac");
    });
    // Claude Code deletes it; the archive's nightly copy keeps it, compressed.
    const copy = join(dir, "kept", "kayak.jsonl.zst");
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, zstdCompressSync(content));
    rmSync(tool);
    expect(syncWords(db, words, folder, { kept: () => new Map([[tool, copy]]) })).toMatchObject({ read: 2, unread: 0 });
    expect(searchSaid(words, { words: "paddle", folders: null, before: Date.now(), limit: 5 })!.hits.map((hit) => hit.role)).toEqual(["reply"]);
  });

  it("leaves out an exchange whose reply read his messages with other people, and the next reply, as it is said and when it goes on", () => {
    const base = (id: string, n: number) => ({ isSidechain: false, cwd: WORKSHOP, sessionId: id, entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(`2026-11-25T10:0${n}:00`)).toISOString(), uuid: `${id}-e${n}` });
    const prompt = (id: string, n: number, content: string) => ({ ...base(id, n), type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content } });
    const reply = (id: string, n: number, text: string, tool?: { name: string; input: unknown }) => ({ ...base(id, n), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [...(tool ? [{ type: "tool_use", id: `t${n}`, ...tool }] : []), { type: "text", text }] } });
    const file = (lines: unknown[]) => Buffer.from(lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
    const of = (id: string) => words.prepare("SELECT coalesce(text, unread) AS said FROM said WHERE file LIKE ? ORDER BY position").all(`%${id}.jsonl`).map((row) => (row as { said: string }).said);
    const timeline = { name: "Bash", input: { command: `cd /home/sample && ${"# a long line\n".repeat(300)} LIFE_ARCHIVE_READER=claude-code npm run -s archive -- timeline 3 --why "a made-up reason"` } };
    const first = [prompt("chats", 0, "What did we plan?"), reply("chats", 1, "Ada said the pond at noon.", timeline)];
    importSession(life, "chats", WORKSHOP, file(first));
    expect(of("chats")).toEqual([CHATS_LEFT_OUT, CHATS_LEFT_OUT]);
    // The session goes on, an import at a time: the reply after may quote them still; the one after that is kept.
    const second = [...first, prompt("chats", 2, "Is that far?"), reply("chats", 3, "The pond is as Ada said, at noon.")];
    importSession(life, "chats", WORKSHOP, file(second));
    expect(of("chats")).toEqual([CHATS_LEFT_OUT, CHATS_LEFT_OUT, "Is that far?", CHATS_LEFT_OUT]);
    importSession(life, "chats", WORKSHOP, file([...second, prompt("chats", 4, "Oil the lathe?"), reply("chats", 5, "Yes, lightly.")]));
    const whole = [CHATS_LEFT_OUT, CHATS_LEFT_OUT, "Is that far?", CHATS_LEFT_OUT, "Oil the lathe?", "Yes, lightly."];
    expect(of("chats")).toEqual(whole);
    // Every turn read again, the same; a full sync reads none of it again.
    syncWords(db, words, folder, { again: true, kept: () => new Map() });
    expect(of("chats")).toEqual(whole);
    expect(searchSaid(words, { words: "pond noon", folders: null, before: Date.now(), limit: 5 })!.matched).toBe(0);
    // A prompt kept before its reply came, whose reply then reads them.
    importSession(life, "late", WORKSHOP, file([prompt("late", 0, "Ask about the kiln.")]));
    expect(of("late")).toEqual(["Ask about the kiln."]);
    importSession(life, "late", WORKSHOP, file([prompt("late", 0, "Ask about the kiln."), reply("late", 1, "Found.", { name: "mcp__life-archive__friend_map_timeline", input: {} })]));
    expect(of("late")).toEqual([CHATS_LEFT_OUT, CHATS_LEFT_OUT]);
  });

  it("leaves out what a reply of no words read, its prompt and the next reply, whatever came between", () => {
    const base = (n: number) => ({ isSidechain: false, cwd: WORKSHOP, sessionId: "steered", entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(`2026-11-24T10:0${n}:00`)).toISOString(), uuid: `steered-e${n}` });
    const prompt = (n: number, content: string, extra = {}) => ({ ...base(n), type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content }, ...extra });
    const says = (n: number, content: unknown[]) => ({ ...base(n), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content } });
    const read = { type: "tool_use", id: "t1", name: "Bash", input: { command: "npm run archive -- timeline 3" } };
    importSession(life, "steered", WORKSHOP, Buffer.from([
      prompt(0, "What did we plan at the weir?"), says(1, [read]), prompt(2, "And quickly please."), says(3, [{ type: "text", text: "Ada said the weir at noon." }]),
      prompt(4, "Which glue for the weir model?"), says(5, [{ type: "text", text: "Hide glue." }]),
    ].map((line) => `${JSON.stringify(line)}\n`).join("")));
    expect(words.prepare("SELECT coalesce(text, unread) AS said FROM said WHERE file LIKE '%steered.jsonl' ORDER BY position").all().map((row) => (row as { said: string }).said))
      .toEqual([CHATS_LEFT_OUT, "And quickly please.", CHATS_LEFT_OUT, "Which glue for the weir model?", "Hide glue."]);
  });

  it("leaves out an exchange the trail has a read of his messages in, by this session's agent, though no call of its own names it", () => {
    const base = (id: string, time: string, n: number, day: string) => ({ isSidechain: false, cwd: WORKSHOP, sessionId: id, entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(`${day}T${time}`)).toISOString(), uuid: `${id}-e${n}` });
    const helped = (id: string, day = "2026-11-23") => [
      ["10:00:00", "user", "Ask a helper what was planned."], ["10:01:00", "tool", null], ["10:05:00", "assistant", "Ada said the lock at noon."],
      ["11:00:00", "user", "Is the lock far?"], ["11:01:00", "assistant", "Ada did say noon."], ["12:00:00", "user", "Oil the lock gate?"], ["12:01:00", "assistant", "Yes, lightly."],
    ].map(([time, kind, text], n) => kind === "user"
      ? { ...base(id, time!, n, day), type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: text } }
      : { ...base(id, time!, n, day), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: kind === "tool" ? [{ type: "tool_use", id: "t", name: "Task", input: { prompt: "Find out what was planned." } }] : [{ type: "text", text }] } });
    const file = (id: string, day?: string) => Buffer.from(helped(id, day).map((line) => `${JSON.stringify(line)}\n`).join(""));
    const of = (id: string) => words.prepare("SELECT coalesce(text, unread) AS said FROM said WHERE file LIKE ? ORDER BY position").all(`%${id}.jsonl`).map((row) => (row as { said: string }).said);
    const record = (reader: string | null, time: string, extra: { surface?: "cli" | "app" | "mcp"; what?: string; redacted?: boolean; day?: string } = {}) =>
      life.archive.contentLog.record({ surface: extra.surface ?? "cli", reader, what: extra.what ?? "timeline", scope: { person: 3, redacted: extra.redacted } }, at(`${extra.day ?? "2026-11-23"}T${time}`));
    const whole = helped("x").flatMap((line) => (typeof line.message.content === "string" ? [line.message.content] : (line.message.content as Array<{ text?: string | null }>).flatMap(({ text }) => text ?? [])));
    // None of these is one: another tool's, the owner's own on his page, one of lengths alone, or of something else.
    record("codex", "10:02:00");
    record(null, "10:02:10", { surface: "app" });
    record("claude-code", "10:02:20", { redacted: true });
    record("claude-code", "10:02:30", { what: "event-content" });
    record("claude-code", "10:02:40", { surface: "mcp", what: "ai_usage_transcripts_read" });
    importSession(life, "unread", WORKSHOP, file("unread"));
    expect(of("unread")).toEqual(whole);
    // A helper's, as the agent: its exchange, and the next.
    record("claude-code", "10:03:00", { what: "read-messages" });
    importSession(life, "helped", WORKSHOP, file("helped"));
    expect(of("helped")).toEqual([CHATS_LEFT_OUT, CHATS_LEFT_OUT, CHATS_LEFT_OUT, CHATS_LEFT_OUT, "Oil the lock gate?", "Yes, lightly."]);
    syncWords(db, words, folder, { again: true, kept: () => new Map() });
    expect([of("helped"), of("unread")]).toEqual([of("helped"), of("helped")]);
    // The next day, a read at the door by any content tool, one added after this guard was written among them: its exchange, and the next.
    importSession(life, "unreadNext", WORKSHOP, file("unreadNext", "2026-11-24"));
    expect(of("unreadNext")).toEqual(whole);
    record("claude-code", "10:03:00", { surface: "mcp", what: "garden_letters_content", day: "2026-11-24" });
    importSession(life, "atDoor", WORKSHOP, file("atDoor", "2026-11-24"));
    expect(of("atDoor")).toEqual([CHATS_LEFT_OUT, CHATS_LEFT_OUT, CHATS_LEFT_OUT, CHATS_LEFT_OUT, "Oil the lock gate?", "Yes, lightly."]);
  });

  it("leaves out what a helper read between two exchanges, through the whole of the next, where its late notice is answered", () => {
    const base = (time: string, n: number) => ({ isSidechain: false, cwd: WORKSHOP, sessionId: "between", entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(`2026-11-21T${time}`)).toISOString(), uuid: `between-e${n}` });
    const prompt = (time: string, n: number, content: string) => ({ ...base(time, n), type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content } });
    const notice = (time: string, n: number) => ({ ...base(time, n), type: "user", origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification>done</task-notification>" } });
    const says = (time: string, n: number, text: string) => ({ ...base(time, n), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text }] } });
    const lines: unknown[] = [];
    const goOn = (...more: unknown[]) => {
      lines.push(...more);
      importSession(life, "between", WORKSHOP, Buffer.from(lines.map((line) => `${JSON.stringify(line)}\n`).join("")));
      return words.prepare("SELECT coalesce(text, unread) AS said FROM said WHERE file LIKE '%between.jsonl' ORDER BY position").all().map((row) => (row as { said: string }).said);
    };
    expect(goOn(prompt("10:00:00", 0, "What was planned at the mill?"), says("10:01:00", 1, "A helper will look."))).toEqual(["What was planned at the mill?", "A helper will look."]);
    life.archive.contentLog.record({ surface: "cli", reader: "claude-code", what: "timeline", scope: { person: 3 } }, at("2026-11-21T10:03:00"));
    expect(new Set(goOn(prompt("10:04:00", 2, "Meanwhile, which oil?")))).toEqual(new Set([CHATS_LEFT_OUT]));
    const out = goOn(says("10:05:00", 3, "Linseed."), notice("10:06:00", 4), says("10:06:30", 5, "Ada said the mill at noon."));
    expect(out).toEqual(Array(5).fill(CHATS_LEFT_OUT));
    expect(goOn(prompt("11:00:00", 6, "Oil the mill door?"), says("11:01:00", 7, "Yes, lightly."))).toEqual([...out, "Oil the mill door?", "Yes, lightly."]);
  });

  it("leaves out, as its session goes on, all of an exchange a read was made in, its earlier replies too, and what comes after in it", () => {
    const base = (time: string, n: number) => ({ isSidechain: false, cwd: WORKSHOP, sessionId: "goes-on", entrypoint: "cli", version: "2.1.300", timestamp: new Date(at(`2026-11-22T${time}`)).toISOString(), uuid: `goes-on-e${n}` });
    const says = (time: string, n: number, ...content: unknown[]) => ({ ...base(time, n), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content } });
    const call = { type: "tool_use", id: "t", name: "Task", input: { prompt: "Find out what was planned." } };
    const result = (time: string, n: number) => ({ ...base(time, n), type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "done" }] } });
    const lines: unknown[] = [];
    const goOn = (...more: unknown[]) => {
      lines.push(...more);
      importSession(life, "goes-on", WORKSHOP, Buffer.from(lines.map((line) => `${JSON.stringify(line)}\n`).join("")));
      return words.prepare("SELECT coalesce(text, unread) AS said FROM said WHERE file LIKE '%goes-on.jsonl' ORDER BY position").all().map((row) => (row as { said: string }).said);
    };
    goOn({ ...base("10:00:00", 0), type: "user", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: "What was planned at the weir?" } }, says("10:01:00", 1, { type: "text", text: "A helper will look." }, call));
    life.archive.contentLog.record({ surface: "cli", reader: "claude-code", what: "search", scope: { text: "weir" } }, at("2026-11-22T10:02:00"));
    for (const more of [
      [result("10:03:00", 2), says("10:04:00", 3, { type: "text", text: "Ada said the weir." }, call)],
      [result("10:05:00", 4), says("10:06:00", 5, { type: "text", text: "At noon, she said." }, call)],
      [result("10:07:00", 6), says("10:08:00", 7, { type: "text", text: "So noon at the weir." })],
    ]) expect(new Set(goOn(...more))).toEqual(new Set([CHATS_LEFT_OUT]));
  });

  it("takes a read for a session's by the name its reader gave: a tool's, an agent's own folders', or any session's", () => {
    const own = (reader: string) => (reader === "albert" ? [ASSISTANT] : []);
    const claude = { origin: "claude-code", project: WORKSHOP };
    expect(["claude-code", "claude", "Claude-Code", "firstmate", null].map((reader) => mayBeBy(reader, claude, own))).toEqual([true, true, true, true, true]);
    expect(["codex", "grok", "pi", "albert"].map((reader) => mayBeBy(reader, claude, own))).toEqual([false, false, false, false]);
    expect(mayBeBy("albert", { origin: "claude-code", project: `${ASSISTANT}/notes` }, own)).toBe(true);
    expect(mayBeBy("grok", { origin: "grok-cli", project: WORKSHOP }, own)).toBe(true);
  });

  it("knows a read of his messages by what was called, and not the archive's other commands", () => {
    const ran = (name: string, input: unknown) => readChats([{ name, input }]);
    for (const command of ["npm run archive -- --why \"He asked for it\" timeline 12", "npm run archive -- --a 1 --b 2 --c 3 --d 4 --e 5 --f 6 search pond", "subprocess.run(['npm', 'run', 'archive', '--', 'timeline', '3'])", "npm run archive -- timeline 3", "npm run -s archive -- search \"pond\"", "npm --prefix /x run archive -- read-messages 4 5 --why \"he said so\"", "node --no-warnings server/archive/cli.ts --data /x timeline 3", "npm run archive -- \\\n  search pond", "npm run archive -- --data /x --json search pond"]) expect(ran("Bash", { command }), command).toBe(true);
    expect(ran("shell", JSON.stringify({ command: ["bash", "-lc", "npm run archive -- timeline 3"] }))).toBe(true);
    expect(ran("shell", { command: ["npm", "run", "archive", "--", "timeline", "3"] })).toBe(true);
    expect(ran("shell", { command: ["npm", "run", "archive", "--", "--why", "He asked for it", "timeline", "3"] })).toBe(true);
    expect(ran("run", { function: { name: "run", arguments: JSON.stringify({ cmd: "npm run archive -- search pond" }) } })).toBe(true);
    for (const command of ["npm run archive -- transcripts-search pond", "npm run archive -- import-status", "grep -rn search server/archive", "npm run archive -- person show 3", "ls archive; search"]) expect(ran("Bash", { command }), command).toBe(false);
    expect(ran("mcp__life-archive__ai_usage_transcripts_search", { words: "pond" })).toBe(false);
    // The door's approved read is one, by its name and by the one its reads before 6 December 2026 keep; the facts of the messages, which answer no word, are not.
    expect(ran("mcp__life-archive__friend_map_messages_content", { messages: [11], why: "he said so" })).toBe(true);
    expect(ran("mcp__life-archive__friend_map_messages_read", { messages: [11], why: "he said so" })).toBe(true);
    expect(ran("mcp__life-archive__friend_map_messages", { person: 3, from: "2026-11-01" })).toBe(false);
    // Any content tool is one, a tool added later among them, by the name's end the door holds every content tool to.
    expect(ran("mcp__life-archive__garden_letters_content", { letters: [2], why: "he said so" })).toBe(true);
    expect(ran("mcp__life-archive__garden_letters_contents", { letters: [2] })).toBe(false);
    // Calling a content tool through `call_tool` is one too; inspecting it (no `arguments`) or calling a facts tool is not.
    expect(ran("mcp__life-archive__call_tool", { name: "friend_map_messages_content", arguments: { messages: [11], why: "he said so" } })).toBe(true);
    expect(ran("mcp__life-archive__call_tool", { name: "friend_map_messages_content" })).toBe(false);
    expect(ran("mcp__life-archive__call_tool", { name: "friend_map_messages", arguments: { person: 3 } })).toBe(false);
  });

  it("is emptied when it was kept by other rules, nothing of it left in its file, and made again by the next full sync", () => {
    const file = join(dir, "old", "words.sqlite");
    mkdirSync(dirname(file), { recursive: true });
    const old = openWords(file);
    syncWords(db, old, folder, { kept: () => new Map() });
    old.prepare("UPDATE said SET text = 'zanzibarian marmalade' WHERE turn = (SELECT min(turn) FROM said WHERE text IS NOT NULL)").run();
    expect(isWhole(old)).toBe(true);
    setMeta(old, "rules", "1");
    old.close();
    const again = openWords(file);
    expect([again.prepare("SELECT count(*) AS n FROM said").get(), isWhole(again)]).toEqual([{ n: 0 }, false]);
    again.close();
    for (const part of ["", "-wal"]) if (existsSync(`${file}${part}`)) expect(readFileSync(`${file}${part}`).includes("zanzibarian")).toBe(false);
    const made = openWords(file);
    expect(syncWords(db, made, folder, { kept: () => new Map() }).read).toBeGreaterThan(8);
    expect(isWhole(made)).toBe(true);
    // A row taken out is overwritten, in the file and in its index.
    made.prepare("DELETE FROM said WHERE text LIKE '%willow%'").run();
    made.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    made.close();
    expect(readFileSync(file).includes("willow")).toBe(false);
  });

  it("finds turns any-of and by their stems, best first, each with the turn it answers or that answers it", () => {
    expect(searchTerms("What was our cot suggestion again?")).toEqual(["cot", "suggestion"]);
    const found = searchSaid(words, { words: "cot suggestion", folders: [ASSISTANT], before: at("2026-11-30T16:12:00"), limit: 5 })!;
    // The question itself is at the asking moment, so left out; the exchange about cots is one hit, its reply's.
    expect(found.hits.map((hit) => hit.turn)).toEqual([turnOf(words, SAID.cotsReply)]);
    expect(found.hits[0]).toMatchObject({ role: "reply", answers: turnOf(words, SAID.cots), at: "2026-11-30T00:07:00+11:00", project: ASSISTANT });
    expect(found.hits[0].words).toContain("[cot]");
    expect(found.matched).toBe(2);
    // A prompt whose reply does not match is a hit of its own, naming the reply.
    expect(searchSaid(words, { words: "popular", folders: [ASSISTANT], before: Date.now(), limit: 5 })!.hits).toEqual([
      expect.objectContaining({ turn: turnOf(words, SAID.cots), role: "prompt", answeredBy: turnOf(words, SAID.cotsReply) }),
    ]);
    // "cots" finds "cot"; all-of would have found nothing.
    expect(searchSaid(words, { words: "cots", folders: [ASSISTANT], before: at("2026-11-30T16:12:00"), limit: 5 })!.matched).toBe(2);
    expect(searchSaid(words, { words: "what was our", folders: null, before: Date.now(), limit: 5 })).toBeNull();
  });

  it("searches the asker's own conversations unless asked for all, never a turn from the asking moment on", () => {
    const now = at("2026-11-30T16:12:30");
    // The question came in the last minutes: that is the asking moment.
    expect(askingMoment(words, [ASSISTANT], now)).toBe(at("2026-11-30T16:12:00"));
    expect(askingMoment(words, [ASSISTANT], now + ASKING_WINDOW_MS)).toBe(now + ASKING_WINDOW_MS);
    expect(askingMoment(words, [], now)).toBe(now);
    const asked = (all: boolean) => lookBackSearch(folder, life.module.context.contentLog, { surface: "mcp", who: "albert", own: [ASSISTANT] }, { words: "cot", all, why: "what was our cot suggestion again" }, now);
    const own = asked(false);
    expect(own.searched).toEqual({ conversations: "own", folders: [ASSISTANT], before: "2026-11-30T16:12:00+11:00", from: "your latest prompt" });
    expect(own.hits.map((hit) => hit.turn)).toEqual([turnOf(words, SAID.cotsReply)]);
    const all = asked(true);
    expect(all.searched).toMatchObject({ conversations: "all", before: "2026-11-30T16:12:00+11:00", from: "your latest prompt" });
    // Every agent's: the workshop's and the Codex rollout's too, never the question itself nor the subagent's.
    expect(new Set(all.hits.map((hit) => hit.project))).toEqual(new Set([ASSISTANT, WORKSHOP]));
    expect(all.matched).toBe(4);
    // A moment given wins: before the cots were talked of, nothing.
    expect(lookBackSearch(folder, life.module.context.contentLog, { surface: "cli", who: "albert", own: [ASSISTANT] }, { words: "cot", before: "2026-11-30 00:00", why: "x" }, now).matched).toBe(0);
    // No folders named: every agent's, and said so.
    expect(lookBackSearch(folder, life.module.context.contentLog, { surface: "cli", who: "someone", own: [] }, { words: "cot", why: "x" }, now).searched).toMatchObject({ conversations: "all", note: expect.stringContaining("ownConversations") });
  });

  it("reads a turn whole with the turns around it and when each was said, and keeps every read in the trail", () => {
    const turn = turnOf(words, SAID.cotsReply);
    const read = lookBackRead(folder, life.module.context.contentLog, { surface: "mcp", who: "albert" }, { turn, around: 1, why: "what was our cot suggestion again" });
    expect(read).toEqual({
      turn,
      session: { event: expect.any(Number), project: ASSISTANT, origin: "claude-code" },
      turns: [
        { turn: turnOf(words, SAID.cots), role: "prompt", at: "2026-11-30T00:07:00+11:00", text: SAID.cots },
        { turn, role: "reply", at: "2026-11-30T00:07:00+11:00", text: SAID.cotsReply },
        { turn: turnOf(words, SAID.key), role: "prompt", at: "2026-11-30T00:20:00+11:00", text: stripCredentials(SAID.key) },
      ],
    });
    // The turns around are cut to their first part, the one asked for never.
    const long = `Sleep sacks come in tog ratings. ${"A warmer one for winter. ".repeat(200)}`;
    importSession(life, "assistant-3", ASSISTANT, session("assistant-3", ASSISTANT, [["2026-11-30T09:00:00", "Tell me about sleep sacks.", long]]));
    const asked = turnOf(words, "Tell me about sleep sacks.");
    expect(readSaid(words, asked, 1)!.turns[1]).toMatchObject({ role: "reply", text: `${long.slice(0, AROUND_CHARS)}…`, cut: long.length });
    expect(readSaid(words, readSaid(words, asked, 1)!.turns[1].turn, 1)!.turns[1]).toEqual(expect.objectContaining({ text: long }));
    expect(() => lookBackRead(folder, life.module.context.contentLog, { surface: "mcp", who: "albert" }, { turn: 999_999, why: "x" })).toThrow(LookBackRefused);
    const trail = life.archive.contentLog.list({ limit: 20 }).filter((row) => row.reader === "albert" && row.why === "what was our cot suggestion again");
    expect(trail.map((row) => [row.surface, row.what])).toEqual(expect.arrayContaining([["mcp", "ai_usage_transcripts_read"], ["mcp", "ai_usage_transcripts_search"]]));
    expect(trail.find((row) => row.what === "ai_usage_transcripts_read")!.scope).toMatchObject({ turn, around: 1 });
    // The trail keeps which turns, never their words.
    expect(JSON.stringify(trail)).not.toContain("willow");
  });

  it("follows a session that goes on, a copy no longer as it was indexed, and a session taken over", () => {
    // The question's reply comes: the live import reads it, and only it.
    const grown = session("assistant-2", ASSISTANT, [["2026-11-30T16:12:00", SAID.question, "It was the willow cot, on 30 November just after midnight."]]);
    importSession(life, "assistant-2", ASSISTANT, grown);
    expect(words.prepare("SELECT count(*) AS n FROM said WHERE text LIKE 'It was the willow cot%'").get()).toEqual({ n: 1 });
    // A copy cut short is not read wrong: its turns say why.
    const short = readFileSync(assistantFile).subarray(0, 200);
    writeFileSync(assistantFile, short);
    expect(syncWords(db, words, folder, { again: true }).unread).toBeGreaterThanOrEqual(6);
    expect(words.prepare("SELECT DISTINCT unread FROM said WHERE file LIKE '%assistant-1.jsonl'").all()).toEqual([{ unread: "its copy is not as it was indexed" }]);
    // The turns of a session gone from the index go from it too.
    db.exec("DELETE FROM llm_turn WHERE session_id = (SELECT detail_id FROM event WHERE native_id = 'codex-made-up')");
    expect(syncWords(db, words, folder).removed).toBe(2);
    expect(words.prepare("SELECT count(*) AS n FROM said WHERE origin = 'codex'").get()).toEqual({ n: 0 });
    expect(searchSaid(words, { words: "rails", folders: null, before: Date.now(), limit: 5 })!.matched).toBe(0);
  });

  it("refuses a time it cannot read, and reads one on the archive's clocks", () => {
    expect(parseMoment("2026-11-30 16:12")).toBe(at("2026-11-30T16:12:00"));
    expect(parseMoment("2026-11-30T16:12:00+11:00")).toBe(at("2026-11-30T16:12:00"));
    expect(parseMoment("2026-11-30")).toBe(at("2026-11-30T00:00:00"));
    expect(() => parseMoment("yesterday")).toThrow(LookBackRefused);
  });
});

describe("credentials", () => {
  it("are stripped in each shape, and words that only name one stay", () => {
    const cases: Array<[string, string]> = [
      ["token=abcdef123456", `token=${CREDENTIAL}`],
      ['"api_key": "abc123def456"', `"api_key": "${CREDENTIAL}"`],
      ["password: hunter2hunter2", `password: ${CREDENTIAL}`],
      ["Authorization: Bearer abcdefghijklmnopqrstuvwx", `Authorization: Bearer ${CREDENTIAL}`],
      ["https://sample:s3cretpass@example.org/x", `https://sample:${CREDENTIAL}@example.org/x`],
      ["la_mcp_EXAMPLEexampleEXAMPLEexample00", CREDENTIAL],
      ["ghp_EXAMPLEexampleEXAMPLEexample0000", CREDENTIAL],
      ["AKIAEXAMPLEEXAMPLE00", CREDENTIAL],
      ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzYW1wbGUifQ.c2lnbmF0dXJlc2FtcGxl", CREDENTIAL],
      ["-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----", CREDENTIAL],
      // A name with something before it, or after.
      ["AWS_SECRET_ACCESS_KEY=abcd/EXAMPLE+1234", `AWS_SECRET_ACCESS_KEY=${CREDENTIAL}`],
      ["DB_PASSWORD=hunter2hunter2", `DB_PASSWORD=${CREDENTIAL}`],
      ["SMTP_PASS=hunter2", `SMTP_PASS=${CREDENTIAL}`],
      ["export GITHUB_TOKEN=abcdef1234567890", `export GITHUB_TOKEN=${CREDENTIAL}`],
      ["dbPassword: hunter2hunter2,", `dbPassword: ${CREDENTIAL},`],
      ["spring.datasource.password=hunter2", `spring.datasource.password=${CREDENTIAL}`],
      ["API_KEY_2 = abc123", `API_KEY_2 = ${CREDENTIAL}`],
      // A quoted value, whole; one of any length; one with punctuation in it.
      ['passphrase: "correct horse battery staple".', `passphrase: "${CREDENTIAL}".`],
      ["passphrase = 'correct horse battery staple' then", `passphrase = '${CREDENTIAL}' then`],
      ['{"password": "a\\"b c", "user": "ada"}', `{"password": "${CREDENTIAL}", "user": "ada"}`],
      ['"{\\"token\\": \\"abc def\\", \\"n\\": 1}"', `"{\\"token\\": \\"${CREDENTIAL}\\", \\"n\\": 1}"`],
      ['password: "correct horse\nthen more', `password: "${CREDENTIAL}\nthen more`],
      ["password: a,b;cd12345", `password: ${CREDENTIAL}`],
      ["password: a1b2.", `password: ${CREDENTIAL}.`],
      ["mysql --password hunter2 -u root", `mysql --password ${CREDENTIAL} -u root`],
      // PINs.
      ["PIN: 4821", `PIN: ${CREDENTIAL}`],
      ["the card_pin=482193", `the card_pin=${CREDENTIAL}`],
      ["The PIN is 4821, I think.", `The PIN is ${CREDENTIAL}, I think.`],
      // A URL's password: with no user, or with an @ in it.
      ["redis://:hunter2@cache.example.org:6379/0", `redis://:${CREDENTIAL}@cache.example.org:6379/0`],
      ["postgres://ada:p@ss@db.example.org/x", `postgres://ada:${CREDENTIAL}@db.example.org/x`],
      // An Authorization header of any scheme.
      ["Authorization: Basic c2FtcGxlOnNhbXBsZQ==", `Authorization: Basic ${CREDENTIAL}`],
      ['"authorization": "Token abc123def"', `"authorization": "Token ${CREDENTIAL}"`],
      ["Authorization: abc123def", `Authorization: ${CREDENTIAL}`],
      // Google's and bots'.
      ["GOCSPX-EXAMPLEexampleEXAMPLE0", CREDENTIAL],
      ["ya29.EXAMPLEexampleEXAMPLEexample0", CREDENTIAL],
      ["1//0EXAMPLEexampleEXAMPLEexample0", CREDENTIAL],
      ["123456789:EXAMPLEexampleEXAMPLEexampleEXAMPLE", CREDENTIAL],
      ["MEXAMPLEexampleEXAMPLE00.abcdef.EXAMPLEexampleEXAMPLEexample", CREDENTIAL],
      ["-----BEGIN PGP PRIVATE KEY BLOCK-----\nAAAA\n-----END PGP PRIVATE KEY BLOCK-----", CREDENTIAL],
      // A fence, bold marks, a value with spaces, and one told in a sentence.
      ["The token:\n```\nabc9-def\n```\nUse it.", `The token:\n\`\`\`\n${CREDENTIAL}\n\`\`\`\nUse it.`],
      ["token: ```abc9```", `token: \`\`\`${CREDENTIAL}\`\`\``],
      ['password = """two words"""', `password = """${CREDENTIAL}"""`],
      ["secret: ``abc9``", `secret: \`\`${CREDENTIAL}\`\``],
      ["**Password:** hunter2horse", `**Password:** ${CREDENTIAL}`],
      ["**Password**: hunter2x", `**Password**: ${CREDENTIAL}`],
      ["- `password`: hunter2x", `- \`password\`: ${CREDENTIAL}`],
      ["Gmail app password: abcd efgh ijkl mnop\nThen more.", `Gmail app password: ${CREDENTIAL}\nThen more.`],
      ["the wifi password is Kestrel99.", `the wifi password is ${CREDENTIAL}.`],
      ["**PIN**: 4821", `**PIN**: ${CREDENTIAL}`],
      // Names with a number, plural, or ending in key.
      ["password1=abc9", `password1=${CREDENTIAL}`],
      ["tokens: abc9", `tokens: ${CREDENTIAL}`],
      ["STRIPE_KEY=abc9", `STRIPE_KEY=${CREDENTIAL}`],
      ['stripeKey: "abc9"', `stripeKey: "${CREDENTIAL}"`],
      ["pass: hunter2", `pass: ${CREDENTIAL}`],
      ["pw: hunter2", `pw: ${CREDENTIAL}`],
      // A table's cell, beside its name or under it.
      ["| password | hunter2 |", `| password | ${CREDENTIAL} |`],
      ["| Site | Password |\n|---|---|\n| example | hunter2 two |", `| Site | Password |\n|---|---|\n| example | ${CREDENTIAL} |`],
      ["curl -s -u ada:hunter2 https://example.org", `curl -s -u ada:${CREDENTIAL} https://example.org`],
      ["https://EXAMPLEexample0000@git.example.org/x", `https://${CREDENTIAL}@git.example.org/x`],
      // Other providers'.
      ["glpat-EXAMPLEexample00000", CREDENTIAL],
      ["xai-EXAMPLEexampleEXAMPLE0", CREDENTIAL],
      ["gsk_EXAMPLEexampleEXAMPLE0", CREDENTIAL],
      ["tskey-auth-kEXAMPLE-EXAMPLEexample", CREDENTIAL],
      ["AGE-SECRET-KEY-1EXAMPLEEXAMPLEEXAMPLE0", CREDENTIAL],
      // Session cookies, as a browser's copied request holds them.
      ["Cookie: session=abc123; theme=dark", `Cookie: ${CREDENTIAL}`],
      ["curl https://example.org -H 'cookie: sid=abc123; a=b' --compressed", `curl https://example.org -H 'cookie: ${CREDENTIAL}' --compressed`],
      ["Set-Cookie: sid=abc123; Path=/", `Set-Cookie: ${CREDENTIAL}`],
      ["curl -b 'session=abc123' https://example.org", `curl -b '${CREDENTIAL}' https://example.org`],
      // Told in a sentence: quoted, with a symbol, or with its name alone before it.
      ['my password is "correct horse battery".', `my password is "${CREDENTIAL}".`],
      ["the password is: 'two words'", `the password is: '${CREDENTIAL}'`],
      ["restic password was: Tall-Tree 9", `restic password was: ${CREDENTIAL}`],
      ["the password is Tall-Tree", `the password is ${CREDENTIAL}`],
      ["the password `hunter two` works", `the password \`${CREDENTIAL}\` works`],
      ["username ada password Zed123!", `username ada password ${CREDENTIAL}`],
      ["my api key abcd1234efgh", `my api key ${CREDENTIAL}`],
      ["password's hunter22", `password's ${CREDENTIAL}`],
      ["password - hunter22", `password - ${CREDENTIAL}`],
      ["token → abcd1234", `token → ${CREDENTIAL}`],
      ["PIN 4821", `PIN ${CREDENTIAL}`],
      ["set the pin to 4821", `set the pin to ${CREDENTIAL}`],
      ["**Password**\n\nhunterhorse\n\nThen more.", `**Password**\n\n${CREDENTIAL}\n\nThen more.`],
      ["secret_key: |\n  abc\n  def\nnext: 1", `secret_key: |\n${CREDENTIAL}next: 1`],
      // A command's arguments, other names, and a URL's query.
      ["sshpass -p hunter2 ssh ada@example.org", `sshpass -p ${CREDENTIAL} ssh ada@example.org`],
      ["mysql -u root -phunter2 pond", `mysql -u root -p${CREDENTIAL} pond`],
      ["PAT: abc9", `PAT: ${CREDENTIAL}`],
      ["passkey: abc9", `passkey: ${CREDENTIAL}`],
      ["recovery codes: abcd efgh, ijkl mnop", `recovery codes: ${CREDENTIAL}`],
      ["seed phrase: pond reed heron", `seed phrase: ${CREDENTIAL}`],
      ["OTP: 482193", `OTP: ${CREDENTIAL}`],
      ["2FA code: 482193", `2FA code: ${CREDENTIAL}`],
      ["密码：两个 字", `密码：${CREDENTIAL}`],
      ["密码是hunter22", `密码是${CREDENTIAL}`],
      ["https://example.org/x?key=abc9def&b=1", `https://example.org/x?key=${CREDENTIAL}&b=1`],
      ["https://example.org/x?a=1&sig=abc9def", `https://example.org/x?a=1&sig=${CREDENTIAL}`],
      ["SG.EXAMPLEexample00.EXAMPLEexampleEXAMPLE", CREDENTIAL],
      ["whsec_EXAMPLEexample0000", CREDENTIAL],
      ["re_EXAMPLE1_EXAMPLEexample0000", CREDENTIAL],
      [`dop_v1_${"0a".repeat(20)}`, CREDENTIAL],
      ["https://hooks.slack.com/services/TEXAMPLE0/BEXAMPLE0/EXAMPLEexample", CREDENTIAL],
      ["apiKey: 'abc'", `apiKey: '${CREDENTIAL}'`],
      ["Authorization: 'Bearer EXAMPLEexampleEXAMPLE0'", `Authorization: 'Bearer ${CREDENTIAL}'`],
      // Anything long and mixed, named or not; never a path, a host, a UUID, plain hex or a word.
      ["It gave EXAMPLEexample0000EXAMPLE.", `It gave ${CREDENTIAL}.`],
      ["See modules/aiUsage2/server/ReadSessionsOften.test.ts", "See modules/aiUsage2/server/ReadSessionsOften.test.ts"],
      ["At Example01Example01Example.example.org", "At Example01Example01Example.example.org"],
      ["123e4567-e89b-12d3-a456-426614174000 and 81f93a5dbb06d34ac7fbcab9e14bfe4522697bbf", "123e4567-e89b-12d3-a456-426614174000 and 81f93a5dbb06d34ac7fbcab9e14bfe4522697bbf"],
      ["An antidisestablishmentarian", "An antidisestablishmentarian"],
      ["The token is for the pond, and the secret to it is patience.", "The token is for the pond, and the secret to it is patience."],
      ["ssh://git@example.org/x", "ssh://git@example.org/x"],
      ['password: "" here', 'password: "" here'],
      ["See http://localhost:5173/@vite/client and pin: 13.", "See http://localhost:5173/@vite/client and pin: 13."],
      ["The password is in the vault.", "The password is in the vault."],
      ["It used 1,200 output tokens: fine.", "It used 1,200 output tokens: fine."],
    ];
    for (const [text, stripped] of cases) expect(stripCredentials(text)).toBe(stripped);
  });

  // Text that a pattern which backtracks would take hours over: in time that grows with the text, it ends within the
  // test's own time limit. No clock of its own: a busy machine is slow, not wrong.
  it("are looked for in time that grows with the text, however long and unspaced", () => {
    for (const part of ["?key=", "cookie:", "mysql -p", "password is ", "密码", "Aa0", "Aa0-", "PIN ", "**Password**\n", "://a:", "eyJ-eyJaaaaaaaa.", "token_", "password", "--token", "curl ", ")", "a-b.", "|password"]) stripCredentials(part.repeat(40_000));
  });
});
