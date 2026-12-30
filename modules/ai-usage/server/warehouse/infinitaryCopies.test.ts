// Infinitary keeps a copy of every Claude session it ran, and for one that ran on another of the owner's
// computers that copy is all this one has. It is indexed and its words found, the AI usage page's and the calendar's
// totals staying the ledger's; and it gives way to the client's own file, wherever that turns up, the archive moved to
// the computer the session ran on among them.

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { dayKey, type Db, setMeta } from "life-archive/sdk/server.ts";
import { calendarTokens } from "../calendarTokens.ts";
import { INFINITARY_FILED_KEY, openAiUsage } from "../db.ts";
import { transcriptsFolder } from "../folders.ts";
import { compressConversation } from "../../fixtures/compressedConversation.ts";
import { usageAnswer } from "../usage.ts";
import { openWords } from "../words/db.ts";
import { syncWords } from "../words/sync.ts";
import { keptCopies, type WarehouseSource, warehouseSources } from "./sources.ts";
import { importWarehouse } from "./warehouse.ts";

const SESSION = "5d0c1a52-0000-4000-8000-000000000001";
const PROJECT = "-home-other-infinitary-work-worktrees-3a4b5c6d";
const at = (minute: number) => new Date(Date.UTC(2026, 10, 16, 3, minute)).toISOString();
const NOW = Date.parse(at(59));

/** The session's file as the Claude client wrote it on the other computer. */
const base = { sessionId: SESSION, cwd: "/home/other/infinitary/work/worktrees/3a4b5c6d", entrypoint: "sdk-ts", version: "2.1.300" };
const transcript = [
  { ...base, type: "user", uuid: "u1", timestamp: at(0), message: { role: "user", content: "Sow the broad beans." } },
  { ...base, type: "assistant", uuid: "a1", timestamp: at(1), message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "text", text: "Sown in two rows." }], usage: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 5 } } },
  { type: "cost-state", timestamp: at(2), totalCostUSD: 0.5 },
].map((entry) => `${JSON.stringify(entry)}\n`).join("");

let root: string;
let dataDir: string;
let db: Db;

const write = (path: string, text: string | Buffer) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
/** Infinitary's copy of the session in the data folder `data`, beside its sidecar. */
const copyIn = (data: string) => {
  const file = join(data, "crewmates", "3a4b5c6d", "sessions", `${SESSION}.jsonl`);
  write(file, transcript);
  write(file.replace(/\.jsonl$/, ".served.jsonl"), `${JSON.stringify({ kind: "contract", at: Date.parse(at(0)) })}\n`);
  return file;
};
const pass = (sources: WarehouseSource[]) =>
  Effect.runPromise(importWarehouse({ db, dataDir, sources, connector: { roots: [], projects: [] }, lockDir: join(root, "lock"), now: () => NOW }));

/** What the page and the calendar count over the two days to the session's, and the page's Claude sessions. */
const totals = () => {
  const page = usageAnswer(db, { days: 2, today: dayKey(NOW), now: NOW });
  return {
    tokens: page.days.flatMap((d) => d.providers.map((p) => p.tokens)),
    cost: page.providers.map((p) => p.costUsd),
    calendar: [...calendarTokens(db).values()],
    sessions: page.providers.map((p) => p.sessions),
  };
};
const LEDGER = { tokens: [{ input: 10, cacheRead: 100, cacheWrite: 0, output: 5 }], cost: [0.5], calendar: [115] };

const indexed = () => db.prepare(`SELECT s.file, d.key AS device FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id LEFT JOIN device d ON d.id = e.device_id`).all();
const bookmarked = () => db.prepare("SELECT path, outcome FROM llm_file").all();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "infinitary-copies-"));
  dataDir = join(root, "archive");
  db = openAiUsage(join(dataDir, "ai-usage.sqlite"));
  // The session's one call, as Infinitary's ledger books it, filed after the session ended.
  db.prepare(`INSERT INTO llm_infinitary_usage (at, id, day, task, provider, model, input, cache_read, cache_write, output, cost_usd, t3) VALUES (?, 1, ?, '3a4b5c6d', 'anthropic-claude', 'claude-opus-5-5', 10, 100, 0, 5, 0.5, 0)`)
    .run(Date.parse(at(0)), dayKey(Date.parse(at(0))));
  setMeta(db, INFINITARY_FILED_KEY, JSON.stringify({ data: join(root, "infinitary"), filedAt: NOW }));
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

it("indexes a session that ran on another computer from Infinitary's copy, its words found and no token counted twice, and gives way to the client's file once the archive moves there", async () => {
  expect(totals()).toEqual({ ...LEDGER, sessions: [0] });
  const copy = copyIn(join(root, "infinitary"));
  const sources = warehouseSources(join(root, "home"), null, join(root, "infinitary"));
  expect(await pass(sources)).toMatchObject({ files: 1, indexed: 1, leftOut: {} });
  expect(totals()).toEqual({ ...LEDGER, sessions: [1] });
  // Which computer it ran on is not known, so this one is not named.
  expect(indexed()).toEqual([{ file: copy, device: null }]);
  const words = openWords(join(root, "words.sqlite"));
  try {
    syncWords(db, words, dataDir, { kept: () => keptCopies(dataDir, sources), trail: () => [] });
    expect(words.prepare("SELECT text FROM said ORDER BY position").all()).toEqual([{ text: "Sow the broad beans." }, { text: "Sown in two rows." }]);
  } finally {
    words.close();
  }

  // The archive on the computer it ran on: another home, another data folder with the same copy, and the client's file.
  rmSync(join(root, "infinitary"), { recursive: true });
  const original = join(root, "other", ".claude-infinitary-aa11bb22", "projects", PROJECT, `${SESSION}.jsonl`);
  write(original, transcript);
  copyIn(join(root, "other", "infinitary"));
  const moved = warehouseSources(join(root, "other"), null, join(root, "other", "infinitary"));
  expect(await pass(moved)).toMatchObject({ files: 1, indexed: 1, leftOut: {} });
  expect(totals()).toEqual({ ...LEDGER, sessions: [1] });
  expect(indexed()).toEqual([{ file: original, device: `computer:${hostname()}` }]);
  expect(bookmarked()).toEqual([{ path: original, outcome: "indexed" }]);
  expect(await pass(moved)).toMatchObject({ files: 1, read: 0 });
});

it("passes Infinitary's copy over when the archive has the client's file, which the client has since deleted", async () => {
  copyIn(join(root, "infinitary"));
  const rel = `.claude-infinitary-aa11bb22/projects/${PROJECT}/${SESSION}.jsonl`;
  const bytes = Buffer.from(transcript);
  write(join(transcriptsFolder(dataDir), "claude-infinitary", `${rel}.zst`), zstdCompressSync(bytes));
  write(join(transcriptsFolder(dataDir), "claude-infinitary.json"), JSON.stringify({
    root: join(root, "home"),
    files: { [rel]: { size: bytes.length, mtimeMs: 1, sha256: createHash("sha256").update(bytes).digest("hex"), versions: 1, stored: 0, earlier: 0, goneAt: at(30) } },
  }));
  const sources = () => warehouseSources(join(root, "home"), null, join(root, "infinitary"));
  // On a computer that never had the account's folder, an archive moved there already has the session from it.
  expect(await pass(sources())).toMatchObject({ files: 0 });
  // Where the account's folder is, with none of its sessions left, the archive's copy is read.
  mkdirSync(join(root, "home", ".claude-infinitary-aa11bb22", "projects"), { recursive: true });
  expect(await pass(sources())).toMatchObject({ files: 1, indexed: 1 });
  expect(bookmarked()).toEqual([{ path: join(root, "home", rel), outcome: "indexed" }]);
});

// What is asked: a conversation Infinitary compressed is the same one. One read plain is not read again, and one first
// met compressed is indexed under its plain name, its words found while no other copy of it is here.
it("reads a conversation Infinitary has compressed as the plain file it was", async () => {
  const copy = copyIn(join(root, "infinitary"));
  utimesSync(copy, 1_798_000_000.1234567, 1_798_000_000.1234567);
  const sources = warehouseSources(join(root, "home"), null, join(root, "infinitary"));
  expect(await pass(sources)).toMatchObject({ files: 1, indexed: 1 });
  compressConversation(copy);
  compressConversation(copy.replace(/\.jsonl$/, ".served.jsonl"));
  expect(await pass(sources)).toMatchObject({ files: 1, read: 0 });

  db.exec("DELETE FROM llm_file; DELETE FROM llm_turn; DELETE FROM llm_session; DELETE FROM event");
  expect(await pass(sources)).toMatchObject({ files: 1, indexed: 1, leftOut: {} });
  expect(indexed()).toEqual([{ file: copy, device: null }]);
  expect(bookmarked()).toEqual([{ path: copy, outcome: "indexed" }]);
  const words = openWords(join(root, "words.sqlite"));
  try {
    syncWords(db, words, dataDir, { kept: () => keptCopies(dataDir, sources), trail: () => [] });
    expect(words.prepare("SELECT text FROM said ORDER BY position").all()).toEqual([{ text: "Sow the broad beans." }, { text: "Sown in two rows." }]);
  } finally {
    words.close();
  }
});
