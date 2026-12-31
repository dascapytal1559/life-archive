// The llm-sessions connector over Claude Code's profiles (CLAUDE_PROFILES_DIR, here its `profiles` setting), where an
// orchestrator such as FirstMate runs in T3: its own session there is read live, T3's Agent SDK runs and all, and counted
// in the calendar's agent messages both ways; a worker's session in the same folder (begun by FirstMate's launch brief)
// and a headless helper T3 does not run are left out; and a session the LLM warehouse indexed first is taken over, its
// turns as the warehouse read them (a reply of tools alone among them) gone, the connector's in their place. And how it
// goes on reading them once FirstMate's records are saved in the archive and its home is gone.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { transaction } from "life-archive/sdk/server.ts";
import { calendarDays, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import aiUsage from "../module.ts";
import { AGENT_MESSAGES } from "../server/calendar.ts";
import { EventWriter } from "../server/events.ts";
import { WAREHOUSE_CONNECTOR } from "../server/warehouse/types.ts";
import { indexSession } from "../server/warehouse/warehouse.ts";
import { saveRecords } from "../server/warehouse/saveRecords.ts";
import { savedRecords } from "../server/warehouse/savedRecords.ts";
import { configuredReading, projectFolder } from "./llm-sessions/read.ts";

const HOME = "/home/sample/Projects/firstmate";
const MAIN = "0a1b2c3d-0000-4000-8000-0000000000a1";
const WORKER = "0a1b2c3d-0000-4000-8000-0000000000a2";
const HELPER = "0a1b2c3d-0000-4000-8000-0000000000a3";
const at = (time: string) => new Date(Date.parse(`${time}+11:00`)).toISOString();

type Entry = Record<string, unknown>;

/** A session's lines, as a newer Claude Code writes them for T3: prompts by promptSource "sdk", no origin. */
function lines(id: string, entrypoint: string, write: (prompt: (time: string, text: string) => void, said: (time: string, block: Entry) => void) => void): string {
  const out: Entry[] = [];
  let n = 0;
  const base = (time: string) => ({ isSidechain: false, cwd: HOME, sessionId: id, entrypoint, version: "2.1.300", timestamp: at(time), uuid: `${id.slice(-2)}-${n++}` });
  write(
    (time, text) => out.push({ ...base(time), type: "user", promptSource: "sdk", message: { role: "user", content: text } }),
    (time, block) => out.push({ ...base(time), type: "assistant", message: { model: "claude-opus-5-5", role: "assistant", content: [block] } }),
  );
  return out.map((line) => `${JSON.stringify(line)}\n`).join("");
}

describe("the llm-sessions connector over Claude Code's profiles", () => {
  let dir: string;
  let life: TestingLifeArchive;
  let db: DatabaseSync;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "life-archive-profiles-"));
    const profiles = join(dir, "claude-profiles");
    const folderOf = async (profile: string) => {
      const folder = join(profiles, profile, "projects", projectFolder(HOME));
      await mkdir(folder, { recursive: true });
      return folder;
    };
    // FirstMate's own thread, run by T3 through the Agent SDK: his two prompts (the second answered by tools alone) and a wake-up.
    await writeFile(join(await folderOf("first"), `${MAIN}.jsonl`), lines(MAIN, "sdk-ts", (prompt, said) => {
      prompt("2026-03-05T09:00:00", "Plan the picnic route along the river.");
      said("2026-03-05T09:00:03", { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } });
      said("2026-03-05T09:00:05", { type: "text", text: "Start at the boathouse." });
      prompt("2026-03-05T09:10:00", "And tidy the map folder.");
      said("2026-03-05T09:10:03", { type: "tool_use", id: "t2", name: "Bash", input: { command: "ls" } });
      prompt("2026-03-05T09:20:00", "FIRSTMATE_OP: v1 status: a worker reported");
      said("2026-03-05T09:20:02", { type: "text", text: "Noted." });
    }));
    // A worker FirstMate began in its own folder, under another profile: its launch brief, then its work.
    await writeFile(join(await folderOf("third"), `${WORKER}.jsonl`), lines(WORKER, "t3-code", (prompt, said) => {
      prompt("2026-03-05T10:00:00", "FIRSTMATE_OP: v1 launch-brief: a made-up task");
      said("2026-03-05T10:00:05", { type: "text", text: "Starting the task." });
      prompt("2026-03-05T10:30:00", "Keep going.");
      said("2026-03-05T10:30:05", { type: "text", text: "Done." });
    }));
    // A helper run through the Agent SDK with nobody at it: T3 does not run it.
    await writeFile(join(await folderOf("first"), `${HELPER}.jsonl`), lines(HELPER, "sdk-ts", (prompt, said) => {
      prompt("2026-03-05T11:00:00", "Summarise the status files.");
      said("2026-03-05T11:00:05", { type: "text", text: "All quiet." });
    }));
    // T3's record of the sessions it runs: FirstMate's thread and the worker's.
    const t3File = join(dir, "t3.sqlite");
    const t3 = new DatabaseSync(t3File);
    t3.exec("CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id TEXT, thread_id TEXT, payload_json TEXT)");
    for (const [session, thread] of [[MAIN, "thread-main"], [WORKER, "thread-worker"]]) {
      t3.prepare("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?)").run(`p-${thread}`, thread, JSON.stringify({ nativeThreadRef: { nativeId: session } }));
    }
    t3.close();
    vi.stubEnv("T3_CODE_STATE", t3File);
    vi.stubEnv("FIRSTMATE_HOME", join(dir, "firstmate-home"));

    life = await testingLifeArchive(join(dir, "data"), aiUsage);
    const { archive } = life;
    db = life.module.db!;
    // The warehouse indexed FirstMate's thread first, as it did before the connector read the profiles: a prompt it
    // read its own way and a reply of tools alone among its turns.
    transaction(db, () => {
      const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('llm', ?, 'app-db', 'test', 0, 0, 'ok')").run(WAREHOUSE_CONNECTOR).lastInsertRowid);
      const writer = new EventWriter(db, "claude-code", source, {});
      writer.device({ kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" });
      const turn = (id: string, role: "prompt" | "reply", time: string, extra = {}) =>
        ({ kind: "llm-turn" as const, id, session: MAIN, role, at: Date.parse(at(time)), chars: 10, line: 1, offset: 0, length: 1, ...extra });
      indexSession(db, writer, {
        origin: "claude-code", images: 0, toolCalls: 1, facts: { account: "first" },
        event: { kind: "llm-session", id: MAIN, entrypoint: "sdk-ts", project: HOME, file: "/made-up.jsonl", startedAt: Date.parse(at("2026-03-05T09:00:00")), endedAt: Date.parse(at("2026-03-05T09:20:02")), bytes: 1 },
        turns: [turn("stray-prompt", "prompt", "2026-03-05T08:59:00"), turn("stray-reply", "reply", "2026-03-05T09:10:03", { answers: "human", replyTo: "stray-prompt", toolCalls: 1 })],
      }, "computer:sample-mac");
    });
    await mkdir(join(dir, "claude-projects"));
    await archive.host.setEnabled("llm-sessions", true);
    await archive.importHistory("llm-sessions", join(dir, "claude-projects"), { settings: { projects: [HOME], profiles } });
  });

  afterAll(async () => {
    life.close();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it("reads FirstMate's own thread from its profile, takes it over from the warehouse, and leaves the worker and the helper out", () => {
    const sessions = db.prepare("SELECT native_id FROM event WHERE kind = 'llm_session' ORDER BY native_id").all() as Array<{ native_id: string }>;
    expect(sessions.map((s) => s.native_id)).toEqual([MAIN]);
    const turns = db.prepare("SELECT native_id, kind, subkind, self FROM event WHERE detail = 'llm_turn' ORDER BY at").all();
    // The warehouse's own turns are gone; the connector's: his two prompts, the reply in words to the first (the
    // second's, tools alone, is none), the wake-up and its reply.
    expect(turns.map((t) => (t as { native_id: string }).native_id)).not.toContain("stray-prompt");
    expect(turns.map((t) => { const { kind, subkind, self } = t as { kind: string; subkind: string | null; self: number }; return [kind, subkind, self]; })).toEqual([
      ["llm_prompt", null, 1], ["llm_reply", "human", 0], ["llm_prompt", null, 1], ["llm_prompt", "operational", 0], ["llm_reply", "human", 0],
    ]);
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("counts his messages with FirstMate there both ways", () => {
    const [day] = calendarDays(life.reads(), { from: "2026-03-05", to: "2026-03-06" }).days;
    expect(day?.rows.find((row) => row.kind === AGENT_MESSAGES)?.summary).toEqual({ tokens: 0, prompts: 2, clicks: 0 });
  });

  // The archive keeps FirstMate's labels once its home is gone (savedRecords.ts), under a server that
  // read its sessions before they were saved: a worker's launch brief, known only by its record, would come in as his own words.
  it("reads the records once they are saved, in a server that read FirstMate's home before", () => {
    const home = join(dir, "firstmate-home");
    const inbox = join(home, "state", "operational-inbox");
    mkdirSync(inbox, { recursive: true });
    writeFileSync(join(inbox, "0305-ab.msg"), "FIRSTMATE_OP: v1 launch-brief: a made-up task");
    const doorbell = `: Firstmate operational input waiting: read '${join(inbox, "0305-ab.msg")}' and handle it`;
    const marker = () => configuredReading(savedRecords(join(dir, "data"))).classify!(doorbell);
    expect(marker()).toBe("launch-brief");
    saveRecords({ dataDir: join(dir, "data"), t3File: null, firstmateHome: home });
    rmSync(home, { recursive: true });
    expect(marker()).toBe("launch-brief");
  });
});
