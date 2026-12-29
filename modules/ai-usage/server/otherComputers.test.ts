// The sessions of a tool on another computer, as `import --from` takes them: every LLM tool's usage is in the warehouse,
// whichever computer it ran on, once, and still there when the folder it came from has gone.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Db, runPromise } from "life-archive/sdk/server.ts";
import { openAiUsage } from "./db.ts";
import { otherComputer, type OtherTool } from "./otherComputers.ts";
import { captureTranscripts, readCaptureStatus } from "./transcripts.ts";
import { otherComputersSources, type WarehouseSource, warehouseSources } from "./warehouse/sources.ts";
import { importWarehouse } from "./warehouse/warehouse.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 5, 11, 12, minute)).toISOString();
const jsonl = (entries: unknown[]) => Buffer.from(entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
const rollout = (id: string, minute: number, tokens: number) => jsonl([
  { timestamp: at(minute), type: "session_meta", payload: { id, timestamp: at(minute), cwd: "/home/sample/Projects/trail-map", originator: "codex-tui", source: "cli" } },
  { timestamp: at(minute), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Add the huts." }] } },
  { timestamp: at(minute + 1), type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Added." }] } },
  { timestamp: at(minute + 1), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: tokens, output_tokens: 10 } } } },
]);
const claude = (id: string, minute: number, tokens: number) => jsonl([
  { sessionId: id, cwd: "/home/sample/Projects/trail-map", entrypoint: "claude-desktop", type: "user", uuid: `${id}-u`, timestamp: at(minute), message: { role: "user", content: "Add the huts." }, origin: { kind: "human" } },
  { sessionId: id, cwd: "/home/sample/Projects/trail-map", type: "assistant", uuid: `${id}-a`, timestamp: at(minute + 1), message: { id: `${id}-m`, model: "claude-opus-5-5", content: [{ type: "text", text: "Added." }], usage: { input_tokens: tokens, output_tokens: 10 } } },
]);

let root: string;
let dataDir: string;
let db: Db;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "other-computers-"));
  dataDir = join(root, "data");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "core.sqlite"), "");
  db = openAiUsage(join(root, "ai-usage.sqlite"));
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const put = (home: string, rel: string, bytes: Buffer | string) => {
  mkdirSync(dirname(join(home, rel)), { recursive: true });
  writeFileSync(join(home, rel), bytes);
};
const take = (tool: OtherTool, home: string) => runPromise(captureTranscripts({ dataDir, sources: [otherComputer(tool, "garden-server", home).source], unrecorded: true, minFreeBytes: 0 }));
const pass = (sources: WarehouseSource[]) => Effect.runPromise(importWarehouse({ db, dataDir, sources, connector: { roots: [], projects: [] }, lockDir: join(root, "lock") }));
const sessions = () => db.prepare(
  `SELECT e.native_id AS id, e.at, d.name AS computer, s.input_tokens AS input, json_extract(s.facts, '$.account') AS account FROM event e
   JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id JOIN device d ON d.id = e.device_id ORDER BY e.at`,
).all();

it("keeps another computer's sessions as that computer's, once, after the folder they came from has gone", async () => {
  const home = join(root, "copy", ".codex");
  put(home, "sessions/2026/06/11/rollout-2026-06-11T12-00-00-s1.jsonl", rollout("s1", 0, 100));
  // One Codex had itself rewritten as zstd, and one archived.
  put(home, "sessions/2026/06/11/rollout-2026-06-11T12-05-00-s2.jsonl.zst", zstdCompressSync(rollout("s2", 5, 200)));
  put(home, "archived_sessions/rollout-2026-06-11T12-10-00-s3.jsonl", rollout("s3", 10, 300));

  await take("codex", home);
  expect(await readCaptureStatus(dataDir)).toBeNull();
  rmSync(join(root, "copy"), { recursive: true });

  expect(await pass(otherComputersSources(dataDir))).toMatchObject({ files: 3, indexed: 3, leftOut: {} });
  expect(sessions()).toEqual([
    { id: "s1", at: Date.parse(at(0)), computer: "garden-server", input: 100, account: "codex" },
    { id: "s2", at: Date.parse(at(5)), computer: "garden-server", input: 200, account: "codex" },
    { id: "s3", at: Date.parse(at(10)), computer: "garden-server", input: 300, account: "codex" },
  ]);
  expect(await pass(otherComputersSources(dataDir))).toMatchObject({ files: 3, read: 0 });
  expect(db.prepare("SELECT count(*) AS n FROM event").get()).toEqual({ n: 9 });
});

// "We warehouse all llm usage": the Grok CLI's and the Claude Code profiles' sessions of a retired computer too.
it("takes the Grok CLI's sessions and the Claude Code profiles', a session copied to this computer still counted once, as the other's", async () => {
  const grok = join(root, "copy", ".grok");
  const session = "sessions/%2Fhome%2Fsample%2FProjects%2Ftrail-map/g1";
  put(grok, `${session}/summary.json`, JSON.stringify({ info: { id: "g1", cwd: "/home/sample/Projects/trail-map" }, created_at: at(0), updated_at: at(2) }));
  put(grok, `${session}/chat_history.jsonl`, jsonl([{ type: "user", content: [{ type: "text", text: "Add the huts." }] }, { type: "assistant", content: "Added.", model_id: "grok-4.7-build" }]));
  put(grok, `${session}/usage.json`, JSON.stringify({ session: { inputTokens: 900, outputTokens: 40 } }));
  const profiles = join(root, "copy", ".claude-profiles");
  put(profiles, "second/projects/-home-sample-Projects-trail-map/c1.jsonl", claude("c1", 5, 500));
  await take("grok", grok);
  await take("claude-profiles", profiles);
  // The Claude desktop app's copy, on this computer, of a session it ran on the other.
  const here = join(root, "home");
  put(here, ".claude/projects/ssh-c1/c1.jsonl", claude("c1", 5, 500));
  // The CLI writes a session's files again as it goes on: the archive then has a further version of each.
  put(grok, `${session}/usage.json`, JSON.stringify({ session: { inputTokens: 1_900, outputTokens: 70 } }));
  await take("grok", grok);
  rmSync(join(root, "copy"), { recursive: true });

  const sources = () => [...warehouseSources(here, null), ...otherComputersSources(dataDir)];
  expect(await pass(sources())).toMatchObject({ files: 3, indexed: 3, leftOut: {} });
  expect(sessions()).toEqual([
    { id: "g1", at: Date.parse(at(0)), computer: "garden-server", input: 1_900, account: "grok" },
    { id: "c1", at: Date.parse(at(5)), computer: "garden-server", input: 500, account: "second" },
  ]);
  expect(await pass(sources())).toMatchObject({ files: 3, read: 0 });
});
