// An X post, read on this Mac through FxTwitter's public API (https://api.fxtwitter.com/status/<id>): its author, its
// whole text (an Article's title and body, a quoted post's words), and its photos and videos, named on X's own media
// servers (pbs.twimg.com, video.twimg.com). One request for the post, then one for each picture or video kept; no key,
// no sign-in, no cookie sent or kept. Every X post's fetch, preview and download reads it this way (xPosts.ts,
// previews.ts), never through the visits' host: the captain's standing rule lets X posts be read through FxTwitter and
// their media be downloaded from the URLs it gives, on this Mac. Nothing else is asked from this Mac: the reader here
// refuses any address but FxTwitter's API and X's two media servers.
//
// FxTwitter answers 404 for a post that is not there (deleted, or a wrong link) and 401 for a protected one; any other
// status, or an answer that is not its JSON, is a failure of FxTwitter's to say as it is. A request the network itself
// drops (a connection refused, reset or cut, a name not found for now) is asked again twice, a moment apart, before it
// fails (onMac): X's media servers drop one now and then, and the second try gets it.

import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebStream } from "node:stream/web";
import { Data, type Duration, Effect, Schedule } from "effect";
import { Failed, type SiteAnswer, type SiteGet } from "./siteGet.ts";

/** FxTwitter's API, and X's two media servers: the only addresses an X post is read from on this Mac. */
export const FX_API_HOST = "api.fxtwitter.com";
export const X_MEDIA_HOSTS: readonly string[] = ["pbs.twimg.com", "video.twimg.com"];

/** FxTwitter's answer for the post `id`. */
export const fxLink = (id: string): string => `https://${FX_API_HOST}/status/${id}`;

/** Whether `link` may be asked from this Mac for an X post: https, to FxTwitter's API or one of X's media servers. */
export function readableOnMac(link: string): boolean {
  try {
    const url = new URL(link);
    return url.protocol === "https:" && !url.port && !url.username && (url.hostname === FX_API_HOST || X_MEDIA_HOSTS.includes(url.hostname));
  } catch {
    return false;
  }
}

/** One of a post's photos: its link at its original size, and the description its author gave it. */
export interface XPhoto {
  readonly url: string;
  readonly alt: string | null;
}

/** One of a post's videos (or GIFs, which X keeps as short videos): its best MP4, and its still. */
export interface XVideo {
  readonly url: string;
  readonly poster: string | null;
}

/** What an X post is, as FxTwitter gives it. */
export interface XPost {
  /** "Name (@handle)", or whichever of the two it gives. */
  readonly author: string | null;
  /** Its whole text: an Article's title and body; a quoted post's words after its own. */
  readonly text: string | null;
  readonly photos: readonly XPhoto[];
  readonly videos: readonly XVideo[];
}

/** X will not show the post: it is not there (`deleted`: gone, or a wrong link), or its account is protected (`private`). */
export class XUnavailable extends Data.TaggedError("XUnavailable")<{ readonly reason: "deleted" | "private"; readonly message: string }> {}

type Json = Record<string, unknown>;
const object = (value: unknown): Json | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.flatMap((item) => (object(item) ? [item as Json] : [])) : []);
const words = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
/** A link on X's media servers, else null. */
const media = (value: unknown): string | null => (typeof value === "string" && readableOnMac(value) && new URL(value).hostname !== FX_API_HOST ? value : null);

/** "Name (@handle)", or whichever of the two is known. */
function authorOf(author: Json | null): string | null {
  const name = words(author?.name);
  const handle = words(author?.screen_name);
  const at = handle ? `@${handle}` : null;
  return name && at ? `${name} (${at})` : (name ?? at);
}

/** An Article's words: its title, then each of its blocks' text, a paragraph each. */
function articleText(article: Json | null): string | null {
  if (!article) return null;
  const blocks = list(object(article.content)?.blocks).flatMap((block) => (words(block.text) ? [words(block.text)!] : []));
  const parts = [words(article.title), ...(blocks.length > 0 ? blocks : [words(article.preview_text)])].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join("\n\n") : null;
}

/** A post's own photos and videos, in its order, only those on X's media servers. */
function mediaOf(tweet: Json): { photos: XPhoto[]; videos: XVideo[] } {
  const all = object(tweet.media);
  const photos = list(all?.photos).flatMap((photo) => {
    const url = media(photo.url);
    return url ? [{ url, alt: words(photo.altText) }] : [];
  });
  const videos = list(all?.videos).flatMap((video) => {
    const url = media(video.url);
    return url ? [{ url, poster: media(video.thumbnail_url) }] : [];
  });
  return { photos, videos };
}

/**
 * The post in FxTwitter's answer `data` (its JSON), or null when it holds none. A post with no media of its own that
 * quotes one with media has the quoted post's.
 */
export function readFxPost(data: unknown): XPost | null {
  const tweet = object(object(data)?.tweet);
  if (!tweet) return null;
  const quote = object(tweet.quote);
  const own = [articleText(object(tweet.article)) ?? words(tweet.text)];
  const quoted = quote ? words(quote.text) : null;
  if (quoted) own.push(`Quoting ${authorOf(object(quote!.author)) ?? "a post"}: ${quoted}`);
  const text = own.filter((part): part is string => part !== null).join("\n\n") || null;
  const mine = mediaOf(tweet);
  const shown = mine.photos.length + mine.videos.length === 0 && quote ? mediaOf(quote) : mine;
  return { author: authorOf(object(tweet.author)), text, ...shown };
}

/** What FxTwitter's status `status` says the post is not, or null: 404 not there, 401 or 403 protected. */
export function unavailable(status: number): XUnavailable | null {
  if (status === 404) return new XUnavailable({ reason: "deleted", message: "X has no such post: it was deleted, or its link is wrong (FxTwitter answered 404)" });
  if (status === 401 || status === 403) return new XUnavailable({ reason: "private", message: `the post is protected: only people its author lets in can see it (FxTwitter answered ${status})` });
  return null;
}

/** The most FxTwitter's answer for a post is read to: a long Article is well under it. */
export const MAX_POST_BYTES = 4 * 1024 * 1024;
const USER_AGENT = "life-archive-inspirations";


/** The post `id`, asked of FxTwitter through `get`. */
export const askFx = (id: string, get: SiteGet): Effect.Effect<XPost, XUnavailable | Failed> =>
  Effect.gen(function* () {
    const answer = yield* get(fxLink(id), { accept: "application/json", "user-agent": USER_AGENT }, MAX_POST_BYTES).pipe(
      Effect.mapError((error) => new Failed({ message: `FxTwitter could not be asked: ${error.message}` })),
    );
    const gone = unavailable(answer.status);
    if (gone) return yield* gone;
    if (answer.status === 429) return yield* new Failed({ message: "FxTwitter refused: asked too often (429); try again in a while" });
    if (answer.status !== 200) return yield* new Failed({ message: `FxTwitter answered ${answer.status}` });
    const data = yield* Effect.try({ try: () => JSON.parse(new TextDecoder().decode(answer.body)) as unknown, catch: () => new Failed({ message: "FxTwitter's answer was not its JSON" }) });
    const post = readFxPost(data);
    if (!post) return yield* new Failed({ message: `FxTwitter's answer held no post (${String(object(data)?.message ?? "no message")})` });
    return post;
  });

/** How an X post and its media are read: one GET at a time, and a video saved to a file. Live, this Mac's (macX); in tests, made up. */
export interface XReader {
  /** One GET (siteGet.ts's terms), to FxTwitter's API or X's media servers alone. */
  readonly get: SiteGet;
  /** The video at `link` saved to `file`, given `ms`, at most `max` bytes: a failure, its file removed, past either. */
  readonly save: (link: string, file: string, max: number, ms: number) => Effect.Effect<void, Failed>;
}

/** How long one GET of this Mac's is given, its answer read included. */
const GET_MS = 60_000;

/** `link`, refused unless it is one an X post is read from (readableOnMac). */
const allowed = (link: string): Effect.Effect<void, Failed> =>
  readableOnMac(link) ? Effect.void : Effect.fail(new Failed({ message: `${link} is not FxTwitter's API or X's media: nothing else is asked from this Mac` }));

/** A body read to at most `max` + 1 bytes, so one longer than `max` is known to be. */
async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  try {
    while (size <= max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).subarray(0, max + 1);
}

/** The network's own failures, which a moment later may not happen: a connection refused, reset or cut, a name not found for now, a connection that could not be made in time. */
const TRANSIENT = new Set(["ECONNRESET", "ECONNREFUSED", "ECONNABORTED", "EPIPE", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "ENETDOWN", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_CLOSED"]);

/** The code of what Node's fetch failed on (its error's cause, or the first of several the cause holds), if any. */
function causeCode(error: unknown): string | null {
  const cause = (error as { cause?: { code?: unknown; errors?: Array<{ code?: unknown }> } } | null)?.cause;
  const code = cause?.code ?? cause?.errors?.[0]?.code;
  return typeof code === "string" ? code : null;
}

/** Whether a request failed on the network's own doing (TRANSIENT), not on an answer, a refusal or its own time running out. */
export const isTransient = (error: unknown): boolean => {
  const code = causeCode(error);
  return code !== null && TRANSIENT.has(code);
};

/** Why a request failed, as Node's fetch says it, with what it failed on ("fetch failed (ECONNRESET: read ECONNRESET)"). */
export function whyFailed(error: unknown): string {
  const said = error instanceof Error ? error.message : String(error);
  const cause = (error as { cause?: unknown } | null)?.cause;
  const under = cause instanceof Error && cause.message && cause.message !== said ? cause.message : null;
  const code = causeCode(error);
  const detail = [code, under && under !== code ? under : null].filter(Boolean).join(": ");
  return detail ? `${said} (${detail})` : said;
}

/** How many times a request is made, at most, when the network drops it; and the first wait between, tripled each time. */
export const TRIES = 3;
const RETRY_AFTER = "500 millis";

/** A request that came to nothing: why, and whether the network dropped it. */
class Dropped extends Data.TaggedError("Dropped")<{ readonly why: string; readonly transient: boolean }> {}

/** A request of this Mac's (`attempt`), made again after a short wait while the network drops it (isTransient): a failure said as `what`, after how many tries. */
export const onMac = <A>(what: string, attempt: (signal: AbortSignal) => Promise<A>, retryAfter: Duration.Input = RETRY_AFTER): Effect.Effect<A, Failed> =>
  Effect.tryPromise({ try: attempt, catch: (error) => new Dropped({ why: whyFailed(error), transient: isTransient(error) }) }).pipe(
    Effect.retry({ schedule: Schedule.exponential(retryAfter, 3), times: TRIES - 1, while: (error) => error.transient }),
    Effect.mapError((error) => new Failed({ message: `${what}${error.transient ? ` (tried ${TRIES} times)` : ""}: ${error.why}` })),
  );

/** This Mac's reader of X posts: Node's fetch, which sends no cookie and keeps none, following no redirect. */
export const macX: XReader = {
  get: (link, headers, max) =>
    allowed(link).pipe(
      Effect.andThen(
        onMac(`${new URL(link).hostname} could not be reached from this Mac`, async (signal): Promise<SiteAnswer> => {
          const res = await fetch(link, { headers: { ...headers }, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(GET_MS)]) });
          return { status: res.status, location: res.headers.get("location"), contentType: res.headers.get("content-type"), body: await readCapped(res.body, max) };
        }),
      ),
    ),
  save: (link, file, max, ms) =>
    allowed(link).pipe(
      Effect.andThen(
        onMac(`its video could not be downloaded from X`, async (signal) => {
          const res = await fetch(link, { headers: { "user-agent": USER_AGENT }, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]) });
          if (res.status !== 200 || !res.body) throw new Error(`it answered ${res.status}`);
          let size = 0;
          const capped = new Transform({
            transform(chunk: Buffer, _encoding, done) {
              size += chunk.length;
              done(size > max ? new Error(`it is over ${Math.round(max / 1024 / 1024)} MB`) : null, chunk);
            },
          });
          await pipeline(Readable.fromWeb(res.body as WebStream<Uint8Array>), capped, createWriteStream(file));
        }),
      ),
      Effect.tapError(() => Effect.promise(() => rm(file, { force: true }))),
    ),
};
