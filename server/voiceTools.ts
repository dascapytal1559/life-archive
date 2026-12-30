// The programs a recording is transcribed with, as a service: the core's, shared by the journal module's voice journals
// (modules/journal; docs/features.md's "Voice journals, transcribed overnight"), and by any other module that needs a
// recording transcribed on this Mac, each reaching it through the SDK. ffprobe for a recording's length; OpenSuperWhisper on
// Parakeet v3, handed the file with `open -a` and read back from its own history (recordings.sqlite, read-only); and,
// when its model is on this Mac, Nemotron 3.5 Transcribe through NeMo-Speech.cpp, from a 16 kHz mono copy ffmpeg makes
// in a temporary folder; and NeMo-Speech.cpp's diarizer, which says who speaks when (the journal's speaker check). A
// recording longer than Nemotron takes at once (an hour), or one asked for with its speakers (a conversation), is
// transcribed in 610 s pieces with its words timed, each turn given its speaker from one diarizer pass over the whole
// (voicePieces.ts): the caller's, when it ran one already, else one run here. Nemotron's 21 GB model takes its turn
// on the machine's heavy-run lock (modelTurn.ts) for as long as it runs, so it never loads beside another big local
// model or a whole test run. Everything runs on this Mac; nothing is sent anywhere. Tests give a made-up VoiceTools, or
// these with a made-up nemo-speech.

import { existsSync, readdirSync, statSync } from "node:fs";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Clock, Context, Data, Effect, Layer, Schedule } from "effect";
import { run } from "./childProcess.ts";
import { pathSetting } from "./dataHome.ts";
import { modelsLock, modelTurn } from "./modelTurn.ts";
import { joinPieces, longClock, NEMOTRON_MAX_SECONDS, parsePiece, parseSegments, PIECE_SECONDS, pieceStarts, type Speakers, type Turn, type Word } from "./voicePieces.ts";

/**
 * A transcription that did not come back. `lasting` when trying again cannot help (OpenSuperWhisper set to Whisper,
 * say); `timedOut` when Nemotron ran past the time its recording's length gives it (a Mac too busy for it, a configuration error, or a hang);
 * `turn` when Nemotron never ran, as it did not get its turn on the heavy-run lock (modelTurn.ts): `waited`, its
 * wait ran past its limit, so nothing is wrong and a later try runs it; `refused`, the lock could not be taken.
 */
export class TranscribeFailed extends Data.TaggedError("TranscribeFailed")<{ readonly message: string; readonly lasting?: boolean; readonly timedOut?: boolean; readonly turn?: "waited" | "refused" }> {}

export interface Transcript {
  /** Its words; for one made in pieces, each piece's a paragraph, with no times or speakers (those are in `pieces`). */
  text: string;
  /** What made it, as the transcript's Engine line says: "OpenSuperWhisper 0.1.0, Parakeet TDT 0.6B v3 (FluidAudio), on this Mac". */
  engine: string;
  /** Set when the recording was transcribed in pieces: longer than Nemotron takes at once (voicePieces.ts), or asked for with its speakers. */
  pieces?: {
    count: number;
    /** Each piece's length. */
    seconds: number;
    /** The words as turns, led by their times from the start of the recording and, when the diarizer ran, their speakers. */
    turns: Turn[];
    /** Where the speakers came from, or "none: " and why there are none. */
    speakers: string;
  };
}

export class VoiceTools extends Context.Service<VoiceTools, {
  /** A recording's length in seconds, read through its audio; null when it cannot be read through (cut short, still arriving). */
  readonly probeSeconds: (file: string) => Effect.Effect<number | null, TranscribeFailed>;
  /** OpenSuperWhisper's transcript of `file`, a recording `seconds` long. */
  readonly osw: (file: string, seconds: number) => Effect.Effect<Transcript, TranscribeFailed>;
  /** Why Nemotron cannot run here (its model or runner is not on this Mac), or null when it can. */
  readonly nemotronMissing: string | null;
  /** The diarizer's stretches over the whole of `file` (who speaks when, no words), or why there are none; it never fails. */
  readonly diarize: (file: string) => Effect.Effect<Speakers>;
  /**
   * Nemotron's transcript of `file`, asked with `instruction`, once it has its turn on the heavy-run lock (modelTurn.ts),
   * which it keeps until it ends; one that never got it fails with `turn`. Longer than it takes at once (NEMOTRON_MAX_SECONDS), by
   * the length of its own audio, or `labelled`, it is transcribed in pieces, each turn given its speaker (the
   * transcript's `pieces`) from `speakers`, the diarizer's stretches over the whole when the caller has them, else from
   * one diarizer pass run here.
   */
  readonly nemotron: (file: string, instruction: string, options?: NemotronOptions) => Effect.Effect<Transcript, TranscribeFailed>;
}>()("life-archive/VoiceTools") {}

export interface NemotronOptions {
  /** Transcribe it in pieces with its speakers whatever its length (a conversation). */
  readonly labelled?: boolean;
  /** The diarizer's stretches over the whole recording, from an earlier pass (VoiceTools' diarize), so it is not run again. */
  readonly speakers?: Speakers;
}

/** OpenSuperWhisper's preferences domain and history. */
const OSW_DOMAIN = "ru.starmel.OpenSuperWhisper";
export const OSW_HISTORY = join(homedir(), "Library", "Application Support", OSW_DOMAIN, "recordings.sqlite");
/** Nemotron 3.5 Transcribe 30B (its encoder file beside it) and NeMo-Speech.cpp: NEMOTRON_MODEL and NEMO_SPEECH_HOME; unset, no Nemotron. */
export const NEMOTRON_MODEL = pathSetting("NEMOTRON_MODEL");
export const NEMO_SPEECH_HOME = pathSetting("NEMO_SPEECH_HOME");

/** OpenSuperWhisper on Parakeet runs at about 240 times real time; ten minutes besides covers its first-use compile and a queue. */
export const oswTimeoutMs = (seconds: number) => 600_000 + seconds * 250;
/** Nemotron took about a minute for 12 minutes of audio, its 21 GB model loaded for each file. */
export const nemotronTimeoutMs = (seconds: number) => 900_000 + seconds * 500;
/** The diarizer took a third of a second for 15 s of audio and well under a minute for 1 h 43 min. */
export const diarizerTimeoutMs = (seconds: number) => 300_000 + seconds * 100;

export interface LiveToolsOptions {
  oswHistory?: string;
  nemotronModel?: string;
  /** NeMo-Speech.cpp's folder (holding <release>/bin/nemo-speech), or the program itself. */
  nemoSpeech?: string;
  /** Tests' own: how long a recording Nemotron takes at once (NEMOTRON_MAX_SECONDS), and each piece's length (PIECE_SECONDS). */
  longerThan?: number;
  pieceSeconds?: number;
  /** The heavy-run lock Nemotron takes its turn on: the installation's (MODELS_LOCK) unless given, null for none. */
  modelsLock?: string | null;
  /** Where Nemotron says it waits for its turn, and how long it waited (the job's log); the console unless given. */
  say?: (line: string) => void;
  /** Tests' own: how long Nemotron waits for its turn (modelTurn.ts's TURN_WAIT_SECONDS). */
  turnWaitSeconds?: number;
}

/** The nemo-speech program: the one named, or the one in a release folder (<release>/bin/nemo-speech), the newest named first. */
export function findNemoSpeech(path: string | undefined): string | null {
  if (!path || !existsSync(path)) return null;
  if (statSync(path).isFile()) return path;
  if (existsSync(join(path, "bin", "nemo-speech"))) return join(path, "bin", "nemo-speech");
  for (const release of readdirSync(path).sort().reverse()) {
    const program = join(path, release, "bin", "nemo-speech");
    if (existsSync(program)) return program;
  }
  return null;
}

/** Why Nemotron cannot run, or null: the model, its encoder beside it, and the runner must all be here. */
export function nemotronMissing(model: string | undefined, nemoSpeech: string | null): string | null {
  if (!model) return "no model is named (NEMOTRON_MODEL)";
  if (!existsSync(model)) return `its model is not on this Mac (${model})`;
  const encoder = readdirSync(dirname(model)).some((name) => /encoder/i.test(name) && name.endsWith(".gguf"));
  if (!encoder) return `its encoder is not beside its model (${dirname(model)})`;
  if (!nemoSpeech) return `NeMo-Speech.cpp is not on this Mac (${NEMO_SPEECH_HOME ?? "NEMO_SPEECH_HOME is not set"})`;
  return null;
}

/** The model's quantisation as its file names it: AD-IQ4_NL GGUF. */
function quantOf(model: string): string {
  const match = /-((?:AD-)?I?Q\d\w*|F16|BF16)\.gguf$/i.exec(basename(model));
  return match ? `${match[1]} GGUF` : basename(model);
}

const failWith = (what: string) => (error: { message: string }) => new TranscribeFailed({ message: `${what}: ${error.message}` });

/** A UTC instant as OpenSuperWhisper's history writes it: 2026-11-01 15:25:40.207. */
const historyTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").slice(0, 23);

interface HistoryRow {
  status: string;
  transcription: string;
}

/** OpenSuperWhisper's newest history entry for a file handed to it since `since`, read-only; null when there is none yet. */
function readHistory(history: string, paths: string[], since: number): HistoryRow | null {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(history, { readOnly: true });
    const marks = paths.map(() => "?").join(", ");
    const row = db.prepare(`SELECT status, transcription FROM recordings WHERE sourceFileURL IN (${marks}) AND timestamp >= ? ORDER BY timestamp DESC LIMIT 1`)
      .get(...paths, historyTime(since)) as HistoryRow | undefined;
    return row ?? null;
  } catch {
    // Busy or not there yet: looked at again.
    return null;
  } finally {
    db?.close();
  }
}

const readDefault = (key: string) =>
  run("/usr/bin/defaults", ["read", OSW_DOMAIN, key]).pipe(
    Effect.map(({ stdout }) => stdout.trim() as string | null),
    Effect.catch(() => Effect.succeed(null)),
  );

/** The installed OpenSuperWhisper's version, from its bundle; null when it is not where apps are. */
const oswVersion = Effect.gen(function* () {
  for (const app of ["/Applications/OpenSuperWhisper.app", join(homedir(), "Applications", "OpenSuperWhisper.app")]) {
    if (!existsSync(app)) continue;
    return yield* run("/usr/bin/defaults", ["read", join(app, "Contents", "Info.plist"), "CFBundleShortVersionString"]).pipe(
      Effect.map(({ stdout }) => stdout.trim() as string | null),
      Effect.catch(() => Effect.succeed(null)),
    );
  }
  return null;
});

export const liveVoiceTools = (options: LiveToolsOptions = {}) => {
  const history = options.oswHistory ?? OSW_HISTORY;
  const model = options.nemotronModel ?? NEMOTRON_MODEL;
  const nemoSpeech = findNemoSpeech(options.nemoSpeech ?? NEMO_SPEECH_HOME);
  const missing = nemotronMissing(model, nemoSpeech);
  const nemotronModel = model ?? "";
  const longerThan = options.longerThan ?? NEMOTRON_MAX_SECONDS;
  const pieceSeconds = options.pieceSeconds ?? PIECE_SECONDS;
  const lock = options.modelsLock === undefined ? modelsLock() : options.modelsLock;
  /** Nemotron's turn on the heavy-run lock, held until the scope it is taken in closes. */
  const turn = modelTurn("Nemotron", { lock, ...(options.say ? { say: options.say } : {}), ...(options.turnWaitSeconds ? { waitSeconds: options.turnWaitSeconds } : {}) }).pipe(
    Effect.mapError((failed) => new TranscribeFailed({ message: failed.message, turn: failed.timedOut ? "waited" : "refused" })),
  );

  const probeSeconds = (file: string) =>
    run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).pipe(
      Effect.map(({ stdout }) => {
        const seconds = Number.parseFloat(stdout.trim());
        return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
      }),
      // ffprobe ran and could not read it through: still arriving. Not starting at all is a fault here, said.
      Effect.catch((failed) => failed.code === undefined ? Effect.fail(new TranscribeFailed({ message: `ffprobe could not start: ${failed.message}`, lasting: true })) : Effect.succeed(null)),
    );

  const osw = (file: string, seconds: number) =>
    Effect.gen(function* () {
      // Parakeet only: OpenSuperWhisper's Whisper engine, timestamps off, dropped long stretches of a test recording.
      const engine = (yield* readDefault("selectedEngine")) ?? "whisper";
      if (engine !== "fluidaudio") {
        return yield* new TranscribeFailed({ message: `OpenSuperWhisper is set to its ${engine} engine, not Parakeet (fluidaudio): set it back in its settings`, lasting: true });
      }
      const parakeet = (yield* readDefault("fluidAudioModelVersion")) ?? "v3";
      if (parakeet !== "v3") return yield* new TranscribeFailed({ message: `OpenSuperWhisper is set to Parakeet ${parakeet}, not v3`, lasting: true });
      const version = yield* oswVersion;
      const real = yield* Effect.promise(() => realpath(file));
      const since = (yield* Clock.currentTimeMillis) - 5_000;
      // -g: in the background, so a recording synced while the captain works does not take his screen.
      yield* run("/usr/bin/open", ["-g", "-a", "OpenSuperWhisper", real]).pipe(Effect.mapError(failWith("OpenSuperWhisper would not open the recording")));
      const timeout = oswTimeoutMs(seconds);
      const done = yield* Effect.sync(() => readHistory(history, [...new Set([real, file])], since)).pipe(
        Effect.repeat({ schedule: Schedule.spaced("2 seconds"), until: (row) => row?.status === "completed" || row?.status === "failed" }),
        Effect.timeoutOrElse({
          duration: timeout,
          orElse: () => Effect.fail(new TranscribeFailed({ message: `OpenSuperWhisper had not finished it after ${Math.round(timeout / 60_000)} minutes` })),
        }),
      );
      if (!done || done.status !== "completed") return yield* new TranscribeFailed({ message: `OpenSuperWhisper failed: ${done?.transcription.slice(0, 200) ?? "no entry"}` });
      return { text: done.transcription.trim(), engine: `OpenSuperWhisper${version ? ` ${version}` : ""}, Parakeet TDT 0.6B v3 (FluidAudio), on this Mac` } satisfies Transcript;
    });

  /** nemo-speech with these arguments, given up on after `timeoutMs`; `what` names it in a failure. */
  const nemo = (args: string[], timeoutMs: number, what: string) =>
    run(nemoSpeech!, args).pipe(
      Effect.mapError(failWith(`${what} failed`)),
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.fail(new TranscribeFailed({ message: `${what} had not finished after ${Math.round(timeoutMs / 60_000)} minutes`, timedOut: true })),
      }),
    );
  const readOut = (out: string, what: string) =>
    Effect.tryPromise({ try: () => readFile(out, "utf8"), catch: (error) => failWith(`${what} wrote nothing`)(error as Error) });

  /** The speakers' stretches from one diarizer pass over the whole recording, or why there are none (its failure is no transcript's). */
  const diarizeWav = (wav: string, seconds: number, work: string): Effect.Effect<Speakers> =>
    Effect.gen(function* () {
      const out = join(work, "speakers.json");
      yield* nemo(["diarize", wav, "--device", "metal", "--format", "json", "--quiet", "-o", out], diarizerTimeoutMs(seconds), "The diarizer");
      const json = yield* readOut(out, "The diarizer");
      const segments = yield* Effect.try({ try: () => parseSegments(json), catch: (error) => failWith("The diarizer wrote what cannot be read")(error as Error) });
      return segments.length > 0 ? segments : { none: "the diarizer found no one speaking" };
    }).pipe(Effect.catch((failed) => Effect.succeed({ none: failed.message })));

  /** The 16 kHz mono copy of `file` NeMo-Speech.cpp takes, made in `work`, and its length. */
  const sixteenK = (file: string, work: string) =>
    Effect.gen(function* () {
      const wav = join(work, "memo-16k.wav");
      yield* run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", file, "-ac", "1", "-ar", "16000", wav]).pipe(
        Effect.mapError(failWith("ffmpeg could not make the 16 kHz copy")),
      );
      const seconds = yield* probeSeconds(wav);
      if (seconds === null) return yield* new TranscribeFailed({ message: "ffprobe could not read the 16 kHz copy through" });
      return { wav, seconds };
    });

  /** A folder of this run's own for the 16 kHz copy and any pieces, removed however it ends. */
  const workFolder = Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "voice-journal-"))),
    (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
  );

  const diarize = (file: string): Effect.Effect<Speakers> =>
    Effect.scoped(
      Effect.gen(function* () {
        if (!nemoSpeech) return { none: `NeMo-Speech.cpp is not on this Mac (${NEMO_SPEECH_HOME ?? "NEMO_SPEECH_HOME is not set"})` } as Speakers;
        const work = yield* workFolder;
        const { wav, seconds } = yield* sixteenK(file, work);
        return yield* diarizeWav(wav, seconds, work);
      }),
    ).pipe(Effect.catch((failed) => Effect.succeed({ none: failed.message })));

  /** Nemotron piece by piece, its words timed, each turn given its speaker from the stretches given, else one diarizer pass over the whole. */
  const inPieces = (wav: string, seconds: number, instruction: string, work: string, given: Speakers | undefined) =>
    Effect.gen(function* () {
      const found = given ?? (yield* diarizeWav(wav, seconds, work));
      const pieces: Array<{ start: number; text: string; words: Word[] }> = [];
      for (const [i, start] of pieceStarts(seconds, pieceSeconds).entries()) {
        const piece = join(work, `piece-${String(i).padStart(2, "0")}.wav`);
        const out = `${piece}.json`;
        const what = `Nemotron, on the piece from ${longClock(start)}`;
        yield* run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", String(start), "-t", String(pieceSeconds), "-i", wav, piece]).pipe(
          Effect.mapError(failWith(`ffmpeg could not cut the piece from ${longClock(start)}`)),
        );
        yield* nemo(
          ["transcribe", piece, "--model", nemotronModel, "--device", "metal", "--format", "json", "--word-times", "--quiet", "--instruction", instruction, "-o", out],
          nemotronTimeoutMs(Math.min(pieceSeconds, seconds - start)),
          what,
        );
        const json = yield* readOut(out, what);
        pieces.push({ start, ...(yield* Effect.try({ try: () => parsePiece(json, start), catch: (error) => failWith(`${what} wrote what cannot be read`)(error as Error) })) });
        yield* Effect.promise(() => Promise.all([rm(piece, { force: true }), rm(out, { force: true })]));
      }
      const segments = "none" in found ? null : found;
      return {
        text: pieces.map((p) => p.text).filter(Boolean).join("\n\n"),
        pieces: {
          count: pieces.length,
          seconds: pieceSeconds,
          turns: joinPieces(pieces, segments),
          speakers: "none" in found ? `none: ${found.none}` : "from NeMo-Speech.cpp's diarizer, run once over the whole recording, so each speaker keeps one number throughout",
        },
      };
    });

  const nemotron = (file: string, instruction: string, options: NemotronOptions = {}) =>
    Effect.scoped(
      Effect.gen(function* () {
        if (missing || !nemoSpeech) return yield* new TranscribeFailed({ message: `Nemotron cannot run: ${missing}`, lasting: true });
        yield* turn;
        const work = yield* workFolder;
        const { wav, seconds } = yield* sixteenK(file, work);
        // It says "nemo-speech 0.3.0"; the project calls itself NeMo-Speech.cpp.
        const version = yield* run(nemoSpeech, ["--version"]).pipe(
          Effect.map(({ stdout }) => stdout.trim().replace(/^nemo-speech\b/i, "NeMo-Speech.cpp")),
          Effect.catch(() => Effect.succeed("NeMo-Speech.cpp")),
        );
        const engine = `NVIDIA Nemotron 3.5 Transcribe 30B-A4B (${quantOf(nemotronModel)}), ${version} Metal, on this Mac`;
        if (options.labelled || seconds > longerThan) return { ...(yield* inPieces(wav, seconds, instruction, work, options.speakers)), engine } satisfies Transcript;
        const out = join(work, "memo.txt");
        yield* nemo(["transcribe", wav, "--model", nemotronModel, "--device", "metal", "--format", "text", "--quiet", "--instruction", instruction, "-o", out], nemotronTimeoutMs(seconds), "Nemotron");
        const text = yield* Effect.tryPromise({ try: () => readFile(out, "utf8"), catch: (error) => failWith("Nemotron wrote no transcript")(error as Error) });
        return { text: text.trim(), engine } satisfies Transcript;
      }),
    );

  return Layer.succeed(VoiceTools, { probeSeconds, osw, nemotronMissing: missing, diarize, nemotron });
};
