// The posts' media downloaded for the owner, on this Mac (downloads.ts) and at the module's route (http.ts): each file
// moved under its name, a picture and sound apart joined (by a stand-in ffmpeg), its record written; what is kept past
// its week swept, a download found again by its link, and each file answered a byte range at a time to someone who
// follows its link, never to another site's page. Every folder is a test's own, every file made up.

import { once } from "node:events";
import { mkdir, readFile, readdir, utimes, writeFile } from "node:fs/promises";
import { createServer, get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Context, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serve } from "life-archive/sdk/testing.ts";
import { wordsEmbedder } from "../testing/embedder.ts";
import { newTestInspirations } from "../testing/open.ts";
import { standInFfmpeg, type StandInFfmpeg } from "../testing/standInFfmpeg.ts";
import { type Download, downloadedFileAt, downloadLink, downloadsFolder, fileNames, findDownload, finishDownload, joinedExtension, KEEP_DAYS, newDownloadFolder, RECORD, sweepDownloads } from "./downloads.ts";
import { Embedder } from "./embedder.ts";
import { inspirationsRoute } from "./http.ts";
import { canonicalLink } from "./links.ts";

const DAY = 86_400_000;
const AT = Date.UTC(2026, 10, 21, 9, 0);

let t: Awaited<ReturnType<typeof newTestInspirations>>;
let ffmpeg: StandInFfmpeg;
let root: string;

beforeEach(async () => {
  t = await newTestInspirations("downloads");
  ffmpeg = standInFfmpeg(t.dataDir);
  root = downloadsFolder(t.folder);
});
afterEach(async () => {
  ffmpeg.restore();
  await t.remove();
});

/** A download of `link` made at `at`: a video, a picture, and a picture and sound apart, from made-up files. */
async function made(link = "https://x.com/made_up/status/1234567890123456789", at = AT): Promise<Download> {
  const { id, dir, parts } = await newDownloadFolder(root);
  for (const [name, body] of [["v.mp4", "made-up video"], ["p.jpg", "made-up picture"], ["y.mp4", "made-up picture stream"], ["y.m4a", "made-up sound"]] as const) await writeFile(join(parts, name), body);
  return Effect.runPromise(
    finishDownload(
      {
        media: [
          { kind: "video", path: join(parts, "v.mp4"), sound: null },
          { kind: "picture", path: join(parts, "p.jpg"), mime: "image/jpeg" },
          { kind: "video", path: join(parts, "y.mp4"), sound: join(parts, "y.m4a") },
        ],
        notes: ["a made-up note"],
      },
      dir,
      id,
      canonicalLink(link),
      at,
    ),
  );
}

describe("a download, finished on this Mac", () => {
  it("keeps each media under its post's name in order, joins a picture and sound apart as they are, reads each video's length and writes its record", async () => {
    const download = await made();
    expect(download).toMatchObject({ link: "https://x.com/i/status/1234567890123456789", platform: "x", at: AT, keptUntil: AT + KEEP_DAYS * DAY, notes: ["a made-up note"] });
    expect(download.files).toEqual([
      { name: "x-1234567890123456789-1.mp4", kind: "video", mime: "video/mp4", bytes: 13, seconds: 12.5 },
      { name: "x-1234567890123456789-2.jpg", kind: "picture", mime: "image/jpeg", bytes: 15, seconds: null },
      { name: "x-1234567890123456789-3.mp4", kind: "video", mime: "video/mp4", bytes: 20, seconds: 12.5 },
    ]);
    const [joined] = ffmpeg.runs();
    expect(joined).toEqual(expect.arrayContaining(["-c", "copy", "-movflags", "+faststart", join(root, download.id, "x-1234567890123456789-3.mp4")]));
    expect(JSON.parse(await readFile(join(root, download.id, RECORD), "utf8"))).toEqual(download);
  });

  it("names a post's files by its platform and its own id, and a joined file by what it can hold", () => {
    expect(fileNames(canonicalLink("https://youtu.be/MadeUp00001"), ["mp4"])).toEqual(["youtube-MadeUp00001.mp4"]);
    expect(fileNames(canonicalLink("https://www.instagram.com/p/MADEUP001/"), ["jpg", "mp4"])).toEqual(["instagram-MADEUP001-1.jpg", "instagram-MADEUP001-2.mp4"]);
    expect(fileNames(canonicalLink("https://example.com/a/page"), ["webm"])).toEqual(["web-post.webm"]);
    expect(joinedExtension("a.mp4", "b.m4a")).toBe("mp4");
    expect(joinedExtension("a.webm", "b.m4a")).toBe("mkv");
    expect(joinedExtension("a.mp4", "b.webm")).toBe("mkv");
  });

  it("links each file on this Mac and, at the archive's Tailscale name, on the phone", () => {
    expect(downloadLink("https://your-mac.tail1234.ts.net/", "made-up-id", "x-1 2.mp4")).toBe("https://your-mac.tail1234.ts.net/life-archive/api/m/inspirations/downloads/made-up-id/x-1%202.mp4");
    // The owner's ask: a link kept its port, which the phone needs when the archive is served on another than https's own.
    expect(downloadLink("https://your-mac.tail1234.ts.net:8443", "made-up-id", "x-1.mp4")).toBe("https://your-mac.tail1234.ts.net:8443/life-archive/api/m/inspirations/downloads/made-up-id/x-1.mp4");
  });
});

describe("the downloads kept", () => {
  it("finds a link's newest download still kept with all its files, and sweeps away those past their week and those cut short", async () => {
    const old = await made(undefined, AT - 8 * DAY);
    const kept = await made(undefined, AT - DAY);
    const other = await made("https://www.instagram.com/p/MADEUP001/", AT);
    expect((await findDownload(root, "https://x.com/i/status/1234567890123456789", AT))?.id).toBe(kept.id);
    expect(await findDownload(root, "https://x.com/i/status/1", AT)).toBeNull();
    const cutShort = await newDownloadFolder(root);
    await utimes(cutShort.dir, new Date(AT - 2 * DAY), new Date(AT - 2 * DAY));
    const starting = await newDownloadFolder(root);
    await utimes(starting.dir, new Date(AT - 60_000), new Date(AT - 60_000));
    await mkdir(join(root, "not-a-download"));
    expect(await sweepDownloads(root, AT)).toBe(2);
    expect((await readdir(root)).sort()).toEqual([kept.id, other.id, starting.id, "not-a-download"].sort());
    expect(await findDownload(root, "https://x.com/i/status/1234567890123456789", AT + 7 * DAY)).toBeNull();
    expect(old.id).not.toBe(kept.id);
  });

  it("answers only a kept download's own files", async () => {
    const download = await made();
    const name = download.files[0]!.name;
    expect(await downloadedFileAt(root, download.id, name, AT)).toEqual({ path: join(root, download.id, name), file: download.files[0] });
    for (const [id, file] of [[download.id, RECORD], [download.id, ".parts"], [download.id, "../x.mp4"], ["not-an-id", name], ["00000000-0000-4000-8000-000000000000", name]]) expect(await downloadedFileAt(root, id!, file!, AT)).toBeNull();
    expect(await downloadedFileAt(root, download.id, name, AT + KEEP_DAYS * DAY)).toBeNull();
  });
});

/** The status `link` answers a GET with exactly `headers`. */
const statusOf = (link: string, headers: Record<string, string>) =>
  new Promise<number>((resolve, reject) => {
    get(link, { headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    }).on("error", reject);
  });

describe("the route", () => {
  let server: Server;
  let base: string;
  beforeEach(async () => {
    server = createServer((req, res) => void serve(Context.make(Embedder, wordsEmbedder()), inspirationsRoute(t.part, t.folder, { now: () => AT }))(req, res));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => void server.close());

  it("plays a file to someone who follows its link, a byte range at a time, and refuses another site's page and a file it does not keep", async () => {
    const download = await made();
    const link = downloadLink(base, download.id, download.files[0]!.name);
    const whole = await fetch(link);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(whole.headers.get("content-disposition")).toBe(`inline; filename="${download.files[0]!.name}"`);
    expect(await whole.text()).toBe("made-up video");
    const part = await fetch(link, { headers: { range: "bytes=8-" } });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("video");
    // Asked as a browser asks (fetch here would add its own Sec-Fetch-Mode): a link followed from a message elsewhere, and another site's page embedding it.
    expect(await statusOf(link, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" })).toBe(200);
    expect(await statusOf(link, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "video" })).toBe(403);
    expect((await fetch(downloadLink(base, download.id, RECORD))).status).toBe(404);
    expect((await fetch(downloadLink(base, "00000000-0000-4000-8000-000000000000", "x.mp4"))).status).toBe(404);
  });
});
