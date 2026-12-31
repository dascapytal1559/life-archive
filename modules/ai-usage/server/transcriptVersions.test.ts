// Stored transcripts leaving the Mac for the NAS (transcriptVersions.ts), against a real restic repository in a temporary
// folder, made-up databases and made-up recordings: a database's newest version always stays, with what it is read from,
// an earlier one leaves only when a snapshot two nights old holds it and gives back the same bytes; a file its source lets leave whole leaves, every
// version, once unchanged for the source's days, under the same checks, and comes back from the snapshot its record
// names; everything that leaves is said and noted in the away record, and looked for where it says afterwards
// (awayCheck.ts). Skipped where restic is not installed.

import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Restic, runPromise, TRANSCRIPTS_TAG } from "life-archive/sdk/server.ts";
import { copyTestRepository, findRestic, FolderRepository, type PasswordStore } from "life-archive/sdk/testing.ts";
import { restoreVersion, storedFile } from "./databaseVersions.ts";
import { checkAway } from "./awayCheck.ts";
import { leaveForNas } from "./nightly.ts";
import { otherComputer } from "./otherComputers.ts";
import { leaveVersions } from "./transcriptVersions.ts";
import { recordLeft, recordsOf } from "../testing/transcriptRecords.ts";
import type { SourceRecords } from "./transcriptIndex.ts";
import { captureTranscripts, checkTranscripts, readCaptureStatus, sourceLine, type SourceResult, storedBytes, type TranscriptSource, transcriptsFolder, versionFile } from "./transcripts.ts";

const DAY = 86_400_000;
/** The made-up night the snapshot of the folders kept for ever is made. */
const NIGHT = Date.parse("2026-11-01T06:00:00+11:00");

const resticBin = (() => {
  try {
    return findRestic();
  } catch {
    return null;
  }
})();

class FilePassword implements PasswordStore {
  readonly command: string;
  private readonly file: string;
  constructor(file: string) {
    this.file = file;
    this.command = `cat ${file}`;
  }
  has() {
    return Effect.sync(() => existsSync(this.file));
  }
  store(password: string) {
    return Effect.promise(() => writeFile(this.file, password));
  }
}

const localTime = (at: number) => {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ");
};

describe.skipIf(!resticBin)("an earlier version of a database leaving the Mac", () => {
  let repoRoot: string;
  let root: string;
  let dataDir: string;
  let restic: Restic;
  let db: DatabaseSync;
  let source: TranscriptSource;
  let lines: string[];

  // A repository of its own for each test: the newest snapshot two nights old is the one a test made, not another's.
  beforeEach(async () => {
    repoRoot = await mkdtemp(join(tmpdir(), "ai-usage-versions-repo-"));
    await copyTestRepository(resticBin!, repoRoot);
    restic = new Restic(resticBin!, new FolderRepository(join(repoRoot, "repo")), new FilePassword(join(repoRoot, "password")), ["--no-cache", "--no-lock"]);
    root = await mkdtemp(join(tmpdir(), "ai-usage-versions-"));
    dataDir = join(root, "data");
    await mkdir(dataDir);
    await writeFile(join(dataDir, "core.sqlite"), "");
    const home = join(root, "home", "store");
    await mkdir(home, { recursive: true });
    db = new DatabaseSync(join(home, "threads.db"));
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE thread (id INTEGER PRIMARY KEY, title TEXT)");
    source = { name: "store", about: "a made-up store", root: home, take: ["threads.db", "notes.txt"], databases: ["threads.db"] };
    lines = [];
  });

  afterEach(async () => {
    db.close();
    await rm(repoRoot, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  });

  /** A night's change to the database, taken as a new version. */
  async function night(title = `a made-up thread ${Math.random()}`): Promise<SourceResult> {
    db.prepare("INSERT INTO thread (title) VALUES (?)").run(title);
    const status = await runPromise(captureTranscripts({ dataDir, sources: [source], minFreeBytes: 0 }));
    return status.sources[0];
  }

  const file = (version: number) => versionFile(join(transcriptsFolder(dataDir), "store", "threads.db"), version);
  /** What the record of the versions that left says of the made-up database. */
  const away = (): SourceRecords["away"][string] | undefined => recordsOf(dataDir, "store").away["threads.db"];
  const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

  /** The snapshot of the folders kept for ever, as the night's job makes it. */
  const snapshot = (at: number) =>
    runPromise(restic.run(["backup", "-q", "--tag", TRANSCRIPTS_TAG, "--time", localTime(at), "--", join("modules", "ai-usage", "transcripts")], { cwd: dataDir }));

  const leave = (now: number, { dryRun = false, nas = Effect.succeed(restic) as Effect.Effect<Restic, Error> } = {}) =>
    runPromise(leaveVersions({ dataDir, sources: [source], restic: nas, now, dryRun, log: (line) => lines.push(line) }));

  it("keeps only the newest version, the earlier ones read back whole from the NAS and each said and noted", async () => {
    for (let i = 0; i < 4; i++) await night();
    const before = [1, 2, 3, 4].map((v) => sha(file(v)));
    await snapshot(NIGHT);
    const result = await leave(NIGHT + 3 * DAY);
    expect(result).toMatchObject({ left: 3, stays: 0, problems: [] });
    expect([1, 2, 3, 4].map((v) => existsSync(file(v)))).toEqual([false, false, false, true]);
    expect(Object.keys(away()!)).toEqual(["1", "2", "3"]);
    expect(away()![2]).toMatchObject({ sha256: before[1], leftAt: new Date(NIGHT + 3 * DAY).toISOString() });
    // Each copy is a line of its own, naming the version.
    for (const version of [1, 2, 3]) expect(lines.some((line) => line.includes(`store/threads.db version ${version} `) && line.includes("left the Mac"))).toBe(true);
    expect(lines.filter((line) => line.includes("version 4"))).toEqual([]);
    // What the index points at is a snapshot of the folders kept for ever.
    expect((await runPromise(restic.snapshots(TRANSCRIPTS_TAG))).map((snap) => snap.id)).toContain(away()![1].snapshot);
  });

  it("is looked for on the NAS once it has left, and one whose snapshot is gone, or does not hold it whole, is said", async () => {
    // Agreed 9 December 2026: the NAS holds the only copy of what left, and nothing looked whether it still does.
    const look = (nas = Effect.succeed(restic) as Effect.Effect<Restic, Error>) => runPromise(checkAway({ dataDir, restic: nas, log: (line) => lines.push(line) }));
    for (let i = 0; i < 3; i++) await night();
    expect(await look(Effect.fail(new Error("the NAS must not be asked")))).toEqual({ versions: 0, looked: 0, lost: [] });
    await snapshot(NIGHT);
    await leave(NIGHT + 3 * DAY);
    expect(await look()).toEqual({ versions: 2, looked: 2, lost: [] });
    // The record of version 1 says another size than the snapshot holds, and version 9 is one it never held.
    const kept = away()!;
    await recordLeft(dataDir, "store", "threads.db", 1, { ...kept[1], size: kept[1].size + 1 });
    await recordLeft(dataDir, "store", "threads.db", 9, kept[2]);
    lines = [];
    expect((await look()).lost).toEqual([expect.stringMatching(/^store\/threads\.db version 1: snapshot .* holds /), expect.stringMatching(/^store\/threads\.db version 9: snapshot .* does not hold it$/)]);
    expect(lines.filter((line) => line.startsWith("PROBLEM transcripts: store/threads.db version "))).toHaveLength(2);
    await runPromise(restic.run(["forget", kept[1].snapshot]));
    expect((await look()).lost).toEqual([1, 2, 9].map((version) => expect.stringMatching(new RegExp(`^store/threads\\.db version ${version}: its snapshot .* is gone$`))));
  });

  it("leaves nothing of a snapshot under two nights old, and says why", async () => {
    for (let i = 0; i < 3; i++) await night();
    await snapshot(NIGHT);
    expect(await leave(NIGHT + DAY)).toMatchObject({ left: 0, stays: 2 });
    expect([1, 2, 3].map((v) => existsSync(file(v)))).toEqual([true, true, true]);
    expect(lines.join("\n")).toContain("no snapshot of the folders kept for ever is two nights old yet");
  });

  it("keeps a version the old enough snapshot does not hold yet, and takes it a night later", async () => {
    await night();
    await night();
    await snapshot(NIGHT);
    await night();
    await night();
    const result = await leave(NIGHT + 3 * DAY);
    // Versions 1 and 2 are in the snapshot (2 was the newest then, and is earlier now); 3 is not, and 4 is the newest.
    expect(result).toMatchObject({ left: 2, stays: 1 });
    expect([1, 2, 3, 4].map((v) => existsSync(file(v)))).toEqual([false, false, true, true]);
    expect(lines.join("\n")).toContain("store/threads.db version 3");
    expect(lines.join("\n")).toContain("does not hold it yet");
    await snapshot(NIGHT + 2 * DAY);
    expect(await leave(NIGHT + 5 * DAY)).toMatchObject({ left: 1, stays: 0 });
    expect([1, 2, 3, 4].map((v) => existsSync(file(v)))).toEqual([false, false, false, true]);
  });

  it("keeps a whole copy here while a version laid over it is, and lets them go together, each night coming back from the snapshot its record names", async () => {
    db.exec("CREATE TABLE body (thread INTEGER PRIMARY KEY, words BLOB)");
    const body = db.prepare("INSERT INTO body (words) VALUES (?)");
    for (let i = 0; i < 100; i++) body.run(randomBytes(9000));
    const store = join(transcriptsFolder(dataDir), "store", "threads.db");
    const here = () => [1, 2, 3, 4, 5].map((v) => existsSync(storedFile(store, v)));
    // A whole copy and two nights laid over it, then a night that rewrote it all, kept whole, and one over that.
    const titles = ["one", "two", "three"];
    for (const title of titles.slice(0, 2)) await night(title);
    await snapshot(NIGHT);
    await night(titles[2]);
    db.exec("UPDATE body SET words = randomblob(9000)");
    await night();
    await night();
    const files = [1, 2, 3, 4, 5].map((v) => storedFile(store, v));
    expect(files.map((f) => f.endsWith(".pages.zst"))).toEqual([false, true, true, false, true]);
    // The snapshot old enough holds versions 1 and 2; 3, which is read over both, is not on the NAS yet.
    expect(await leave(NIGHT + 3 * DAY)).toMatchObject({ left: 0, stays: 3, problems: [] });
    await snapshot(NIGHT + 3 * DAY);
    expect(await leave(NIGHT + 6 * DAY)).toMatchObject({ left: 3, stays: 0, problems: [] });
    expect(here()).toEqual([false, false, false, true, true]);
    for (const i of titles.keys()) {
      const back = join(root, `back-${i}`);
      const left = away()![i + 1];
      await runPromise(restic.run(["restore", left.snapshot, "--target", back]));
      const restored = join(root, `night-${i}.db`);
      await restoreVersion(join(back, relative(dataDir, files[i])), restored);
      const was = new DatabaseSync(restored);
      expect(was.prepare("SELECT title FROM thread ORDER BY id").all()).toEqual(titles.slice(0, i + 1).map((t) => ({ title: t })));
      was.close();
    }
    expect(await runPromise(checkTranscripts({ dataDir, sources: [source] }))).toMatchObject({ ok: 1, bad: [] });
  });

  it("keeps a version whose bytes the NAS does not give back the same", async () => {
    for (let i = 0; i < 3; i++) await night();
    await snapshot(NIGHT);
    await writeFile(file(1), "not what was kept");
    const result = await leave(NIGHT + 3 * DAY);
    expect(result).toMatchObject({ left: 1, problems: [expect.stringContaining("store/threads.db version 1: the NAS's copy")] });
    expect(readFileSync(file(1), "utf8")).toBe("not what was kept");
    expect(away()).toEqual({ 2: expect.anything() });
    expect(lines.some((line) => line.startsWith("PROBLEM transcripts: store/threads.db version 1"))).toBe(true);
  });

  it("goes on past a version that cannot be read, here or on the NAS, saying so as it is met, and leaves with the next", async () => {
    for (let i = 0; i < 4; i++) await night();
    await snapshot(NIGHT);
    // Version 1 cannot be read here; version 2's read from the NAS fails as restic does for a damaged pack.
    await rm(file(1));
    await mkdir(file(1));
    const failing = join(root, "restic-failing");
    await writeFile(failing, `#!/bin/sh\ncase "$*" in *dump*changed-1.*) echo "made-up damaged pack" >&2; exit 1 ;; esac\nexec ${JSON.stringify(resticBin!)} "$@"\n`, { mode: 0o755 });
    const nas = new Restic(failing, new FolderRepository(join(repoRoot, "repo")), new FilePassword(join(repoRoot, "password")), ["--no-cache", "--no-lock"]);
    const result = await leave(NIGHT + 3 * DAY, { nas: Effect.succeed(nas) });
    expect(result).toMatchObject({ left: 1, problems: [expect.stringContaining("version 1: "), expect.stringMatching(/version 2: .*made-up damaged pack/)] });
    expect([2, 3, 4].map((v) => existsSync(file(v)))).toEqual([true, false, true]);
    expect(Object.keys(away()!)).toEqual(["3"]);
    const said = (words: string) => lines.findIndex((line) => line.includes(words));
    expect(said("PROBLEM transcripts: store/threads.db version 2")).toBeLessThan(said("version 3"));
  });

  it("does not reach the NAS when nothing is waiting, and after one pass has nothing to do", async () => {
    for (let i = 0; i < 3; i++) await night();
    await snapshot(NIGHT);
    await leave(NIGHT + 3 * DAY);
    lines = [];
    const refused = Effect.fail(new Error("the NAS must not be asked"));
    expect(await leave(NIGHT + 4 * DAY, { nas: refused })).toMatchObject({ left: 0, stays: 0, problems: [] });
    expect(lines).toEqual([]);
  });

  it("is in the last pass's word the same night, as is what left of another computer's source", async () => {
    // Asked 31 December 2026: that word counted before the night's files left, and left out what other computers' sources had sent away.
    const there = join(root, "there");
    const session = join(there, "projects", "-home-other-garden", "beans.jsonl");
    await mkdir(join(session, ".."), { recursive: true });
    await writeFile(session, `${JSON.stringify({ type: "user", message: { role: "user", content: "Sow the broad beans." } })}\n`);
    await utimes(session, (NIGHT - 40 * DAY) / 1000, (NIGHT - 40 * DAY) / 1000);
    const brought = otherComputer("claude-code", "garden-server", there).source;
    await runPromise(captureTranscripts({ dataDir, sources: [brought], unrecorded: true, minFreeBytes: 0 }));
    for (let i = 0; i < 3; i++) await night();
    const stored = versionFile(join(transcriptsFolder(dataDir), brought.name, "projects", "-home-other-garden", "beans.jsonl"), 1);
    const sizes = [file(1), storedFile(join(transcriptsFolder(dataDir), "store", "threads.db"), 2), stored].map((path) => readFileSync(path).length);
    const counts = async () => (await readCaptureStatus(dataDir))!.sources.map(({ name, files, awayVersions, awayBytes }) => ({ name, files, awayVersions, awayBytes }));
    expect(await counts()).toEqual(["store", brought.name].map((name) => ({ name, files: 1, awayVersions: 0, awayBytes: 0 })));
    await snapshot(NIGHT);
    await runPromise(leaveForNas({ dataDir, sources: [source, brought], restic: Effect.succeed(restic), taken: true, now: NIGHT + 3 * DAY }, { log: (line) => lines.push(line), dryRun: false }));
    expect(await counts()).toEqual([
      { name: "store", files: 1, awayVersions: 2, awayBytes: sizes[0] + sizes[1] },
      { name: brought.name, files: 1, awayVersions: 1, awayBytes: sizes[2] },
    ]);
  });

  it("is looked at and not done in a dry run, which does not reach the NAS", async () => {
    for (let i = 0; i < 3; i++) await night();
    await snapshot(NIGHT);
    const sizes = [1, 2].map((v) => readFileSync(file(v)).length);
    expect(await leave(NIGHT + 3 * DAY, { dryRun: true, nas: Effect.fail(new Error("the NAS must not be asked")) })).toMatchObject({ left: 2, freed: sizes[0] + sizes[1] });
    expect([1, 2, 3].map((v) => existsSync(file(v)))).toEqual([true, true, true]);
    expect(away()).toBeUndefined();
    expect(lines.join("\n")).toContain("a dry run: store: 2 earlier versions of databases");
    expect(lines.join("\n")).toContain("none leaves the Mac");
  });

  it("removes the copy a stopped pass left after it had noted the version as gone, when it is what was read back", async () => {
    for (let i = 0; i < 3; i++) await night();
    await snapshot(NIGHT);
    await leave(NIGHT + 3 * DAY);
    // A pass stopped after the index said version 1 had left and before its file was removed: the file is back.
    await writeFile(file(1), await readFile(file(3)));
    await recordLeft(dataDir, "store", "threads.db", 1, { ...away()![1], sha256: sha(file(1)), size: readFileSync(file(1)).length });
    await leave(NIGHT + 4 * DAY);
    expect(existsSync(file(1))).toBe(false);
    expect(lines.join("\n")).toContain("left for the NAS already");
  });

  it("goes on after a new version: those that left stay noted, and the index is the tool's alone, and the pass says what is on the NAS", async () => {
    for (let i = 0; i < 3; i++) await night();
    await snapshot(NIGHT);
    await leave(NIGHT + 3 * DAY);
    const next = await night();
    expect(next).toMatchObject({ replaced: 1, awayVersions: 2 });
    expect(Object.keys(away()!)).toEqual(["1", "2"]);
    expect(sourceLine(next)).toContain("and 2 stored versions");
    expect(sourceLine(next)).toContain("on the NAS");
    // Reading back what is kept no longer wants the versions that left.
    const checked = await runPromise(checkTranscripts({ dataDir, sources: [source] }));
    expect(checked).toMatchObject({ bad: [] });
    expect(checked.ok).toBe(1);
  });

  it("takes the earlier versions of a database under a name its source no longer takes, and never its newest", async () => {
    for (let i = 0; i < 3; i++) await night();
    await writeFile(join(source.root, "others.txt"), "one\n");
    source = { ...source, take: ["others.txt"], databases: [] };
    await night();
    await snapshot(NIGHT);
    expect(await leave(NIGHT + 3 * DAY)).toMatchObject({ left: 2, problems: [] });
    expect([1, 2, 3].map((v) => existsSync(file(v)))).toEqual([false, false, true]);
  });

  it("never takes a version of a file that is not a database", async () => {
    await writeFile(join(source.root, "notes.txt"), "one\n");
    await night();
    await writeFile(join(source.root, "notes.txt"), "ONE\n");
    await night();
    await snapshot(NIGHT);
    await leave(NIGHT + 3 * DAY);
    expect(existsSync(versionFile(join(transcriptsFolder(dataDir), "store", "notes.txt"), 1))).toBe(true);
    expect(Object.keys(recordsOf(dataDir, "store").away)).toEqual(["threads.db"]);
  });

  describe("a file its source lets leave whole", () => {
    const OLD = NIGHT - 40 * DAY;
    const recording = (name: string) => join(source.root, "recordings", name);
    const stored = (name: string, version = 1) => versionFile(join(transcriptsFolder(dataDir), "store", "recordings", name), version);
    const record = (rel: string) => recordsOf(dataDir, "store").away[rel];
    const index = () => recordsOf(dataDir, "store").index;

    /** A made-up recording, its time `at`. */
    async function record_(name: string, bytes: Buffer, at: number) {
      await mkdir(join(source.root, "recordings"), { recursive: true });
      await writeFile(recording(name), bytes);
      await utimes(recording(name), at / 1000, at / 1000);
    }

    /** A stored file as the record's snapshot gives it back, decompressed: restic dump, then zstd -dc. */
    function restored(snapshot: string, rel: string): Buffer {
      const dumped = join(root, "dumped.zst");
      const out = execFileSync(resticBin!, ["-r", join(repoRoot, "repo"), "--no-cache", "dump", snapshot, `/modules/ai-usage/transcripts/store/${rel}.zst`], {
        env: { ...process.env, RESTIC_PASSWORD_COMMAND: `cat ${join(repoRoot, "password")}` }, maxBuffer: 1 << 26,
      });
      writeFileSync(dumped, out);
      return storedBytes(dumped);
    }

    beforeEach(() => {
      source = { ...source, take: ["threads.db", "recordings", "notes.txt"], leaves: { under: ["recordings"], afterDays: 30 } };
    });

    it("leaves once unchanged for the source's days, its index entry kept, its record under its newest version, and comes back from that snapshot", async () => {
      const old = Buffer.from(`RIFF a made-up recording ${"x".repeat(5000)}`);
      await record_("old.wav", old, OLD);
      await record_("new.wav", Buffer.from("RIFF a recording from last week"), NIGHT - 7 * DAY);
      await writeFile(join(source.root, "notes.txt"), "made-up notes\n");
      await utimes(join(source.root, "notes.txt"), OLD / 1000, OLD / 1000);
      await night();
      await night();
      const entryBefore = index().files["recordings/old.wav"];
      await snapshot(NIGHT);
      const result = await leave(NIGHT + 3 * DAY);
      // The old recording and the database's earlier version leave; the week-old recording, the notes (not under
      // `recordings`) and the database's newest stay.
      expect(result).toMatchObject({ left: 2, stays: 0, problems: [] });
      expect(existsSync(stored("old.wav"))).toBe(false);
      expect(existsSync(stored("new.wav"))).toBe(true);
      expect(existsSync(versionFile(join(transcriptsFolder(dataDir), "store", "notes.txt"), 1))).toBe(true);
      expect([1, 2].map((v) => existsSync(file(v)))).toEqual([false, true]);
      expect(index().files["recordings/old.wav"]).toEqual(entryBefore);
      // Under the index's number of versions.
      const left = record("recordings/old.wav")[entryBefore.versions];
      expect(left).toMatchObject({ leftAt: new Date(NIGHT + 3 * DAY).toISOString() });
      expect(record("recordings/new.wav")).toBeUndefined();
      expect(lines.some((line) => line.startsWith("transcripts: store/recordings/old.wav (") && line.includes("left the Mac"))).toBe(true);
      expect(lines.at(-1)).toContain("1 earlier version of databases and 1 version of whole files left the Mac for the NAS");
      // The restore path: the snapshot the record names gives back the recording's bytes.
      expect(restored(left.snapshot, "recordings/old.wav").equals(old)).toBe(true);
      // Reading back what is kept knows it is on the NAS alone.
      const checked = await runPromise(checkTranscripts({ dataDir, sources: [source] }));
      expect(checked).toMatchObject({ onNas: 1, bad: [] });
      // The next night takes it as it was (only the database changed), and nothing more of the recordings is looked at.
      expect(await night()).toMatchObject({ new: 0, replaced: 1, problems: [] });
      lines = [];
      expect(await leave(NIGHT + 4 * DAY)).toMatchObject({ problems: [] });
      expect(lines.filter((line) => line.includes("recordings/"))).toEqual([]);
    });

    it("waits for a snapshot two nights old that holds it, as an earlier version does", async () => {
      await night();
      await snapshot(NIGHT);
      await record_("old.wav", Buffer.from("RIFF made up"), OLD);
      await night();
      // The database's earlier version leaves; the recording, taken after the snapshot, stays.
      expect(await leave(NIGHT + 3 * DAY)).toMatchObject({ left: 1, stays: 1 });
      expect(existsSync(stored("old.wav"))).toBe(true);
      expect(lines.join("\n")).toContain("store/recordings/old.wav (");
      expect(lines.join("\n")).toContain("does not hold it yet");
    });

    it("takes a file its tool added to after it left as a new version, kept here, the one that left still noted", async () => {
      await record_("old.wav", Buffer.from("RIFF made up"), OLD);
      await night();
      await snapshot(NIGHT);
      await leave(NIGHT + 3 * DAY);
      await appendFile(recording("old.wav"), " and more");
      const again = await night();
      expect(again).toMatchObject({ grown: 0, replaced: 2, problems: [] });
      expect(existsSync(stored("old.wav", 2))).toBe(true);
      expect(storedBytes(stored("old.wav", 2)).toString()).toBe("RIFF made up and more");
      expect(Object.keys(record("recordings/old.wav"))).toEqual(["1"]);
      expect(await runPromise(checkTranscripts({ dataDir, sources: [source] }))).toMatchObject({ onNas: 0, bad: [] });
      // Changed tonight, so not old enough to leave: neither version is looked at again.
      lines = [];
      expect(await leave(NIGHT + 4 * DAY)).toMatchObject({ stays: 0, problems: [] });
      expect(lines.filter((line) => line.includes("recordings/"))).toEqual([]);
    });

    it("says in a dry run how many would be looked at and how big, by source, without reaching the NAS", async () => {
      await record_("a.wav", Buffer.from("RIFF made up a"), OLD);
      await record_("b.wav", Buffer.from("RIFF made up b"), OLD);
      await night();
      const size = readFileSync(stored("a.wav")).length + readFileSync(stored("b.wav")).length;
      expect(await leave(NIGHT + 3 * DAY, { dryRun: true, nas: Effect.fail(new Error("the NAS must not be asked")) })).toMatchObject({ left: 2, freed: size });
      expect(lines.join("\n")).toContain("a dry run: store: 2 versions of whole files");
      expect(existsSync(stored("a.wav"))).toBe(true);
    });

    it("leaves nothing whole of a source that does not say so", async () => {
      await record_("old.wav", Buffer.from("RIFF made up"), OLD);
      await night();
      await snapshot(NIGHT);
      source = { ...source, leaves: undefined };
      expect(await leave(NIGHT + 3 * DAY)).toMatchObject({ left: 0, stays: 0 });
      expect(existsSync(stored("old.wav"))).toBe(true);
    });
  });
});
