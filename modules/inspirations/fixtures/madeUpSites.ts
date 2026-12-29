// Made-up sites for the previews' tests (previews.ts): pages, oEmbed answers and pictures by link, as the sites would
// give them, never fetched from anywhere. Anything not named is a 404.

import { writeFile } from "node:fs/promises";
import { Effect } from "effect";
import type { XReader } from "../server/fxtwitter.ts";
import { Failed, type SiteAnswer, type SiteGet } from "../server/siteGet.ts";

export interface MadeUpPage {
  status?: number;
  type?: string;
  /** Its body as text, or as bytes (a picture). */
  body?: string | Uint8Array;
  location?: string;
}

/** How the made-up sites answer a GET of `url`. */
export function siteAnswer(pages: Record<string, MadeUpPage>, url: string): SiteAnswer {
  const page = pages[url];
  if (!page) return { status: 404, location: null, contentType: "text/plain", body: new TextEncoder().encode("no") };
  const body = typeof page.body === "string" || page.body === undefined ? new TextEncoder().encode(page.body ?? "") : page.body;
  return { status: page.status ?? 200, location: page.location ?? null, contentType: page.type ?? "text/html; charset=utf-8", body };
}

/** The made-up sites as a SiteGet, noting each link asked for, its answers cut as a GET's are (at most `max` + 1 bytes). */
export function fakeSite(pages: Record<string, MadeUpPage>, asked: string[] = []): SiteGet {
  return (url, _headers, max) =>
    Effect.sync(() => {
      asked.push(url);
      const answer = siteAnswer(pages, url);
      return { ...answer, body: answer.body.subarray(0, max + 1) };
    });
}

/** A made-up JPEG's bytes: its signature, then `size` bytes in all. */
export function madeUpJpeg(size = 64): Uint8Array {
  const bytes = new Uint8Array(size).fill(7);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
}

/** A made-up X video: its MP4 and its still, on X's media servers. */
export interface MadeUpXVideo {
  url: string;
  poster?: string;
}

/**
 * A made-up X post as FxTwitter gives it (its answer for the post, fxtwitter.ts), and each of its photos and stills on
 * X's picture server, at the size FxTwitter names and at X's 360 px size.
 */
export function madeUpXPost(id: string, author: string, words: string, media: { photos?: string[]; videos?: MadeUpXVideo[]; quote?: { author: string; words: string } } = {}): Record<string, MadeUpPage> {
  const photos = media.photos ?? [];
  const videos = media.videos ?? [];
  const pictures = [...photos, ...videos.flatMap((video) => (video.poster ? [video.poster] : []))];
  const tweet = {
    id, url: `https://x.com/somebody/status/${id}`, text: words,
    author: { name: author, screen_name: "somebody" },
    media: {
      photos: photos.map((url, i) => ({ type: "photo", url: `${url}?name=orig`, width: 1200, height: 800, altText: `made-up photo ${i + 1}` })),
      videos: videos.map((video) => ({ type: "video", url: video.url, thumbnail_url: video.poster ?? null, format: "video/mp4", duration: 12 })),
    },
    ...(media.quote ? { quote: { text: media.quote.words, author: { name: media.quote.author, screen_name: "quinn_madeup" } } } : {}),
  };
  return {
    [`https://api.fxtwitter.com/status/${id}`]: { type: "application/json", body: JSON.stringify({ code: 200, message: "OK", tweet }) },
    ...Object.fromEntries(pictures.flatMap((url) => [
      [`${url}?name=orig`, { type: "image/jpeg", body: madeUpJpeg(256) }],
      [url, { type: "image/jpeg", body: madeUpJpeg(256) }],
      [`${url.replace(/\.jpg$/, "")}?format=jpg&name=360x360`, { type: "image/jpeg", body: madeUpJpeg() }],
    ])),
  };
}

/** FxTwitter's answer for a post that is not there (404) or protected (401). */
export const madeUpXUnavailable = (id: string, status: 404 | 401): Record<string, MadeUpPage> => ({
  [`https://api.fxtwitter.com/status/${id}`]: { status, type: "application/json", body: JSON.stringify({ code: status, message: status === 404 ? "NOT_FOUND" : "PRIVATE_TWEET", tweet: null }) },
});

/**
 * The made-up sites as an X reader (fxtwitter.ts): its GETs theirs, and a video saved as `videos` names it (its bytes,
 * or a failure's words), noting each link asked for and each video saved.
 */
export function madeUpX(pages: Record<string, MadeUpPage>, videos: Record<string, Uint8Array | string> = {}, asked: string[] = []): XReader {
  return {
    get: fakeSite(pages, asked),
    save: (link, file) =>
      Effect.gen(function* () {
        asked.push(link);
        const video = videos[link];
        if (video === undefined || typeof video === "string") return yield* new Failed({ message: video ?? "it answered 404" });
        yield* Effect.promise(() => writeFile(file, video));
      }),
  };
}

/** An X reader that is never to be asked: a test of anything but X. */
export const noX: XReader = { get: () => Effect.die("this test asks nothing of X"), save: () => Effect.die("this test asks nothing of X") };
