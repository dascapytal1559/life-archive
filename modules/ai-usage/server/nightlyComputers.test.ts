// The nightly copy of what Infinitary leaves on another of the owner's computers (nightlyComputers.ts). What is asked:
// the session files made there that Infinitary's record here does not keep, subagents' among them, reach the archive by
// a small one-way copy each night before Claude Code deletes them, counted once with this computer's own, with
// the words of the calls held there. Two made-up homes in one folder; the stand-in for ssh runs what it is sent on the other.

import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { dayKey, type Db, runPromise, setMeta } from "life-archive/sdk/server.ts";
import { compressConversation } from "../fixtures/compressedConversation.ts";
import { INFINITARY_FILED_KEY, openAiUsage } from "./db.ts";
import { stagingFolder, transcriptsFolder } from "./folders.ts";
import { INFINITARY_TAKE, stagedFolder } from "./infinitary.ts";
import { takeFromComputer } from "./nightlyComputers.ts";
import { recordsOf } from "../testing/transcriptRecords.ts";
import { captureTranscripts, storedBytes } from "./transcripts.ts";
import { usageAnswer } from "./usage.ts";
import { otherComputersSources, warehouseSources } from "./warehouse/sources.ts";
import { importWarehouse } from "./warehouse/warehouse.ts";
import { takeCalls } from "./words/calls.ts";

const COMPUTER = { name: "garden-server", ssh: "garden" };
const ACCOUNT = ".claude-infinitary-aa11bb22";
const PROJECT = `${ACCOUNT}/projects/-home-other-infinitary-work-worktrees-3a4b5c6d`;
/** A session Infinitary here keeps whole, one of which it has only the beginning, and one it has nothing of. */
const [WHOLE, SHORT, UNKEPT] = [1, 2, 3].map((n) => `5d0c1a52-0000-4000-8000-00000000000${n}`);
const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 3, minute)).toISOString();
const NOW = Date.parse(at(59));

const jsonl = (entries: unknown[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
const session = (id: string, minute: number, more: object = {}) => {
  const base = { sessionId: id, cwd: "/home/other/infinitary/work/worktrees/3a4b5c6d", entrypoint: "sdk-ts", version: "2.1.300", ...more };
  return jsonl([
    { ...base, type: "user", uuid: `${id}-u${minute}`, timestamp: at(minute), message: { role: "user", content: "Sow the broad beans." } },
    { ...base, type: "assistant", uuid: `${id}-a${minute}`, timestamp: at(minute + 1), message: { id: `${id}-m${minute}`, model: "claude-opus-5-5", content: [{ type: "text", text: "Sown in two rows." }], usage: { input_tokens: 10, output_tokens: 5 } } },
  ]);
};
const ending = jsonl([{ type: "cost-state", timestamp: at(9), totalCostUSD: 0.5 }]);
const SUBAGENT = `${PROJECT}/${WHOLE}/subagents/agent-a7.jsonl`;
const THERE: Record<string, string> = {
  [`${PROJECT}/${WHOLE}.jsonl`]: session(WHOLE, 0),
  [`${PROJECT}/${SHORT}.jsonl`]: session(SHORT, 4) + ending,
  [`${PROJECT}/${UNKEPT}.jsonl`]: session(UNKEPT, 8),
  [SUBAGENT]: session(WHOLE, 2, { isSidechain: true, agentId: "a7" }),
  [SUBAGENT.replace(".jsonl", ".meta.json")]: '{"agentType":"general-purpose"}',
  [`${PROJECT}/${WHOLE}/tool-results/b1.txt`]: "bean seeds, 40\n",
  // A sign-in, which no pass takes, though its folder's name is one of those taken.
  [`${ACCOUNT}/file-history/.credentials.json`]: "{}",
};
const LEDGER = { input: 40, cacheRead: 0, cacheWrite: 0, output: 20 };

let root: string;
let dataDir: string;
let there: string;
let data: string;
let ssh: string;
let db: Db;
let said: string[];

const put = (home: string, rel: string, text: string) => {
  mkdirSync(dirname(join(home, rel)), { recursive: true });
  writeFileSync(join(home, rel), text);
};
const night = (more: object = {}) => runPromise(takeFromComputer({ dataDir, computer: COMPUTER, ssh, minFreeBytes: 0, log: (line) => said.push(line), ...more }));
/** What is kept of a source of the other computer's. Its name written out whole reads as an email address, which the night's privacy check stops. */
const index = (source = "claude-infinitary") => recordsOf(dataDir, `${source}@${COMPUTER.name}`).index.files;
const kept = (rel: string) => storedBytes(join(transcriptsFolder(dataDir), "claude-infinitary@garden-server", `${rel}.zst`)).toString();
const warehouse = () => Effect.runPromise(importWarehouse({
  db, dataDir, connector: { roots: [], projects: [] }, lockDir: join(root, "lock"), now: () => NOW,
  sources: [...warehouseSources(join(root, "here"), null, join(root, "here", "infinitary")), ...otherComputersSources(dataDir)],
}));
const sessions = () => db.prepare(
  `SELECT e.native_id AS id, d.name AS computer FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id LEFT JOIN device d ON d.id = e.device_id ORDER BY e.at`,
).all();
/** The database there of the calls held there, each with the words of one side. */
const callsThere = (calls: Record<string, string>) => {
  mkdirSync(data, { recursive: true });
  const infinitary = new DatabaseSync(join(data, "firstmate.db"));
  infinitary.exec(`DROP TABLE IF EXISTS call_words; CREATE TABLE call_words (call_id TEXT NOT NULL, piece TEXT NOT NULL, started_at INTEGER NOT NULL, length_ms INTEGER NOT NULL,
    at_ms INTEGER NOT NULL, seq INTEGER NOT NULL, who TEXT NOT NULL, call_turn TEXT NOT NULL, words TEXT NOT NULL, cut INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (call_id, piece)) WITHOUT ROWID`);
  for (const [call, words] of Object.entries(calls)) infinitary.prepare("INSERT INTO call_words VALUES (?, 'captain-0', ?, 60000, 0, 1, 'captain', 'turn-0', ?, 0)").run(call, Date.parse(at(0)), words);
  infinitary.close();
};
const calls = () => {
  const file = new DatabaseSync(join(dataDir, "modules", "ai-usage", "calls.sqlite"), { readOnly: true });
  try {
    return file.prepare("SELECT call_id AS call, words, gone_at IS NOT NULL AS gone FROM call JOIN piece ON piece.call = call.id ORDER BY call_id").all();
  } finally {
    file.close();
  }
};

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "nightly-computers-"));
  dataDir = join(root, "archive");
  put(dataDir, "core.sqlite", "");
  there = join(root, "there");
  data = process.platform === "darwin" ? join(there, "Library", "Application Support", "infinitary") : join(there, ".config", "infinitary");
  said = [];
  ssh = join(root, "ssh");
  // "down": it does not answer. "cut": the connection drops 700 bytes into a bundle. "gone": the file it names is deleted before a copy.
  writeFileSync(ssh, `#!/bin/sh
for command; do :; done
[ -e '${root}/down' ] && { echo 'ssh: connect to host garden port 22: Operation timed out' >&2; exit 255; }
unset XDG_CONFIG_HOME; HOME='${there}'; export HOME; cd '${there}'
case "$command" in *'tar -cf'*) [ -e '${root}/gone' ] && rm -f "$(cat '${root}/gone')"; [ -e '${root}/cut' ] && { sh -c "$command" | head -c 700; exit 255; };; esac
exec sh -c "$command"
`);
  chmodSync(ssh, 0o755);
  for (const [rel, text] of Object.entries(THERE)) put(there, rel, text);

  // This computer's Infinitary: its copies of the sessions it ran there, one cut short of its last lines, in the archive.
  const here = join(root, "here", "infinitary");
  for (const [id, text] of [[WHOLE, session(WHOLE, 0)], [SHORT, session(SHORT, 4)]]) {
    put(here, `crewmates/3a4b5c6d/sessions/${id}.jsonl`, text);
    put(here, `crewmates/3a4b5c6d/sessions/${id}.served.jsonl`, `${JSON.stringify({ kind: "contract", at: Date.parse(at(0)) })}\n`);
  }
  await runPromise(captureTranscripts({ dataDir, sources: [{ name: "infinitary", about: "Infinitary", root: here, take: INFINITARY_TAKE }], minFreeBytes: 0 }));

  db = openAiUsage(join(dataDir, "ai-usage.sqlite"));
  // The four sessions' calls as Infinitary's ledger books them.
  db.prepare(`INSERT INTO llm_infinitary_usage (at, id, day, task, provider, model, input, cache_read, cache_write, output, cost_usd, t3) VALUES (?, 1, ?, '3a4b5c6d', 'anthropic-claude', 'claude-opus-5-5', 40, 0, 0, 20, 0.5, 0)`)
    .run(Date.parse(at(0)), dayKey(Date.parse(at(0))));
  setMeta(db, INFINITARY_FILED_KEY, JSON.stringify({ data: here, filedAt: NOW }));
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

it("brings only what the archive has less of, each session then counted once and its tokens the ledger's", async () => {
  expect(await night({ dryRun: true })).toBe(0);
  expect(index()).toEqual({});
  expect(await night()).toBe(0);
  const brought = Object.keys(THERE).filter((rel) => rel !== `${PROJECT}/${WHOLE}.jsonl` && !rel.includes("credentials")).sort();
  expect(Object.keys(index()).sort()).toEqual(brought);
  for (const rel of brought) expect(kept(rel)).toBe(THERE[rel]);
  expect(existsSync(join(stagingFolder(dataDir, "computers"), "brought"))).toBe(false);

  await warehouse();
  expect(sessions()).toEqual([
    // Read from Infinitary's copy, which does not say where it ran.
    { id: WHOLE, computer: null },
    { id: `${WHOLE}/agent-a7`, computer: "garden-server" },
    { id: SHORT, computer: "garden-server" },
    { id: UNKEPT, computer: "garden-server" },
  ]);
  const page = usageAnswer(db, { days: 2, today: dayKey(NOW), now: NOW });
  expect(page.days.flatMap((day) => day.providers.map((p) => p.tokens))).toEqual([LEDGER]);
});

it("brings nothing twice, follows a file that grew, and keeps one deleted there", async () => {
  await night();
  said = [];
  await night();
  expect(said[0]).toContain("0 to bring");
  const more = session(WHOLE, 6, { isSidechain: true, agentId: "a7" });
  appendFileSync(join(there, SUBAGENT), more);
  utimesSync(join(there, SUBAGENT), NOW / 1000, NOW / 1000);
  const deleted = `${PROJECT}/${UNKEPT}.jsonl`;
  rmSync(join(there, deleted));
  await night();
  expect(kept(SUBAGENT)).toBe(THERE[SUBAGENT] + more);
  expect(index()[SUBAGENT]).toMatchObject({ versions: 1 });
  expect(kept(deleted)).toBe(THERE[deleted]);
  expect(Object.entries(index()).filter(([, { goneAt }]) => goneAt).map(([rel]) => rel)).toEqual([deleted]);
});

it("files nothing of a bundle cut short, keeps those before it, and takes the rest the next time", async () => {
  writeFileSync(join(root, "cut"), "");
  await expect(night()).rejects.toThrow("the copy was cut off");
  expect(index()).toEqual({});
  rmSync(join(root, "cut"));
  // A bundle a file.
  expect(await night({ bundleBytes: 1 })).toBe(0);
  expect(kept(SUBAGENT)).toBe(THERE[SUBAGENT]);
  expect(Object.keys(index())).toHaveLength(5);
});

it("says what it could not read, and marks nothing gone while the computer does not answer or a folder there is locked", async () => {
  await night();
  writeFileSync(join(root, "down"), "");
  await expect(night()).rejects.toThrow("Operation timed out");
  rmSync(join(root, "down"));
  // One deleted between the listing and the copy is no problem; one that cannot be read is.
  put(there, `${PROJECT}/${WHOLE}/tool-results/b2.txt`, "");
  writeFileSync(join(root, "gone"), join(there, PROJECT, WHOLE, "tool-results", "b2.txt"));
  expect(await night()).toBe(0);
  if (process.getuid?.() !== 0) {
    const locked = join(there, PROJECT, WHOLE, "tool-results", "b3.txt");
    put(there, `${PROJECT}/${WHOLE}/tool-results/b3.txt`, "");
    chmodSync(locked, 0o000);
    expect(await night()).toBe(1);
    rmSync(locked);
    chmodSync(join(there, PROJECT, WHOLE), 0o000);
    try {
      expect(await night()).toBe(1);
    } finally {
      chmodSync(join(there, PROJECT, WHOLE), 0o755);
    }
  }
  expect(Object.values(index()).filter(({ goneAt }) => goneAt)).toEqual([]);
});

it.skipIf(spawnSync("sqlite3", ["-version"]).error)("keeps the calls held there with this computer's, each found deleted by its own alone, and their sound", async () => {
  const here = join(root, "here", "infinitary");
  callsThere({ "7be2-shed": "Is the shed roof sealed?" });
  put(data, "calls/7be2-shed.wav", "RIFF");
  await night();
  expect(Object.keys(index("infinitary"))).toContain("calls/7be2-shed.wav");
  // This computer's own Infinitary, which has one call more.
  put(here, "firstmate.db", "");
  const own = new DatabaseSync(join(here, "firstmate.db"));
  own.exec(`ATTACH '${join(data, "firstmate.db")}' AS there; CREATE TABLE call_words AS SELECT * FROM there.call_words; UPDATE call_words SET call_id = '0f3c-garden', words = 'Where did we leave the irrigation timer?'`);
  own.close();
  takeCalls(dataDir, here);
  await night();
  expect(calls()).toEqual([
    { call: "0f3c-garden", words: "Where did we leave the irrigation timer?", gone: 0 },
    { call: "7be2-shed", words: "Is the shed roof sealed?", gone: 0 },
  ]);
  callsThere({});
  await night();
  expect(calls()).toEqual([expect.objectContaining({ call: "0f3c-garden", gone: 0 }), expect.objectContaining({ call: "7be2-shed", gone: 1 })]);
});

// What is asked: the same holds for files read from another computer. Its Infinitary compresses a closed task's conversations.
it("takes a conversation compressed there as the plain file it was: none the archive has, one it has not, once", async () => {
  const [LATER, UNSEEN] = [4, 5].map((n) => `5d0c1a52-0000-4000-8000-00000000000${n}`);
  const conversation = (id: string) => `crewmates/3a4b5c6d/sessions/${id}.jsonl`;
  const putThere = (id: string, text: string) => put(data, conversation(id), text);
  const file = "infinitary@garden-server";
  const files = () => index("infinitary");
  putThere(WHOLE, session(WHOLE, 0));
  putThere(UNKEPT, session(UNKEPT, 8));
  putThere(LATER, session(LATER, 12));
  // Just under a second's end, so that the compressed file's date is the next second's.
  utimesSync(join(data, conversation(UNKEPT)), 1_798_000_000.9996, 1_798_000_000.9996);
  rmSync(join(there, ACCOUNT), { recursive: true });
  // Taken plain one night, compressed by the next.
  expect(await night()).toBe(0);
  expect(Object.keys(files()).sort()).toEqual([conversation(UNKEPT), conversation(LATER)].sort());
  const before = files();
  for (const id of [WHOLE, UNKEPT, LATER]) compressConversation(join(data, conversation(id)));
  // And one never seen plain.
  putThere(UNSEEN, session(UNSEEN, 16));
  compressConversation(join(data, conversation(UNSEEN)));
  said = [];
  expect(await night()).toBe(0);
  expect(said.find((line) => line.startsWith(`${file}: 4 files there`))).toContain("1 to bring");
  const { [conversation(UNSEEN)]: unseen, ...others } = files();
  expect(others).toEqual(before);
  expect(unseen).toMatchObject({ versions: 1 });
  expect(storedBytes(join(transcriptsFolder(dataDir), file, `${conversation(UNSEEN)}.zst`)).toString()).toBe(session(UNSEEN, 16));
  said = [];
  expect(await night()).toBe(0);
  expect(said.find((line) => line.startsWith(`${file}: 4 files there`))).toContain("0 to bring");
});

// What is asked: a file the archive has from another source is not brought, also once the staged files are kept as sets.
it("does not bring the files staged for a session that the archive keeps as a set", async () => {
  const staged = `crewmates/3a4b5c6d/sessions/staged/${WHOLE}`;
  const here = join(root, "here", "infinitary");
  for (const home of [here, data]) put(home, `${staged}/runbook-files/sowing/SKILL.md`, "# Sowing\n");
  put(data, `${staged}/runbook-files/sowing/beans.md`, "Broad beans in autumn.\n");
  await runPromise(captureTranscripts({ dataDir, sources: [{ name: "infinitary", about: "Infinitary", root: here, take: INFINITARY_TAKE, staged: stagedFolder }], minFreeBytes: 0 }));
  await night();
  expect(Object.keys(index("infinitary"))).toEqual([`${staged}/runbook-files/sowing/beans.md`]);
});
