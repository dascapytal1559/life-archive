// How the AI usage page credits Infinitary's calls, by the owner's answers of 29 December 2026 to an audit of the page:
// a repository's own row where a T3 project only holds its folder, a schedule's tasks as routines, the first mate's
// tokens split by the tasks its turns name, and direct only where the owner's own message started the turn, the computer
// each call ran on, an estimate for the calls the ledger has no price for, and the settings' folders for T3's records
// too, with no token gained or lost. A made-up Infinitary (its database and one of its first mate's session files) is
// filed as each night files it, then the page asked.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { projectFolder } from "../connectors/llm-sessions/read.ts";
import type { UsageAmount } from "../wire.ts";
import { openAiUsage } from "./db.ts";
import { usageAnswer } from "./usage.ts";
import { FIRST_MATE_HOME, fileFirstMateTurns, readPrompt } from "./warehouse/firstMateTurns.ts";
import { fileInfinitaryUsage } from "./warehouse/infinitaryUsage.ts";
import { fileUsage } from "./warehouse/t3Usage.ts";
import { fileWorkSettings } from "./warehouse/t3Work.ts";

const DAY = "2026-12-16";
const at = (time: string) => Date.parse(`${DAY}T${time}Z`);
const MARK = "\u2063";
const part = (kind: string, words: string) => `${MARK}FIRSTMATE_OP: v1 ${kind}: ${words}`;

describe("crediting Infinitary's calls", () => {
  const folder = mkdtempSync(join(tmpdir(), "made-up-infinitary-credit-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  const data = join(folder, "data");
  const profile = join(folder, "projects");

  const infinitary = () => {
    mkdirSync(data);
    const db = new DatabaseSync(join(data, "firstmate.db"));
    db.exec(`
      CREATE TABLE usage_events (id INTEGER PRIMARY KEY, at INTEGER, task_id TEXT, provider TEXT, model TEXT, account_id TEXT, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER, cost REAL);
      CREATE VIEW v_usage_v1 AS SELECT id, at, task_id, provider, model, 'riley@example.com' AS account_label, input, output, cache_read, cache_write, cost FROM usage_events;
      CREATE TABLE repos (id TEXT, name TEXT);
      CREATE TABLE task_records (id TEXT, key TEXT, repo_id TEXT, repo_dir TEXT, worktree_dir TEXT, created_at INTEGER);
      CREATE TABLE task_events (task_id TEXT, kind TEXT, data_json TEXT);
      CREATE TABLE schedule_runs (tasks TEXT, fired_at INTEGER);
      CREATE TABLE task_sessions (account_id TEXT, device_id TEXT, computer TEXT, last_at INTEGER);
      CREATE TABLE computer_readings (computer_id TEXT, computer_label TEXT, minute INTEGER);
      INSERT INTO repos VALUES ('r1', 'garden'), ('r2', 'orchard');
      INSERT INTO task_records VALUES
        ('0a1b2c3d', 'GAR-1', 'r1', '/home/sample/Projects/garden', '${data}/worktrees/0a1b2c3d', ${at("00:00:00")}),
        ('1b2c3d4e', 'ORC-2', 'r2', '/home/sample/Projects/orchard', '${data}/worktrees/1b2c3d4e', ${at("00:00:00")}),
        ('2c3d4e5f', 'SCR-3', NULL, '${data}/default-workspace', NULL, ${at("00:00:00")}),
        ('3d4e5f60', 'ORC-4', 'r2', '/home/sample/Projects/orchard', NULL, ${at("00:30:00")});
      INSERT INTO task_events VALUES
        ('2c3d4e5f', 'note', '{"origin":{"kind":"automation"}}'),
        ('0a1b2c3d', 'note', '{"origin":{"kind":"captain"}}');
      -- The run made ORC-4, and only started GAR-1, which was waiting already.
      INSERT INTO schedule_runs VALUES ('["3d4e5f60","0a1b2c3d"]', ${at("00:20:00")});
      INSERT INTO task_sessions VALUES
        ('acct-home', 'local', 'the computer where your first mate lives', 2),
        ('acct-away', 'made-up-device', 'Old name', 1),
        ('acct-away', 'made-up-device', 'Riley’s Mac mini', 2);
      INSERT INTO computer_readings VALUES ('', 'iMac', 1);
      INSERT INTO usage_events (at, task_id, provider, model, account_id, input, cache_read, cache_write, output, cost) VALUES
        (${at("01:00:00")}, '0a1b2c3d', 'anthropic-claude', 'claude-opus-5-5', 'acct-away', 1000, 8000, 500, 500, 1),
        (${at("01:10:00")}, '2c3d4e5f', 'anthropic-claude', 'claude-opus-5-5', 'acct-home', 100, 1700, 100, 100, 0.2),
        (${at("01:20:00")}, '3d4e5f60', 'google-antigravity', 'gemini-4-neon', 'acct-home', 200000, 2000000, 0, 10000, NULL),
        (${at("02:01:00")}, 'firstmate', 'anthropic-claude', 'claude-opus-5-5', 'acct-home', 1, 90, 0, 10, 0.4),
        (${at("03:01:00")}, 'firstmate', 'anthropic-claude', 'claude-opus-5-5', 'acct-home', 0, 990, 0, 10, 0.6),
        (${at("04:01:00")}, 'firstmate', 'anthropic-claude', 'claude-opus-5-5', 'acct-home', 0, 40, 0, 10, 0.1);
    `);
    db.close();
  };

  /** The first mate's session: the owner's message about two tasks, a crewmate's report on one while another is open, and a routine look that names none. */
  const session = () => {
    const base = { sessionId: "made-up-first-mate", cwd: join(data, FIRST_MATE_HOME), version: "2.1.300", entrypoint: "sdk-ts" };
    const user = (uuid: string, time: string, content: string) => ({ ...base, type: "user", uuid, timestamp: `${DAY}T${time}Z`, message: { role: "user", content } });
    const reply = (uuid: string, time: string, content: unknown[]) =>
      ({ ...base, type: "assistant", uuid, timestamp: `${DAY}T${time}Z`, message: { id: `m-${uuid}`, model: "claude-opus-5-5", content, usage: { input_tokens: 1, output_tokens: 1 } } });
    const lines = [
      user("u1", "02:00:00", `${part("context", "open: SCR-3")}\n${part("user", "Is GAR-1 done?")}`),
      reply("a1", "02:01:00", [{ type: "text", text: "It is, and the other starts now." }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "start 1b2c3d4e" } }]),
      user("u2", "03:00:00", `${part("context", "open: GAR-1, SCR-3")}\n${part("wake", "ORC-2 reported.")}`),
      reply("a2", "03:01:00", [{ type: "text", text: "Noted." }]),
      user("u3", "04:00:00", `${part("context", "open: GAR-1")}\n${part("wake", "Nothing new. See ABC-99.")}`),
      reply("a3", "04:01:00", [{ type: "text", text: "Nothing to do." }]),
    ];
    const own = join(profile, projectFolder(join(data, FIRST_MATE_HOME)));
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, "made-up-first-mate.jsonl"), lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  };

  infinitary();
  session();
  const core = openAiUsage(":memory:");
  const group = (name: string, more: object = {}) => ({ name, colour: null, shared: false, isDefault: false, opens: true, shown: null, hidden: [], memberColours: {}, projectIds: [], folders: [], ...more });
  fileWorkSettings(core, {
    groups: [group("Work", { isDefault: true }), group("Engine"), group("Upkeep")],
    shareOther: false,
    projects: [{ id: "p-data", name: "made-up", folder }, { id: "p-home", name: "sample", folder: "/home/sample" }, { id: "p-engine", name: "conductor", folder: "/home/sample/Projects/conductor" }],
  });
  fileUsage(core, [{
    at: at("05:00:00"), provider: "claude", model: "claude-opus-5-5", session: "made-up-t3", callId: "made-up-call", input: 300, cacheRead: 0, cacheWrite: 0, output: 0, costUsd: 0.3,
    origin: null, final: true, work: "Work", member: { key: "p-engine", name: "conductor" },
  }], { since: DAY, until: DAY });
  fileInfinitaryUsage(core, data, { now: at("12:00:00") });
  fileFirstMateTurns(core, data, { sources: [{ kind: "claude", account: "infinitary-made-up", root: profile }] });
  const answer = usageAnswer(core, { days: 1, today: DAY, now: at("12:00:00"), infinitaryWork: { folders: { Engine: ["/home/sample/Projects/conductor"] }, firstMate: "Upkeep" } });
  const day = answer.days[0]!;
  const tokens = (split: Record<string, UsageAmount | undefined>) => Object.fromEntries(Object.entries(split).map(([key, amount]) => [key, amount!.tokens]));
  const rows = (name: string) => {
    const members = new Map(answer.workGroups.find((g) => g.name === name)!.members.map((m) => [m.key, m.name]));
    return Object.fromEntries(Object.entries(day.members[name] ?? {}).map(([key, amount]) => [members.get(key), amount.tokens]));
  };

  it("gives a repository its own row, Scratch the tasks of no project, and the first mate's tokens to the tasks its turn names", () => {
    // The owner's turn's 101 go 51 and 50 to garden and orchard, and the report's 1,000 to orchard alone.
    expect(rows("Work")).toEqual({ garden: 10_000 + 51, orchard: 2_210_000 + 50 + 1_000, Scratch: 2_000 });
    expect(rows("Upkeep")).toEqual({ "Infinitary's first mate": 50 });
  });

  it("counts T3's record of a folder the settings name to their kind of work", () => {
    expect(rows("Engine")).toEqual({ conductor: 300 });
    expect(tokens(day.work)).toEqual({ Work: 2_223_101, Engine: 300, Upkeep: 50 });
  });

  it("counts the first mate as direct only in the turn the owner's message started", () => {
    expect(tokens(day.devices)).toEqual({ computerDirect: 101 + 300, computerOrchestrated: 10_000 + 2_000 + 2_210_000 + 1_000 + 50 });
  });

  it("counts the tasks a schedule made as routines, not one it only started", () => {
    expect(tokens(day.processes)).toEqual({ routines: 2_000 + 2_210_000, other: 10_000 + 101 + 1_000 + 50 + 300 });
  });

  it("names the computer each account runs on, the first mate's own by its readings", () => {
    expect(tokens(day.computers)).toEqual({ "Riley’s Mac mini": 10_000, "iMac": 2_213_451 });
    expect(answer.computers).toEqual(["iMac", "Riley’s Mac mini"]);
  });

  it("prices the calls the ledger has no price for at the list price, saying how much is so estimated", () => {
    // 200,000 in at $3 a million, 2,000,000 read from the cache at $0.15 and 10,000 out at $15.
    expect(answer.estimated!.tokens).toBe(2_210_000);
    expect(answer.estimated!.costUsd).toBeCloseTo(1.05);
    expect(day.providers.find((p) => p.provider === "antigravity")!.costUsd).toBeCloseTo(1.05);
  });

  it("splits every token once on each card", () => {
    const sum = (split: Record<string, UsageAmount | undefined>) => Object.values(tokens(split)).reduce((a, b) => a + b, 0);
    expect([day.apps, day.devices, day.processes, day.computers, day.work].map(sum)).toEqual(Array(5).fill(2_223_451));
  });
});

describe("what started a first mate's turn", () => {
  it("is the owner for their words, or their press on a card, in either of Infinitary's framings, and the app otherwise", () => {
    const started = (text: string) => readPrompt(text).captain;
    expect(started(`${part("context", "state")}\n${part("user", "Go on")}`)).toBe(true);
    expect(started(`${part("context", "state\ncaptain_at: 2026-12-16T02:00:00Z")}\n${part("wake", "They chose Merge.")}`)).toBe(true);
    expect(started(`${part("context", "state")}\n${part("wake", "A crewmate reported.")}`)).toBe(false);
    expect(started("[fm-op] context\nstate\n[user]\nGo on")).toBe(true);
    expect(started("[fm-op] context\nstate\n\n[fm-op] A crewmate reported.")).toBe(false);
    expect(started("Go on")).toBe(true);
  });
});
