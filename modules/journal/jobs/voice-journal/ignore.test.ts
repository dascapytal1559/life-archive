import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { Notifier, type Speakers, VoiceTools } from "life-archive/sdk/server.ts";
import { DEFAULT_KINDS } from "./kind.ts";
import { recordingKinds } from "./kinds.ts";
import { checkRecordingName, ignoredNames, ignoreFile, ignoreRecordings, readIgnoreList } from "./ignore.ts";
import { readLedger } from "./ledger.ts";
import { listRecordings } from "./recordings.ts";
import { voiceJournalRun } from "./round.ts";

// Made-up recordings: Voice Memos' names, an index, and bytes that are not audio.
const KEPT = "20261105 020550-AAAA1111.m4a";
const SKIPPED = "20261105 090000-BBBB2222.m4a";
const OLD_SKIPPED = "20240301 155600-CCCC3333.m4a";
const SINCE = "2026-11-01T00:00:00+11:00";
const SENTENCES = Array.from({ length: 12 }, (_, i) => `This is made-up sentence number ${i + 1} of a sample journal.`).join(" ");

let root: string;
let recordings: string;
let journals: string;
let state: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "voice-ignore-"));
  recordings = join(root, "Recordings");
  journals = join(root, "Journals");
  state = join(root, "state");
  await mkdir(recordings, { recursive: true });
  await mkdir(journals, { recursive: true });
  const db = new DatabaseSync(join(recordings, "CloudRecordings.db"));
  db.exec("CREATE TABLE ZCLOUDRECORDING (Z_PK INTEGER PRIMARY KEY, ZDATE TIMESTAMP, ZDURATION FLOAT, ZEVICTIONDATE TIMESTAMP, ZCUSTOMLABEL VARCHAR, ZENCRYPTEDTITLE VARCHAR, ZPATH VARCHAR)");
  const insert = db.prepare("INSERT INTO ZCLOUDRECORDING (ZDATE, ZDURATION, ZENCRYPTEDTITLE, ZPATH) VALUES (?, ?, ?, ?)");
  const coreData = (iso: string) => Date.parse(iso) / 1000 - 978_307_200;
  insert.run(coreData("2026-11-04T15:05:50Z"), 600, "Example Park 4", KEPT);
  insert.run(coreData("2026-11-04T22:00:00Z"), 600, "Sample St", SKIPPED);
  insert.run(coreData("2024-03-01T04:56:00Z"), 600, "Community Hall 2", OLD_SKIPPED);
  db.close();
  for (const name of [KEPT, SKIPPED, OLD_SKIPPED]) {
    const file = join(recordings, name);
    await writeFile(file, `made-up audio of ${name}`);
    const long = new Date(Date.now() - 120_000);
    await utimes(file, long, long);
  }
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("the ignore list", () => {
  it("holds file names with the reason and time, written once, the first reason staying", async () => {
    expect(await readIgnoreList(state)).toEqual({ version: 1, recordings: {} });
    const first = await ignoreRecordings(state, [SKIPPED, OLD_SKIPPED, SKIPPED], "not a journal", "2026-11-13T10:00:00+11:00");
    expect(first).toEqual({ added: [SKIPPED, OLD_SKIPPED], already: [] });
    const second = await ignoreRecordings(state, [SKIPPED, KEPT], "another reason", "2026-11-14T10:00:00+11:00");
    expect(second).toEqual({ added: [KEPT], already: [SKIPPED] });
    const list = await readIgnoreList(state);
    expect(list.recordings[SKIPPED]).toEqual({ reason: "not a journal", at: "2026-11-13T10:00:00+11:00" });
    expect(list.recordings[KEPT]).toEqual({ reason: "another reason", at: "2026-11-14T10:00:00+11:00" });
    expect([...(await Effect.runPromise(ignoredNames(state)))].sort()).toEqual([KEPT, OLD_SKIPPED, SKIPPED].sort());
    expect(ignoreFile(state)).toBe(join(state, "ignore.json"));
  });

  it("needs a reason and refuses what is no recording's file name, writing nothing", async () => {
    await expect(ignoreRecordings(state, [SKIPPED], "  ", "2026-11-13T10:00:00+11:00")).rejects.toThrow("--reason");
    for (const bad of ["../x.m4a", "/etc/passwd.m4a", "notes.txt", ".hidden.m4a", ""]) expect(() => checkRecordingName(bad), bad).toThrow("not a recording's file name");
    await expect(ignoreRecordings(state, [SKIPPED, "notes.txt"], "why", "2026-11-13T10:00:00+11:00")).rejects.toThrow("notes.txt");
    await expect(stat(ignoreFile(state))).rejects.toThrow();
  });

  it("stops a reader on a file it cannot read rather than reading it as empty", async () => {
    await mkdir(state, { recursive: true });
    await writeFile(ignoreFile(state), "{ not json");
    await expect(readIgnoreList(state)).rejects.toThrow("cannot read");
  });

  it.effect("is left out by the listing of Voice Memos' folder, whatever the date", () =>
    Effect.gen(function* () {
      const all = yield* listRecordings(recordings);
      expect(all.map((r) => r.name)).toEqual([OLD_SKIPPED, KEPT, SKIPPED]);
      const left = yield* listRecordings(recordings, new Set([SKIPPED, OLD_SKIPPED]));
      expect(left.map((r) => r.name)).toEqual([KEPT]);
    }),
  );
});

describe("a pass and kinds with an ignore list", () => {
  const tools = () => {
    const touched: string[] = [];
    const layer = Layer.succeed(VoiceTools, {
      probeSeconds: (file: string) => (touched.push(file), Effect.succeed(600)),
      osw: (file: string) => (touched.push(file), Effect.succeed({ text: SENTENCES, engine: "made-up OSW" })),
      nemotronMissing: "its model is not on this Mac (/opt/sample/nemotron.gguf)",
      diarize: (file: string) => (touched.push(file), Effect.succeed([{ start: 0, end: 600, speaker: 1 }] satisfies Speakers)),
      nemotron: () => Effect.die("not used"),
    });
    return { layer, touched };
  };

  it.live("never transcribes, files or lists an ignored recording, and leaves the file where it is", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => ignoreRecordings(state, [SKIPPED, OLD_SKIPPED], "not a journal", "2026-11-13T10:00:00+11:00"));
      const fake = tools();
      const notes = Layer.succeed(Notifier, { note: () => Effect.void });
      // since 2024 so that the old one is in range too: only the list keeps it out.
      const result = yield* voiceJournalRun({ recordings, journals, state, since: Date.parse("2024-01-01T00:00:00+11:00"), arrivingWaitMs: 0 }).pipe(
        Effect.provide(Layer.mergeAll(fake.layer, notes)),
      );
      expect(result.done).toEqual([KEPT]);
      expect(Object.keys((yield* Effect.promise(() => readLedger(state)))!.recordings)).toEqual([KEPT]);
      expect(fake.touched.every((f) => !f.includes("BBBB2222") && !f.includes("CCCC3333"))).toBe(true);
      const filed = yield* Effect.promise(async () => (await readdir(join(journals, "assets"), { recursive: true })).filter((f) => f.endsWith(".m4a")));
      expect(filed.map((f) => f.split("/").at(-1)!.replace(/\.m4a$/, ""))).toEqual(["20261105-020550-AAAA1111"]);
      // Voice Memos' own files are untouched.
      expect((yield* Effect.promise(() => readdir(recordings))).sort()).toEqual([OLD_SKIPPED, "CloudRecordings.db", KEPT, SKIPPED].sort());
      expect(yield* Effect.promise(() => readFile(join(recordings, SKIPPED), "utf8"))).toBe(`made-up audio of ${SKIPPED}`);
    }),
  );

  it.live("stops a pass on a list it cannot read, taking nothing, and tells firstmate", () =>
    Effect.gen(function* () {
      yield* Effect.promise(async () => {
        await mkdir(state, { recursive: true });
        await writeFile(ignoreFile(state), "{ not json");
      });
      const fake = tools();
      const noted: Array<{ id: string; text: string }> = [];
      const notes = Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void noted.push({ id, text })) });
      const result = yield* voiceJournalRun({ recordings, journals, state, since: Date.parse(SINCE), arrivingWaitMs: 0 }).pipe(Effect.provide(Layer.mergeAll(fake.layer, notes)));
      expect(result).toMatchObject({ ignoreUnreadable: true, done: [], failed: [] });
      expect(fake.touched).toEqual([]);
      expect(noted).toEqual([{ id: expect.stringMatching(/^voice-journal-ignore-unreadable-/), text: expect.stringContaining("could not read its ignore list (cannot read") }]);
      expect((yield* Effect.flip(ignoredNames(state)))._tag).toBe("IgnoreListUnreadable");
    }),
  );

  it.live("leaves an ignored recording out of a dry run's look too", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => ignoreRecordings(state, [SKIPPED], "not a journal", "2026-11-13T10:00:00+11:00"));
      const fake = tools();
      const notes = Layer.succeed(Notifier, { note: () => Effect.void });
      const logs: string[] = [];
      yield* voiceJournalRun({ recordings, journals, state, dryRun: true, log: (line) => logs.push(line), since: Date.parse(SINCE), arrivingWaitMs: 0 }).pipe(
        Effect.provide(Layer.mergeAll(fake.layer, notes)),
      );
      expect(logs.some((line) => line.includes(SKIPPED))).toBe(false);
      expect(logs.some((line) => line.includes(KEPT))).toBe(true);
    }),
  );

  it.live("is not listed by kinds, not even when named", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => ignoreRecordings(state, [SKIPPED, OLD_SKIPPED], "not a journal", "2026-11-13T10:00:00+11:00"));
      const fake = tools();
      const files: string[] = [];
      const ignored = yield* ignoredNames(state);
      for (const names of [undefined, [SKIPPED, OLD_SKIPPED, KEPT]]) {
        files.length = 0;
        yield* recordingKinds({ recordings, kinds: DEFAULT_KINDS, ignored, ...(names ? { names } : {}), print: (line) => files.push(line.file) }).pipe(Effect.provide(fake.layer));
        expect(files).toEqual([KEPT]);
      }
      expect(fake.touched.every((f) => !f.includes("BBBB2222") && !f.includes("CCCC3333"))).toBe(true);
    }),
  );
});

describe("npm run module -- journal ignore", () => {
  const CLI = fileURLToPath(new URL("../../cli.ts", import.meta.url));
  const run = (args: string[]) =>
    spawnSync(process.execPath, ["--no-warnings", CLI, ...args, "--state", state], { encoding: "utf8", input: "", timeout: 25_000, env: { ...process.env, HOME: root } });

  it("adds recordings with the reason and lists them", () => {
    expect(run(["ignore", "--list"]).stdout).toContain("No recording is ignored");
    const added = run(["ignore", SKIPPED, OLD_SKIPPED, "--reason", "not a journal"]);
    expect(added.status).toBe(0);
    expect(added.stdout).toContain(`${SKIPPED}: ignored`);
    expect(added.stdout).toContain("untouched");
    const again = run(["ignore", SKIPPED, "--reason", "other"]);
    expect(again.stdout).toContain("was ignored already");
    const listed = run(["ignore", "--list"]).stdout;
    expect(listed).toContain(`${SKIPPED}: not a journal`);
    expect(listed).toContain(`${OLD_SKIPPED}: not a journal`);
    expect(listed).not.toContain("other");
  });

  it("refuses without a reason, and without names", () => {
    const noReason = run(["ignore", SKIPPED]);
    expect(noReason.status).toBe(1);
    expect(noReason.stderr + noReason.stdout).toContain("--reason");
    const noNames = run(["ignore", "--reason", "why"]);
    expect(noNames.status).toBe(1);
    expect(noNames.stderr + noNames.stdout).toContain("file names");
  });
});
