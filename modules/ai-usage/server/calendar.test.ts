// The module's rows in the calendar: what its imports push (the moments they touched, then the agents' day rows of the
// days they touched, as the host runs its `apply`) is what `rows` would push, so the calendar's drift check finds
// nothing, after an import, a session added, and a session changed so a day loses its last message; the day rows
// count the prompts he sent (no reply of the AI's), on the calendar's days (an orchestrator's wake-up and its
// reply not among them), as the day summaries counted them from the moments before there were day rows; a turn's
// model and a session's characters follow the imports that change them; Claude Code's sessions imported through the
// host are counted so.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDays, calendarDayStart, wallClock } from "life-archive/sdk/server.ts";
import { calendarDays, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import type { AiUsageEvent } from "../events.ts";
import { PROJECT, writeLlmSessionsFixture } from "../fixtures/llm-sessions.ts";
import aiUsage from "../module.ts";
import { imported } from "../testing/imports.ts";
import { AGENT_MESSAGES, everyRow } from "./calendar.ts";
import { AI_USAGE } from "./folders.ts";

let dir: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-ai-usage-calendar-"));
  life = await testingLifeArchive(join(dir, "data"), aiUsage);
});

afterEach(async () => {
  life.close();
  await rm(dir, { recursive: true, force: true });
});

const importOf = (events: AiUsageEvent[]) => imported(life, events);

/** A made-up session in a made-up folder, its prompts and their replies at these times (ms), each prompt the captain's. */
function session(id: string, prompts: ReadonlyArray<{ id: string; at: number }>): AiUsageEvent[] {
  const turns = prompts.flatMap(({ id: turn, at }, i): AiUsageEvent[] => [
    { kind: "llm-turn", id: turn, session: id, role: "prompt", at, chars: 12, line: 4 * i + 1, offset: 400 * i, length: 100 },
    { kind: "llm-turn", id: `${turn}-reply`, session: id, role: "reply", answers: "human", replyTo: turn, at: at + 5_000, endAt: at + 9_000, chars: 40, line: 4 * i + 2, offset: 400 * i + 100, length: 300 },
  ]);
  const ats = prompts.map((p) => p.at);
  return [
    { kind: "device", key: "computer:sample-mac", name: "sample-mac", deviceKind: "computer" },
    { kind: "llm-session", id, entrypoint: "cli", device: "computer:sample-mac", project: "/home/sample/Projects/garden-planner", file: join(dir, "data", `${id}.jsonl`), startedAt: Math.min(...ats), endedAt: Math.max(...ats) + 9_000, bytes: 800 },
    ...turns,
  ];
}

/** The module's rows in the calendar of the kind `kind`. */
const rowsOfKind = (kind: string) => life.archive.calendar.sink.rowsOf(AI_USAGE).filter((row) => row.kind === kind);

/** The module's agents' day rows in the calendar, by day: what each says. */
const dayRows = () => Object.fromEntries(rowsOfKind(AGENT_MESSAGES).map((row) => [row.day, row.summary]));

const at = (text: string) => Date.parse(`${text}+11:00`);

describe("the module's rows in the calendar", () => {
  it("are what its imports pushed, after an import, a session added, and a day that lost its last message", () => {
    importOf(session("made-up-1", [{ id: "p1", at: at("2026-03-01T10:00:00") }, { id: "p2", at: at("2026-03-02T10:00:00") }]));
    expect(life.archive.calendar.drift()).toEqual([]);
    expect(dayRows()).toEqual({ "2026-03-01": { tokens: 0, prompts: 1, clicks: 0 }, "2026-03-02": { tokens: 0, prompts: 1, clicks: 0 } });

    importOf(session("made-up-2", [{ id: "q1", at: at("2026-03-02T15:00:00") }]));
    expect(life.archive.calendar.drift()).toEqual([]);
    expect(dayRows()).toEqual({ "2026-03-01": { tokens: 0, prompts: 1, clicks: 0 }, "2026-03-02": { tokens: 0, prompts: 2, clicks: 0 } });

    // The first session again with its first prompt (and its reply) on the second day: the first loses its last message, and its row.
    importOf(session("made-up-1", [{ id: "p1", at: at("2026-03-02T09:00:00") }, { id: "p2", at: at("2026-03-02T10:00:00") }]));
    expect(life.archive.calendar.drift()).toEqual([]);
    expect(dayRows()).toEqual({ "2026-03-02": { tokens: 0, prompts: 3, clicks: 0 } });
  });

  it("keeps the module's moments under its name, each day row the module's own origin and its day", () => {
    importOf(session("made-up-1", [{ id: "p1", at: at("2026-03-01T10:00:00") }]));
    const rows = everyRow(life.module.db!);
    expect(new Set(rows.map((row) => row.module))).toEqual(new Set([AI_USAGE]));
    expect(rows.filter((row) => row.kind === AGENT_MESSAGES).map((row) => [row.origin, row.nativeId])).toEqual([[AI_USAGE, "2026-03-01"]]);
    expect(rows.filter((row) => row.kind !== AGENT_MESSAGES).map((row) => [row.kind, row.origin, row.nativeId])).toEqual([
      ["llm_session", "claude-code", "made-up-1"], ["llm_prompt", "claude-code", "p1"], ["llm_reply", "claude-code", "p1-reply"],
    ]);
  });
});

describe("the agents' day rows", () => {
  const sessionOf = (id: string, startedAt: number): AiUsageEvent => ({ kind: "llm-session", id, entrypoint: "cli", project: PROJECT, file: join(dir, `${id}.jsonl`), startedAt, endedAt: startedAt + 60_000, bytes: 100 });
  const prompt = (id: string, of: string, when: number, marker?: string): AiUsageEvent =>
    ({ kind: "llm-turn", id, session: of, role: "prompt", at: when, chars: 10, line: 1, offset: 0, length: 10, ...(marker ? { marker } : {}) });
  const reply = (id: string, of: string, when: number, replyTo: string): AiUsageEvent =>
    ({ kind: "llm-turn", id, session: of, role: "reply", answers: "human", replyTo, at: when, chars: 20, line: 2, offset: 0, length: 10 });

  /** The prompts the agents' day rows the calendar holds say, by day. */
  const held = () => Object.fromEntries(rowsOfKind(AGENT_MESSAGES).map((row) => [row.day, row.summary!.prompts]));
  /** The same counted as the day summaries counted them before there were day rows, from the calendar's moments over the days of `days`. */
  const counted = (days: readonly string[]) => Object.fromEntries((life.archive.calendarDb.prepare(
    `WITH d(day, lo, hi) AS (SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(?))
     SELECT d.day AS day, count(*) AS sent
     FROM d JOIN event e ON e.at >= d.lo AND e.at < d.hi
       AND e.kind = 'llm_prompt' AND e.self = 1
     GROUP BY d.day`,
  ).all(JSON.stringify(days.map((day) => [day, calendarDayStart(day), calendarDayStart(addDays(day, 1))]))) as Array<{ day: string; sent: number }>)
    .map((row) => [row.day, row.sent]));
  const DAYS = ["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"];

  it("are kept one a calendar day that has any, as the day summaries counted them, and follow the imports", () => {
    importOf([
      sessionOf("s1", wallClock("2026-03-01", "10:00")),
      prompt("p1", "s1", wallClock("2026-03-01", "10:00")), reply("r1", "s1", wallClock("2026-03-01", "10:01"), "p1"),
      // A wake-up and its reply are the program's, not his; a prompt at two in the morning is the day before's.
      prompt("w1", "s1", wallClock("2026-03-01", "11:00"), "operational"), reply("rw1", "s1", wallClock("2026-03-01", "11:01"), "w1"),
      prompt("p2", "s1", wallClock("2026-03-02", "02:00")),
      sessionOf("s2", wallClock("2026-03-02", "09:00")),
      prompt("q1", "s2", wallClock("2026-03-02", "09:00")),
    ]);
    expect(held()).toEqual({ "2026-03-01": 2, "2026-03-02": 1 });
    expect(held()).toEqual(counted(DAYS));
    // The day row as the module pushes it (it was the core's, its origin `core`, before the module).
    expect(rowsOfKind(AGENT_MESSAGES)[0]).toEqual({
      module: AI_USAGE, origin: AI_USAGE, nativeId: "2026-03-01", shape: "day", kind: AGENT_MESSAGES, subkind: null, at: calendarDayStart("2026-03-01"),
      atEnd: calendarDayStart("2026-03-02"), day: "2026-03-01", self: true, direction: null, size: null, hasContent: true, people: [], facts: {}, summary: { tokens: 0, prompts: 2, clicks: 0 },
    });
    expect(life.archive.calendar.drift()).toEqual([]);

    // An import that changes a session: its one prompt moves a day on, so the day it left, with nothing else, loses its row.
    importOf([sessionOf("s2", wallClock("2026-03-03", "09:00")), prompt("q1", "s2", wallClock("2026-03-03", "09:00")), reply("qr1", "s2", wallClock("2026-03-03", "09:05"), "q1")]);
    expect(held()).toEqual({ "2026-03-01": 2, "2026-03-03": 1 });
    expect(held()).toEqual(counted(DAYS));
    expect(life.archive.calendar.drift()).toEqual([]);

    // An import that adds a session, and one more prompt to the first.
    importOf([sessionOf("s3", wallClock("2026-03-04", "20:00")), prompt("t1", "s3", wallClock("2026-03-04", "20:00")), reply("tr1", "s3", wallClock("2026-03-04", "20:02"), "t1")]);
    importOf([sessionOf("s1", wallClock("2026-03-01", "10:00")), prompt("p3", "s1", wallClock("2026-03-01", "23:00"))]);
    expect(held()).toEqual({ "2026-03-01": 3, "2026-03-03": 1, "2026-03-04": 1 });
    expect(held()).toEqual(counted(DAYS));
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("count Claude Code's sessions the host imported on the calendar's days, as the moments do", async () => {
    const store = join(dir, "claude-projects");
    await writeLlmSessionsFixture(store);
    await life.archive.host.setEnabled("llm-sessions", true);
    await life.archive.importHistory("llm-sessions", store, { settings: { projects: [PROJECT] } });
    expect(life.archive.calendar.drift()).toEqual([]);
    expect(rowsOfKind("llm_session").length).toBe(2);
    expect(rowsOfKind("llm_prompt").length).toBe(5);
    // Four prompts before 06:00 on the 2nd, two of them past midnight, are the 1st's; the 08:00 prompt is the 2nd's.
    // No reply of the AI's is counted.
    const answer = calendarDays(life.reads(), { from: "2026-03-01", to: "2026-03-03" });
    const agents = Object.fromEntries(answer.days.flatMap((day) => {
      const of = day.rows.find((row) => row.module === AI_USAGE && row.kind === AGENT_MESSAGES)?.summary as { prompts: number } | undefined;
      return of ? [[day.day, of.prompts]] : [];
    }));
    expect(agents).toEqual({ "2026-03-01": 4, "2026-03-02": 1 });
    // The same numbers the calendar's own moments give, as the day answer counted them before there were day rows.
    expect(counted(["2026-03-01", "2026-03-02"])).toEqual(agents);
    expect(calendarDays(life.reads(), { from: "2026-03-01", to: "2026-03-02" }).days[0]?.day).toBe("2026-03-01");
  });
});

describe("the calendar after an import changes what an earlier one brought", () => {
  const AT = Date.parse("2026-03-01T10:00:00+11:00");
  const sessionOf = (id: string, model?: string): AiUsageEvent => ({
    kind: "llm-session", id, entrypoint: "cli", project: PROJECT, file: join(dir, `${id}.jsonl`), startedAt: AT, endedAt: AT + 60_000, bytes: 100, ...(model ? { model } : {}),
  });
  const prompt = (id: string, of: string, when: number, model?: string): AiUsageEvent => ({
    kind: "llm-turn", id, session: of, role: "prompt", at: when, chars: 10, line: 1, offset: 0, length: 10, ...(model ? { model } : {}),
  });
  const row = (nativeId: string) => life.archive.calendar.sink.rowsOf(AI_USAGE).find((r) => r.nativeId === nativeId)!;

  it("gives a turn with no model of its own the one its session comes to have", () => {
    importOf([sessionOf("s1"), prompt("p1", "s1", AT)]);
    expect(row("p1").facts.model).toBe("");
    importOf([sessionOf("s1", "made-up-model"), prompt("p1", "s1", AT), prompt("p2", "s1", AT + 1_000, "made-up-model")]);
    expect(row("p1").facts.model).toBe("made-up-model");
    expect(life.archive.calendar.drift()).toEqual([]);
  });

  it("gives a session with no turns no characters, and one with turns theirs", () => {
    importOf([sessionOf("s1"), prompt("p1", "s1", AT), prompt("p2", "s1", AT + 1_000)]);
    importOf([sessionOf("s2")]);
    expect(row("s2").facts.chars).toBeNull();
    expect(row("s1").facts.chars).toBe(20);
    expect(life.archive.calendar.drift()).toEqual([]);
  });
});
