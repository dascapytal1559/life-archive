import { createHash } from "node:crypto";
import { existsSync, utimesSync, writeFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { vi } from "vitest";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { isoAt, launcherPath, REPO, wallClock, type NemotronOptions, Notifier, type Speakers, type Transcript, TranscribeFailed, VoiceTools } from "life-archive/sdk/server.ts";
import { DEFAULT_KINDS, type KindSettings } from "./kind.ts";
import { askBedtime, bedtimeFile } from "./bedtime.ts";
import { ignoreFile } from "./ignore.ts";
import { type Entry, readLedger, saveLedger, STATE_FOLDER } from "./ledger.ts";
import { plist, SCRIPT } from "./live.ts";
import { formatLength, moment, readiness, startFromName } from "./recordings.ts";
import { ARRIVING_WAIT_MS, INSTRUCTION, punctuated, type RunResult, SECOND_INSTRUCTION, voiceJournalRun } from "./round.ts";

// Made-up recordings: their names have Voice Memos' shape, their bytes are not audio (the tools here are made up too).
const MEMO = "20261102 014448-AAAA1111.m4a";
const FALSE_START = "20261102 014436-BBBB2222.m4a";
const EVENING = "20261102 193005-CCCC3333.m4a";
const OLD = "20261020 101500-DDDD4444.m4a";
const SINCE = "2026-11-01T00:00:00+11:00";
const SENTENCES = Array.from({ length: 12 }, (_, i) => `This is made-up sentence number ${i + 1} of a sample journal.`).join(" ");
const NEMOTRON_ENGINE = "NVIDIA Nemotron 3.5 Transcribe 30B-A4B (AD-IQ4_NL GGUF), NeMo-Speech.cpp 0.3.0 Metal, on this Mac";
const RUN_ON = Array.from({ length: 12 }, (_, i) => `this is made-up phrase number ${i + 1} of a sample journal`).join(" ");

let root: string;
let recordings: string;
let journals: string;
let state: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "voice-journal-"));
  recordings = join(root, "Recordings");
  journals = join(root, "Journals");
  state = join(root, "state");
  await mkdir(recordings, { recursive: true });
});

afterEach(async () => {
  await chmod(recordings, 0o755).catch(() => {});
  await rm(root, { recursive: true, force: true });
});

/** A made-up recording, last changed `agoMs` before now. */
async function recording(name: string, { bytes = `made-up audio of ${name}`, agoMs = 120_000 } = {}): Promise<string> {
  const file = join(recordings, name);
  await writeFile(file, bytes);
  const at = new Date(Date.now() - agoMs);
  await utimes(file, at, at);
  return file;
}

/**
 * Voice Memos' index, as CloudRecordings.db keeps it, with only the columns read; `deletedAt` is when one was moved to
 * Recently Deleted (Voice Memos' ZEVICTIONDATE, which it sets then and keeps the file).
 */
function memoIndex(rows: Array<{ name: string; startedAt: string; seconds: number; title: string; deletedAt?: string }>): void {
  const db = new DatabaseSync(join(recordings, "CloudRecordings.db"));
  db.exec("CREATE TABLE IF NOT EXISTS ZCLOUDRECORDING (Z_PK INTEGER PRIMARY KEY, ZDATE TIMESTAMP, ZDURATION FLOAT, ZEVICTIONDATE TIMESTAMP, ZCUSTOMLABEL VARCHAR, ZENCRYPTEDTITLE VARCHAR, ZPATH VARCHAR)");
  const coreData = (iso: string) => Date.parse(iso) / 1000 - 978_307_200;
  for (const row of rows) {
    const ms = Date.parse(row.startedAt);
    db.prepare("INSERT INTO ZCLOUDRECORDING (ZDATE, ZDURATION, ZEVICTIONDATE, ZCUSTOMLABEL, ZENCRYPTEDTITLE, ZPATH) VALUES (?, ?, ?, ?, ?, ?)")
      .run(coreData(row.startedAt), row.seconds, row.deletedAt ? coreData(row.deletedAt) : null, new Date(ms).toISOString().replace(/\.000Z$/, "Z"), row.title, row.name);
  }
  db.close();
}

interface FakeTools {
  /** Each recording's length as its audio reads through, by file name; absent is null (not readable through yet). */
  seconds: Record<string, number>;
  /** What Nemotron says, in turn; "missing" when it is not on this Mac. */
  nemotron?: "missing" | Array<string | Transcript | TranscribeFailed>;
  osw?: string | TranscribeFailed;
  /** What the diarizer says of each recording, by its copy's file name; one voice throughout, else. */
  speakers?: Record<string, Speakers>;
  /** Done as OpenSuperWhisper is asked for a transcript: another recording arriving meanwhile, say. */
  whileTranscribing?: (file: string) => void;
  /** Done as a recording's audio is read through for its length: something happening while a pass looks. */
  whileProbing?: (file: string) => void;
}

/** One made-up voice, for the whole of a recording. */
const ONE_VOICE: Speakers = [{ start: 0, end: 600, speaker: 1 }];

function fakeTools(fake: FakeTools) {
  const calls = { osw: [] as string[], nemotron: [] as string[], instructions: [] as string[], diarize: [] as string[], asked: [] as Array<NemotronOptions | undefined> };
  const nemotron = fake.nemotron === "missing" ? [] : [...(fake.nemotron ?? [SENTENCES])];
  const layer = Layer.succeed(VoiceTools, {
    probeSeconds: (file: string) =>
      Effect.sync(() => {
        fake.whileProbing?.(file);
        return fake.seconds[file.split("/").at(-1)!] ?? null;
      }),
    osw: (file: string) => {
      calls.osw.push(file);
      fake.whileTranscribing?.(file);
      const said = fake.osw ?? SENTENCES;
      return typeof said === "string" ? Effect.succeed({ text: said, engine: "OpenSuperWhisper 0.1.0, Parakeet TDT 0.6B v3 (FluidAudio), on this Mac" } satisfies Transcript) : Effect.fail(said);
    },
    nemotronMissing: fake.nemotron === "missing" ? "its model is not on this Mac (/opt/sample/nemotron.gguf)" : null,
    diarize: (file: string) => {
      calls.diarize.push(file);
      return Effect.succeed(fake.speakers?.[file.split("/").at(-1)!] ?? ONE_VOICE);
    },
    // Suspended, as the real one is: asked again, it answers anew.
    nemotron: (file: string, instruction: string, options?: NemotronOptions) => Effect.suspend(() => {
      calls.nemotron.push(file);
      calls.instructions.push(instruction);
      calls.asked.push(options);
      const said = nemotron.shift() ?? SENTENCES;
      if (said instanceof TranscribeFailed) return Effect.fail(said);
      return Effect.succeed(typeof said === "string" ? { text: said, engine: NEMOTRON_ENGINE } satisfies Transcript : said);
    }),
  });
  return { layer, calls };
}

/** Infinitary's inbox, which takes a note with an id it has had once only. */
function fakeNotifier(notes: Map<string, string>) {
  return Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void (notes.has(id) || notes.set(id, text))) });
}

function pass(tools: ReturnType<typeof fakeTools>, notes: Map<string, string>, extra: { since?: number; kinds?: KindSettings } = {}) {
  return voiceJournalRun({ recordings, journals, state, since: extra.since ?? Date.parse(SINCE), arrivingWaitMs: 0, ...(extra.kinds ? { kinds: extra.kinds } : {}) }).pipe(
    Effect.provide(Layer.mergeAll(tools.layer, fakeNotifier(notes))),
  );
}

/** The ledger's failures made an hour old, so the next pass may try them again. */
async function letRetry(folder: string): Promise<void> {
  const file = join(folder, "ledger.json");
  const ledger = JSON.parse(await readFile(file, "utf8")) as { recordings: Record<string, { state: string; at: string }> };
  for (const entry of Object.values(ledger.recordings)) if (entry.state === "failed") entry.at = new Date(Date.now() - 3_600_000).toISOString();
  await writeFile(file, JSON.stringify(ledger));
}

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (file: string) => JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;

describe("a pass", () => {
  it.live("copies a new recording, transcribes the copy twice, writes the raw files and record firstmate named by hand, and tells firstmate once", () =>
    Effect.gen(function* () {
      const original = yield* Effect.promise(() => recording(MEMO));
      memoIndex([{ name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 2136.02, title: "Grove Street" }]);
      const before = yield* Effect.promise(() => stat(original));
      const tools = fakeTools({ seconds: { [MEMO]: 2136.0 } });
      const notes = new Map<string, string>();

      const result = yield* pass(tools, notes);
      expect(result.done).toEqual([MEMO]);

      // 01:44 on 2 November is the night of 1 November.
      const raw = join(journals, "raw", "2026-11-01");
      expect((yield* Effect.promise(() => readdir(raw))).sort()).toEqual(["0144-voice-transcript-nemotron.md", "0144-voice-transcript-osw.md", "0144-voice.source.json"]);
      const asset = join(journals, "assets", "2026-11-01", "voice-memos", "20261102-014448-AAAA1111.m4a");
      expect(yield* Effect.promise(() => readFile(asset, "utf8"))).toBe(`made-up audio of ${MEMO}`);
      // Both engines were given the copy, never the original, which is as it was.
      expect(tools.calls.osw).toEqual([asset]);
      expect(tools.calls.nemotron).toEqual([asset]);
      expect(tools.calls.instructions).toEqual([INSTRUCTION]);
      // The speaker check heard one voice: a monologue, transcribed as before, unlabelled.
      expect(tools.calls.diarize).toEqual([asset]);
      expect(tools.calls.asked).toEqual([{ labelled: false, speakers: ONE_VOICE }]);
      const after = yield* Effect.promise(() => stat(original));
      expect(after.mtimeMs).toBe(before.mtimeMs);

      const osw = yield* Effect.promise(() => readFile(join(raw, "0144-voice-transcript-osw.md"), "utf8"));
      expect(osw.split("\n").slice(0, 4)).toEqual([
        "# Voice memo, 2026-11-02 01:44 AEDT (OpenSuperWhisper, verbatim)",
        "",
        "- Source: Voice Memos, \"Grove Street\", 35:36, file assets/2026-11-01/voice-memos/20261102-014448-AAAA1111.m4a",
        "- Engine: OpenSuperWhisper 0.1.0, Parakeet TDT 0.6B v3 (FluidAudio), on this Mac",
      ]);
      expect(osw).toContain(SENTENCES);
      const nemotron = yield* Effect.promise(() => readFile(join(raw, "0144-voice-transcript-nemotron.md"), "utf8"));
      expect(nemotron.split("\n")[0]).toBe("# Voice memo, 2026-11-02 01:44 AEDT (Nemotron 3.5 Transcribe, verbatim)");

      const record = yield* Effect.promise(() => readJson(join(raw, "0144-voice.source.json")));
      expect(record).toMatchObject({
        schema: "journal-source-v1",
        source_id: "voicememo-20261102-014448-AAAA1111",
        provider: "apple-voice-memos",
        provider_ref: { file: MEMO, label: "Grove Street", cloud_recording_date: "2026-11-01T14:44:48Z" },
        channel: "voice-memo",
        verbatim: true,
        sent_at: "2026-11-02T01:44:48+11:00",
        logical_ritual_date: "2026-11-01",
        date_basis: "Recorded 01:44 Mon 2 Nov AEDT, before 06:00, so it belongs to ritual day 2026-11-01.",
        continuation_of: null,
        raw_file: "0144-voice-transcript-nemotron.md",
        raw_sha256: sha(nemotron),
        related_files: ["0144-voice-transcript-osw.md", "../../assets/2026-11-01/voice-memos/20261102-014448-AAAA1111.m4a"],
        audio_sha256: sha(`made-up audio of ${MEMO}`),
        ambiguous_transcriptions: [],
        request_ids: null,
        original_filename: MEMO,
        recording_kind: {
          kind: "monologue",
          score: -3.5,
          decided_by: "score",
          signals: [
            { signal: "speakers", points: -3, said: "one voice, no other at all" },
            { signal: "length", points: -0.5, said: "36 min, not over 1 h" },
          ],
        },
      });
      expect(record.time_basis).toContain("Length 2136 s.");
      expect(record.received_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00[+-]\d{2}:\d{2}$/);

      expect([...notes.keys()]).toEqual(["voice-journal-20261102-014448-AAAA1111"]);
      const note = notes.get("voice-journal-20261102-014448-AAAA1111")!;
      expect(note).toContain("ready to process for 2026-11-01");
      expect(note).toContain(`${raw}: 0144-voice-transcript-osw.md, 0144-voice-transcript-nemotron.md, 0144-voice.source.json`);
      expect(note).toContain("Nemotron's transcript is the base text");

      // A second pass, and a third, find nothing new: nothing transcribed or told again.
      yield* pass(tools, notes);
      yield* pass(tools, notes);
      expect(tools.calls.osw).toHaveLength(1);
      expect(notes.size).toBe(1);
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[MEMO]).toMatchObject({ state: "done", journalDate: "2026-11-01", kind: "monologue", noted: true });
    }));

  it.live("skips a recording the captain deleted in Voice Memos, in Recently Deleted or erased, though its file is still there", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(MEMO));
      yield* Effect.promise(() => recording(FALSE_START));
      yield* Effect.promise(() => recording(EVENING));
      // The false start in Recently Deleted; the evening's erased for good (no row), its file left behind.
      memoIndex([
        { name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 61, title: "Grove Street" },
        { name: FALSE_START, startedAt: "2026-11-01T14:44:36Z", seconds: 4, title: "Grove Street", deletedAt: "2026-11-01T14:44:46Z" },
      ]);
      const tools = fakeTools({ seconds: { [MEMO]: 61, [FALSE_START]: 4, [EVENING]: 61 } });
      const notes = new Map<string, string>();

      const result = yield* pass(tools, notes);
      expect(result.done).toEqual([MEMO]);
      expect(tools.calls.osw).toEqual([join(journals, "assets", "2026-11-01", "voice-memos", "20261102-014448-AAAA1111.m4a")]);
      expect(yield* Effect.promise(() => readdir(join(journals, "raw", "2026-11-01")))).not.toContain("0144-voice-2.source.json");
      expect(existsSync(join(journals, "raw", "2026-11-02"))).toBe(false);
      expect([...notes.keys()]).toEqual(["voice-journal-20261102-014448-AAAA1111"]);
      const ledger = (yield* Effect.promise(() => readLedger(state)))!;
      expect(ledger.recordings[FALSE_START]).toBeUndefined();
      expect(ledger.recordings[EVENING]).toMatchObject({ state: "waiting", why: "Voice Memos' index does not list it (not synced yet, or deleted)" });

      // Still nothing a day on: an unlisted one is never taken, however long it has waited.
      const waiting = ledger.recordings[EVENING] as Extract<Entry, { state: "waiting" }>;
      ledger.recordings[EVENING] = { ...waiting, since: "2026-10-01T06:00:00+10:00" };
      yield* Effect.promise(() => saveLedger(state, ledger));
      expect((yield* pass(tools, notes)).done).toEqual([]);
      expect(tools.calls.osw).toHaveLength(1);
    }));

  it.live("takes nothing, and tells firstmate once that day, when Voice Memos' index is there but cannot be read", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      // An index of a shape this does not know (no ZEVICTIONDATE): which recordings were deleted cannot be told.
      const db = new DatabaseSync(join(recordings, "CloudRecordings.db"));
      db.exec("CREATE TABLE ZCLOUDRECORDING (Z_PK INTEGER PRIMARY KEY, ZDATE TIMESTAMP, ZDURATION FLOAT, ZPATH VARCHAR)");
      db.close();
      const tools = fakeTools({ seconds: { [EVENING]: 61 } });
      const notes = new Map<string, string>();

      expect(yield* pass(tools, notes)).toMatchObject({ indexUnreadable: true, done: [], failed: [] });
      yield* pass(tools, notes);
      expect(tools.calls.osw).toEqual([]);
      expect(existsSync(join(journals, "raw"))).toBe(false);
      expect(existsSync(join(journals, "assets"))).toBe(false);
      const [[id, text], ...more] = [...notes];
      expect(more).toEqual([]);
      expect(id).toMatch(/^voice-journal-index-unreadable-\d{4}-\d{2}-\d{2}$/);
      expect(text).toContain("cannot tell which recordings the captain deleted, and took none.");
    }));

  it.effect("says what it had done when Voice Memos' index cannot be read part way through a pass", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.now());
      yield* Effect.promise(() => recording(EVENING));
      yield* Effect.promise(() => recording(MEMO, { agoMs: 1_000 }));
      memoIndex([
        { name: EVENING, startedAt: "2026-11-02T08:30:05Z", seconds: 61, title: "Grove Street" },
        { name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 61, title: "Grove Street" },
      ]);
      const tools = fakeTools({ seconds: { [EVENING]: 61, [MEMO]: 61 } });
      const notes = new Map<string, string>();
      const live = (ms: number) => TestClock.withLive(Effect.sleep(ms));
      const fiber = yield* Effect.forkChild(
        voiceJournalRun({ recordings, journals, state, since: Date.parse(SINCE), arrivingWaitMs: ARRIVING_WAIT_MS }).pipe(
          Effect.provide(Layer.mergeAll(tools.layer, fakeNotifier(notes))),
        ),
        { startImmediately: true },
      );
      // The evening's done and noted; the other, changed a moment ago, is looked at again in half a minute.
      while (!notes.has("voice-journal-20261102-193005-CCCC3333")) yield* live(10);
      yield* Effect.promise(() => writeFile(join(recordings, "CloudRecordings.db"), "not a database"));
      let result: RunResult | null = null;
      for (let tries = 0; result === null && tries < 20; tries++) {
        yield* TestClock.adjust(30_000);
        result = yield* Effect.raceFirst(Fiber.join(fiber), live(100).pipe(Effect.as(null)));
      }
      expect(result).toMatchObject({ indexUnreadable: true, done: [EVENING] });
      const [id, text] = [...notes].find(([key]) => key.startsWith("voice-journal-index-unreadable-"))!;
      expect(id).toMatch(/^voice-journal-index-unreadable-\d{4}-\d{2}-\d{2}$/);
      expect(text).toContain(`took no more after the one it had done (${EVENING}, each noted on its own)`);
      expect(text).not.toContain("took none");
    }));

  it.effect("looks again for a recording the index does not list in the pass that first finds it, and not in later ones", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.now());
      yield* Effect.promise(() => recording(EVENING));
      memoIndex([{ name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 61, title: "Grove Street" }]);
      const tools = fakeTools({ seconds: { [EVENING]: 61 } });
      const run = voiceJournalRun({ recordings, journals, state, since: Date.parse(SINCE), arrivingWaitMs: ARRIVING_WAIT_MS }).pipe(
        Effect.provide(Layer.mergeAll(tools.layer, fakeNotifier(new Map()))),
      );
      const unlisted = { state: "waiting", why: "Voice Memos' index does not list it (not synced yet, or deleted)" };
      const ledgerSays = Effect.promise(() => readLedger(state)).pipe(Effect.map((ledger) => ledger?.recordings[EVENING]));

      // First found unlisted: its row may still be syncing. Once the ledger says it waits, the pass looks again on a
      // test clock that stands still, so it has not ended.
      const first = yield* Effect.forkChild(run, { startImmediately: true });
      while (!(yield* ledgerSays.pipe(Effect.map((entry) => entry?.state === "waiting")))) yield* TestClock.withLive(Effect.sleep(10));
      expect(first.pollUnsafe()).toBeUndefined();
      yield* Fiber.interrupt(first);
      expect(yield* ledgerSays).toMatchObject(unlisted);

      // Still unlisted the next pass: a deleted one's file, which holds that pass no longer.
      const second = yield* Effect.forkChild(run, { startImmediately: true });
      expect((yield* Fiber.join(second)).waiting).toEqual([EVENING]);
      expect(tools.calls.osw).toEqual([]);
    }));

  it.live("leaves a recording still arriving until it has, and only then transcribes it", () =>
    Effect.gen(function* () {
      const tools = fakeTools({ seconds: {} });
      const notes = new Map<string, string>();
      memoIndex([{ name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 600, title: "Grove Street" }]);

      // Changed a moment ago: still being written.
      yield* Effect.promise(() => recording(MEMO, { agoMs: 1_000 }));
      expect((yield* pass(tools, notes)).waiting).toEqual([MEMO]);
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[MEMO]).toMatchObject({ state: "waiting", why: "it changed in the last minute" });

      // Settled, but cut short: its audio cannot be read through.
      yield* Effect.promise(() => recording(MEMO, { bytes: "half" }));
      expect((yield* pass(tools, notes)).waiting).toEqual([MEMO]);

      // Readable, but shorter than Voice Memos says: still syncing.
      tools.calls.osw.length = 0;
      const shorter = fakeTools({ seconds: { [MEMO]: 300 } });
      expect((yield* pass(shorter, notes)).waiting).toEqual([MEMO]);
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[MEMO]).toMatchObject({ state: "waiting", why: "it is 5:00 of the 10:00 Voice Memos lists (still syncing)" });
      expect(shorter.calls.osw).toEqual([]);
      expect(existsSync(join(journals, "raw"))).toBe(false);
      expect(existsSync(join(journals, "assets"))).toBe(false);

      // Gone (deleted on the phone): waited on no more; back, it is waited on afresh.
      yield* Effect.promise(() => rm(join(recordings, MEMO)));
      expect((yield* pass(shorter, notes)).waiting).toEqual([]);

      // Whole.
      const whole = fakeTools({ seconds: { [MEMO]: 599.8 } });
      yield* Effect.promise(() => recording(MEMO, { bytes: "the whole made-up recording" }));
      expect((yield* pass(whole, notes)).done).toEqual([MEMO]);
      expect(notes.size).toBe(1);
    }));

  it.live("writes OpenSuperWhisper's transcript alone, as the record's raw file, when Nemotron is not on this Mac", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const tools = fakeTools({ seconds: { [EVENING]: 61 }, nemotron: "missing" });
      const notes = new Map<string, string>();
      // No index (a scratch folder): the start is the name's, in Melbourne.
      expect((yield* pass(tools, notes)).done).toEqual([EVENING]);
      const raw = join(journals, "raw", "2026-11-02");
      expect((yield* Effect.promise(() => readdir(raw))).sort()).toEqual(["1930-voice-transcript-osw.md", "1930-voice.source.json"]);
      const record = yield* Effect.promise(() => readJson(join(raw, "1930-voice.source.json")));
      expect(record).toMatchObject({
        raw_file: "1930-voice-transcript-osw.md",
        related_files: ["../../assets/2026-11-02/voice-memos/20261102-193005-CCCC3333.m4a"],
        provider_ref: { file: EVENING, label: null, cloud_recording_date: null },
        sent_at: "2026-11-02T19:30:05+11:00",
        date_basis: "Recorded 19:30 Mon 2 Nov AEDT, so it belongs to ritual day 2026-11-02.",
      });
      expect(record.notes).toContain("Nemotron was skipped: its model is not on this Mac");
      expect(record.time_basis).toContain("from its file name");
      expect(tools.calls.nemotron).toEqual([]);
      expect(notes.get("voice-journal-20261102-193005-CCCC3333")).toContain("Nemotron was skipped");
    }));

  it.live("asks Nemotron again in other words when it comes back unpunctuated, and keeps OpenSuperWhisper's as the base when it does again", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const tools = fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [RUN_ON, RUN_ON] });
      yield* pass(tools, new Map());
      expect(tools.calls.instructions).toEqual([INSTRUCTION, SECOND_INSTRUCTION]);
      // The second ask is given the speaker check's stretches too: the diarizer ran once.
      expect(tools.calls.diarize).toHaveLength(1);
      expect(tools.calls.asked).toEqual([{ labelled: false, speakers: ONE_VOICE }, { labelled: false, speakers: ONE_VOICE }]);
      const raw = join(journals, "raw", "2026-11-02");
      const record = yield* Effect.promise(() => readJson(join(raw, "1930-voice.source.json")));
      expect(record.raw_file).toBe("1930-voice-transcript-osw.md");
      expect(record.related_files).toEqual(["1930-voice-transcript-nemotron.md", "../../assets/2026-11-02/voice-memos/20261102-193005-CCCC3333.m4a"]);
      expect(yield* Effect.promise(() => readFile(join(raw, "1930-voice-transcript-nemotron.md"), "utf8"))).toContain("- Note: came back without punctuation, asked twice");

      // Punctuated the second time: that one is kept, and is the base.
      const again = fakeTools({ seconds: { [MEMO]: 61 }, nemotron: [RUN_ON, SENTENCES] });
      yield* Effect.promise(() => recording(MEMO));
      yield* pass(again, new Map());
      expect((yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-01", "0144-voice.source.json")))).raw_file).toBe("0144-voice-transcript-nemotron.md");
    }));

  it.live("writes a recording over an hour (a class) as Nemotron gave it in pieces: each turn led by its time and speaker", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const turns = [
        { start: 0, speaker: 1, text: "Welcome back, everyone. Tonight is the last class." },
        { start: 615.4, speaker: 2, text: "Can I ask a question?" },
        { start: 6101, speaker: 1, text: "Thank you all for coming." },
      ];
      const long: Transcript = {
        text: "Welcome back, everyone. Tonight is the last class.\n\nCan I ask a question?\n\nThank you all for coming.",
        engine: NEMOTRON_ENGINE,
        pieces: { count: 11, seconds: 610, turns, speakers: "from NeMo-Speech.cpp's diarizer, run once over the whole recording, so each speaker keeps one number throughout" },
      };
      // The teacher, and a parent asking now and then: a conversation, its turns given their speakers from the speaker check's stretches.
      const class_: Speakers = [{ start: 0, end: 4000, speaker: 1 }, { start: 4000, end: 6186, speaker: 2 }];
      const tools = fakeTools({ seconds: { [EVENING]: 6186 }, nemotron: [long], speakers: { "20261102-193005-CCCC3333.m4a": class_ } });
      const notes = new Map<string, string>();
      expect((yield* pass(tools, notes)).done).toEqual([EVENING]);
      expect(tools.calls.diarize).toHaveLength(1);
      expect(tools.calls.asked).toEqual([{ labelled: true, speakers: class_ }]);
      const raw = join(journals, "raw", "2026-11-02");
      const text = yield* Effect.promise(() => readFile(join(raw, "1930-voice-transcript-nemotron.md"), "utf8"));
      expect(text).toBe([
        "# Voice memo, 2026-11-02 19:30 AEDT (Nemotron 3.5 Transcribe, verbatim, speaker-labelled)",
        "",
        "- Source: Voice Memos, 1:43:06, file assets/2026-11-02/voice-memos/20261102-193005-CCCC3333.m4a",
        `- Engine: ${NEMOTRON_ENGINE}`,
        "- Pieces: the model takes a recording of at most 3600 s, so this one was transcribed in 11 pieces of 610 s, joined by their times.",
        "- Speakers: from NeMo-Speech.cpp's diarizer, run once over the whole recording, so each speaker keeps one number throughout. Words counted: Speaker 1 13 words, Speaker 2 5 words.",
        "- Times are from the start of the recording (19:30).",
        "",
        "**[0:00:00] Speaker 1:** Welcome back, everyone. Tonight is the last class.",
        "",
        "**[0:10:15] Speaker 2:** Can I ask a question?",
        "",
        "**[1:41:41] Speaker 1:** Thank you all for coming.",
        "",
      ].join("\n"));
      const record = yield* Effect.promise(() => readJson(join(raw, "1930-voice.source.json")));
      expect(record.raw_file).toBe("1930-voice-transcript-nemotron.md");
      const said = "It is longer than Nemotron takes at once (3600 s), so Nemotron transcribed it in 11 pieces of 610 s, its words timed, with speakers from one diarizer pass over the whole recording.";
      expect(record.notes).toContain(said);
      expect(record.notes).toContain("Taken for a conversation, score 6 (speakers +3, length +3)");
      expect(record.recording_kind).toMatchObject({ kind: "conversation", score: 6, decided_by: "score" });
      expect(notes.get("voice-journal-20261102-193005-CCCC3333")).toContain(said);
      expect(notes.get("voice-journal-20261102-193005-CCCC3333")).toContain("a new voice memo (a conversation) is ready");

      // With no diarizer, the pieces still come, each led by its time, and the notes say why there are no speakers.
      yield* Effect.promise(() => recording(MEMO));
      const unlabelled: Transcript = { ...long, pieces: { ...long.pieces!, turns: turns.map((t) => ({ ...t, speaker: null })), speakers: "none: The diarizer failed: no model" } };
      yield* pass(fakeTools({ seconds: { [MEMO]: 6186 }, nemotron: [unlabelled] }), new Map());
      const plain = yield* Effect.promise(() => readFile(join(journals, "raw", "2026-11-01", "0144-voice-transcript-nemotron.md"), "utf8"));
      expect(plain).toContain("(Nemotron 3.5 Transcribe, verbatim)\n");
      expect(plain).toContain("- Speakers: none: The diarizer failed: no model.\n");
      expect(plain).toContain("**[0:10:15]** Can I ask a question?");
      expect((yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-01", "0144-voice.source.json")))).notes).toContain("with no speakers (The diarizer failed: no model).");
    }));

  it.live("transcribes a short conversation with its speakers, as one piece, and lets a title he typed decide the kind outright", () =>
    Effect.gen(function* () {
      // Nine minutes at a clinic, two voices: a conversation, whatever its length.
      yield* Effect.promise(() => recording(EVENING));
      yield* Effect.promise(() => recording(MEMO));
      memoIndex([
        { name: EVENING, startedAt: "2026-11-02T08:30:05Z", seconds: 540, title: "Example Medical Clinic" },
        { name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 300, title: "Call with Riley" },
      ]);
      const visit: Speakers = [{ start: 0, end: 300, speaker: 1 }, { start: 300, end: 540, speaker: 2 }];
      const turns = [{ start: 1, speaker: 1, text: "Come in, have a seat." }, { start: 301, speaker: 2, text: "Thanks, doctor." }];
      const short: Transcript = { text: "Come in, have a seat.\n\nThanks, doctor.", engine: NEMOTRON_ENGINE, pieces: { count: 1, seconds: 610, turns, speakers: "from NeMo-Speech.cpp's diarizer, run once over the whole recording, so each speaker keeps one number throughout" } };
      const kinds = { ...DEFAULT_KINDS, conversationPlaces: ["medical clinic"] };
      const tools = fakeTools({ seconds: { [EVENING]: 540, [MEMO]: 300 }, nemotron: [SENTENCES, short], speakers: { "20261102-193005-CCCC3333.m4a": visit } });
      expect((yield* pass(tools, new Map(), { kinds })).done).toEqual([MEMO, EVENING]);
      const raw = join(journals, "raw", "2026-11-02");
      const text = yield* Effect.promise(() => readFile(join(raw, "1930-voice-transcript-nemotron.md"), "utf8"));
      expect(text).toContain("(Nemotron 3.5 Transcribe, verbatim, speaker-labelled)");
      expect(text).toContain("- Pieces: a conversation, so it was transcribed in 1 piece of 610 s with its words timed, to give each turn its speaker.");
      expect(text).toContain("**[0:05:01] Speaker 2:** Thanks, doctor.");
      const record = yield* Effect.promise(() => readJson(join(raw, "1930-voice.source.json")));
      expect(record.recording_kind).toEqual({
        kind: "conversation",
        score: 4,
        decided_by: "score",
        signals: [
          { signal: "speakers", points: 3, said: "2 voices; 240 s of talk by voices other than the main one (5 s says nothing either way, 60 s or more is a conversation)" },
          { signal: "length", points: -0.5, said: "9 min, not over 1 h" },
          { signal: "place", points: 1.5, said: "recorded at medical clinic, a place of conversations" },
        ],
      });
      expect(record.notes).toContain("It is a conversation, so, to give each turn its speaker, Nemotron transcribed it in 1 piece of 610 s, its words timed, with speakers");

      // One voice heard, but he named it a call: a conversation, by its title, its turns labelled all the same.
      const called = yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-01", "0144-voice.source.json")));
      expect(called.recording_kind).toEqual({ kind: "conversation", score: null, decided_by: "title", signals: [{ signal: "title", points: null, said: "the title says \"call\", so a conversation" }] });
      expect(tools.calls.asked).toEqual([{ labelled: true, speakers: ONE_VOICE }, { labelled: true, speakers: visit }]);
      expect(Object.values((yield* Effect.promise(() => readLedger(state)))!.recordings).map((e) => e.state === "done" && e.kind)).toEqual(["conversation", "conversation"]);
    }));

  it.live("keeps OpenSuperWhisper's transcript as the base when Nemotron hears no words", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      yield* pass(fakeTools({ seconds: { [EVENING]: 5 }, nemotron: [""] }), new Map());
      const record = yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-02", "1930-voice.source.json")));
      expect(record.raw_file).toBe("1930-voice-transcript-osw.md");
      expect(record.notes).toContain("Nemotron heard no words");
    }));

  it.live("keeps OpenSuperWhisper's transcript when Nemotron fails", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const tools = fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [new TranscribeFailed({ message: "Nemotron failed: out of memory" })] });
      expect((yield* pass(tools, new Map())).done).toEqual([EVENING]);
      const record = yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-02", "1930-voice.source.json")));
      expect(record.raw_file).toBe("1930-voice-transcript-osw.md");
      expect(record.notes).toContain("Nemotron failed (Nemotron failed: out of memory)");
    }));

  // A busy Mac left two journals with the backup transcript alone (27 and 30 December 2026).
  it.live("asks Nemotron again when it ran out of time, and keeps OpenSuperWhisper's alone only after the third time", () =>
    Effect.gen(function* () {
      const late = new TranscribeFailed({ message: "Nemotron had not finished after 17 minutes", timedOut: true });
      yield* Effect.promise(() => recording(EVENING));
      expect((yield* pass(fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [late, late, SENTENCES] }), new Map())).done).toEqual([EVENING]);
      expect((yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-02", "1930-voice.source.json")))).raw_file).toBe("1930-voice-transcript-nemotron.md");
      yield* Effect.promise(() => recording(MEMO));
      expect((yield* pass(fakeTools({ seconds: { [MEMO]: 61 }, nemotron: [late, late, late, SENTENCES] }), new Map())).done).toEqual([MEMO]);
      expect((yield* Effect.promise(() => readJson(join(journals, "raw", "2026-11-01", "0144-voice.source.json")))).raw_file).toBe("0144-voice-transcript-osw.md");
    }));

  it.live("tries a recording again at a later pass, rather than keep OpenSuperWhisper's alone, when Nemotron never got its turn", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const waited = new TranscribeFailed({ message: "Nemotron did not get its turn: Waited 180 min for the heavy-run lock /made/up/heavy.lock, ...", turn: "waited" });
      const notes = new Map<string, string>();
      expect((yield* pass(fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [waited] }), notes)).failed).toEqual([EVENING]);
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[EVENING]).toMatchObject({ state: "failed", attempts: 0, lasting: false, error: waited.message });
      expect(existsSync(join(journals, "raw"))).toBe(false);
      // However often it waits in vain, it is tried again, and nobody is told it failed: none of them was a try.
      for (let i = 0; i < 4; i++) {
        yield* Effect.promise(() => letRetry(state));
        expect((yield* pass(fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [waited] }), notes)).failed).toEqual([EVENING]);
      }
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[EVENING]).toMatchObject({ attempts: 0 });
      expect(notes.size).toBe(0);
      yield* Effect.promise(() => letRetry(state));
      expect((yield* pass(fakeTools({ seconds: { [EVENING]: 61 } }), notes)).done).toEqual([EVENING]);
    }));

  it.live("tries it again at a later pass when the second ask never got its turn, rather than say it came back unpunctuated twice", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const waited = new TranscribeFailed({ message: "Nemotron did not get its turn: Waited 180 min for the heavy-run lock /made/up/heavy.lock, ...", turn: "waited" });
      const notes = new Map<string, string>();
      expect((yield* pass(fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [RUN_ON, waited] }), notes)).failed).toEqual([EVENING]);
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[EVENING]).toMatchObject({ state: "failed", attempts: 0 });
      expect(existsSync(join(journals, "raw"))).toBe(false);
    }));

  it.live("counts a lock that could not be taken as a try, and tells firstmate after three", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const unmade = new TranscribeFailed({ message: "Nemotron did not get its turn: lockf could not take the heavy-run lock /made/up/heavy.lock (exit 66)", turn: "refused" });
      const notes = new Map<string, string>();
      for (const attempts of [1, 2, 3]) {
        expect((yield* pass(fakeTools({ seconds: { [EVENING]: 61 }, nemotron: [unmade] }), notes)).failed).toEqual([EVENING]);
        expect((yield* Effect.promise(() => readLedger(state)))!.recordings[EVENING]).toMatchObject({ state: "failed", attempts });
        expect(notes.size).toBe(attempts === 3 ? 1 : 0);
        yield* Effect.promise(() => letRetry(state));
      }
    }));

  it.live("names a second recording of the same minute <HHMM>-voice-2", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(FALSE_START));
      yield* Effect.promise(() => recording(MEMO));
      yield* pass(fakeTools({ seconds: { [FALSE_START]: 3.4, [MEMO]: 61 } }), new Map());
      const raw = join(journals, "raw", "2026-11-01");
      const files = (yield* Effect.promise(() => readdir(raw))).sort();
      expect(files.filter((f) => f.endsWith(".source.json"))).toEqual(["0144-voice-2.source.json", "0144-voice.source.json"]);
      expect((yield* Effect.promise(() => readJson(join(raw, "0144-voice.source.json")))).original_filename).toBe(FALSE_START);
      expect((yield* Effect.promise(() => readJson(join(raw, "0144-voice-2.source.json")))).original_filename).toBe(MEMO);
    }));

  it.live("leaves recordings made before the ledger began, and those firstmate put in the journal by hand", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(OLD));
      yield* Effect.promise(() => recording(MEMO));
      const raw = join(journals, "raw", "2026-11-01");
      yield* Effect.promise(async () => {
        await mkdir(raw, { recursive: true });
        await writeFile(join(raw, "0144-voice.source.json"), JSON.stringify({ schema: "journal-source-v1", source_id: "voicememo-20261102-014448-AAAA1111" }));
      });
      const tools = fakeTools({ seconds: { [OLD]: 30, [MEMO]: 61 } });
      const notes = new Map<string, string>();
      const result = yield* pass(tools, notes);
      expect(result.done).toEqual([]);
      expect(tools.calls.osw).toEqual([]);
      expect(notes.size).toBe(0);
      const ledger = (yield* Effect.promise(() => readLedger(state)))!;
      expect(ledger.since).toBe("2026-11-01T00:00:00+11:00");
      expect(ledger.recordings[MEMO]).toMatchObject({ state: "in-journal", journalDate: "2026-11-01" });
      expect(ledger.recordings[OLD]).toBeUndefined();
    }));

  it.live("records a failure, tries again later, and tells firstmate at once when trying again cannot help", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const notes = new Map<string, string>();
      const failing = fakeTools({ seconds: { [EVENING]: 61 }, osw: new TranscribeFailed({ message: "OpenSuperWhisper had not finished it after 10 minutes" }) });
      expect((yield* pass(failing, notes)).failed).toEqual([EVENING]);
      expect((yield* Effect.promise(() => readLedger(state)))!.recordings[EVENING]).toMatchObject({ state: "failed", attempts: 1, lasting: false });
      expect(notes.size).toBe(0);
      // Not again within 15 minutes.
      yield* pass(failing, notes);
      expect(failing.calls.osw).toHaveLength(1);
      expect(existsSync(join(journals, "raw"))).toBe(false);

      const lasting = fakeTools({ seconds: { [EVENING]: 61 }, osw: new TranscribeFailed({ message: "OpenSuperWhisper is set to its whisper engine", lasting: true }) });
      yield* Effect.promise(() => rm(state, { recursive: true }));
      yield* pass(lasting, notes);
      expect([...notes.keys()]).toEqual(["voice-journal-failed-20261102-193005-CCCC3333-1"]);
      expect(notes.get("voice-journal-failed-20261102-193005-CCCC3333-1")).toContain("could not be transcribed: OpenSuperWhisper is set to its whisper engine");
    }));

  it.live("does nothing but tell firstmate, once a day, when it may not list Voice Memos' folder", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      yield* Effect.promise(() => chmod(recordings, 0o000));
      const notes = new Map<string, string>();
      const result = yield* voiceJournalRun({ recordings, journals, state, launcher: "/opt/sample/life-archive-voice-journal", arrivingWaitMs: 0 }).pipe(
        Effect.provide(Layer.mergeAll(fakeTools({ seconds: {} }).layer, fakeNotifier(notes))),
      );
      expect(result.noAccess).toBe(true);
      const [[id, text]] = [...notes];
      expect(id).toMatch(/^voice-journal-no-access-\d{4}-\d{2}-\d{2}$/);
      expect(text).toContain("paste /opt/sample/life-archive-voice-journal");
    }));

  it.live("lists the folder again once it has worked, and takes one that arrived meanwhile (launchd starts no pass while one runs)", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(MEMO));
      memoIndex([{ name: MEMO, startedAt: "2026-11-01T14:44:48Z", seconds: 61, title: "Grove Street" }]);
      let arrived = false;
      const tools = fakeTools({
        seconds: { [MEMO]: 61, [EVENING]: 61 },
        whileTranscribing: () => {
          if (arrived) return;
          arrived = true;
          const file = join(recordings, EVENING);
          writeFileSync(file, `made-up audio of ${EVENING}`);
          utimesSync(file, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
          memoIndex([{ name: EVENING, startedAt: "2026-11-02T08:30:05Z", seconds: 61, title: "Grove Street" }]);
        },
      });
      const result = yield* pass(tools, new Map());
      expect(result.done).toEqual([MEMO, EVENING]);
      expect(tools.calls.osw).toHaveLength(2);
    }));

  describe("as the agent's", () => {
    // Three made-up recordings of one journal day: one from the night before it, one of its morning, one of its evening.
    const DAYTIME = "20261102 083000-EEEE5555.m4a";
    const began = { [MEMO]: wallClock("2026-11-02", "01:44"), [DAYTIME]: wallClock("2026-11-02", "08:30"), [EVENING]: wallClock("2026-11-02", "19:30") };
    const names = Object.keys(began) as Array<keyof typeof began>;

    /** The clock set to `time` on `day`, with every recording there settled by then. */
    const at = (day: string, time: string) =>
      Effect.gen(function* () {
        const ms = wallClock(day, time);
        yield* TestClock.setTime(ms);
        yield* Effect.promise(async () => {
          for (const name of names) if (existsSync(join(recordings, name))) await utimes(join(recordings, name), new Date(ms - 120_000), new Date(ms - 120_000));
        });
      });

    /** Voice Memos holding `held`, each begun when its name says. */
    const holding = (held: ReadonlyArray<keyof typeof began>) =>
      Effect.promise(async () => {
        for (const name of held) await recording(name);
        memoIndex(held.map((name) => ({ name, startedAt: new Date(began[name]).toISOString(), seconds: 61, title: "Grove Street" })));
      });

    const tools = () => fakeTools({ seconds: { [MEMO]: 61, [DAYTIME]: 61, [EVENING]: 61 } });
    const agentPass = (made: ReturnType<typeof fakeTools>, extra: { dryRun?: boolean; log?: (line: string) => void } = {}) =>
      voiceJournalRun({ recordings, journals, state, since: Date.parse(SINCE), arrivingWaitMs: 0, arrivalFrom: "18:00", ...extra }).pipe(
        Effect.provide(Layer.mergeAll(made.layer, fakeNotifier(new Map()))),
      );
    const asked = (day: string, time: string) => Effect.promise(() => askBedtime(state, wallClock(day, time)));

    it.effect("by day takes what was made before the last 06:00, and leaves the day's, unwritten in the ledger", () =>
      Effect.gen(function* () {
        yield* holding([MEMO, DAYTIME]);
        const made = tools();
        yield* at("2026-11-02", "10:00");
        expect(yield* agentPass(made)).toMatchObject({ done: [MEMO], later: [DAYTIME], waiting: [], bedtime: false });
        expect((yield* Effect.promise(() => readLedger(state)))!.recordings[DAYTIME]).toBeUndefined();
      }));

    it.effect("when a recording lands at night takes that night's alone, and leaves the day's", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        const made = tools();
        yield* at("2026-11-02", "19:40");
        expect(yield* agentPass(made)).toMatchObject({ done: [EVENING], later: [DAYTIME], bedtime: false });
        // After midnight, the same night: the day's still waits.
        yield* at("2026-11-03", "02:00");
        expect(yield* agentPass(made)).toMatchObject({ done: [], later: [DAYTIME] });
        expect(made.calls.osw).toHaveLength(1);
        expect((yield* Effect.promise(() => readLedger(state)))!.recordings[DAYTIME]).toBeUndefined();
      }));

    it.effect("as the bedtime pass takes every recording still waiting, the day's among them, and takes the request away", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        const made = tools();
        const lines: string[] = [];
        yield* at("2026-11-02", "23:30");
        yield* asked("2026-11-02", "23:30");
        expect(yield* agentPass(made, { log: (line) => lines.push(line) })).toMatchObject({ done: [DAYTIME, EVENING], later: [], bedtime: true });
        expect(lines.some((line) => line.startsWith("the bedtime pass, asked for at 2026-11-02T23:30:00"))).toBe(true);
        expect(existsSync(bedtimeFile(state))).toBe(false);
        expect(existsSync(join(journals, "raw", "2026-11-02", "0830-voice.source.json"))).toBe(true);
      }));

    it.effect("answers a bedtime request once: the next pass a recording starts is the night's again", () =>
      Effect.gen(function* () {
        yield* holding([EVENING]);
        const made = tools();
        yield* at("2026-11-02", "23:30");
        yield* asked("2026-11-02", "23:30");
        expect(yield* agentPass(made)).toMatchObject({ done: [EVENING], bedtime: true });
        // A day's recording that syncs late, after good night: it waits for 06:00.
        yield* holding([DAYTIME]);
        yield* at("2026-11-03", "00:30");
        expect(yield* agentPass(made)).toMatchObject({ done: [], later: [DAYTIME], bedtime: false });
      }));

    it.effect("as the bedtime pass by day takes the day's too, whatever the hour", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME]);
        const made = tools();
        yield* at("2026-11-02", "15:00");
        yield* asked("2026-11-02", "15:00");
        expect(yield* agentPass(made)).toMatchObject({ done: [DAYTIME], later: [], bedtime: true });
      }));

    it.effect("at 06:00 takes every recording made before it, with no request", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        const made = tools();
        yield* at("2026-11-03", "06:00");
        expect(yield* agentPass(made)).toMatchObject({ done: [DAYTIME, EVENING], later: [], bedtime: false });
      }));

    it.effect("does not answer a bedtime request from before the last 06:00, and takes it away", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME]);
        const made = tools();
        const lines: string[] = [];
        // Asked the night before, and no pass ran until this one at 10:00.
        yield* asked("2026-11-02", "01:00");
        yield* at("2026-11-02", "10:00");
        expect(yield* agentPass(made, { log: (line) => lines.push(line) })).toMatchObject({ done: [], later: [DAYTIME], bedtime: false });
        expect(lines.filter((line) => line.startsWith("a bedtime request is not answered: it was made at 2026-11-02T01:00:00"))).toHaveLength(1);
        expect(existsSync(bedtimeFile(state))).toBe(false);
      }));

    it.effect("answers a bedtime request made while it works, before it ends", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        yield* at("2026-11-02", "23:30");
        let asking = false;
        const made = fakeTools({
          seconds: { [DAYTIME]: 61, [EVENING]: 61 },
          // The bedtime routine asks while the night's recording is transcribed: launchd starts no second pass.
          whileTranscribing: () => {
            if (asking) return;
            asking = true;
            writeFileSync(bedtimeFile(state), JSON.stringify({ at: new Date(wallClock("2026-11-02", "23:30")).toISOString() }));
          },
        });
        expect(yield* agentPass(made)).toMatchObject({ done: [EVENING, DAYTIME], later: [], bedtime: true });
        expect(existsSync(bedtimeFile(state))).toBe(false);
      }));

    it.effect("answers a bedtime request made during a look that takes nothing, rather than end with it unanswered", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        yield* at("2026-11-02", "23:30");
        let asking = false;
        const made = fakeTools({
          // The night's recording cannot be read through yet, so the first look takes nothing; the routine asks meanwhile.
          seconds: { [DAYTIME]: 61 },
          whileProbing: () => {
            if (asking) return;
            asking = true;
            writeFileSync(bedtimeFile(state), JSON.stringify({ at: new Date(wallClock("2026-11-02", "23:30")).toISOString() }));
          },
        });
        expect(yield* agentPass(made)).toMatchObject({ done: [DAYTIME], waiting: [EVENING], later: [], bedtime: true });
        expect(existsSync(bedtimeFile(state))).toBe(false);
      }));

    it.effect("ends after one pass when a bedtime request meets a folder it may not list, leaving the request", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME]);
        yield* at("2026-11-02", "23:30");
        yield* asked("2026-11-02", "23:30");
        yield* Effect.promise(() => chmod(recordings, 0o000));
        const lines: string[] = [];
        const result = yield* agentPass(tools(), { log: (line) => lines.push(line) }).pipe(Effect.ensuring(Effect.promise(() => chmod(recordings, 0o755))));
        expect(result).toMatchObject({ noAccess: true, done: [] });
        expect(lines.filter((line) => line.startsWith("no access"))).toHaveLength(1);
        expect(existsSync(bedtimeFile(state))).toBe(true);
      }));

    it.effect("ends after one pass when a bedtime request meets an ignore list it cannot read, leaving the request", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME]);
        yield* at("2026-11-02", "23:30");
        yield* asked("2026-11-02", "23:30");
        yield* Effect.promise(() => writeFile(ignoreFile(state), "{ not json"));
        const made = tools();
        const lines: string[] = [];
        expect(yield* agentPass(made, { log: (line) => lines.push(line) })).toMatchObject({ ignoreUnreadable: true, done: [] });
        expect(lines.filter((line) => line.startsWith("the ignore list:"))).toHaveLength(1);
        expect(made.calls.osw).toHaveLength(0);
        expect(existsSync(bedtimeFile(state))).toBe(true);
      }));

    it.effect("on a dry run says what the bedtime pass would take, and leaves the request for the pass itself", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        const made = tools();
        const lines: string[] = [];
        yield* at("2026-11-02", "23:30");
        yield* Effect.promise(() => mkdir(state, { recursive: true }));
        yield* asked("2026-11-02", "23:30");
        expect(yield* agentPass(made, { dryRun: true, log: (line) => lines.push(line) })).toMatchObject({ done: [], later: [], bedtime: true });
        expect(lines).toContain(`dry run: would transcribe ${DAYTIME} (1:01) into raw/2026-11-02/ as 0830-voice`);
        expect(existsSync(bedtimeFile(state))).toBe(true);
        expect(made.calls.osw).toHaveLength(0);
      }));

    it.effect("by hand takes every recording, and takes a request away as answered", () =>
      Effect.gen(function* () {
        yield* holding([DAYTIME, EVENING]);
        const made = tools();
        yield* at("2026-11-02", "23:30");
        yield* asked("2026-11-02", "23:30");
        expect(yield* pass(made, new Map())).toMatchObject({ done: [DAYTIME, EVENING], later: [], bedtime: true });
        expect(existsSync(bedtimeFile(state))).toBe(false);
      }));
  });

  it.live("says what it would do on a dry run, and writes nothing", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => recording(EVENING));
      const lines: string[] = [];
      const tools = fakeTools({ seconds: { [EVENING]: 61 } });
      yield* voiceJournalRun({ recordings, journals, state, since: Date.parse(SINCE), dryRun: true, log: (line) => lines.push(line), arrivingWaitMs: 0 }).pipe(
        Effect.provide(Layer.mergeAll(tools.layer, fakeNotifier(new Map()))),
      );
      expect(lines).toContain("dry run: would transcribe 20261102 193005-CCCC3333.m4a (1:01) into raw/2026-11-02/ as 1930-voice");
      expect(existsSync(state)).toBe(false);
      expect(existsSync(journals)).toBe(false);
      expect(tools.calls.osw).toEqual([]);
    }));
});

describe("a recording's time and day", () => {
  it("is the night before's until 06:00", () => {
    expect(moment(Date.parse("2026-11-01T14:44:48Z"))).toMatchObject({ journalDate: "2026-11-01", day: "2026-11-02", hhmm: "0144", zone: "AEDT", nightBefore: true });
    expect(moment(Date.parse("2026-11-02T06:00:00+11:00"))).toMatchObject({ journalDate: "2026-11-02", hhmm: "0600", nightBefore: false });
    expect(moment(Date.parse("2026-07-01T05:59:00+10:00"))).toMatchObject({ journalDate: "2026-06-30", zone: "AEST", iso: "2026-07-01T05:59:00+10:00" });
  });

  it("files a recording by the clock whatever digits the locale writes", async () => {
    vi.resetModules();
    const { setClock } = await import("life-archive/sdk/testing.ts");
    setClock({ timeZone: "Australia/Melbourne", locale: "ar-EG" });
    const recordings = await import("./recordings.ts");
    expect(recordings.moment(Date.parse("2026-11-01T14:44:48Z"))).toMatchObject({ journalDate: "2026-11-01", time: "01:44", hhmm: "0144", nightBefore: true });
  });

  it("is read from the recording's name, the phone's clock, when Voice Memos' index has none", () => {
    const arrivedAt = Date.parse("2026-11-02T02:30:00+11:00");
    expect(startFromName(MEMO, arrivedAt)).toBe(Date.parse("2026-11-02T01:44:48+11:00"));
    expect(startFromName("not a memo.m4a", arrivedAt)).toBeNull();
  });

  // Voice Memos named a memo of Sunday 27 December 2026 "20271227 ...", the year of its week.
  it("is in the year it was made when its name says late December of the next", () => {
    const cases: Array<[name: string, arrivedAt: string, began: string]> = [
      // Named a year ahead, arriving at once or weeks later.
      ["20271227 013015-EEEE5555.m4a", "2026-12-27T01:41:00+11:00", "2026-12-27T01:30:15+11:00"],
      ["20271231 235010-EEEE5555.m4a", "2027-01-19T09:00:00+11:00", "2026-12-31T23:50:10+11:00"],
      // One name, two days: 27 December of 2027 and of 2028 are both named 20281227.
      ["20281227 101500-EEEE5555.m4a", "2027-12-27T10:40:00+11:00", "2027-12-27T10:15:00+11:00"],
      ["20281227 101500-EEEE5555.m4a", "2028-12-27T10:40:00+11:00", "2028-12-27T10:15:00+11:00"],
      // From a phone two hours ahead of the archive's clock, so named later than it arrived.
      ["20281227 101500-EEEE5555.m4a", "2028-12-27T08:40:00+11:00", "2028-12-27T10:15:00+11:00"],
      // Named rightly either side of those days.
      ["20261226 031500-EEEE5555.m4a", "2026-12-26T03:40:00+11:00", "2026-12-26T03:15:00+11:00"],
      ["20270101 001500-EEEE5555.m4a", "2027-01-01T00:40:00+11:00", "2027-01-01T00:15:00+11:00"],
      ["20270103 211500-EEEE5555.m4a", "2027-01-03T21:40:00+11:00", "2027-01-03T21:15:00+11:00"],
      // A file system that keeps no arrival time gives 1970: the name stands.
      ["20281227 101500-EEEE5555.m4a", "1970-01-01T00:00:00Z", "2028-12-27T10:15:00+11:00"],
    ];
    expect(cases.map(([name, arrivedAt]) => [name, arrivedAt, isoAt(startFromName(name, Date.parse(arrivedAt))!)])).toEqual(cases);
  });

  it("is said as a clock says a length", () => {
    expect(formatLength(2136.02)).toBe("35:36");
    expect(formatLength(3.43)).toBe("0:03");
    expect(formatLength(8431.9)).toBe("2:20:32");
  });
});

describe("whether a recording has arrived", () => {
  const now = Date.parse("2026-11-02T03:00:00+11:00");
  const facts = { startedAt: now - 3_600_000, seconds: 600, title: null, cloudDate: null, deleted: false };
  const base = { size: 1000, mtimeMs: now - 120_000, now, probedSeconds: 600, facts, waitingSince: null };

  it("has when it is whole, settled and as long as Voice Memos says", () => {
    expect(readiness(base)).toEqual({ ready: true, doubt: null });
    expect(readiness({ ...base, facts: undefined })).toEqual({ ready: true, doubt: null });
  });

  it("has not while empty, changing, unreadable, unlisted or short", () => {
    expect(readiness({ ...base, size: 0 })).toMatchObject({ ready: false });
    expect(readiness({ ...base, mtimeMs: now - 5_000 })).toMatchObject({ ready: false });
    expect(readiness({ ...base, probedSeconds: null })).toMatchObject({ ready: false });
    expect(readiness({ ...base, facts: null })).toMatchObject({ ready: false });
    expect(readiness({ ...base, probedSeconds: 590 })).toMatchObject({ ready: false });
    // Within a second or two (or 1%) of Voice Memos' length is whole.
    expect(readiness({ ...base, probedSeconds: 598.5 })).toMatchObject({ ready: true });
  });

  it("is taken anyway, its doubt said, once it has sat unchanged for six hours shorter than Voice Memos lists, but never while unlisted", () => {
    expect(readiness({ ...base, probedSeconds: 590, waitingSince: now - 6 * 3_600_000 })).toEqual({ ready: true, doubt: "it is 9:50 of the 10:00 Voice Memos lists" });
    // Voice Memos drops the row of one it erased for good: a file it no longer lists may be one the captain deleted.
    expect(readiness({ ...base, facts: null, waitingSince: now - 30 * 24 * 3_600_000 })).toMatchObject({ ready: false });
    expect(readiness({ ...base, probedSeconds: null, waitingSince: now - 6 * 3_600_000 })).toMatchObject({ ready: false });
  });
});

describe("punctuation", () => {
  it("reads sentences as punctuated and a run-on as not, and a few words as either", () => {
    expect(punctuated(SENTENCES)).toBe(true);
    expect(punctuated(RUN_ON)).toBe(false);
    expect(punctuated("hello there")).toBe(true);
  });
});

describe("the launchd agent", () => {
  it("runs the journal's cli.ts by its path from the checkout, wherever the module's folder is", () => {
    expect(isAbsolute(SCRIPT)).toBe(false);
    expect(resolve(REPO, SCRIPT)).toBe(fileURLToPath(new URL("../../cli.ts", import.meta.url)));
  });

  it("starts the job's launcher on the module's command each day at 06:00 and when Voice Memos' folder changes, and not at load", () => {
    const folder = "/home/sample/Library/Group Containers/group.com.apple.VoiceMemos.shared/Recordings";
    const text = plist({ node: "/home/sample/.vite-plus/bin/node", repo: "/opt/life-archive", logFile: "/tmp/voice-journal.log", recordings: folder });
    expect(text).toContain("<key>Label</key><string>local.life-archive-voice-journal</string>");
    expect(text).toContain(`<key>ProgramArguments</key><array><string>${launcherPath("local.life-archive-voice-journal")}</string>` +
      `<string>/home/sample/.vite-plus/bin/node</string><string>--no-warnings</string><string>${SCRIPT}</string><string>run</string></array>`);
    expect(text).toContain("<key>StartCalendarInterval</key><dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>0</integer></dict>\n<key>RunAtLoad</key><false/>");
    expect(text).toContain(`<key>WatchPaths</key><array><string>${folder}</string></array><key>ThrottleInterval</key><integer>60</integer>`);
    expect(text).not.toContain("StartInterval<");
    // Background holds Nemotron back on a busy Mac until it runs out of time.
    expect(text).toContain("<key>ProcessType</key><string>Standard</string>");
  });
});
