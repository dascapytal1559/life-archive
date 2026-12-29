// inspirations_download (downloadTool.ts), at the inspirations' tools (agents.ts), with a made-up download in place of
// the visits' host: it answers each file's path on this Mac and its links, on this Mac and on the phone; a link downloaded
// this week answers that download again unless asked afresh; a post that cannot be downloaded is refused with its
// reason, told again until tried again; a slow one answers that it is running and is waited for; and nothing of it is
// an inspiration. Every folder is a test's own, every file made up.

import { existsSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Duration, Effect, Exit, FiberSet, Scope } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentTool, ToolCall, ToolRefused } from "life-archive/sdk/server.ts";
import { newTestInspirations } from "../testing/open.ts";
import { standInFfmpeg, type StandInFfmpeg } from "../testing/standInFfmpeg.ts";
import { inspirationsAgents } from "./agents.ts";
import { downloadsFolder } from "./downloads.ts";
import type { Downloader } from "./downloadTool.ts";
import { FetchFibers } from "./fetchRuns.ts";
import type { Brought } from "./visits/download.ts";
import { DownloadRefused } from "./visits/postMedia.ts";

const LINK = "https://x.com/made_up/status/1234567890123456789?s=20";
const ORIGINS = { mac: "http://127.0.0.1:4650", phone: "https://your-mac.tail1234.ts.net" };
const ALBERT: ToolCall = { agent: "albert", grants: ["write:inspirations"] };

let t: Awaited<ReturnType<typeof newTestInspirations>>;
let ffmpeg: StandInFfmpeg;
let scope: Scope.Closeable;
let fibers: FiberSet.FiberSet<unknown, unknown>;
let asked: string[];
let does: (folder: string) => Effect.Effect<Brought, DownloadRefused>;
/** The tool every call of a test asks, unless it asks another. */
let shared: AgentTool<unknown>;

const downloader: Downloader = (link, _platform, folder) => {
  asked.push(link);
  return does(folder);
};

/** A made-up video brought into `folder`. */
const aVideo = (folder: string) =>
  Effect.promise(async () => {
    await writeFile(join(folder, "media-1-of-1.mp4"), "made-up video bytes");
    return { media: [{ kind: "video", path: join(folder, "media-1-of-1.mp4"), sound: null }], notes: [] } satisfies Brought;
  });

const tool = (within: Duration.Input = "10 seconds") =>
  inspirationsAgents({ part: t.part, folder: t.folder }, { fetch: () => Effect.die("no fetch here"), download: downloader, origins: ORIGINS }, (effect) => effect as never, { answerWithin: within }).tools.find((one) => one.name === "inspirations_download")!;

beforeEach(async () => {
  t = await newTestInspirations("download-tool");
  ffmpeg = standInFfmpeg(t.dataDir, 29.14);
  scope = Effect.runSync(Scope.make());
  fibers = Effect.runSync(FiberSet.make<unknown, unknown>().pipe(Effect.provideService(Scope.Scope, scope)));
  asked = [];
  does = aVideo;
  shared = tool() as AgentTool<unknown>;
});
afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void));
  ffmpeg.restore();
  await t.remove();
});

/** The tool's answer to `input`, or its refusal's words. */
function answer(input: Record<string, unknown>, using: AgentTool<unknown> = shared): Promise<Record<string, unknown>> {
  return Effect.runPromise(
    (using.run as (input: unknown, call: ToolCall) => Effect.Effect<Record<string, unknown>, ToolRefused, FetchFibers>)(input, ALBERT).pipe(
      Effect.provideService(FetchFibers, fibers),
      Effect.catch((error: ToolRefused) => Effect.succeed({ refused: error.message })),
    ),
  );
}

describe("inspirations_download", () => {
  it("is a write, and its description tells an agent when to use it rather than inspirations_fetch", () => {
    const one = tool();
    expect(one.access).toBe("write");
    expect(one.description).toMatch(/inspirations_fetch/);
    expect(one.description).toMatch(/login-wall/);
  });

  it("answers each file's path, its links on this Mac and the phone, its size and length, and keeps nothing as an inspiration", async () => {
    const got = await answer({ link: LINK });
    expect(asked).toEqual(["https://x.com/i/status/1234567890123456789"]);
    const folder = String(got.folder);
    const id = folder.split("/").at(-1)!;
    expect(got).toMatchObject({
      state: "done",
      link: "https://x.com/i/status/1234567890123456789",
      folder: join(downloadsFolder(t.folder), id),
      files: [
        {
          name: "x-1234567890123456789.mp4",
          kind: "video",
          mime: "video/mp4",
          bytes: 19,
          size: "1 KB",
          seconds: 29.14,
          path: join(folder, "x-1234567890123456789.mp4"),
          macLink: `http://127.0.0.1:4650/life-archive/api/m/inspirations/downloads/${id}/x-1234567890123456789.mp4`,
          phoneLink: `https://your-mac.tail1234.ts.net/life-archive/api/m/inspirations/downloads/${id}/x-1234567890123456789.mp4`,
        },
      ],
      notes: [],
    });
    expect(Date.parse(String(got.keptUntil)) - Date.parse(String(got.downloadedAt))).toBe(7 * 86_400_000);
    expect((await readdir(folder)).sort()).toEqual(["download.json", "x-1234567890123456789.mp4"]);
    expect(t.part.store.idOfLink("https://x.com/i/status/1234567890123456789")).toBeNull();
  });

  it("answers a link downloaded this week again without downloading it, and downloads afresh when asked", async () => {
    const first = await answer({ link: LINK });
    const again = await answer({ link: "https://twitter.com/made_up/status/1234567890123456789" });
    expect(again).toEqual(first);
    expect(asked).toHaveLength(1);
    const fresh = await answer({ link: LINK, again: true });
    expect(fresh.folder).not.toBe(first.folder);
    expect(asked).toHaveLength(2);
  });

  it("refuses a post it cannot download with its reason, leaves no folder, and tells it again until tried again", async () => {
    does = () => Effect.fail(new DownloadRefused({ reason: "login-wall", message: "ERROR: [Instagram] MADEUP001: login required" }));
    const got = await answer({ link: "https://www.instagram.com/p/MADEUP001/" });
    expect(got.refused).toMatch(/^could not download https:\/\/www\.instagram\.com\/p\/MADEUP001\/ \(reason: login-wall\): the site shows it only to someone signed in.*nothing here signs in.*login required$/);
    expect(await readdir(downloadsFolder(t.folder))).toEqual([]);
    const told = await answer({ link: "https://www.instagram.com/p/MADEUP001/" });
    expect(told.refused).toMatch(/^the last download of https:\/\/www\.instagram\.com\/p\/MADEUP001\/ failed at .*reason: login-wall.*again: true/);
    expect(asked).toHaveLength(1);
    does = aVideo;
    expect(await answer({ link: "https://www.instagram.com/p/MADEUP001/", again: true })).toMatchObject({ state: "done" });
    expect(await answer({ link: "not a link at all" })).toEqual({ refused: expect.stringMatching(/is not a/) });
  });

  it("answers that a slow download is running, then waits for that same download", async () => {
    let release = () => {};
    does = (folder) => Effect.promise(() => new Promise<void>((resolve) => (release = resolve))).pipe(Effect.andThen(aVideo(folder)));
    const slow = tool("50 millis");
    expect(await answer({ link: LINK }, slow as AgentTool<unknown>)).toMatchObject({ state: "running", startedByThisCall: true });
    expect(await answer({ link: LINK }, slow as AgentTool<unknown>)).toMatchObject({ state: "running", startedByThisCall: false });
    release();
    let done = await answer({ link: LINK }, slow as AgentTool<unknown>);
    for (let tries = 0; tries < 40 && done.state !== "done"; tries++) done = await answer({ link: LINK }, slow as AgentTool<unknown>);
    expect(done).toMatchObject({ state: "done" });
    expect(asked).toHaveLength(1);
    expect(existsSync(String(done.folder))).toBe(true);
  });
});
