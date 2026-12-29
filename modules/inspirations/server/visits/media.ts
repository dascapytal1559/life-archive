// A video a fetch brought out of the host (fetch.ts), on this Mac: how long it is and whether it has sound (ffprobe),
// a few frames spread over it (ffmpeg), and its sound transcribed by the archive's own transcriber (the core's
// VoiceTools: Nemotron, on this Mac; nothing is sent anywhere). OpenSuperWhisper is not used here: it opens its window on
// the captain's screen, which a fetch an agent asks for must not do.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { run, type Transcript, VoiceTools } from "life-archive/sdk/server.ts";
import { causeOf, type Unmade } from "./parts.ts";

/** ffmpeg's program `name` (ffmpeg, ffprobe): FFMPEG_DIR, else Homebrew's, else the PATH's. */
export function ffmpegTool(name: "ffmpeg" | "ffprobe", env: NodeJS.ProcessEnv = process.env): string {
  for (const dir of [env.FFMPEG_DIR, "/opt/homebrew/bin", "/usr/local/bin"]) if (dir && existsSync(join(dir, name))) return join(dir, name);
  return name;
}

/** What ffprobe says of a video: its length in seconds (null when it cannot say) and whether it has a sound track. */
export interface Probed {
  readonly seconds: number | null;
  readonly sound: boolean;
}

/** The times, in seconds, `count` frames are taken at: the middle of each of `count` equal parts. */
export const frameTimes = (seconds: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => Math.round(((i + 0.5) / count) * seconds * 100) / 100);

/** Reads ffprobe's answer (`-show_entries format=duration:stream=codec_type -of json`). */
export function readProbe(json: string): Probed {
  try {
    const parsed = JSON.parse(json) as { format?: { duration?: unknown }; streams?: Array<{ codec_type?: unknown }> };
    const seconds = Number(parsed.format?.duration);
    return { seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null, sound: (parsed.streams ?? []).some((s) => s.codec_type === "audio") };
  } catch {
    return { seconds: null, sound: false };
  }
}

export const probe = (file: string) =>
  run(ffmpegTool("ffprobe"), ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file]).pipe(Effect.map(({ stdout }) => readProbe(stdout)));

/** `count` frames of the video `file`, `seconds` long, as JPEGs about 720 px across in `folder`, in order. */
export const frames = (file: string, seconds: number, count: number, folder: string) =>
  Effect.forEach(frameTimes(seconds, count), (at, i) => {
    const out = join(folder, `frame-${i + 1}.jpg`);
    return run(ffmpegTool("ffmpeg"), ["-v", "error", "-y", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "4", out]).pipe(
      Effect.map(() => ({ path: out, at })),
    );
  });

/** What Nemotron is asked: the words as spoken, or that there are none. */
export const TRANSCRIBE_INSTRUCTION =
  "Transcribe the speech and any sung lyrics in this audio with punctuation and capitalization. If there are no words, answer with nothing.";

/** How long ffprobe, and ffmpeg for one frame, may take: a second or two on any video, so past this one has hung. */
export const PROBE_TIMEOUT_MS = 60_000;

/**
 * The video's sound transcribed on this Mac, whole, whatever its length (Nemotron takes an hour at once, and a longer
 * sound in pieces; its own time limit grows with the sound's length: server/voiceTools.ts), or why not. A sound with no
 * words is transcribed all the same: its text is empty, which is nothing to hear, not a failure.
 */
export const transcribe = (file: string, probed: Probed): Effect.Effect<Transcript | Unmade, never, VoiceTools> =>
  Effect.gen(function* () {
    if (!probed.sound) return { why: "it has no sound", cause: "no sound" as const };
    const tools = yield* VoiceTools;
    if (tools.nemotronMissing) return { why: `no transcriber on this Mac: ${tools.nemotronMissing}`, cause: "not set up" as const };
    return yield* tools.nemotron(file, TRANSCRIBE_INSTRUCTION).pipe(
      Effect.catch((error) => Effect.succeed({ why: `the transcriber failed: ${error.message}`, cause: error.lasting ? ("not set up" as const) : causeOf(error) })),
    );
  });
