// The module's commands of `npm run archive` (commands.ts: events, event-content), run as the captain runs them, in the
// test's own process (runArchive) and one, a reader's read, as a process of its own of the core's CLI, on a made-up
// archive's folder (--data): Claude Code's sessions imported into the
// event index, a day's events listed with no word of them, and their text read only into the trail of content reads,
// with the reader and his words, redacted or not, an agent's latest session among them.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { PROJECT, TEXTS, writeLlmSessionsFixture } from "../fixtures/llm-sessions.ts";
import { ARCHIVE_COMMAND } from "life-archive/sdk/server.ts";
import { runArchive } from "life-archive/sdk/testing.ts";


let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "ai-usage-cli-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});


/** A command in the test's own process (runArchive), no reader named; the reader's read below is a process of its own, for the entry's own work. */
const archive = (...args: string[]) => runArchive([...args, "--data", dataDir], { env: { LIFE_ARCHIVE_READER: "" } });

it("imports the captain's LLM sessions into the event index, lists a day's events, and reads their text only into the trail", async () => {
  const store = join(dataDir, "claude-projects");
  await writeLlmSessionsFixture(store);
  await mkdir(join(dataDir, "connectors"), { recursive: true });
  await writeFile(join(dataDir, "connectors", "llm-sessions.json"), JSON.stringify({ enabled: true, projects: [PROJECT] }));

  const imported = await archive("import", "llm-sessions", store);
  expect(imported.code).toBe(0);
  expect(imported.stdout).toMatch(/^Imported \S+ with llm-sessions\.\nEvents, llm_session: 2 new, 0 changed, 0 already had\.\nEvents, llm_prompt: 5 new/);
  expect(imported.stdout).toContain("  sessions run headless (sdk-cli), left out: 1\n");
  // An event source's import says nothing of people.
  expect(imported.stdout).not.toMatch(/^(People|Messages):/m);
  expect((await archive("events")).stdout).toBe([
    "claude-code llm_prompt: 5, 2026-03-01 to 2026-03-02",
    "claude-code llm_reply: 4, 2026-03-01 to 2026-03-02",
    "claude-code llm_session: 2, 2026-03-01 to 2026-03-01",
    "11 events.",
    "",
  ].join("\n"));
  const day = (await archive("events", "--day", "2026-03-01", "--kind", "llm_prompt")).stdout;
  expect(day).toMatch(/^#\d+ {2}23:50 {2}llm_prompt {2}claude-code {2}38 characters {2}in session #\d+, claude-opus-5-5\n#\d+ {2}23:55 {2}llm_prompt {2}claude-code {2}18 characters {2}in session #\d+, claude-sonnet-5-5, 1 picture\n2 events on 2026-03-01 \(Melbourne\)\.\n$/);
  for (const text of Object.values(TEXTS)) expect(day.includes(text)).toBe(false);
  const p2 = /^#\d+ .*\n#(\d+) /.exec(day)![1];
  expect(await archive("events", "--kind", "llm_prompt")).toMatchObject({ code: 1, stderr: "--kind goes with --day: events --day <YYYY-MM-DD> --kind <kind>\n" });

  // A reader by the old name of its variable, which still names one.
  const read = await promisify(execFile)(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, "event-content", p2, "--why", "what bird was that", "--data", dataDir], { env: { ...process.env, LIFE_ARCHIVE_READER: "claude-code" } });
  expect(read.stdout).toMatch(new RegExp(`^Session #\\d+ in /home/sample/Projects/firstmate:\\n\\n#${p2} {2}2026-03-01 23:55 {2}me \\[1 picture\\]:\\n${TEXTS.p2.replace("?", "\\?")}\\n$`));
  const redacted = JSON.parse((await archive("event-content", p2, "--redacted", "--json")).stdout) as { turns: Array<{ text: string }> };
  expect(redacted.turns.map((t) => t.text)).toEqual([`[redacted: ${TEXTS.p2.length} characters]`]);
  // An agent's latest session, its last turns: what firstmate reads to pick up where it is.
  const latest = JSON.parse((await archive("event-content", "--latest", "claude-code", "--last", "1", "--redacted", "--json")).stdout) as { event: number; turns: Array<{ role: string; text: string }> };
  expect(latest.turns).toEqual([expect.objectContaining({ role: "reply", text: `[redacted: ${TEXTS.r5.length} characters]` })]);
  expect(await archive("event-content", "--latest", "grok-bot")).toMatchObject({ code: 1, stderr: "no session of grok-bot among the agents' conversations in the index (their origins: claude-code, grok-bot)\n" });
  expect((await archive("content-log")).stdout.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, "<when>")).toBe([
    `#3  <when>  cli (unnamed)  event-content event ${latest.event}, kind llm_session, latest claude-code, last 1, redacted`,
    `#2  <when>  cli (unnamed)  event-content event ${p2}, kind llm_prompt, redacted`,
    `#1  <when>  cli claude-code  event-content event ${p2}, kind llm_prompt: what bird was that`,
    "3 shown, the latest first.",
    "",
  ].join("\n"));
}, 60_000);
