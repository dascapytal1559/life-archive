// The agents' sessions leaving this Mac for the NAS, and read once they have (awayFiles.ts, transcriptVersions.ts), over
// made-up sessions of Claude Code, Grok and Infinitary's first mate and a real restic repository in a temporary folder.
// What was asked, on 30 December 2026: the stored copies of agent sessions leave once unchanged for 30 days; the LLM
// warehouse and the word index keep what they hold for one that has left; a full rebuild brings the files back from the
// snapshot in turn, or says plainly which are away; opening one restores it. Skipped where restic is not installed.

import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Db, Restic, runPromise, TRANSCRIPTS_TAG } from "life-archive/sdk/server.ts";
import { copyTestRepository, findRestic, FolderRepository, type PasswordStore } from "life-archive/sdk/testing.ts";
import { projectFolder } from "../connectors/llm-sessions/read.ts";
import { checkAway } from "./awayCheck.ts";
import { type FromNas, inTurn, type Waiting } from "./awayFiles.ts";
import { ContentAwayError, openLlmContent } from "./content.ts";
import { openAiUsage } from "./db.ts";
import { EventWriter } from "./events.ts";
import { transcriptsStaging } from "./folders.ts";
import { type AwayVersions, awayFile, captureTranscripts, type TranscriptSource, transcriptsFolder } from "./transcripts.ts";
import { leaveVersions } from "./transcriptVersions.ts";
import { FIRST_MATE_HOME, fileFirstMateTurns } from "./warehouse/firstMateTurns.ts";
import { keptCopies, warehouseSources } from "./warehouse/sources.ts";
import { importWarehouse } from "./warehouse/warehouse.ts";
import { openWords } from "./words/db.ts";
import { ON_NAS, syncAllWords } from "./words/sync.ts";

const DAY = 86_400_000;
/** The made-up night the sessions are taken and the snapshot is made, and a day their tools last wrote them. */
const NIGHT = Date.parse("2026-12-20T06:00:00+11:00");
const OLD = NIGHT - 40 * DAY;

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

const at = (minute: number) => new Date(Date.UTC(2026, 10, 3, 9, minute)).toISOString();
const jsonl = (entries: unknown[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
const CWD = "/home/sample/Projects/garden-planner";

/** One exchange of a Claude Code session. */
const claude = (id: string, minute: number, asked: string, answered: string, cwd = CWD) => jsonl([
  { sessionId: id, cwd, entrypoint: "cli", version: "2.1.300", type: "user", uuid: `${id}-u${minute}`, timestamp: at(minute), message: { role: "user", content: asked }, promptSource: "typed", origin: { kind: "human" } },
  { sessionId: id, cwd, entrypoint: "cli", version: "2.1.300", type: "assistant", uuid: `${id}-a${minute}`, timestamp: at(minute + 1), message: { id: `${id}-m${minute}`, model: "claude-opus-5-5", content: [{ type: "text", text: answered }], usage: { input_tokens: 100, output_tokens: 5 } } },
]);
const grok = (asked: string, answered: string) => jsonl([{ type: "user", content: [{ type: "text", text: asked }] }, { type: "assistant", content: answered, model_id: "grok-4.7-build" }]);

const BEANS = `.claude/projects/${projectFolder(CWD)}/beans.jsonl`;
/** The same session as another of the owner's accounts has it. */
const BEANS_ACCOUNT = `.claude-infinitary-aa11bb22/projects/${projectFolder(CWD)}/beans.jsonl`;
const SEEDS = ".grok/sessions/garden/seeds";

describe.skipIf(!resticBin)("a session whose stored copy has left for the NAS", () => {
  let root: string;
  let home: string;
  let dataDir: string;
  let db: Db;
  let words: DatabaseSync;
  let nas: FromNas;
  let lines: string[];
  const DOWN: FromNas = { minFreeBytes: 0, restic: Effect.fail(new Error("the made-up NAS did not answer")) };
  const log = (line: string) => void lines.push(line);

  const write = (rel: string, text: string, when = OLD) => {
    mkdirSync(dirname(join(home, rel)), { recursive: true });
    writeFileSync(join(home, rel), text);
    utimesSync(join(home, rel), when / 1000, when / 1000);
  };
  const sources = (): TranscriptSource[] => {
    const source = (name: string, folder: string, ...take: string[]): TranscriptSource => ({ name, about: name, root: join(home, folder), take, leaves: { afterDays: 30 } });
    return [source("claude-code", ".claude", "projects"), source("claude-infinitary", "", ".claude-infinitary-*/projects"), source("grok", ".grok", "sessions")];
  };
  const warehouse = () => warehouseSources(home, null, join(home, "infinitary"));
  const take = () => runPromise(captureTranscripts({ dataDir, sources: sources(), minFreeBytes: 0, unrecorded: true }));
  const read = ({ from = DOWN, again = false, index = db } = {}) => runPromise(importWarehouse({
    db: index, dataDir, sources: warehouse(), connector: { roots: [], projects: [] }, lockDir: join(root, "lock"), again, nas: from, log,
  }));
  const hear = ({ from = DOWN, again = false, index = db, into = words } = {}) => runPromise(syncAllWords(index, into, dataDir, { nas: from, again, kept: () => keptCopies(dataDir, warehouse()), trail: () => [], classify: () => null, log }));
  const snapshot = async (when: number) => {
    const local = new Date(when - new Date(when).getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ");
    await runPromise((await runPromise(nas.restic)).run(["backup", "-q", "--tag", TRANSCRIPTS_TAG, "--time", local, "--", join("modules", "ai-usage", "transcripts")], { cwd: dataDir }));
  };
  const leave = (now = NIGHT + 3 * DAY) => runPromise(leaveVersions({ dataDir, sources: sources(), restic: nas.restic, now, log }));
  /** Every stored file here, below the transcripts' folder. */
  const here = () => readdirSync(transcriptsFolder(dataDir), { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".zst")).sort();
  const heard = (from = words) => Object.fromEntries((from.prepare("SELECT native, text, unread FROM said ORDER BY native").all() as Array<{ native: string; text: string | null; unread: string | null }>).map((row) => [row.native, row.text ?? `(${row.unread})`]));
  const tokens = (index = db) => index.prepare("SELECT e.native_id AS id, s.input_tokens AS input FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id ORDER BY 1").all();
  const sessionEvent = (id: string) => (db.prepare("SELECT id FROM event WHERE detail = 'llm_session' AND native_id = ?").get(id) as { id: number }).id;
  const staged = () => readdirSync(transcriptsStaging(dataDir)).filter((name) => name !== ".lock");
  const SAID = { "beans-a0": "Along the fence.", "beans-u0": "Where do the beans go?", "seeds:1": "List the seeds.", "seeds:2": "Peas and leeks." };
  const TOKENS = [{ id: "beans", input: 100 }, { id: "seeds", input: 500 }];

  // Sessions taken, indexed and heard; then deleted by their tools, and left for the NAS.
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "ai-usage-away-"));
    home = join(root, "home");
    dataDir = join(root, "archive");
    mkdirSync(dataDir);
    writeFileSync(join(dataDir, "core.sqlite"), "");
    await copyTestRepository(resticBin!, root);
    const password: PasswordStore = { command: `cat ${join(root, "password")}`, has: () => Effect.succeed(true), store: () => Effect.void };
    nas = { minFreeBytes: 0, restic: Effect.succeed(new Restic(resticBin!, new FolderRepository(join(root, "repo")), password, ["--no-cache", "--no-lock"])) };
    db = openAiUsage(join(root, "ai-usage.sqlite"));
    words = openWords(join(root, "words.sqlite"));
    lines = [];
    write(BEANS, claude("beans", 0, "Where do the beans go?", "Along the fence."));
    write(`${SEEDS}/summary.json`, JSON.stringify({ info: { id: "seeds", cwd: CWD }, created_at: at(30), updated_at: at(31) }));
    write(`${SEEDS}/chat_history.jsonl`, grok("List the seeds.", "Peas and leeks."));
    write(`${SEEDS}/usage.json`, JSON.stringify({ session: { inputTokens: 500, outputTokens: 5 } }));
    // A name with what restic reads as a pattern, or a variable, in it.
    write(`.claude/projects/${projectFolder(CWD)}/beans/tool-results/[a] $HOME*.txt`, "a made-up tool's output");
    await take();
    await read();
    await hear();
    expect(heard()).toEqual(SAID);
    expect(tokens()).toEqual(TOKENS);
    rmSync(home, { recursive: true });
    mkdirSync(home);
    await snapshot(NIGHT);
    expect(await leave()).toMatchObject({ left: 5, stays: 0, problems: [] });
    expect(here()).toEqual([]);
    expect(staged()).toEqual([]);
    lines = [];
  });

  afterEach(() => {
    db.close();
    words.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps its rows, its measures and its words, and the NAS is not asked", async () => {
    expect(await read()).toMatchObject({ files: 2, read: 0, onNas: 0 });
    await hear();
    expect(tokens()).toEqual(TOKENS);
    expect(heard()).toEqual(SAID);
    expect(lines.join("\n")).not.toContain("NAS");
  });

  it("is brought back to be read when every session is read again, and removed after", async () => {
    db.exec("UPDATE llm_session SET input_tokens = 1");
    words.exec("UPDATE said SET text = 'not what was said'");
    expect(await read({ from: nas, again: true })).toMatchObject({ read: 2, indexed: 2, onNas: 0 });
    expect(tokens()).toEqual(TOKENS);
    expect(here()).toEqual([]);
    expect(await hear({ from: nas, again: true })).toMatchObject({ read: 4, onNas: 0 });
    expect(heard()).toEqual(SAID);
    expect(here()).toEqual([]);
    expect(staged()).toEqual([]);
  });

  it("is named, and kept as the index has it, when every session is read again and the NAS does not answer", async () => {
    expect(await read({ again: true })).toMatchObject({ read: 0, onNas: 2, leftOut: {} });
    for (const file of [BEANS, SEEDS]) expect(lines.filter((line) => line.includes(join(home, file)) && line.includes("the made-up NAS did not answer"))).toHaveLength(1);
    expect(await hear({ again: true })).toMatchObject({ read: 0, onNas: 2 });
    expect(tokens()).toEqual(TOKENS);
    expect(heard()).toEqual(SAID);
    // Nothing of the failure is kept that would leave a session out of the next pass.
    expect(await read({ from: nas, again: true })).toMatchObject({ indexed: 2, onNas: 0 });
  });

  it("is indexed and heard by an index made afresh, once the NAS answers", async () => {
    const index = openAiUsage(join(root, "afresh.sqlite"));
    const into = openWords(join(root, "afresh-words.sqlite"));
    try {
      expect(await read({ index })).toMatchObject({ read: 0, onNas: 2 });
      expect(await read({ index, from: nas })).toMatchObject({ indexed: 2, onNas: 0 });
      expect(tokens(index)).toEqual(TOKENS);
      await hear({ index, into });
      expect(new Set(Object.values(heard(into)))).toEqual(new Set([`(${ON_NAS})`]));
      await hear({ index, into, from: nas });
      expect(heard(into)).toEqual(SAID);
      expect(here()).toEqual([]);
    } finally {
      index.close();
      into.close();
    }
  });

  // A bug the night's review of 31 December 2026 found: the word index kept as it was, over an index made afresh whose
  // events are numbered one on, stopped at the first session on the NAS alone, or dropped the words of the next.
  it("keeps its words in the word index when an index made afresh numbers its events differently", async () => {
    const index = openAiUsage(join(root, "afresh.sqlite"));
    try {
      const source = Number(index.prepare("INSERT INTO source (platform, connector, kind, label, started_at, status) VALUES ('claude-code', 'llm-sessions', 'app-db', 'test', 0, 'ok')").run().lastInsertRowid);
      new EventWriter(index, "claude-code", source, {}, dataDir).llmSession({ kind: "llm-session", id: "orchard", entrypoint: "cli", project: CWD, file: join(dataDir, "orchard.jsonl"), startedAt: Date.parse(at(50)), endedAt: Date.parse(at(51)), bytes: 10 });
      await read({ index, from: nas });
      await hear({ index });
      expect(heard()).toEqual(SAID);
      const events = (from: DatabaseSync | Db, query: string) => from.prepare(query).all();
      expect(events(words, "SELECT native, event FROM said ORDER BY native")).toEqual(events(index, "SELECT native_id AS native, id AS event FROM event WHERE detail = 'llm_turn' ORDER BY native_id"));
    } finally {
      index.close();
    }
  });

  it("is restored when it is opened, there until the next night's pass, and says why when it cannot be", async () => {
    await read({ from: nas, again: true });
    const open = (from: FromNas) => runPromise(openLlmContent(db, dataDir, sessionEvent("beans"), { nas: from }));
    const refused = await open(DOWN).catch((error: Error) => error);
    expect(refused).toBeInstanceOf(ContentAwayError);
    expect((refused as Error).message).toContain("left this Mac for the NAS on 2026-12-23, and could not be brought back: the made-up NAS did not answer");
    expect((await open(nas))!.turns.map(({ text }) => text)).toEqual(["Where do the beans go?", "Along the fence."]);
    expect(here()).toEqual([`claude-code/projects/${projectFolder(CWD)}/beans.jsonl.zst`]);
    // Here again, it is read without the NAS.
    expect((await open(DOWN))!.turns).toHaveLength(2);
    expect(await leave(NIGHT + 4 * DAY)).toMatchObject({ left: 0, problems: [] });
    expect(here()).toEqual([]);
    expect((await open(nas))!.turns).toHaveLength(2);
  });

  it("is not opened from a snapshot that gives back other bytes than those that left", async () => {
    await read({ from: nas, again: true });
    const record = JSON.parse(readFileSync(awayFile(dataDir, "claude-code"), "utf8")) as AwayVersions;
    record[BEANS.replace(".claude/", "")]![1]!.sha256 = "0".repeat(64);
    writeFileSync(awayFile(dataDir, "claude-code"), JSON.stringify(record));
    await expect(runPromise(openLlmContent(db, dataDir, sessionEvent("beans"), { nas }))).rejects.toThrow("is not what left");
    expect(here()).toEqual([]);
  });

  it("is read whole when its tool went on with only some of its files", async () => {
    // The chat went on after it left, so it is a new version here; the summary and the usage are on the NAS alone.
    write(`${SEEDS}/chat_history.jsonl`, grok("List the seeds.", "Peas and leeks.") + grok("And the bulbs?", "Garlic."), NIGHT);
    await take();
    rmSync(join(home, ".grok"), { recursive: true });
    expect(await read({ from: nas })).toMatchObject({ read: 1, indexed: 1, onNas: 0 });
    await hear({ from: nas });
    expect(heard()).toMatchObject({ ...SAID, "seeds:3": "And the bulbs?", "seeds:4": "Garlic." });
    expect(here()).toEqual([`grok/sessions/garden/seeds/chat_history.jsonl.changed-1.zst`]);
  });

  it("is read together with the copy another account went on with", async () => {
    write(BEANS_ACCOUNT, claude("beans", 0, "Where do the beans go?", "Along the fence.") + claude("beans", 5, "And the peas?", "Beside them."), NIGHT);
    // The account's file is here and the first's is on the NAS alone: neither is read without the other.
    expect(await read()).toMatchObject({ read: 0, onNas: 1 });
    expect(await read({ from: nas })).toMatchObject({ indexed: 1, onNas: 0 });
    await hear({ from: nas });
    expect(heard()).toMatchObject({ ...SAID, "beans-u5": "And the peas?", "beans-a5": "Beside them." });
    expect(here()).toEqual([]);
  });

  it("gives the first mate's turns to an index made afresh", async () => {
    const data = join(home, "infinitary");
    const cwd = join(data, FIRST_MATE_HOME);
    const rel = `.claude-infinitary-aa11bb22/projects/${projectFolder(cwd)}/helm.jsonl`;
    write(rel, claude("helm", 0, "Is the shed painted?", "It is.", cwd));
    mkdirSync(data, { recursive: true });
    await take();
    // Its account's folder stays when its sessions are deleted.
    rmSync(join(home, rel));
    await snapshot(NIGHT + 3 * DAY);
    await leave(NIGHT + 6 * DAY);
    expect(here()).toEqual([]);
    const file = () => {
      const waiting: Array<Waiting<string>> = [];
      const filed = fileFirstMateTurns(db, data, { dataDir, sources: warehouseSources(home, null, data), onNas: (one) => waiting.push(one) });
      return { filed, waiting };
    };
    const { filed, waiting } = file();
    expect([filed, waiting.map(({ item }) => item)]).toEqual([0, [join(home, rel)]]);
    expect(await runPromise(inTurn({ dataDir, nas, waiting, work: () => Effect.sync(() => (expect(file()).toEqual({ filed: 1, waiting: [] }), [])) }))).toEqual([]);
    expect(file()).toEqual({ filed: 0, waiting: [] });
  });

  it("leaves with many others in one read of the NAS and one line, each in the record, and one changed there stays", async () => {
    const many = Array.from({ length: 30 }, (_, i) => `.claude/projects/${projectFolder(CWD)}/bed-${i}.jsonl`);
    for (const [i, file] of many.entries()) write(file, claude(`bed-${i}`, i, `What grows in bed ${i}?`, "Kale."));
    await take();
    await snapshot(NIGHT + 3 * DAY);
    const changed = join(transcriptsFolder(dataDir), "claude-code", `${many[7]!.replace(".claude/", "")}.zst`);
    appendFileSync(changed, "not what the snapshot holds");
    lines = [];
    expect(await leave(NIGHT + 6 * DAY)).toMatchObject({ left: 29, stays: 0, problems: [expect.stringContaining("bed-7.jsonl: the NAS's copy")] });
    expect(here()).toEqual([`claude-code/projects/${projectFolder(CWD)}/bed-7.jsonl.zst`]);
    const record = JSON.parse(readFileSync(awayFile(dataDir, "claude-code"), "utf8")) as AwayVersions;
    expect(Object.keys(record).filter((rel) => rel.includes("/bed-"))).toHaveLength(29);
    expect(lines.filter((line) => line.includes("left the Mac: "))).toEqual([expect.stringContaining("29 whole files of claude-code")]);
  });

  it("is looked for on the NAS in its turn once there are more places than a night lists, each within that many nights", async () => {
    const nights = [0, 1].map((n) => runPromise(checkAway({ dataDir, restic: nas.restic, now: NIGHT + (4 + n) * DAY, most: 1 })));
    const looked = (await Promise.all(nights)).map((night) => (expect(night).toMatchObject({ versions: 5, lost: [] }), night.looked));
    // Two sources left, from one snapshot: Claude Code's two files and Grok's three.
    expect(looked[0]! + looked[1]!).toBe(5);
  });
});
