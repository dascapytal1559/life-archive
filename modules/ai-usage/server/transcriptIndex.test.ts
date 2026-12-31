// What is recorded of the stored transcripts, kept in one database in place of two JSON files a source. What was asked:
// the nightly pass goes on as the record outgrows what one string holds, the present records carried over with nothing
// lost, and a tested way back.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runPromise } from "life-archive/sdk/server.ts";
import { recordsOf } from "../testing/transcriptRecords.ts";
import { AwayCopies } from "./awayFiles.ts";
import { otherComputers } from "./otherComputers.ts";
import { type AwayVersion, openForWriting, type SourceRecords, type StoredFile, transcriptIndexFile, withTranscriptIndex } from "./transcriptIndex.ts";
import { captureTranscripts, recordsToJson, storedBytes, type TranscriptSource, transcriptsFolder } from "./transcripts.ts";

const SHA = "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03"; // of "hello\n"
const HERE = "projects/garden/beans.jsonl";
const GONE = "projects/garden/peas.jsonl";
const LEFT: AwayVersion = { size: 412, sha256: "a".repeat(64), snapshot: "b".repeat(64), snapshotTime: "2026-12-27T06:00:41.120331+11:00", leftAt: "2026-12-30T19:14:02.511Z" };

/** Another computer's source. Its file's name written whole reads as an email address to the privacy check. */
const OTHER = "codex@garden-server";

let root: string;
let dataDir: string;
let source: TranscriptSource;
/** What the code from before kept in agent.json and agent.away.json, and in those of another computer's source. */
let agent: SourceRecords;
let other: SourceRecords;

const at = (name: string) => join(transcriptsFolder(dataDir), name);
const pass = (dryRun = false) => runPromise(captureTranscripts({ dataDir, sources: [source], minFreeBytes: 0, dryRun }));
const json = (name: string) => JSON.parse(readFileSync(at(name), "utf8"));
const stored = (rel: string, version = "") => at(join("agent", `${rel}${version}.zst`));
const put = (file: string, bytes: string | Buffer) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-usage-index-"));
  dataDir = join(root, "archive");
  put(join(dataDir, "core.sqlite"), "");
  source = { name: "agent", about: "a made-up tool", root: join(root, "home", ".agent"), take: ["projects"] };
  // One file its tool still has, unchanged since; one it deleted, which was rewritten once and whose first version left.
  put(join(source.root, HERE), "hello\n");
  utimesSync(join(source.root, HERE), 1_798_000_000.25, 1_798_000_000.25);
  put(stored(HERE), zstdCompressSync(Buffer.from("hello\n")));
  put(stored(GONE, ".changed-1"), zstdCompressSync(Buffer.from("hello\n")));
  agent = {
    index: { root: source.root, takenOnceAt: "2026-12-10T19:00:00.000Z", files: {
      [HERE]: { size: 6, mtimeMs: 1_798_000_000_250, sha256: SHA, versions: 1, stored: 15, earlier: 0 },
      [GONE]: { size: 6, mtimeMs: 1_797_000_000_123.4567, sha256: SHA, versions: 2, stored: 15, earlier: 412, goneAt: "2026-12-20T19:00:00.000Z", stamp: "6:1797000000123.4567" },
    } },
    away: { [GONE]: { 1: LEFT } },
  };
  other = { index: { root: "/home/sample/.codex", files: { "sessions/rollout-1.jsonl": { size: 9, mtimeMs: 1, sha256: SHA, versions: 1, stored: 20, earlier: 0 } } }, away: {} };
  put(at("agent.json"), JSON.stringify(agent.index));
  put(at("agent.away.json"), `${JSON.stringify(agent.away)}\n`);
  put(at(`${OTHER}.json`), JSON.stringify(other.index));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("carries every record over at the first pass, which takes nothing anew, and writes them back as they were", async () => {
  expect((await pass()).sources[0]).toMatchObject({ new: 0, grown: 0, replaced: 0, same: 1, read: 0, files: 2, goneTotal: 1, awayVersions: 1, awayBytes: 412, storedBytes: 30, problems: [] });
  expect(recordsOf(dataDir, "agent")).toEqual(agent);
  expect(recordsOf(dataDir, OTHER)).toEqual(other);
  expect(existsSync(at("agent.away.json"))).toBe(false);
  // The code from before parses this file first of all, and must stop there.
  expect(() => json("agent.json")).toThrow(SyntaxError);

  await runPromise(recordsToJson(dataDir));
  expect([json("agent.json"), json("agent.away.json"), json(`${OTHER}.json`)]).toEqual([agent.index, agent.away, other.index]);
  expect(readdirSync(transcriptsFolder(dataDir)).filter((name) => name.startsWith("index.sqlite") || name.includes("garden-server.away"))).toEqual([]);
  // And over again, should this code come back.
  expect((await pass()).sources[0]).toMatchObject({ same: 1, read: 0, files: 2 });
  expect(recordsOf(dataDir, "agent")).toEqual(agent);
});

it("is read from the JSON files until a pass has moved them, and a look changes neither", async () => {
  expect((await pass(true)).sources[0]).toMatchObject({ new: 0, same: 1, files: 2, awayVersions: 1 });
  expect(otherComputers(dataDir).map(({ tool, computer, source: { root } }) => [tool, computer, root])).toEqual([["codex", "garden-server", "/home/sample/.codex"]]);
  expect(new AwayCopies(dataDir).needs(stored(GONE))).toEqual([{ file: stored(GONE), left: LEFT }]);
  expect(existsSync(transcriptIndexFile(dataDir))).toBe(false);
  expect(json("agent.json")).toEqual(agent.index);
});

it("stops, with every record and stored file as it was, when one JSON file cannot be read", async () => {
  writeFileSync(at(`${OTHER}.json`), '{"root":"/home/sample/.codex","files":{"sessions/ro');
  await expect(pass()).rejects.toThrow(`${OTHER}.json cannot be read`);
  expect([json("agent.json"), json("agent.away.json")]).toEqual([agent.index, agent.away]);
  writeFileSync(at(`${OTHER}.json`), JSON.stringify(other.index));
  await pass();
  expect(recordsOf(dataDir, "agent")).toEqual(agent);
});

it("takes nothing over what is stored when the database is lost", async () => {
  await pass();
  rmSync(transcriptIndexFile(dataDir));
  writeFileSync(join(source.root, HERE), "something else\n");
  await expect(pass()).rejects.toThrow("bring it back from a backup");
  expect(storedBytes(stored(HERE)).toString()).toBe("hello\n");
});

it("finishes what a pass killed as it moved them left, and stops at a JSON file that says otherwise", async () => {
  await pass();
  writeFileSync(at("agent.json"), JSON.stringify(agent.index));
  writeFileSync(at("agent.away.json"), JSON.stringify(agent.away));
  await pass();
  expect(existsSync(at("agent.away.json"))).toBe(false);
  expect(recordsOf(dataDir, "agent")).toEqual(agent);
  writeFileSync(at("agent.json"), JSON.stringify({ ...agent.index, files: { [HERE]: agent.index.files[HERE] } }));
  await expect(pass()).rejects.toThrow("say different things");
});

it("goes through more files than it reads at a time, each once, and only a folder's when asked for those", async () => {
  const entry: StoredFile = agent.index.files[HERE]!;
  const paths = Array.from({ length: 2500 }, (_, i) => `crewmates/${String(i).padStart(4, "0")}/notes.txt`);
  const index = await openForWriting(dataDir);
  try {
    index.save({ name: "many", root: "/home/sample" }, [...paths, "crewmates.txt", "crewmates0"].map((path) => [path, entry] as const));
    index.saveLeft("many", paths.flatMap((path) => [1, 2].map((version) => ({ path, version, left: LEFT }))));
  } finally {
    index.close();
  }
  withTranscriptIndex(dataDir, (index) => {
    expect([...index.files("many", { under: "crewmates" })].map(([path]) => path)).toEqual(paths);
    expect([...index.files("many")]).toHaveLength(2502);
    expect([...index.leftVersions("many")].map(({ path, version }) => `${path} ${version}`)).toEqual(paths.flatMap((path) => [`${path} 1`, `${path} 2`]));
  });
});

it("waits for a pass that runs before it writes the records back as JSON", async () => {
  await pass();
  put(join(dataDir, "modules", "ai-usage", "staging", "transcripts", ".lock"), String(process.pid));
  expect((await runPromise(Effect.flip(recordsToJson(dataDir)))).message).toContain("another transcripts' pass is running");
  expect(existsSync(transcriptIndexFile(dataDir))).toBe(true);
});
