// A post's media downloaded for the owner on a made-up visits' host (download.ts): its yt-dlp writes made-up files,
// never a real host, never a site. A YouTube video apart from its sound, a carousel of pictures and a video, and each
// refusal (behind a sign-in, with no media), every folder on the host removed after. An X post's are xPosts.test.ts's.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, describe, expect, it } from "vitest";
import { madeUpJpeg } from "../../fixtures/madeUpSites.ts";
import { type Did, madeUpHost, madeUpYtDlpHost } from "../../testing/madeUpHost.ts";
import type { SiteAnswer } from "../siteGet.ts";
import { downloadPost } from "./download.ts";

const scratch = mkdtempSync(join(tmpdir(), "life-archive-post-download-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const VIDEO = new Uint8Array(Buffer.from("made-up video bytes"));
const SOUND = new Uint8Array(Buffer.from("made-up sound bytes"));

/**
 * A made-up host whose yt-dlp does as `ytDlp` says, in a folder of the download's own, and whose curl answers `site`.
 * It notes each yt-dlp run's words and each link curl asked, and holds the folders made on it.
 */
function postHost(ytDlp: (args: string[]) => Did, site: (url: string) => SiteAnswer = () => ({ status: 404, location: null, body: new Uint8Array() })) {
  const curl = madeUpHost(site);
  const made = madeUpYtDlpHost(ytDlp, { curl });
  return { ...made, curled: curl.curled, previews: curl.folders };
}

const download = (host: ReturnType<typeof postHost>, link: string, platform: string) => {
  const folder = mkdtempSync(join(scratch, "brought-"));
  return { folder, result: Effect.runPromise(Effect.result(downloadPost(host.host, link, platform, folder))) };
};

/** What a download brought, or its failure thrown. */
async function succeeded<A, E extends { message: string }>(result: Promise<{ _tag: "Success"; success: A } | { _tag: "Failure"; failure: E }>): Promise<A> {
  const got = await result;
  if (got._tag === "Failure") throw new Error(`it failed: ${got.failure.message}`);
  return got.success;
}

describe("a post's media, downloaded on the visits' host", () => {
  it("fetches a YouTube video's picture and sound apart, for this Mac to join", async () => {
    const host = postHost((args): Did => (args.includes("media-1-of-1.%(ext)s") ? { writes: { "media-1-of-1.mp4": VIDEO } } : { writes: { "sound-1-of-1.m4a": SOUND } }));
    const { folder, result } = download(host, "https://www.youtube.com/watch?v=MadeUp00001", "youtube");
    expect(await succeeded(result)).toEqual({ media: [{ kind: "video", path: join(folder, "media-1-of-1.mp4"), sound: join(folder, "sound-1-of-1.m4a") }], notes: [] });
    expect(host.runs).toHaveLength(2);
    expect(host.runs.every((run) => run.includes("--no-playlist"))).toBe(true);
    expect(host.curled).toEqual([]);
  });

  it("falls back to a picture and sound apart when a post has no whole file", async () => {
    const host = postHost((args): Did =>
      args.includes("--no-playlist") ? (args.includes("sound-1-of-1.%(ext)s") ? { writes: { "sound-1-of-1.m4a": SOUND } } : { writes: { "media-1-of-1.mp4": VIDEO } }) : { fails: "ERROR: [TikTok] 7: Requested format is not available. Use --list-formats for a list of available formats" },
    );
    const { result } = download(host, "https://www.tiktok.com/@made.up/video/7", "tiktok");
    expect((await succeeded(result)).media).toEqual([expect.objectContaining({ kind: "video", sound: expect.stringMatching(/sound-1-of-1\.m4a$/) })]);
    expect(host.runs).toHaveLength(3);
  });

  it("brings an Instagram carousel in its order, its pictures at full size and its video, and says one it could not write", async () => {
    const host = postHost(() => ({ writes: { "media-1-of-4.jpg": madeUpJpeg(), "media-2-of-4.mp4": VIDEO, "media-2-of-4.jpg": madeUpJpeg(), "media-4-of-4.jpg": madeUpJpeg() } }));
    const { folder, result } = download(host, "https://www.instagram.com/p/MADEUP001/", "instagram");
    expect(await succeeded(result)).toEqual({
        media: [
          { kind: "picture", path: join(folder, "media-1-of-4.jpg"), mime: "image/jpeg" },
          { kind: "video", path: join(folder, "media-2-of-4.mp4"), sound: null },
          { kind: "picture", path: join(folder, "media-4-of-4.jpg"), mime: "image/jpeg" },
        ],
        notes: ["yt-dlp wrote 3 of the post's 4 media (not 3)"],
    });
    expect(host.runs[0]).toEqual(expect.arrayContaining(["--ignore-no-formats-error", "--write-thumbnail"]));
  });
});

describe("a post that cannot be downloaded", () => {
  const refused = async (host: ReturnType<typeof postHost>, link: string, platform: string) => {
    const got = await download(host, link, platform).result;
    expect(host.work.size).toBe(0);
    expect(host.previews.size).toBe(0);
    return got._tag === "Failure" ? { reason: got.failure.reason, message: got.failure.message } : got;
  };

  it("refuses a post behind a sign-in, and never signs in", async () => {
    const host = postHost(() => ({ fails: "ERROR: [Instagram] MADEUP001: Requested content is not available, rate-limit reached or login required" }));
    expect(await refused(host, "https://www.instagram.com/p/MADEUP001/", "instagram")).toEqual({ reason: "login-wall", message: expect.stringMatching(/login required$/) });
  });

  it("refuses a post with no media, and says why when the host fails", async () => {
    expect(await refused(postHost(() => ({ writes: {} })), "https://www.instagram.com/p/MADEUP002/", "instagram")).toEqual({ reason: "no-media", message: "yt-dlp wrote no video or picture of it" });
    expect(await refused(postHost(() => ({ fails: "ERROR: Unsupported URL: https://example.com/a-page" })), "https://example.com/a-page", "web")).toMatchObject({ reason: "no-media" });
    expect(await refused(postHost(() => ({ fails: "ERROR: unable to download webpage: Connection reset by peer" })), "https://vimeo.com/1", "vimeo")).toMatchObject({ reason: "failed" });
  });
});
