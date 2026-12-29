import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lockTool } from "./fileLock.ts";
import { takeHeavyLock } from "./heavyLock.ts";
import { findNemoSpeech, liveVoiceTools, type LiveToolsOptions, nemotronMissing, TranscribeFailed, VoiceTools } from "./voiceTools.ts";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

/**
 * A made-up nemo-speech: writes down each call and the length of the audio it was given, says who speaks when (speaker 1
 * to 12 s, speaker 2 after) unless the folder holds `diarizer-fails`, and hears two words a piece, at 1 s and 2.5 s.
 */
const FAKE_NEMO_SPEECH = (folder: string) => `#!/bin/sh
out=""; prev=""; for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
seconds=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$2" 2>/dev/null)
echo "$1 $seconds $*" >> "${folder}/calls"
case "$1" in
  --version) echo "nemo-speech 0.3.0" ;;
  diarize)
    [ -e "${folder}/diarizer-fails" ] && { echo "no diarizer model" >&2; exit 3; }
    echo '{"segments": [{"start": 0, "end": 12, "speaker": 1}, {"start": 12, "end": 60, "speaker": 2}]}' > "$out" ;;
  transcribe)
    case "$*" in
      *"--format json"*) echo '{"text": "Hello there.", "words": [{"word": "Hello", "start": 1, "end": 1.5}, {"word": "there.", "start": 2.5, "end": 3}]}' > "$out" ;;
      *) echo "The whole memo." > "$out" ;;
    esac ;;
esac
`;

describe.skipIf(!hasFfmpeg)("Nemotron on a recording longer than it takes at once", () => {
  let folder = "";
  let options: LiveToolsOptions = {};
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "voice-pieces-"));
    const model = join(folder, "Sample-Transcribe-AD-IQ4_NL.gguf");
    await writeFile(model, "");
    await writeFile(join(folder, "Sample-Transcribe-Encoder-F16.gguf"), "");
    const nemoSpeech = join(folder, "nemo-speech");
    await writeFile(nemoSpeech, FAKE_NEMO_SPEECH(folder));
    await chmod(nemoSpeech, 0o755);
    // An hour is 20 s here, and a piece 10 s.
    // Its turn on a lock of the test's own, never the machine's.
    options = { nemotronModel: model, nemoSpeech, longerThan: 20, pieceSeconds: 10, modelsLock: join(folder, "models.lock"), say: () => {} };
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  /** Nemotron on a made-up recording: `seconds` of a tone. */
  const transcribe = (seconds: number) =>
    Effect.runPromise(Effect.gen(function* () {
      const audio = join(folder, "memo.m4a");
      expect(spawnSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-c:a", "aac", audio]).status).toBe(0);
      const tools = yield* VoiceTools;
      return yield* tools.nemotron(audio, "Transcribe this.");
    }).pipe(Effect.provide(liveVoiceTools(options))));
  const calls = async () => (await readFile(join(folder, "calls"), "utf8")).trim().split("\n").map((line) => line.split(" ").slice(0, 2));

  it("diarizes the whole once, transcribes each piece with word times, and joins them by time and speaker", async () => {
    const said = await transcribe(25);
    expect(said.engine).toBe("NVIDIA Nemotron 3.5 Transcribe 30B-A4B (AD-IQ4_NL GGUF), NeMo-Speech.cpp 0.3.0 Metal, on this Mac");
    expect(said.text).toBe("Hello there.\n\nHello there.\n\nHello there.");
    expect(said.pieces).toEqual({
      count: 3,
      seconds: 10,
      turns: [
        { start: 1, speaker: 1, text: "Hello there. Hello" },
        { start: 12.5, speaker: 2, text: "there. Hello there." },
      ],
      speakers: "from NeMo-Speech.cpp's diarizer, run once over the whole recording, so each speaker keeps one number throughout",
    });
    // The diarizer heard the whole 25 s; each piece is 10 s, the last 5 s.
    const made = await calls();
    expect(made.map(([what]) => what)).toEqual(["--version", "diarize", "transcribe", "transcribe", "transcribe"]);
    expect(made.slice(1).map(([, seconds]) => Math.round(Number(seconds)))).toEqual([25, 10, 10, 5]);
  });

  it("still gives the pieces, with no speakers, when the diarizer fails", async () => {
    await writeFile(join(folder, "diarizer-fails"), "");
    const said = await transcribe(25);
    expect(said.pieces?.speakers).toMatch(/^none: The diarizer failed: /);
    expect(said.pieces?.turns).toEqual([
      { start: 0, speaker: null, text: "Hello there." },
      { start: 10, speaker: null, text: "Hello there." },
      { start: 20, speaker: null, text: "Hello there." },
    ]);
  });

  it("diarizes on its own (the speaker check), and never fails: a failed diarizer is no speakers, and why", async () => {
    const audio = join(folder, "memo.m4a");
    expect(spawnSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=15", "-c:a", "aac", audio]).status).toBe(0);
    const diarize = () => Effect.runPromise(Effect.gen(function* () {
      return yield* (yield* VoiceTools).diarize(audio);
    }).pipe(Effect.provide(liveVoiceTools(options))));
    expect(await diarize()).toEqual([{ start: 0, end: 12, speaker: 1 }, { start: 12, end: 60, speaker: 2 }]);
    await writeFile(join(folder, "diarizer-fails"), "");
    expect(await diarize()).toMatchObject({ none: expect.stringMatching(/^The diarizer failed: /) });
    const without = await Effect.runPromise(Effect.gen(function* () {
      return yield* (yield* VoiceTools).diarize(audio);
    }).pipe(Effect.provide(liveVoiceTools({ ...options, nemoSpeech: join(folder, "none") }))));
    expect(without).toMatchObject({ none: expect.stringMatching(/^NeMo-Speech.cpp is not on this Mac/) });
  });

  it("transcribes a short conversation in pieces with its speakers, from the stretches given, never diarizing again", async () => {
    const audio = join(folder, "memo.m4a");
    expect(spawnSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=15", "-c:a", "aac", audio]).status).toBe(0);
    const said = await Effect.runPromise(Effect.gen(function* () {
      return yield* (yield* VoiceTools).nemotron(audio, "Transcribe this.", { labelled: true, speakers: [{ start: 0, end: 2, speaker: 1 }, { start: 2, end: 15, speaker: 2 }] });
    }).pipe(Effect.provide(liveVoiceTools(options))));
    expect(said.pieces).toMatchObject({ count: 2, turns: [{ start: 1, speaker: 1, text: "Hello" }, { start: 2.5, speaker: 2, text: "there. Hello there." }] });
    expect((await calls()).map(([what]) => what)).toEqual(["--version", "transcribe", "transcribe"]);
  });

  it.skipIf(lockTool() === null)("fails as refused, at once, where the lock cannot be taken", async () => {
    await writeFile(join(folder, "a-file"), "");
    options = { ...options, modelsLock: join(folder, "a-file", "models.lock"), say: () => {} };
    const refused = await transcribe(15).then(() => null, (error: unknown) => error);
    expect(refused).toMatchObject({ _tag: "TranscribeFailed", turn: "refused" });
    expect((refused as TranscribeFailed).timedOut).toBeUndefined();
  });

  it.skipIf(lockTool() === null)("waits for its turn while another heavy run holds the lock, and fails saying so (turn) when it gives up", async () => {
    const lock = join(folder, "models.lock");
    const other = await takeHeavyLock({ file: lock, what: "a heavy test run", say: () => {} });
    try {
      const said: string[] = [];
      options = { ...options, turnWaitSeconds: 2, say: (line) => said.push(line) };
      const refused = await transcribe(15).then(() => null, (error: unknown) => error);
      expect(refused).toBeInstanceOf(TranscribeFailed);
      expect(refused).toMatchObject({ turn: "waited", message: expect.stringMatching(/^Nemotron did not get its turn: Waited 2 s for the heavy-run lock /) });
      // Nemotron itself ran past nothing: its own timeout is not said of a wait.
      expect((refused as TranscribeFailed).timedOut).toBeUndefined();
      expect(said).toEqual([`Waiting for another heavy run to finish before Nemotron (the lock ${lock}, at most 2 s)...`]);
      // Nothing ran: the model never loaded.
      expect(existsSync(join(folder, "calls"))).toBe(false);

      // Let go once Nemotron says it waits (a second into its wait), not on a clock: on a busy machine the wait can begin
      // late, and a hold timed from before it then ends before a second of waiting, when nothing is said of the wait.
      options = {
        ...options,
        turnWaitSeconds: 30,
        say: (line) => {
          said.push(line);
          if (line.startsWith("Waiting for another heavy run")) void other?.release();
        },
      };
      expect((await transcribe(15)).text).toBe("The whole memo.");
      expect(said.at(-1)).toMatch(/^Took the heavy-run lock after \d s; Nemotron starts now\.$/);
    } finally {
      await other?.release();
    }
    // Let go as it ended: the next takes it at once.
    const next = await takeHeavyLock({ file: lock, what: "the next", waitSeconds: 2, say: () => {} });
    await next?.release();
  });

  it("transcribes a recording it takes at once in one go, as before", async () => {
    const said = await transcribe(15);
    expect(said).toEqual({ text: "The whole memo.", engine: "NVIDIA Nemotron 3.5 Transcribe 30B-A4B (AD-IQ4_NL GGUF), NeMo-Speech.cpp 0.3.0 Metal, on this Mac" });
    expect((await calls()).map(([what]) => what)).toEqual(["--version", "transcribe"]);
  });
});

describe("Nemotron's runner and model", () => {
  it("finds nemo-speech named, in its release folder, or in the folder of releases", async () => {
    const home = await mkdtemp(join(tmpdir(), "nemo-speech-"));
    try {
      expect(findNemoSpeech(join(home, "none"))).toBeNull();
      const program = join(home, "nemo-speech-0.3.0-macos-aarch64-metal", "bin", "nemo-speech");
      await mkdir(join(program, ".."), { recursive: true });
      await writeFile(program, "");
      expect(findNemoSpeech(home)).toBe(program);
      expect(findNemoSpeech(join(home, "nemo-speech-0.3.0-macos-aarch64-metal"))).toBe(program);
      expect(findNemoSpeech(program)).toBe(program);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("says what is missing: the model, its encoder beside it, or the runner", async () => {
    const models = await mkdtemp(join(tmpdir(), "nemotron-"));
    try {
      const model = join(models, "Sample-Transcribe-AD-IQ4_NL.gguf");
      expect(nemotronMissing(model, "/opt/sample/nemo-speech")).toMatch(/^its model is not on this Mac/);
      await writeFile(model, "");
      expect(nemotronMissing(model, "/opt/sample/nemo-speech")).toMatch(/^its encoder is not beside its model/);
      await writeFile(join(models, "Sample-Transcribe-Encoder-F16.gguf"), "");
      expect(nemotronMissing(model, null)).toMatch(/^NeMo-Speech.cpp is not on this Mac/);
      expect(nemotronMissing(model, "/opt/sample/nemo-speech")).toBeNull();
    } finally {
      await rm(models, { recursive: true, force: true });
    }
  });
});
