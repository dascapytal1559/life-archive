// An X post fetched and downloaded on this Mac through FxTwitter (xPosts.ts), never the visits' host: its words and
// author, its photos at their original size, its video saved here and made into frames and a transcript, its still
// standing for a video it could not save, a post of text alone, and a post X will not show. A made-up FxTwitter and X
// (fixtures/madeUpSites.ts's madeUpX), stand-ins for ffprobe, ffmpeg and the listener, and a made-up transcriber: nothing
// is asked of any site and no model runs.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Transcript, VoiceTools } from "life-archive/sdk/server.ts";
import { madeUpX, madeUpXPost, madeUpXUnavailable, type MadeUpPage } from "../fixtures/madeUpSites.ts";
import { fxLink } from "./fxtwitter.ts";
import type { FetchSetup } from "./visits/fetch.ts";
import { downloadXPost, fetchXPost } from "./xPosts.ts";

const ID = "1790000000000000005";
const LINK = `https://x.com/i/status/${ID}`;
const PHOTOS = ["https://pbs.twimg.com/media/MadeUpGlazeOne.jpg", "https://pbs.twimg.com/media/MadeUpGlazeTwo.jpg"];
const VIDEO = "https://video.twimg.com/ext_tw_video/1790000000000000009/pu/vid/720x720/MadeUpWheel.mp4";
const STILL = "https://pbs.twimg.com/ext_tw_video_thumb/1790000000000000009/pu/img/MadeUpStill.jpg";
const VIDEO_BYTES = new Uint8Array(Buffer.from("made-up video bytes"));

let folder: string;
let ffmpegDir: string | undefined;

const script = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "inspiration-x-post-test-"));
  mkdirSync(join(folder, "ffmpeg"));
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

const transcriber = Layer.succeed(VoiceTools, {
  probeSeconds: () => Effect.succeed(30),
  osw: () => Effect.die("not in these tests"),
  nemotronMissing: null,
  diarize: () => Effect.die("not in these tests"),
  nemotron: () => Effect.succeed({ text: "Made-up words, spoken.", engine: "made-up Nemotron" } satisfies Transcript),
});

/** A fetch's setup over the made-up X `pages` and `videos`, its host never reached, noting each link asked for. */
const setupOf = (pages: Record<string, MadeUpPage>, videos: Record<string, Uint8Array | string> = {}, asked: string[] = []): FetchSetup => ({
  reach: () => Effect.die("an X post reaches no host"),
  x: madeUpX(pages, videos, asked),
 
  frames: 2,
  listener: { missing: null, cli: script(join(folder, "llama-mtmd-cli"), `echo '{"heard": "Slow made-up piano.", "track": null}'`), model: join(folder, "Made-Up-Omni.gguf"), projector: join(folder, "mmproj-Made-Up-Omni.gguf"), lock: null },
  log: () => {},
});

const fetched = (setup: FetchSetup) => Effect.runPromise(Effect.result(fetchXPost(LINK, folder, setup).pipe(Effect.provide(transcriber))));
const succeeded = async (setup: FetchSetup) => {
  const got = await fetched(setup);
  if (got._tag === "Failure") throw new Error(got.failure.message);
  return got.success;
};

describe("an X post fetched on this Mac", () => {
  it("keeps its author, words and photos at their original size, asking FxTwitter and X's picture server alone", async () => {
    const asked: string[] = [];
    const got = await succeeded(setupOf(madeUpXPost(ID, "Somebody", "Two made-up glazes", { photos: PHOTOS }), {}, asked));
    expect(got).toMatchObject({ kind: "pictures", author: "Somebody (@somebody)", text: "Two made-up glazes", alt: ["made-up photo 1", "made-up photo 2"], opened: fxLink(ID), missing: [], note: null, transcript: null });
    expect(got.files.map((file) => file.name)).toEqual(["picture-1.jpg", "picture-2.jpg"]);
    expect(readFileSync(got.files[0]!.path)).toHaveLength(256);
    expect(asked).toEqual([fxLink(ID), ...PHOTOS.map((photo) => `${photo}?name=orig`)]);
  });

  it("saves its video here, takes its frames, transcribes and hears it, and keeps no video", async () => {
    const got = await succeeded(setupOf(madeUpXPost(ID, "Somebody", "A made-up wheel", { videos: [{ url: VIDEO, poster: STILL }] }), { [VIDEO]: VIDEO_BYTES }));
    expect(got).toMatchObject({ kind: "video", transcript: "Made-up words, spoken.", transcriptEngine: "made-up Nemotron", heard: "Slow made-up piano.", missing: [] });
    expect(got.files.map((file) => file.name)).toEqual(["frame-1.jpg", "frame-2.jpg"]);
    expect(got.files.every((file) => existsSync(file.path))).toBe(true);
  });

  it("keeps its still, and says the video missing, when its video cannot be saved", async () => {
    const got = await succeeded(setupOf(madeUpXPost(ID, "Somebody", "A made-up wheel", { videos: [{ url: VIDEO, poster: STILL }] }), { [VIDEO]: "it answered 403" }));
    expect(got.kind).toBe("video");
    expect(got.files.map((file) => file.name)).toEqual(["still.jpg"]);
    expect(got.missing).toEqual([{ part: "video", why: "its video could not be fetched (it answered 403), so its still stands for it", cause: "failed" }]);
  });

  it("keeps a post of text alone as a page with its words and a quoted post's, missing nothing", async () => {
    const got = await succeeded(setupOf(madeUpXPost(ID, "Somebody", "words alone", { quote: { author: "Quinn Madeup", words: "the quoted words" } })));
    expect(got).toMatchObject({ kind: "page", text: "words alone\n\nQuoting Quinn Madeup (@quinn_madeup): the quoted words", files: [], missing: [], note: null });
  });

  it("fails with X's reason when the post is gone or protected, and when FxTwitter cannot answer", async () => {
    expect(await fetched(setupOf(madeUpXUnavailable(ID, 404)))).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/^X has no such post/) } });
    expect(await fetched(setupOf(madeUpXUnavailable(ID, 401)))).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/^the post is protected/) } });
    expect(await fetched(setupOf({ [fxLink(ID)]: { status: 503 } }))).toMatchObject({ _tag: "Failure", failure: { message: "FxTwitter answered 503" } });
  });
});

describe("an X post downloaded on this Mac", () => {
  const download = (pages: Record<string, MadeUpPage>, videos: Record<string, Uint8Array | string> = {}) =>
    Effect.runPromise(Effect.result(downloadXPost(LINK, folder, madeUpX(pages, videos))));

  it("brings every photo at its original size and every video, in the post's order", async () => {
    const got = await download(madeUpXPost(ID, "Somebody", "both", { photos: [PHOTOS[0]!], videos: [{ url: VIDEO, poster: STILL }] }), { [VIDEO]: VIDEO_BYTES });
    expect(got).toMatchObject({
      _tag: "Success",
      success: { media: [{ kind: "picture", path: join(folder, "x-photo-1.jpg"), mime: "image/jpeg" }, { kind: "video", path: join(folder, "x-video-1.mp4"), sound: null }], notes: [] },
    });
    expect(readFileSync(join(folder, "x-video-1.mp4"))).toEqual(Buffer.from(VIDEO_BYTES));
  });

  it("refuses a post gone, protected or with no media, with its reason, and says a video it could not bring", async () => {
    expect(await download(madeUpXUnavailable(ID, 404))).toMatchObject({ _tag: "Failure", failure: { reason: "deleted" } });
    expect(await download(madeUpXUnavailable(ID, 401))).toMatchObject({ _tag: "Failure", failure: { reason: "private" } });
    expect(await download(madeUpXPost(ID, "Somebody", "words alone"))).toMatchObject({ _tag: "Failure", failure: { reason: "no-media" } });
    const part = await download(madeUpXPost(ID, "Somebody", "both", { photos: [PHOTOS[0]!], videos: [{ url: VIDEO }] }), { [VIDEO]: "it answered 403" });
    expect(part).toMatchObject({ _tag: "Success", success: { media: [{ kind: "picture" }], notes: ["its video 1 could not be downloaded: it answered 403"] } });
  });
});
