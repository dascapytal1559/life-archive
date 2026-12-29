// The AI usage page's answer, on the testing data's made-up warehouse and T3 records: a session's day is T3's when T3
// has any of it and the archive's own count only when it has none, never both, so a session T3 does not read (another
// profile's) still counts and a session spanning T3's start counts once; and the weekly limits fall into weeks by their
// reset times, a reset used early ending its week, a window longer than a week left out.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { addDays, dayKey, InvalidInputError, setMeta } from "life-archive/sdk/server.ts";
import { writeCrowdT3Usage } from "../fixtures/crowdT3Usage.ts";
import { writeCrowdWarehouse } from "../fixtures/crowdWarehouse.ts";
import { calendarTokens } from "./calendarTokens.ts";
import { INFINITARY_FILED_KEY, openAiUsage, WORK_SETTINGS_KEY } from "./db.ts";
import { fileInfinitaryUsage } from "./warehouse/infinitaryUsage.ts";
import { readClaudeSession } from "./warehouse/claude.ts";
import { fileWorkSettings, readWorkSettings, type T3WorkSettings } from "./warehouse/t3Work.ts";
import { EventWriter } from "./events.ts";
import { fileUsage, readUsageLine, type T3UsageRecord } from "./warehouse/t3Usage.ts";
import { WAREHOUSE_CONNECTOR, type WarehouseSession, type WarehouseTurn } from "./warehouse/types.ts";
import { indexSession } from "./warehouse/warehouse.ts";
import { deviceBand, processBand, readUsageAsk, usageAnswer, weeklyLimits } from "./usage.ts";

const END = Date.parse("2026-11-17T09:00:00Z");
const TODAY = dayKey(END);
const total = (t: { input: number; cacheRead: number; cacheWrite: number; output: number }) => t.input + t.cacheRead + t.cacheWrite + t.output;

describe("the usage over a range", () => {
  const core = openAiUsage(":memory:");
  writeCrowdWarehouse(core, END);
  writeCrowdT3Usage(core, END);
  const answer = usageAnswer(core, { days: 30, today: TODAY, now: END });

  it("has every day of the range, T3's days from its records and the days before from the archive's own count", () => {
    expect(answer.days).toHaveLength(30);
    expect(answer.from).toBe(addDays(TODAY, -29));
    const t3First = (core.prepare("SELECT min(day) AS day FROM llm_t3_usage").get() as { day: string }).day;
    // The made-up Pi calls name OpenAI's or xAI's model, and count in that provider's row.
    const t3Cells = [...new Set(
      (core.prepare("SELECT DISTINCT day, provider, model FROM llm_t3_usage WHERE day >= ?").all(answer.from) as Array<{ day: string; provider: string; model: string }>).map(
        (c) => `${c.day} ${c.provider === "pi" ? (c.model.startsWith("openai-codex/") ? "codex" : "grok") : c.provider}`,
      ),
    )];
    for (const day of answer.days) {
      const claude = day.providers.find((p) => p.provider === "claude");
      if (day.day >= t3First) expect(claude?.source).toBe("t3");
      else if (claude) expect(claude.source).toBe("archive");
      for (const p of day.providers) expect(p.source).toBe(t3Cells.includes(`${day.day} ${p.provider}`) ? "t3" : "archive");
    }
    expect(answer.days.flatMap((d) => d.providers.filter((p) => p.source === "t3").map((p) => `${d.day} ${p.provider}`)).sort()).toEqual([...t3Cells].sort());
    expect(answer.days.some((d) => d.providers.some((p) => p.source === "archive"))).toBe(true);
  });

  it("adds the made-up warehouse's sessions, none of them T3's, to T3's own figures, and adds the providers up from the days", () => {
    const alone = (write: (c: ReturnType<typeof openAiUsage>) => void) => {
      const c = openAiUsage(":memory:");
      write(c);
      return usageAnswer(c, { days: 30, today: TODAY, now: END });
    };
    const t3Only = alone((c) => writeCrowdT3Usage(c, END));
    const warehouseOnly = alone((c) => writeCrowdWarehouse(c, END));
    const cell = (a: typeof answer, day: string, provider: string) => a.days.find((d) => d.day === day)?.providers.find((p) => p.provider === provider);
    for (const day of answer.days) {
      for (const p of day.providers) {
        const parts = [cell(t3Only, day.day, p.provider), cell(warehouseOnly, day.day, p.provider)];
        expect(total(p.tokens)).toBe(parts.reduce((n, c) => n + (c ? total(c.tokens) : 0), 0));
        expect(p.costUsd ?? 0).toBeCloseTo(parts.reduce((n, c) => n + (c?.costUsd ?? 0), 0), 6);
      }
    }
    for (const provider of answer.providers) {
      const cells = answer.days.flatMap((d) => d.providers.filter((p) => p.provider === provider.provider));
      expect(total(provider.tokens)).toBe(cells.reduce((n, p) => n + total(p.tokens), 0));
      expect(provider.t3Days + provider.archiveDays).toBe(cells.length);
    }
    expect(answer.providers[0]!.provider).toBe("claude");
    expect(answer.t3.records).toBeGreaterThan(0);
  });

  it("splits each day by T3's device and process labels, every token of it once, the archive's own count the computer's and Direct", () => {
    const sum = (split: Record<string, { tokens: number; costUsd: number } | undefined>) => Object.values(split).reduce((n, a) => n + (a?.tokens ?? 0), 0);
    for (const day of answer.days) {
      const tokens = day.providers.reduce((n, p) => n + total(p.tokens), 0);
      expect(sum(day.devices)).toBe(tokens);
      expect(sum(day.processes)).toBe(tokens);
      const cost = day.providers.reduce((n, p) => n + (p.costUsd ?? 0), 0);
      expect(Object.values(day.devices).reduce((n, a) => n + (a?.costUsd ?? 0), 0)).toBeCloseTo(cost, 6);
      if (day.providers.length > 0 && day.providers.every((p) => p.source === "archive")) {
        expect(Object.keys(day.devices)).toEqual(["computerDirect"]);
        expect(Object.keys(day.processes)).toEqual(["other"]);
      }
    }
    const bands = (of: "devices" | "processes") => [...new Set(answer.days.flatMap((d) => Object.keys(d[of])))].sort();
    expect(bands("devices")).toEqual(["computerDirect", "computerOrchestrated", "phoneDirect", "phoneOrchestrated"]);
    expect(bands("processes")).toEqual(["incident", "journal", "other", "routines"]);
  });

  it("splits each day by T3's kinds of work, the shared one spread over the others and none lost, the archive's own count Other", () => {
    for (const day of answer.days) {
      const tokens = day.providers.reduce((n, p) => n + total(p.tokens), 0);
      const cost = day.providers.reduce((n, p) => n + (p.costUsd ?? 0), 0);
      expect(Object.values(day.work).reduce((n, a) => n + a.tokens, 0)).toBeCloseTo(tokens, 3);
      expect(Object.values(day.work).reduce((n, a) => n + a.costUsd, 0)).toBeCloseTo(cost, 6);
      if (day.providers.length > 0 && day.providers.every((p) => p.source === "archive")) expect(Object.keys(day.work)).toEqual([""]);
    }
    expect(answer.workGroups.map(({ name, colour }) => ({ name, colour }))).toEqual([{ name: "Tooling", colour: null }, { name: "Writing", colour: null }, { name: "Coordination", colour: null }]);
    // Coordination is shared: spread over Tooling and Writing, it has no part of its own.
    expect([...new Set(answer.days.flatMap((d) => Object.keys(d.work)))].sort()).toEqual(["", "Tooling", "Writing"]);
  });

  it("spreads a shared kind of work over the others by their own usage that day, or by theirs over the range on a day they have none", () => {
    const c = openAiUsage(":memory:");
    const group = (name: string, shared: boolean) => ({ name, colour: null, shared, opens: false, shown: null, hidden: [], memberColours: {} });
    setMeta(c, WORK_SETTINGS_KEY, JSON.stringify({ groups: [group("Tooling", false), group("Writing", false), group("Coordination", true)], shareOther: false }));
    const busy = "2026-11-15", quiet = "2026-11-16";
    let n = 0;
    const call = (day: string, work: string | null, tokens: number): T3UsageRecord => ({
      at: Date.parse(`${day}T01:00:00Z`) + n * 60_000, provider: "claude", model: null, session: "made-up-shared", callId: `made-up-shared-${n++}`,
      input: tokens, cacheRead: 0, cacheWrite: 0, output: 0, costUsd: tokens / 1_000, origin: null, final: true, work,
    });
    fileUsage(c, [call(busy, "Tooling", 300), call(busy, "Writing", 100), call(busy, "Coordination", 80), call(busy, null, 20), call(quiet, "Coordination", 40)], { since: busy, until: quiet });
    const days = usageAnswer(c, { days: 3, today: TODAY, now: END }).days;
    const work = (day: string) => Object.fromEntries(Object.entries(days.find((d) => d.day === day)!.work).map(([key, a]) => [key, [a.tokens, a.costUsd]]));
    // The busy day: Coordination's 80 goes 3 to 1 as Tooling's 300 and Writing's 100; Other keeps its own 20 and takes none.
    expect(work(busy)).toEqual({ Tooling: [360, expect.closeTo(0.36, 9)], Writing: [120, expect.closeTo(0.12, 9)], "": [20, expect.closeTo(0.02, 9)] });
    // The quiet day has Coordination alone: its 40 goes 3 to 1 as Tooling's and Writing's over the range.
    expect(work(quiet)).toEqual({ Tooling: [30, expect.closeTo(0.03, 9)], Writing: [10, expect.closeTo(0.01, 9)] });
  });

  it("opens each kind of work that opens into its members, one row a name, hidden and coloured as T3's settings say, adding up to it", () => {
    const [tooling, writing, coordination] = answer.workGroups;
    // Tooling's two projects named Lantern are one row; its scripts folder counts to it with no row of its own.
    expect(tooling!.members).toEqual([
      { key: "project-harbor", name: "Harbor", colour: "#2f9e8f", hidden: false },
      { key: "project-lantern", name: "Lantern", colour: null, hidden: false },
      { key: "folder:~/work/scripts", name: "scripts", colour: null, hidden: true },
    ]);
    expect(writing!.members.map((m) => m.name)).toEqual(["Essays", "letters"]);
    // Shared, it does not open.
    expect(coordination!.members).toEqual([]);
    for (const day of answer.days) {
      for (const [group, rows] of Object.entries(day.members)) {
        expect(Object.values(rows).reduce((n, a) => n + a.tokens, 0)).toBeCloseTo(day.work[group]!.tokens, 3);
        expect(Object.values(rows).reduce((n, a) => n + a.costUsd, 0)).toBeCloseTo(day.work[group]!.costUsd, 6);
      }
      // The days before T3's export named members are opened by the members' usage over the range.
      if (day.work.Tooling) expect(Object.keys(day.members.Tooling ?? {})).not.toEqual([]);
    }
    expect(answer.days.some((d) => d.members.Tooling?.["project-lantern-web"])).toBe(false);
  });

  it("carries T3's notes for the chart, as the night kept them", () => {
    expect(answer.annotations.map((a) => a.label)).toEqual(["New routine", "Faster model +"]);
    expect(answer.annotations[1]).toEqual({ date: addDays(TODAY, -7), label: "Faster model +", logo: "t3" });
  });

  it("names a kind of work a record has that T3's settings no longer do after theirs, in no colour of its own", () => {
    const c = openAiUsage(":memory:");
    writeCrowdT3Usage(c, END);
    const at = END - 3_600_000;
    fileUsage(c, [{ at, provider: "claude", model: null, session: "made-up-retired", callId: "made-up-retired-call", input: 1, cacheRead: 0, cacheWrite: 0, output: 0, costUsd: 0, origin: null, final: true, work: "Retired" }], { since: dayKey(at), until: dayKey(at) });
    const a = usageAnswer(c, { days: 7, today: TODAY, now: END });
    expect(a.workGroups.map((g) => g.name)).toEqual(["Tooling", "Writing", "Coordination", "Retired"]);
    // Its own token, and its share of the shared group's that day, as any group neither shared nor Other gets.
    expect(a.days.find((d) => d.day === dayKey(at))?.work.Retired?.tokens).toBeGreaterThan(1);
  });

  it("reads a label T3 did not give as T3 does: the computer's, typed there, and Direct", () => {
    expect(deviceBand("phone", "orchestrated")).toBe("phoneOrchestrated");
    expect(deviceBand("phone", null)).toBe("phoneDirect");
    expect(deviceBand(null, null)).toBe("computerDirect");
    expect(deviceBand("watch", "direct")).toBe("computerDirect");
    expect(processBand("journal")).toBe("journal");
    expect(processBand(null)).toBe("other");
    expect(processBand("bedtime")).toBe("other");
  });

  it("asks for a range of 1 to 366 days, 30 when not said", () => {
    expect(readUsageAsk(new URLSearchParams())).toEqual({ days: 30 });
    expect(readUsageAsk(new URLSearchParams("days=7"))).toEqual({ days: 7 });
    expect(() => readUsageAsk(new URLSearchParams("days=0"))).toThrow(InvalidInputError);
    expect(() => readUsageAsk(new URLSearchParams("days=week"))).toThrow(InvalidInputError);
  });
});

describe("a session counted once, by T3 where T3 has it", () => {
  // Melbourne, the tests' zone: 01:00 UTC is midday.
  const BEFORE = "2026-11-15", AFTER = "2026-11-16";
  const reply = { input: 1_000, output: 100, cacheRead: 600, cacheWrite: 100 };
  /** As T3 counts the reply: its input without the cached. */
  const replyAsT3 = 300 + 600 + 100 + 100;

  const filled = (more: (spanning: WarehouseSession) => WarehouseSession[] = () => []) => {
    const core = openAiUsage(":memory:");
    const t3 = readUsageLine(JSON.stringify({ at: `${AFTER}T01:00:00Z`, provider: "claude", model: "claude-opus-5-5", sessionId: "made-up-spanning", tokens: { input: 5, cacheRead: 5_000, cacheWrite: 50, output: 500 }, costUsd: 0.2, origin: null, final: true })) as T3UsageRecord;
    fileUsage(core, [t3], { since: AFTER, until: AFTER });
    const sessions: WarehouseSession[] = [];
    const session = (id: string, days: string[], facts: WarehouseSession["facts"], costUsd?: number) => {
      const turns: WarehouseTurn[] = days.flatMap((day, i) => [
        { kind: "llm-turn" as const, id: `${id}-p${i}`, session: id, role: "prompt" as const, at: Date.parse(`${day}T01:00:00Z`), chars: 10, line: i * 2 + 1, offset: 0, length: 1 },
        { kind: "llm-turn" as const, id: `${id}-r${i}`, session: id, role: "reply" as const, answers: "human" as const, replyTo: `${id}-p${i}`, at: Date.parse(`${day}T01:05:00Z`), model: "claude-opus-5-5", chars: 10, toolCalls: 0, line: i * 2 + 2, offset: 0, length: 1, tokens: reply },
      ]);
      sessions.push({
        origin: "claude-code", turns, images: 0, toolCalls: 0, facts, costUsd,
        event: { kind: "llm-session", id, entrypoint: "cli", project: "/home/sample", file: `/home/sample/.made-up/${id}.jsonl`, model: "claude-opus-5-5", startedAt: turns[0]!.at, endedAt: turns.at(-1)!.at, bytes: 1000 },
      });
    };
    // A session T3 began keeping halfway through, its subagent on T3's day, and another profile's session T3 does not
    // read; each with the whole session's cost as Claude Code wrote it down, on the day it began.
    session("made-up-spanning", [BEFORE, AFTER], { account: "claude" }, 0.5);
    session("made-up-spanning/agent-1", [AFTER], { account: "claude", parent: "made-up-spanning", subagent: true }, 0.03);
    session("made-up-other-profile", [AFTER], { account: "second" }, 0.07);
    sessions.push(...more(sessions[0]!));
    const source = Number(core.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'made-up', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
    const writer = new EventWriter(core, "claude-code", source, {});
    writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
    for (const s of sessions) indexSession(core, writer, s, "computer:sample-mac");
    return core;
  };
  const answer = (core = filled()) => usageAnswer(core, { days: 3, today: "2026-11-17", now: Date.parse("2026-11-17T01:00:00Z") });

  it("counts a Claude session that only repeats another's turns in the other alone, on the page and on the calendar", () => {
    // Gone on with under an id T3 has nothing of: Claude Code writes the first's turns into the new file again, by their own ids.
    const id = "made-up-resumed";
    const core = filled((first) => [{ ...first, event: { ...first.event, id }, costUsd: undefined, tokens: reply, turns: first.turns.map((turn) => ({ ...turn, session: id })) }]);
    const once = replyAsT3 + (5 + 5_000 + 50 + 500) + replyAsT3;
    expect(answer(core).days.flatMap((d) => d.providers).reduce((sum, p) => sum + total(p.tokens), 0)).toBe(once);
    expect([...calendarTokens(core).values()].reduce((sum, tokens) => sum + tokens, 0)).toBe(once);
  });

  // "no call twice" (usage.ts): a resumed session's file keeps the first's id on the lines it copies, and T3 files the calls there.
  it("counts no reply a resumed Claude session copied from a session T3 has, when the copy is the one the index keeps", () => {
    const lines = [
      { type: "user", uuid: "made-up-u", message: { role: "user", content: "Add the huts." }, origin: { kind: "human" } },
      { type: "assistant", uuid: "made-up-a", message: { id: "made-up-m", model: "claude-opus-5-5", content: [{ type: "text", text: "Added." }], usage: { input_tokens: 900, output_tokens: 70 } } },
    ].map((line) => JSON.stringify({ ...line, sessionId: "made-up-spanning", cwd: "/home/sample/trail-map", timestamp: `${AFTER}T01:00:00Z` }));
    const copy = readClaudeSession("made-up-resumed.jsonl", Buffer.from(`${lines.join("\n")}\n`), { account: "claude", tally: () => {} }) as WarehouseSession;
    const without = filled();
    const core = filled(() => [copy]);
    expect(answer(core).days).toEqual(answer(without).days);
    expect(calendarTokens(core)).toEqual(calendarTokens(without));
  });

  it("takes the warehouse's count before T3's start, T3's after, and adds the sessions T3 does not read", () => {
    const a = answer();
    const claude = (day: string) => a.days.find((d) => d.day === day)!.providers.find((p) => p.provider === "claude")!;
    expect(claude(BEFORE)).toMatchObject({ source: "archive" });
    expect(total(claude(BEFORE).tokens)).toBe(replyAsT3);
    expect(claude(AFTER)).toMatchObject({ source: "t3" });
    expect(total(claude(AFTER).tokens)).toBe(5 + 5_000 + 50 + 500 + replyAsT3);
    expect(a.providers.find((p) => p.provider === "claude")).toMatchObject({ sessions: 2, t3Days: 1, archiveDays: 1 });
  });

  it("prices a session T3 has on any day by T3 alone, never adding the cost the tool wrote down for the whole of it", () => {
    const a = answer();
    const claude = (day: string) => a.days.find((d) => d.day === day)!.providers.find((p) => p.provider === "claude")!;
    expect(claude(BEFORE).costUsd).toBeNull();
    expect(claude(AFTER).costUsd).toBeCloseTo(0.2 + 0.07, 6);
    expect(a.providers.find((p) => p.provider === "claude")!.costUsd).toBeCloseTo(0.27, 6);
  });
});

// The captain's ask, 15 December 2026: "I want my life archives usage tab to S summarize it", T3 Code's and
// Infinitary's, and "replace [Pi] with the underlying models(providers)".
describe("Infinitary's usage, from its ledger", () => {
  const BEFORE = "2026-11-15", AFTER = "2026-11-16";
  const data = "/made/up/data";

  /** A made-up data folder of Infinitary's: its ledger's published view over what it reads, and one task's folders. */
  const infinitary = () => {
    const folder = mkdtempSync(join(tmpdir(), "made-up-infinitary-"));
    const db = new DatabaseSync(join(folder, "firstmate.db"));
    db.exec(`
      CREATE TABLE usage_events (id INTEGER PRIMARY KEY, at INTEGER, task_id TEXT, provider TEXT, model TEXT, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER, cost REAL);
      CREATE VIEW v_usage_v1 AS SELECT *, 'riley@example.com' AS account_label FROM usage_events;
      CREATE TABLE repos (id TEXT, name TEXT);
      CREATE TABLE task_records (id TEXT, repo_id TEXT, repo_dir TEXT, worktree_dir TEXT);
      INSERT INTO repos VALUES ('made-up-repo', 'conductor');
      INSERT INTO task_records VALUES ('made-up-task', 'made-up-repo', '/made/up/Conductor', '${data}/worktrees/made-up-task');
    `);
    const call = db.prepare("INSERT INTO usage_events (at, task_id, provider, model, input, cache_read, cache_write, output, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const at = (time: string) => Date.parse(`${AFTER}T${time}Z`);
    call.run(at("01:00:00"), "made-up-task", "anthropic-claude", "claude-opus-5-5", 10, 100, 0, 5, 0.5);
    call.run(at("02:00:00"), "firstmate", "openai-codex", "gpt-6.3-astra", 20, 200, 0, 7, 0.25);
    // The same call as T3's record, a minute apart.
    call.run(at("03:01:00"), "made-up-task", "anthropic-claude", "claude-opus-5-5", 5, 5_000, 50, 500, 0.2);
    db.close();
    return folder;
  };

  const answer = () => {
    const core = openAiUsage(":memory:");
    const t3 = readUsageLine(JSON.stringify({ at: `${AFTER}T03:00:00Z`, provider: "claude", model: "claude-opus-5-5", sessionId: "made-up-t3", tokens: { input: 5, cacheRead: 5_000, cacheWrite: 50, output: 500 }, costUsd: 0.2, origin: null, final: true })) as T3UsageRecord;
    fileUsage(core, [t3], { since: AFTER, until: AFTER });
    const settings = readWorkSettings(JSON.stringify({ usageWorkGroups: [{ name: "Tooling", default: true }, { name: "Writing" }, { name: "Upkeep" }] })) as T3WorkSettings;
    fileWorkSettings(core, settings);
    const source = Number(core.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'made-up', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
    const session = (origin: "claude-code" | "pi", id: string, project: string, model: string, days: string[], account: string, costUsd: number) => {
      const turns: WarehouseTurn[] = days.flatMap((day, i) => [
        { kind: "llm-turn" as const, id: `${id}-p${i}`, session: id, role: "prompt" as const, at: Date.parse(`${day}T01:00:00Z`), chars: 10, line: i * 2 + 1, offset: 0, length: 1 },
        { kind: "llm-turn" as const, id: `${id}-r${i}`, session: id, role: "reply" as const, answers: "human" as const, replyTo: `${id}-p${i}`, at: Date.parse(`${day}T01:05:00Z`), model, chars: 10, toolCalls: 0, line: i * 2 + 2, offset: 0, length: 1, tokens: { input: 1_000, output: 100, cacheRead: 600, cacheWrite: 100 } },
      ]);
      const writer = new EventWriter(core, origin, source, {});
      writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
      indexSession(core, writer, { origin, turns, images: 0, toolCalls: 0, facts: { account }, costUsd, event: { kind: "llm-session", id, entrypoint: "cli", project, file: `/home/sample/.made-up/${id}.jsonl`, model, startedAt: turns[0]!.at, endedAt: turns.at(-1)!.at, bytes: 1000 } }, "computer:sample-mac");
    };
    // An Infinitary session begun before its ledger, and the Pi CLI's own on xAI's model.
    session("claude-code", "made-up-infinitary", `${data}/worktrees/made-up-task`, "claude-opus-5-5", [BEFORE, AFTER], "infinitary-made-up", 3);
    session("pi", "made-up-pi", "/home/sample", "grok-4.7", [AFTER], "pi", 0.2);
    const folder = infinitary();
    try {
      fileInfinitaryUsage(core, folder, { now: Date.parse(`${AFTER}T12:00:00Z`) });
    } finally {
      rmSync(folder, { recursive: true });
    }
    // The stand-in folder held the database; its sessions ran under the made-up one.
    setMeta(core, INFINITARY_FILED_KEY, JSON.stringify({ data, filedAt: Date.parse(`${AFTER}T12:00:00Z`) }));
    return usageAnswer(core, { days: 3, today: "2026-11-17", now: Date.parse("2026-11-17T01:00:00Z"), infinitaryWork: { folders: { Writing: ["/made/up/conductor"] }, firstMate: "Upkeep" } });
  };

  it("counts each call once, by app, the Pi CLI's in its model's provider and Infinitary's where its task's folder places them", () => {
    const a = answer();
    const day = (at: string) => a.days.find((d) => d.day === at)!;
    const tokens = (at: string) => Object.fromEntries(day(at).providers.map((p) => [p.provider, [p.source, total(p.tokens)]]));
    const amounts = (split: Record<string, { tokens: number } | undefined>) => Object.fromEntries(Object.entries(split).map(([key, amount]) => [key, amount!.tokens]));
    // Before the ledger starts, Infinitary's session file counts: 1,100 tokens and half its cost, the other half being the ledger's time.
    expect(tokens(BEFORE)).toEqual({ claude: ["archive", 1_100] });
    expect(day(BEFORE).providers[0]!.costUsd).toBeCloseTo(1.5);
    expect(amounts(day(BEFORE).apps)).toEqual({ infinitary: 1_100 });
    expect(amounts(day(BEFORE).work)).toEqual({ Writing: 1_100 });
    // After it, the ledger's calls, but the one T3 has too: the session file's reply is not counted again.
    expect(tokens(AFTER)).toEqual({ claude: ["t3", 5_555 + 115], codex: ["infinitary", 227], grok: ["archive", 1_100] });
    expect(amounts(day(AFTER).apps)).toEqual({ t3: 5_555, infinitary: 342, elsewhere: 1_100 });
    expect(amounts(day(AFTER).devices)).toEqual({ computerDirect: 5_555 + 227 + 1_100, computerOrchestrated: 115 });
    expect(amounts(day(AFTER).work)).toEqual({ "": 5_555 + 1_100, Writing: 115, Upkeep: 227 });
    expect(a.providers.find((p) => p.provider === "claude")!.sessions).toBe(2);
  });
});

describe("the weekly limits", () => {
  const H = 3_600_000;
  const week = 7 * 24 * H;

  it("are each account's weekly windows, week by week, the session window left out", () => {
    const core = openAiUsage(":memory:");
    writeCrowdT3Usage(core, END);
    const limits = weeklyLimits(core, END);
    expect(limits.map((a) => [a.provider, a.account, a.windows.map((w) => w.window)])).toEqual([
      ["claudeAgent", "riley@example.com", ["seven_day", "seven_day_fable"]],
      ["codex", "riley.codex@example.com", ["primary"]],
    ]);
    const weeks = limits[0]!.windows[0]!.weeks;
    expect(weeks).toHaveLength(5);
    expect(weeks.slice(0, 4).map((w) => w.peak)).toEqual([62, 88, 100, 74]);
    for (const w of weeks) expect(w.end - w.start).toBe(week);
  });

  it("take a reset time that moves by less than minutes as the same week, and a new one as a new week", () => {
    const core = openAiUsage(":memory:");
    const insert = core.prepare("INSERT INTO llm_t3_limit (at, provider, instance, account, window, kind, label, used_percent, resets_at, window_minutes) VALUES (?, 'claudeAgent', 'claude', 'riley@example.com', 'seven_day', 'weekly', 'Weekly', ?, ?, 10080)");
    const resets = END + 3 * 24 * H;
    insert.run(END - 10 * H, 40, resets);
    insert.run(END - 9 * H, 45, resets + 499);
    // A reset used: the week starts again, from 0, with a new reset time a week on.
    insert.run(END - 2 * H, 0, END - 2 * H + week);
    insert.run(END - 1 * H, 5, END - 2 * H + week);
    const [{ weeks }] = weeklyLimits(core, END)[0]!.windows;
    expect(weeks.map((w) => [w.peak, w.points.length])).toEqual([[45, 2], [5, 2]]);
    expect(weeks[0]!.end).toBe(END - 2 * H);
  });

  it("leave out a window longer than a week, which no week's curve can draw", () => {
    const core = openAiUsage(":memory:");
    const insert = core.prepare("INSERT INTO llm_t3_limit (at, provider, instance, account, window, kind, label, used_percent, resets_at, window_minutes) VALUES (?, 'claudeAgent', 'claude', 'riley@example.com', ?, 'weekly', ?, 40, ?, ?)");
    insert.run(END - H, "seven_day", "Weekly", END + 3 * 24 * H, 10080);
    insert.run(END - H, "thirty_day", "Monthly", END + 20 * 24 * H, 30 * 24 * 60);
    expect(weeklyLimits(core, END)[0]!.windows.map((w) => w.window)).toEqual(["seven_day"]);
  });
});
