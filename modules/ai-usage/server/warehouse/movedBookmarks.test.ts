// The archive moved to another computer: every agent session its index has is still read there, under the new home, once,
// and as run on the computer it ran on (the gap found when Infinitary's copies of Claude sessions were first indexed:
// the import refused every such session, each night, as having another file it could not find). For each tool, one
// session whose file came to the new home and went on there, and one the archive alone still has.

import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Db, runPromise } from "life-archive/sdk/server.ts";
import { projectFolder } from "../../connectors/llm-sessions/read.ts";
import { openAiUsage } from "../db.ts";
import { EventWriter } from "../events.ts";
import { captureTranscripts, type TranscriptSource } from "../transcripts.ts";
import { openWords } from "../words/db.ts";
import { syncWords } from "../words/sync.ts";
import { absentAccountsSources, keptCopies, warehouseSources } from "./sources.ts";
import { importWarehouse } from "./warehouse.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 10, 3, 9, minute)).toISOString();
const jsonl = (entries: unknown[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
const CWD = "/home/sample/Projects/garden-planner";
const ORCHARD = "/home/sample/Projects/orchard";
const FOLDER = projectFolder(CWD);

/** One exchange of a session, `tokens` its reply's (a Codex rollout's running total), as each tool writes it. */
const claude = (id: string, minute: number, asked: string, tokens: number, cwd = CWD) => jsonl([
  { sessionId: id, cwd, entrypoint: "cli", version: "2.1.300", type: "user", uuid: `${id}-u${minute}`, timestamp: at(minute), message: { role: "user", content: asked }, promptSource: "typed", origin: { kind: "human" } },
  { sessionId: id, cwd, entrypoint: "cli", version: "2.1.300", type: "assistant", uuid: `${id}-a${minute}`, timestamp: at(minute + 1), message: { id: `${id}-m${minute}`, model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }], usage: { input_tokens: tokens, output_tokens: 5 } } },
]);
const codexStart = (id: string, minute: number) => jsonl([{ timestamp: at(minute), type: "session_meta", payload: { id, timestamp: at(minute), cwd: CWD, originator: "codex-tui", cli_version: "0.166.0", source: "cli" } }]);
const codex = (minute: number, asked: string, total: number) => jsonl([
  { timestamp: at(minute), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: asked }] } },
  { timestamp: at(minute + 1), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done." }] } },
  { timestamp: at(minute + 1), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: total, output_tokens: 5 } } } },
]);
const grok = (asked: string) => jsonl([{ type: "user", content: [{ type: "text", text: asked }] }, { type: "assistant", content: "Done.", model_id: "grok-4.7-build" }]);
const grokUsage = (tokens: number) => JSON.stringify({ session: { inputTokens: tokens, outputTokens: 5 } });
const piStart = (id: string, minute: number) => jsonl([{ type: "session", id, cwd: CWD, timestamp: at(minute) }]);
const pi = (id: string, minute: number, asked: string, tokens: number) => jsonl([
  { type: "message", id: `${id}-u${minute}`, timestamp: at(minute), message: { role: "user", content: [{ type: "text", text: asked }] } },
  { type: "message", id: `${id}-a${minute}`, timestamp: at(minute + 1), message: { role: "assistant", model: "grok-4.5", content: [{ type: "text", text: "Done." }], usage: { input: tokens, output: 5 } } },
]);

/** Where each session's file is below a home. */
const FILES = {
  claudeOn: `.claude/projects/${FOLDER}/claude-on.jsonl`,
  claudeKept: `.claude/projects/${FOLDER}/claude-kept.jsonl`,
  // The same session as an account of Infinitary's has it, which the other computer does not have.
  claudeAccount: `.claude-infinitary-aa11bb22/projects/${FOLDER}/claude-on.jsonl`,
  // One in a project the connector reads.
  connectors: `.claude/projects/${projectFolder(ORCHARD)}/orchard.jsonl`,
  codexOn: ".codex/sessions/2026/11/03/rollout-2026-11-03T09-10-00-codex-on.jsonl",
  codexKept: ".codex/sessions/2026/11/03/rollout-2026-11-03T09-20-00-codex-kept.jsonl",
  grokOn: ".grok/sessions/garden/grok-on",
  grokKept: ".grok/sessions/garden/grok-kept",
  piOn: ".pi/agent/sessions/garden/2026_pi-on.jsonl",
  piKept: ".pi/agent/sessions/garden/2026_pi-kept.jsonl",
  record: "infinitary/crewmates/3a4b5c6d/sessions/2026_record.jsonl",
};

let root: string;
let dataDir: string;
let db: Db;
let before: string;
let after: string;

const write = (home: string, rel: string, text: string) => {
  mkdirSync(dirname(join(home, rel)), { recursive: true });
  writeFileSync(join(home, rel), text);
};
/** A home's session folders as the warehouse and the night's transcripts pass find them. */
const sourcesIn = (home: string) => {
  const here = warehouseSources(home, null, join(home, "infinitary"));
  return [...here, ...absentAccountsSources(dataDir, here)];
};
const take = (home: string) => {
  const source = (name: string, folder: string, ...take: string[]): TranscriptSource => ({ name, about: name, root: join(home, folder), take });
  return runPromise(captureTranscripts({
    dataDir, minFreeBytes: 0, unrecorded: true,
    sources: [source("claude-code", ".claude", "projects"), source("claude-infinitary", "", ".claude-infinitary-*/projects"), source("codex", ".codex", "sessions"), source("grok", ".grok", "sessions"), source("pi", ".pi/agent", "sessions"), source("infinitary", "infinitary", "crewmates/*/sessions")],
  }));
};
/** A night: the transcripts taken, then the sessions read; `projects`, those the connector reads. */
const night = async (home: string, projects: string[], again = false) => {
  await take(home);
  return Effect.runPromise(importWarehouse({ db, dataDir, sources: sourcesIn(home), connector: { roots: [join(home, ".claude", "projects")], projects }, lockDir: join(root, "lock"), again }));
};
const sessions = () => Object.fromEntries((db.prepare(
  `SELECT e.native_id AS id, d.name AS computer, s.input_tokens AS input, (SELECT count(*) FROM llm_turn WHERE session_id = s.id) AS turns
   FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id LEFT JOIN device d ON d.id = e.device_id`,
).all() as Array<{ id: string; computer: string | null; input: number; turns: number }>).map(({ id, ...row }) => [id, row]));

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "moved-bookmarks-"));
  dataDir = join(root, "archive");
  before = join(root, "before");
  after = join(root, "after");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "core.sqlite"), "");
  db = openAiUsage(join(dataDir, "ai-usage.sqlite"));
  write(before, FILES.claudeOn, claude("claude-on", 0, "Where do the beans go?", 100));
  write(before, FILES.claudeAccount, claude("claude-on", 0, "Where do the beans go?", 100));
  write(before, FILES.claudeKept, claude("claude-kept", 5, "Which bed is empty?", 200));
  write(before, FILES.connectors, claude("orchard", 7, "Which trees are pruned?", 250, ORCHARD));
  write(before, FILES.codexOn, codexStart("codex-on", 10) + codex(10, "Draw the beds.", 300));
  write(before, FILES.codexKept, codexStart("codex-kept", 20) + codex(20, "Label the beds.", 400));
  for (const [folder, minute, asked, tokens] of [[FILES.grokOn, 30, "List the seeds.", 500], [FILES.grokKept, 35, "Sort the seeds.", 600]] as const) {
    write(before, `${folder}/summary.json`, JSON.stringify({ info: { id: folder.split("/").at(-1), cwd: CWD }, created_at: at(minute), updated_at: at(minute + 1) }));
    write(before, `${folder}/chat_history.jsonl`, grok(asked));
    write(before, `${folder}/usage.json`, grokUsage(tokens));
  }
  write(before, FILES.piOn, piStart("pi-on", 40) + pi("pi-on", 40, "When is the last frost?", 700));
  write(before, FILES.piKept, piStart("pi-kept", 45) + pi("pi-kept", 45, "When do I sow peas?", 800));
  write(before, FILES.record, piStart("record", 50) + pi("record", 50, "Water the seedlings.", 900));
  // The connector has its own session, as it writes it.
  const source = Number(db.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('claude-code', 'llm-sessions', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
  new EventWriter(db, "claude-code", source, {}, dataDir).llmSession({ kind: "llm-session", id: "orchard", entrypoint: "cli", project: ORCHARD, file: join(dataDir, "modules/ai-usage/llm/claude-code/orchard.jsonl"), startedAt: Date.parse(at(7)), endedAt: Date.parse(at(8)), bytes: 10 });

  expect(await night(before, [ORCHARD])).toMatchObject({ indexed: 10, measured: 1, leftOut: {} });
  // The computer it was on, which is not the one it is on now.
  db.prepare("UPDATE device SET key = 'computer:potting-shed', name = 'potting-shed' WHERE key = ?").run(`computer:${hostname()}`);

  for (const rel of [FILES.claudeOn, FILES.grokOn, FILES.piOn]) cpSync(join(before, rel), join(after, rel), { recursive: true, preserveTimestamps: true });
  appendFileSync(join(after, FILES.claudeOn), claude("claude-on", 60, "And the peas?", 11));
  // Codex compresses an old rollout, which then is the same session's under another name.
  mkdirSync(dirname(join(after, FILES.codexOn)), { recursive: true });
  writeFileSync(join(after, `${FILES.codexOn}.zst`), zstdCompressSync(Buffer.from(codexStart("codex-on", 10) + codex(10, "Draw the beds.", 300) + codex(62, "Draw the paths too.", 333))));
  write(after, `${FILES.grokOn}/chat_history.jsonl`, grok("List the seeds.") + grok("And the bulbs."));
  write(after, `${FILES.grokOn}/usage.json`, grokUsage(555));
  appendFileSync(join(after, FILES.piOn), pi("pi-on", 64, "And the first?", 77));
  rmSync(before, { recursive: true });
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const MOVED = {
  "claude-on": { computer: "potting-shed", input: 111, turns: 4 },
  "claude-kept": { computer: "potting-shed", input: 200, turns: 2 },
  orchard: { computer: null, input: 250, turns: 0 },
  "codex-on": { computer: "potting-shed", input: 333, turns: 4 },
  "codex-kept": { computer: "potting-shed", input: 400, turns: 2 },
  "grok-on": { computer: "potting-shed", input: 555, turns: 4 },
  "grok-kept": { computer: "potting-shed", input: 600, turns: 2 },
  "pi-on": { computer: "potting-shed", input: 777, turns: 4 },
  "pi-kept": { computer: "potting-shed", input: 800, turns: 2 },
  record: { computer: "potting-shed", input: 900, turns: 2 },
};

it("reads every indexed session of Claude Code, Codex, Grok and Pi under the new home, once, its words found, and then none again", async () => {
  // The connector's session and the account's file are as they were read; every other is read once more.
  expect(await night(after, [ORCHARD])).toMatchObject({ files: 11, read: 9, indexed: 9, leftOut: {} });
  expect(sessions()).toEqual(MOVED);
  expect(await night(after, [ORCHARD])).toMatchObject({ files: 11, read: 0 });

  const words = openWords(join(root, "words.sqlite"));
  try {
    syncWords(db, words, dataDir, { kept: () => keptCopies(dataDir, sourcesIn(after)), trail: () => [] });
    expect(words.prepare("SELECT count(*) AS n FROM said WHERE unread IS NOT NULL").get()).toEqual({ n: 0 });
    expect((words.prepare("SELECT text FROM said WHERE role = 'prompt' ORDER BY text").all() as Array<{ text: string }>).map(({ text }) => text)).toEqual([
      "And the bulbs.", "And the first?", "And the peas?", "Draw the beds.", "Draw the paths too.", "Label the beds.", "List the seeds.", "Sort the seeds.",
      "Water the seedlings.", "When do I sow peas?", "When is the last frost?", "Where do the beans go?", "Which bed is empty?",
    ]);
  } finally {
    words.close();
  }
});

it("reads them all again by hand after the move with nothing changed, the connector's session still its own where the settings name its project no more", async () => {
  await night(after, []);
  const file = () => db.prepare("SELECT s.file FROM llm_session s JOIN event e ON e.detail = 'llm_session' AND e.detail_id = s.id WHERE e.native_id = 'orchard'").get();
  expect(await night(after, [], true)).toMatchObject({ read: 11, indexed: 10, measured: 1, leftOut: {} });
  expect(sessions()).toEqual(MOVED);
  expect(file()).toEqual({ file: "llm/claude-code/orchard.jsonl" });
});

it("takes up a session the import refused after a move, once it knows the file again", async () => {
  // What a pass that did not know the file again left: the new path's bookmark, of no session.
  db.prepare("INSERT INTO llm_file (path, origin, size, mtime_ms, session, outcome, read_at) VALUES (?, 'pi', 1, 1, NULL, 'failed: another file of the session is unavailable', 0)").run(join(after, FILES.piKept));
  expect(await night(after, [ORCHARD])).toMatchObject({ leftOut: {} });
  expect(sessions()).toEqual(MOVED);
  expect(await night(after, [ORCHARD])).toMatchObject({ read: 0 });
});
