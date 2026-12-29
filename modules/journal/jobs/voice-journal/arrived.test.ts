import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { Notifier, type Speakers, type Transcript, VoiceTools, wallClock } from "life-archive/sdk/server.ts";
import { CLOSING_CHARACTERS, closingWords, voiceJournalRun } from "./round.ts";

// A night recording's closing words go to firstmate before Nemotron waits for its turn on the heavy-run lock, when the
// pass runs in that same night (round.ts's arrivedNote). Made-up recordings: Voice Memos' names and index, bytes that are not audio, transcribers that are stubs.
const NIGHT = "20261102 014448-AAAA1111.m4a";
const DAYTIME = "20261102 083000-EEEE5555.m4a";
const SINCE = "2026-11-01T00:00:00+11:00";
const SENTENCES = Array.from({ length: 12 }, (_, i) => `This is made-up sentence number ${i + 1} of a sample journal.`).join(" ");
const CLOSING = `${SENTENCES} That is all for today. Good night.`;
const ONE_VOICE: Speakers = [{ start: 0, end: 600, speaker: 1 }];

let root: string;
let recordings: string;
let journals: string;
let state: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "voice-arrived-"));
  recordings = join(root, "Recordings");
  journals = join(root, "Journals");
  state = join(root, "state");
  await mkdir(recordings, { recursive: true });
});

afterEach(() => rm(root, { recursive: true, force: true }));

/** Voice Memos holding `name`, begun when its name says, 61 s long, and settled by `passAt`, when the clock is set to. */
async function holding(name: string, startedAt: string, passAt: number): Promise<void> {
  const file = join(recordings, name);
  await writeFile(file, `made-up audio of ${name}`);
  const settled = new Date(passAt - 120_000);
  await utimes(file, settled, settled);
  const db = new DatabaseSync(join(recordings, "CloudRecordings.db"));
  db.exec("CREATE TABLE IF NOT EXISTS ZCLOUDRECORDING (Z_PK INTEGER PRIMARY KEY, ZDATE TIMESTAMP, ZDURATION FLOAT, ZEVICTIONDATE TIMESTAMP, ZCUSTOMLABEL VARCHAR, ZENCRYPTEDTITLE VARCHAR, ZPATH VARCHAR)");
  db.prepare("INSERT INTO ZCLOUDRECORDING (ZDATE, ZDURATION, ZENCRYPTEDTITLE, ZPATH) VALUES (?, ?, ?, ?)").run(Date.parse(startedAt) / 1000 - 978_307_200, 61, "Grove Street", name);
  db.close();
}

/**
 * Stub transcribers. Nemotron stands for the core's: it first waits for its turn on the heavy-run lock, which another
 * run holds until `lock` is opened; `notesAtTurn` is what firstmate had been told as it began to wait.
 */
function stubTools(notes: Map<string, string>, lock: Deferred.Deferred<void>, waiting: Deferred.Deferred<void>) {
  const seen = { notesAtTurn: null as string[] | null };
  const layer = Layer.succeed(VoiceTools, {
    probeSeconds: () => Effect.succeed(61),
    osw: () => Effect.succeed({ text: CLOSING, engine: "OpenSuperWhisper 0.1.0, Parakeet TDT 0.6B v3 (FluidAudio), on this Mac" } satisfies Transcript),
    nemotronMissing: null,
    diarize: () => Effect.succeed(ONE_VOICE),
    nemotron: () =>
      Effect.gen(function* () {
        seen.notesAtTurn = [...notes.keys()];
        yield* Deferred.succeed(waiting, undefined);
        yield* Deferred.await(lock);
        return { text: CLOSING, engine: "NVIDIA Nemotron 3.5 Transcribe (made up), on this Mac" } satisfies Transcript;
      }),
  });
  return { layer, seen };
}

/** Infinitary's inbox, which takes a note with an id it has had once only, in the order they come. */
const inbox = (notes: Map<string, string>) => Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void (notes.has(id) || notes.set(id, text))) });

/** An agent's pass with the night from 18:00 (or one by hand, which takes every recording), Nemotron's lock held until `lock` opens. */
const agentPass = (notes: Map<string, string>, lock: Deferred.Deferred<void>, waiting: Deferred.Deferred<void>, byHand = false) => {
  const tools = stubTools(notes, lock, waiting);
  const run = voiceJournalRun({ recordings, journals, state, since: Date.parse(SINCE), arrivingWaitMs: 0, arrivalFrom: "18:00", ...(byHand ? { byHand } : {}) }).pipe(
    Effect.provide(Layer.mergeAll(tools.layer, inbox(notes))),
  );
  return { run, seen: tools.seen };
};

/** `name`, begun at `startedAt`, held in Voice Memos with the clock at `day` `time` for the pass. */
const nightPassAt = (name: string, startedAt: string, day: string, time: string) =>
  Effect.gen(function* () {
    const passAt = wallClock(day, time);
    yield* TestClock.setTime(passAt);
    yield* Effect.promise(() => holding(name, startedAt, passAt));
  });

describe("a night recording", () => {
  it.effect("taken that same night tells firstmate its closing words before Nemotron waits on the heavy-run lock, and the whole once written", () =>
    Effect.gen(function* () {
      yield* nightPassAt(NIGHT, "2026-11-01T14:44:48Z", "2026-11-02", "01:50");
      const notes = new Map<string, string>();
      const lock = yield* Deferred.make<void>();
      const waiting = yield* Deferred.make<void>();
      const { run, seen } = agentPass(notes, lock, waiting);
      const pass = yield* Effect.forkChild(run);

      // Nemotron waits for its turn: firstmate already has the closing words, and nothing else.
      yield* Deferred.await(waiting);
      expect(seen.notesAtTurn).toEqual(["voice-journal-20261102-014448-AAAA1111-arrived"]);
      expect([...notes.keys()]).toEqual(["voice-journal-20261102-014448-AAAA1111-arrived"]);
      const arrived = notes.get("voice-journal-20261102-014448-AAAA1111-arrived")!;
      expect(arrived).toBe(
        `[life-archive voice-journal, automated] a voice journal arrived ("Grove Street", 1:01, recorded 01:44); the full transcript follows. Its closing words: '${closingWords(CLOSING)}'`,
      );
      expect(arrived).toContain("That is all for today. Good night.'");

      // The lock comes free: Nemotron runs, and the full note follows under its own id.
      yield* Deferred.succeed(lock, undefined);
      expect((yield* Fiber.join(pass)).done).toEqual([NIGHT]);
      expect([...notes.keys()]).toEqual(["voice-journal-20261102-014448-AAAA1111-arrived", "voice-journal-20261102-014448-AAAA1111"]);
      expect(notes.get("voice-journal-20261102-014448-AAAA1111")).toContain("a new voice journal is ready to process for 2026-11-01");
    }));

  for (const [late, day, time] of [["by the 06:00 pass", "2026-11-02", "06:00"], ["by a pass the next night", "2026-11-02", "20:00"]] as const) {
    it.effect(`taken late, ${late}, tells firstmate once, when it is written, with no good night hours after it`, () =>
      Effect.gen(function* () {
        yield* nightPassAt(NIGHT, "2026-11-01T14:44:48Z", day, time);
        const notes = new Map<string, string>();
        const lock = yield* Deferred.make<void>();
        const waiting = yield* Deferred.make<void>();
        yield* Deferred.succeed(lock, undefined);
        const { run, seen } = agentPass(notes, lock, waiting);
        expect((yield* run).done).toEqual([NIGHT]);
        expect(seen.notesAtTurn).toEqual([]);
        expect([...notes.keys()]).toEqual(["voice-journal-20261102-014448-AAAA1111"]);
      }));
  }
});

describe("a daytime recording", () => {
  it.effect("tells firstmate once, when it is written", () =>
    Effect.gen(function* () {
      yield* nightPassAt(DAYTIME, "2026-11-01T21:30:00Z", "2026-11-03", "06:00");
      const notes = new Map<string, string>();
      const lock = yield* Deferred.make<void>();
      const waiting = yield* Deferred.make<void>();
      yield* Deferred.succeed(lock, undefined);
      const { run, seen } = agentPass(notes, lock, waiting);
      expect((yield* run).done).toEqual([DAYTIME]);
      expect(seen.notesAtTurn).toEqual([]);
      expect([...notes.keys()]).toEqual(["voice-journal-20261102-083000-EEEE5555"]);
    }));
});

describe("a daytime recording taken that night", () => {
  it.effect("by a pass at 22:00 the same day tells firstmate once, with no good night: it was not begun in the night", () =>
    Effect.gen(function* () {
      yield* nightPassAt(DAYTIME, "2026-11-01T21:30:00Z", "2026-11-02", "22:00");
      const notes = new Map<string, string>();
      const lock = yield* Deferred.make<void>();
      const waiting = yield* Deferred.make<void>();
      yield* Deferred.succeed(lock, undefined);
      const { run, seen } = agentPass(notes, lock, waiting, true);
      expect((yield* run).done).toEqual([DAYTIME]);
      expect(seen.notesAtTurn).toEqual([]);
      expect([...notes.keys()]).toEqual(["voice-journal-20261102-083000-EEEE5555"]);
    }));
});

describe("the closing words", () => {
  it("are the whole of a short transcript, its spaces made single", () => {
    expect(closingWords("  Good night.\n\nSleep   well. ")).toBe("Good night. Sleep well.");
    expect(closingWords("")).toBe("");
  });

  it("are the end of a long one, from a word's start, marked as cut", () => {
    const words = closingWords(CLOSING.repeat(3));
    expect(words.startsWith("…")).toBe(true);
    expect(words.endsWith("Good night.")).toBe(true);
    expect(words.length).toBeLessThanOrEqual(CLOSING_CHARACTERS + 1);
    const long = CLOSING.repeat(3);
    const from = long.lastIndexOf(words.slice(1));
    expect(from + words.length - 1).toBe(long.length);
    expect(long[from - 1]).toBe(" ");
  });
});
