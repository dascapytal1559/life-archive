// A fetched video's own steps on this Mac (fetch.ts's videoParts), each on its own: its frames, its sound transcribed,
// its sound heard. Stand-ins for ffprobe, ffmpeg and llama-mtmd-cli (shell scripts in a test's own folder) and a
// made-up transcriber, so no model runs here. A step that fails or runs out of its time leaves its part missing, with
// why and its cause, and the others' work kept; a sound with no words is a transcript made, with nothing in it to hear.

import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TranscribeFailed, type Transcript, VoiceTools } from "life-archive/sdk/server.ts";
import { noX } from "../../fixtures/madeUpSites.ts";
import { type FetchSetup, type Timed, videoParts } from "./fetch.ts";

let folder: string;
let ffmpegDir: string | undefined;

const script = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "inspiration-video-parts-test-"));
  mkdirSync(join(folder, "ffmpeg"));
  // A made-up video of 30 s with a picture and a sound; ffmpeg makes the file it is asked for (its last argument).
  script(join(folder, "ffmpeg", "ffprobe"), `echo '{"format": {"duration": "30.0"}, "streams": [{"codec_type": "video"}, {"codec_type": "audio"}]}'`);
  script(join(folder, "ffmpeg", "ffmpeg"), 'for last in "$@"; do :; done\n: > "$last"');
  ffmpegDir = process.env.FFMPEG_DIR;
  process.env.FFMPEG_DIR = join(folder, "ffmpeg");
});
afterEach(async () => {
  if (ffmpegDir === undefined) delete process.env.FFMPEG_DIR;
  else process.env.FFMPEG_DIR = ffmpegDir;
  await rm(folder, { recursive: true, force: true });
});

/** The fetch's setup, its listener a stand-in llama-mtmd-cli running `body`. */
const setupWith = (body: string): FetchSetup => ({
  reach: () => Effect.die("a video's own steps reach no host"),
  x: noX,
 
  frames: 2,
  listener: { missing: null, cli: script(join(folder, "llama-mtmd-cli"), body), model: join(folder, "Made-Up-Omni-3B-Q4_K_M.gguf"), projector: join(folder, "mmproj-Made-Up-Omni-3B.gguf"), lock: null },
  log: () => {},
});

/** A transcriber that answers `said`: its words, or a failure. */
const transcriber = (said: string | TranscribeFailed) =>
  Layer.succeed(VoiceTools, {
    probeSeconds: () => Effect.succeed(30),
    osw: () => Effect.die("not in these tests"),
    nemotronMissing: null,
    diarize: () => Effect.die("not in these tests"),
    nemotron: () => (typeof said === "string" ? Effect.succeed({ text: said, engine: "made-up Nemotron" } satisfies Transcript) : Effect.fail(said)),
  });

const untimed: Timed = (_what, effect) => effect;

const partsOf = (setup: FetchSetup, said: string | TranscribeFailed) =>
  Effect.runPromise(videoParts({ video: join(folder, "video.mp4"), sound: join(folder, "video.mp4") }, "A made-up harbour at dusk.", setup, folder, untimed).pipe(Effect.provide(transcriber(said))));

describe("a video's own steps", () => {
  it("makes its frames, its transcript and its sound heard, and misses nothing", async () => {
    const made = await partsOf(setupWith(`echo '{"heard": "Slow made-up piano.", "track": null}'`), "Made-up words, spoken.");
    expect(made.taken.map((f) => f.path)).toEqual([join(folder, "frame-1.jpg"), join(folder, "frame-2.jpg")]);
    expect(made.taken.every((f) => existsSync(f.path))).toBe(true);
    expect(made.transcript).toEqual({ text: "Made-up words, spoken.", engine: "made-up Nemotron" });
    expect(made.heard).toMatchObject({ heard: "Slow made-up piano.", track: null });
    expect(made.missing).toEqual([]);
  });

  it("keeps a sound with no words as a transcript made with nothing to hear: no part missing", async () => {
    const made = await partsOf(setupWith(`echo '{"heard": "Music only: a slow made-up music box.", "track": null}'`), "\n");
    expect(made.transcript).toEqual({ text: "\n", engine: "made-up Nemotron" });
    expect(made.heard).toMatchObject({ heard: "Music only: a slow made-up music box." });
    expect(made.missing).toEqual([]);
  });

  it("keeps the frames and its sound heard when its transcriber runs out of time, said as a timeout", async () => {
    const timedOut = new TranscribeFailed({ message: "Nemotron had not finished after 15 minutes", timedOut: true });
    const made = await partsOf(setupWith(`echo '{"heard": "Slow made-up piano.", "track": null}'`), timedOut);
    expect(made.taken).toHaveLength(2);
    expect(made.heard).toMatchObject({ heard: "Slow made-up piano." });
    expect(made.transcript).toBeNull();
    expect(made.missing).toEqual([{ part: "transcript", why: "no transcript: the transcriber failed: Nemotron had not finished after 15 minutes", cause: "timed out" }]);
  });

  it("keeps the frames and its transcript when its listener fails, said as a failure", async () => {
    const made = await partsOf(setupWith("echo 'no Metal device' >&2\nexit 1"), "Made-up words, spoken.");
    expect(made.taken).toHaveLength(2);
    expect(made.transcript).toMatchObject({ text: "Made-up words, spoken." });
    expect(made.heard).toBeNull();
    expect(made.missing).toEqual([{ part: "sound", why: expect.stringMatching(/^its sound was not described: the listener failed: /), cause: "failed" }]);
  });
});
