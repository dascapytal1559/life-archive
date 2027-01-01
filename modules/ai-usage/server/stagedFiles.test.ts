// The files Infinitary stages for its agents' sessions. What was asked: each different file kept once with one reference
// for each session, any session's files written out again exactly, the copies already stored folded only once their
// reference gives them back, and a way back to them. The folders are laid out as Infinitary stages them.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runPromise } from "life-archive/sdk/server.ts";
import { recordsOf } from "../testing/transcriptRecords.ts";
import { INFINITARY_TAKE, stagedFolder } from "./infinitary.ts";
import { stagedOf, writeStaged } from "./stagedFiles.ts";
import { openForWriting, type StoredFile, transcriptIndexFile, withTranscriptIndex } from "./transcriptIndex.ts";
import { captureTranscripts, checkTranscripts, type SourceResult, stagedToCopies, type TranscriptSource, transcriptsFolder } from "./transcripts.ts";
import { leaveVersions } from "./transcriptVersions.ts";

const ONE = "crewmates/3a4b5c6d/sessions/staged/5d0c1a52-0000-4000-8000-000000000001";
const TWO = "crewmates/7e8f9a0b/sessions/staged/5d0c1a52-0000-4000-8000-000000000002";
const RECORD = "crewmates/3a4b5c6d/sessions/2026-12-27T08-59-00-000Z_5d0c1a52.jsonl";
/** What a session is staged, with the seconds after the first its files were written. */
const SET: Record<string, string> = {
  "runbook-files/clean-ui/SKILL.md": "# Clean UI\n\nWhat keeps a screen clean.\n",
  "runbook-skills/skills/clean-ui/SKILL.md": "# Clean UI\n\nWhat keeps a screen clean.\n",
  "tools-plugin/.claude-plugin/plugin.json": '{"name":"tools"}\n',
  "tools-plugin/empty.txt": "",
};
const WRITTEN = 1_798_000_000;

let root: string;
let dataDir: string;
let data: string;
let source: TranscriptSource;
/** The same source as earlier passes took it: a copy of every file. */
let copying: TranscriptSource;

const stage = (folder: string, files: Record<string, string>, at = WRITTEN) => {
  for (const [i, [path, text]] of Object.entries(files).entries()) {
    const file = join(data, folder, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    utimesSync(file, at + i, at + i);
  }
};
const pass = async (one = source): Promise<SourceResult> => (await runPromise(captureTranscripts({ dataDir, sources: [one], minFreeBytes: 0 }))).sources[0]!;
const check = () => runPromise(checkTranscripts({ dataDir, sources: [source] }));
const kept = (...path: string[]) => join(transcriptsFolder(dataDir), ...path);
const contents = () => readdirSync(kept("staged"));
const references = () => withTranscriptIndex(dataDir, (index) => index.staged.references());
const copiesKept = () => Object.keys(recordsOf(dataDir, "infinitary").index.files).filter((rel) => rel !== RECORD);
/** Every file below a folder, by its path, with its text. */
const filesIn = (folder: string) => Object.fromEntries((readdirSync(folder, { recursive: true }) as string[]).filter((path) => statSync(join(folder, path)).isFile()).map((path) => [path, readFileSync(join(folder, path), "utf8")]));
let out = 0;
/** A session's files as the command writes them out; the last set it had, or the `nth` from the first. */
const written = async (folder: string, nth?: number) => {
  const to = join(root, `out-${out++}`);
  const index = withTranscriptIndex(dataDir, (index) => stagedOf(index, folder.split("/").at(-1)!));
  const opened = await openForWriting(dataDir);
  try {
    await writeStaged(dataDir, opened, index.at(nth === undefined ? -1 : nth - 1)!, to);
  } finally {
    opened.close();
  }
  return filesIn(to);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-usage-staged-"));
  dataDir = join(root, "archive");
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, "core.sqlite"), "");
  data = join(root, "infinitary");
  copying = { name: "infinitary", about: "Infinitary", root: data, take: INFINITARY_TAKE, leaves: { afterDays: 30 } };
  source = { ...copying, staged: stagedFolder };
  stage(ONE, SET);
  stage(TWO, SET, WRITTEN + 600);
  writeFileSync(join(data, RECORD), '{"type":"session"}\n');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("keeps each different file once, with a reference for each session, and adds nothing when one is staged again the same", async () => {
  stage(ONE, { "runbook-files/bring-secrets/keychain.md": "left out by its name" });
  symlinkSync(join(data, ONE, "runbook-files"), join(data, ONE, "linked"));
  expect(await pass()).toMatchObject({ new: 1, files: 1, stagedDid: { new: 2, same: 0, contents: 3 }, staged: { sessions: 2, references: 2, files: 8, contents: 3 }, problems: [] });
  expect(contents()).toHaveLength(3);
  expect(copiesKept()).toEqual([]);
  expect(references().map(({ folder, firstWriteMs }) => [folder, firstWriteMs])).toEqual([[ONE, WRITTEN * 1000], [TWO, (WRITTEN + 600) * 1000]]);
  expect(await written(ONE)).toEqual(SET);

  expect(await pass()).toMatchObject({ read: 0, stagedDid: { new: 0, same: 2, contents: 0 } });
  const before = references();
  stage(ONE, SET, WRITTEN + 9000);
  expect(await pass()).toMatchObject({ stagedDid: { new: 0, same: 2, contents: 0 } });
  expect(references().map(({ stamp: _, ...one }) => one)).toEqual(before.map(({ stamp: _, ...one }) => one));
  // And that it was looked at is kept, so it is not read a third time.
  expect(await pass()).toMatchObject({ read: 0 });

  // However old, they stay on this Mac: only the session's own record is looked at to leave.
  const left = await runPromise(leaveVersions({ dataDir, sources: [source], restic: null as never, now: Date.now() + 90 * 86_400_000, dryRun: true }));
  expect(left.left).toBe(1);
});

it("keeps a changed set beside the earlier one, and a folder Infinitary deleted", async () => {
  await pass();
  rmSync(join(data, ONE, "tools-plugin"), { recursive: true });
  const changed = { "runbook-files/clean-ui/SKILL.md": "# Clean UI\n\nRewritten.\n" };
  stage(ONE, changed, WRITTEN + 50);
  expect(await pass()).toMatchObject({ stagedDid: { new: 1, same: 1, contents: 1 } });
  expect(await written(ONE, 1)).toEqual(SET);
  expect(await written(ONE)).toEqual({ ...changed, "runbook-skills/skills/clean-ui/SKILL.md": SET["runbook-skills/skills/clean-ui/SKILL.md"] });

  rmSync(join(data, TWO), { recursive: true });
  expect(await pass()).toMatchObject({ stagedDid: { gone: 1 } });
  expect(await pass()).toMatchObject({ stagedDid: { gone: 0 } });
  expect(references().map(({ folder, goneAt }) => [folder, goneAt !== undefined])).toEqual([[ONE, false], [ONE, false], [TWO, true]]);
  expect(await written(TWO)).toEqual(SET);
});

it("folds the copies of earlier passes, reading nothing of the tool's again, and writes them back as they were", async () => {
  await pass(copying);
  rmSync(join(data, TWO), { recursive: true });
  await pass(copying);
  const copies = recordsOf(dataDir, "infinitary").index.files;
  expect(copiesKept()).toHaveLength(8);

  expect(await pass()).toMatchObject({ read: 0, files: 1, stagedDid: { new: 0, same: 1, gone: 0, folded: 8 }, staged: { files: 8, contents: 3 }, problems: [] });
  expect(copiesKept()).toEqual([]);
  // The session's own record stays where it was; of the folders of copies nothing does.
  expect(Object.keys(filesIn(kept("infinitary")))).toEqual([`${RECORD}.zst`]);
  expect(existsSync(kept("infinitary", "crewmates/7e8f9a0b"))).toBe(false);
  expect([await written(ONE), await written(TWO)]).toEqual([SET, SET]);
  expect(references().map(({ goneAt }) => goneAt)).toEqual([undefined, copies[`${TWO}/tools-plugin/empty.txt`]!.goneAt]);
  expect(await check()).toMatchObject({ staged: { contents: 3, references: 2, matchOriginal: 1 }, bad: [] });

  await runPromise(stagedToCopies(dataDir));
  const shape = (files: Record<string, StoredFile>) => Object.fromEntries(Object.entries(files).map(([rel, { size, sha256, versions, goneAt }]) => [rel, { size, sha256, versions, goneAt }]));
  expect(shape(recordsOf(dataDir, "infinitary").index.files)).toEqual(shape(copies));
  expect(existsSync(kept("staged"))).toBe(false);
  const db = new DatabaseSync(transcriptIndexFile(dataDir));
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
  db.close();
  // The earlier way of taking them finds each as it was.
  expect(await pass(copying)).toMatchObject({ new: 0, grown: 0, replaced: 0, same: 5, gone: 0, problems: [] });
  expect(await check()).toMatchObject({ ok: 9, bad: [] });
});

it("writes a session's several sets back as versions of its files", async () => {
  await pass();
  stage(ONE, { "tools-plugin/empty.txt": "no longer\n" }, WRITTEN + 50);
  rmSync(join(data, ONE, "tools-plugin/.claude-plugin"), { recursive: true });
  await pass();
  await runPromise(stagedToCopies(dataDir));
  const { files } = recordsOf(dataDir, "infinitary").index;
  expect(files[`${ONE}/tools-plugin/empty.txt`]).toMatchObject({ versions: 2, size: 10 });
  expect(files[`${ONE}/tools-plugin/.claude-plugin/plugin.json`]).toMatchObject({ versions: 1, goneAt: expect.any(String) });
  expect(files[`${ONE}/runbook-files/clean-ui/SKILL.md`]!.goneAt).toBeUndefined();
  expect(await pass(copying)).toMatchObject({ new: 0, grown: 0, replaced: 0, gone: 0 });
  expect(await check()).toMatchObject({ bad: [] });
});

it("leaves a folder as copies when no copy gives a file back, and goes past a damaged one when another does", async () => {
  stage(TWO, { "tools-plugin/only-here.txt": "one of a kind\n" });
  await pass(copying);
  writeFileSync(kept("infinitary", TWO, "tools-plugin/only-here.txt.zst"), "damaged");
  writeFileSync(kept("infinitary", ONE, "tools-plugin/.claude-plugin/plugin.json.zst"), "damaged");
  const result = await pass();
  expect(result).toMatchObject({ stagedDid: { folded: 4 } });
  expect(result.problems).toEqual([expect.stringContaining(`${TWO} stays as copies: no stored copy gives back tools-plugin/only-here.txt`)]);
  expect(copiesKept()).toHaveLength(5);
  expect(existsSync(kept("infinitary", TWO, "tools-plugin/empty.txt.zst"))).toBe(true);
  expect(await written(ONE)).toEqual(SET);
});

it("finishes a fold that was stopped after the copies went and before their entries did", async () => {
  await pass(copying);
  const copies = recordsOf(dataDir, "infinitary").index.files;
  await pass();
  const before = references();
  const index = await openForWriting(dataDir);
  index.save({ name: "infinitary", root: data }, Object.entries(copies));
  index.close();
  expect(await pass()).toMatchObject({ read: 0, stagedDid: { new: 0, folded: 8 }, problems: [] });
  expect(copiesKept()).toEqual([]);
  expect(references()).toEqual(before);
});

it("says which sessions a damaged content is lost to", async () => {
  await pass();
  const sha256 = withTranscriptIndex(dataDir, (index) => index.staged.files(references()[0]!.set).find(({ path }) => path.endsWith("plugin.json"))!.sha256);
  writeFileSync(kept("staged", `${sha256}.zst`), "damaged");
  const { bad, staged } = await check();
  expect(staged).toEqual({ contents: 2, references: 0, matchOriginal: 0 });
  expect(bad).toEqual([expect.stringContaining(sha256), expect.stringContaining(ONE), expect.stringContaining(TWO)]);
  await expect(written(ONE)).rejects.toThrow();
});
