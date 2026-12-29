// An inspiration's preview: what its link's own platform says of it in public, fetched once by the server
// (worker.ts), filling only what is still empty (Inspirations.setPreview). Never behind a login:
//
//   YouTube    its public oEmbed (title, channel, thumbnail), no key
//   X          FxTwitter's public answer for the post (fxtwitter.ts: its author and whole text), no key; then one
//              small picture of X's own picture server, its first photo, else its video's still (x.ts), kept as the
//              item's preview file, as Instagram's is (worker.ts). Asked from this Mac (the captain's standing rule
//              lets X posts be read through FxTwitter here), through a SiteGet that reaches nothing else (fxtwitter.ts)
//   Instagram  nothing here: its oEmbed needs an app review and no longer gives the author or a picture, and its
//              pages ask for a login; its post's public embed page is read in a slow lane of its own (instagram.ts),
//              and until then what the captain's Grok Bot agent saw (inspiration add's --title, --author and
//              --description) is what the archive knows
//   any other  the page's own meta tags (og:, twitter:, <title>, author), from its first megabyte
//
// Every other request is a SiteGet (siteGet.ts), curl on the visits' host (visits/previews.ts, visits/host.ts). When the
// host cannot be reached before the site is asked, the preview fails Unreachable and waits for it (worker.ts); the host
// lost after the site answered is a failed preview, as a network failure always was.
//
// Only http and https links to a named host are asked for, never this Mac, the local network or an address alone, and
// each redirect is checked the same way. Written in Effect (docs/effect.md).

import { Data, Effect } from "effect";
import { imageType } from "./instagram.ts";
import type { SiteGet, Unreachable } from "./siteGet.ts";
import type { Preview, PreviewWork } from "./store.ts";
import { fxLink, MAX_POST_BYTES, readFxPost, unavailable } from "./fxtwitter.ts";
import { mayFetch } from "./links.ts";
import { MAX_X_PICTURE_BYTES, smallXPicture, X_TEXT_ONLY, xPostId } from "./x.ts";
import { acceptLanguage, decodeEntities } from "life-archive/sdk/server.ts";

/**
 * A preview that could not be had: the network, the site, or a page that is not one. Its reason, when it has one: the
 * site refused (429), there is no such thing (404 or 410), or the host was lost after the site was asked.
 */
export class PreviewFailed extends Data.TaggedError("PreviewFailed")<{ readonly message: string; readonly reason?: "refused" | "missing" | "lost"; readonly status?: number }> {}

export interface PreviewOptions {
  /** How a site is asked: from the visits' host (visits/previews.ts), X's through FxTwitter, or a made-up site in a test. There is no default. */
  readonly get: SiteGet;
}

/**
 * What a preview found: done with it, or none when its platform gives nothing; X's, its picture's bytes too (kept as
 * the item's preview file) or a note of why it has none.
 */
export interface PreviewFound {
  readonly state: "done" | "none";
  readonly preview: Preview;
  readonly picture?: PreviewPicture | null;
  readonly note?: string | null;
}

/** A preview's picture, to be kept as the item's file: its bytes and type. */
export interface PreviewPicture {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

/** What is read of a page, or an oEmbed's JSON, at most. */
const MAX_BYTES = 1024 * 1024;
const REDIRECTS = 5;
const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** The preview of `work`'s link, or PreviewFailed, or Unreachable when the host could not be reached before its site was asked. */
export const fetchPreview = (work: PreviewWork, options: PreviewOptions): Effect.Effect<PreviewFound, PreviewFailed | Unreachable> =>
  Effect.gen(function* () {
    if (work.platform === "instagram") return { state: "none" as const, preview: {} };
    const { preview, picture = null, note = null }: { preview: Preview; picture?: PreviewPicture | null; note?: string | null } = work.platform === "youtube"
      ? { preview: yield* youtube(work.link, options) }
      : work.platform === "x"
        ? yield* x(work, options)
        : { preview: yield* metaTags(work.link, options) };
    const found = picture !== null || Object.values(preview).some((value) => typeof value === "string" && value !== "");
    return { state: found ? ("done" as const) : ("none" as const), preview, ...(work.platform === "x" ? { picture, note } : {}) };
  });

const youtube = (link: string, options: PreviewOptions) =>
  json(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`, options).pipe(
    Effect.map((body): Preview => ({ title: text(body.title), author: text(body.author_name), imageUrl: text(body.thumbnail_url) })),
  );

/**
 * An X post's preview, read through FxTwitter (fxtwitter.ts): its author and whole text, and one small picture. A
 * picture that cannot be had leaves the post's words found, with a note of why, unless FxTwitter or X refused: then
 * the whole post fails, to be asked again (worker.ts). A post X will not show fails as missing, with why.
 */
const x = (work: PreviewWork, options: PreviewOptions) =>
  Effect.gen(function* () {
    const id = xPostId(work.link);
    if (!id) return { preview: {}, picture: null, note: null };
    const link = fxLink(id);
    const answer = yield* get(link, "application/json", options, MAX_POST_BYTES).pipe(
      // A post X will not show (not there, protected) is said as FxTwitter's words for it, never as a failure of FxTwitter's.
      Effect.mapError((error) => {
        const gone = error._tag === "PreviewFailed" && error.status !== undefined ? unavailable(error.status) : null;
        return gone ? new PreviewFailed({ message: gone.message, reason: "missing" }) : error;
      }),
    );
    const post = readFxPost(yield* Effect.try({ try: () => JSON.parse(new TextDecoder().decode(answer.res.body)) as unknown, catch: () => new PreviewFailed({ message: `${link} gave no JSON` }) }));
    if (!post) return yield* new PreviewFailed({ message: `${link} held no post` });
    const preview: Preview = { author: post.author, description: post.text };
    const named = post.photos[0]?.url ?? post.videos.find((video) => video.poster)?.poster ?? null;
    if (!named) return { preview, picture: null, note: X_TEXT_ONLY };
    const had = yield* Effect.result(xPictureOf(named.replace(/\?.*$/, ""), options));
    if (had._tag === "Success") return { preview, picture: had.success, note: null };
    if (had.failure._tag === "Unreachable" || had.failure.reason === "refused" || had.failure.reason === "lost") return yield* had.failure;
    return { preview, picture: null, note: `no picture: ${had.failure.message}` };
  });

/** The picture at `link` (its first photo, else its video's still) at X's 360 px size, else as the post names it. */
const xPictureOf = (link: string, options: PreviewOptions) =>
  Effect.gen(function* () {
    const small = smallXPicture(link);
    const got = yield* Effect.result(get(small, PICTURE_ACCEPT, options, MAX_X_PICTURE_BYTES));
    // A size X's picture server does not make is asked for once more as the post names it.
    const missing = got._tag === "Failure" && got.failure._tag === "PreviewFailed" && got.failure.reason === "missing";
    const { res } = got._tag === "Success" ? got.success : missing && small !== link ? yield* get(link, PICTURE_ACCEPT, options, MAX_X_PICTURE_BYTES) : yield* got.failure;
    if (res.body.length > MAX_X_PICTURE_BYTES) return yield* new PreviewFailed({ message: `its picture is more than ${MAX_X_PICTURE_BYTES / 1024} KB, more than a small picture` });
    const mime = imageType(res.body);
    if (!mime) return yield* new PreviewFailed({ message: "its picture is not a JPEG, PNG or WebP" });
    return { bytes: res.body, mime } satisfies PreviewPicture;
  });

const PICTURE_ACCEPT = "image/jpeg,image/png,image/webp,image/*;q=0.8";

const metaTags = (link: string, options: PreviewOptions) =>
  page(link, options).pipe(
    Effect.map(({ html, url }): Preview => {
      const end = html.search(/<\/head>/i);
      const head = end >= 0 ? html.slice(0, end) : html;
      const meta = metaOf(head);
      const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
      const title = meta["og:title"] ?? meta["twitter:title"] ?? (titleTag ? decodeEntities(titleTag).replace(/\s+/g, " ") : null);
      const image = meta["og:image"] ?? meta["og:image:url"] ?? meta["twitter:image"] ?? null;
      let imageUrl: string | null = null;
      try {
        imageUrl = image ? new URL(image, url).toString() : null;
      } catch {
        imageUrl = null;
      }
      return {
        title: title?.trim() || null,
        author: meta.author ?? meta["article:author"] ?? meta["twitter:creator"] ?? meta["og:site_name"] ?? null,
        description: meta["og:description"] ?? meta["twitter:description"] ?? meta.description ?? null,
        imageUrl: imageUrl?.startsWith("https://") ? imageUrl : null,
      };
    }),
  );

/** Every <meta> of a page's head, by its property or name, lowercase; the first of each kept. */
export function metaOf(head: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attribute = (name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const key = attribute("property") ?? attribute("name");
    const content = attribute("content");
    if (!key || !content) continue;
    const name = (key[2] ?? key[3] ?? key[4]).toLowerCase();
    const value = decodeEntities(content[2] ?? content[3] ?? content[4]).trim();
    if (value && !(name in found)) found[name] = value;
  }
  return found;
}

/** A string, or null for anything else. */
function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export { mayFetch };

/** GET `link` through the SiteGet, its redirects checked as it is, its body at most `max` + 1 bytes: its answer, and where it ended up. */
const get = (link: string, accept: string, options: PreviewOptions, max = MAX_BYTES) =>
  Effect.gen(function* () {
    let url = link;
    for (let hop = 0; hop <= REDIRECTS; hop++) {
      if (!mayFetch(url)) return yield* new PreviewFailed({ message: `${url} is not a link the archive fetches` });
      const asked = url;
      const res = yield* options.get(asked, { accept, "user-agent": USER_AGENT, "accept-language": acceptLanguage() }, max);
      if (res.status >= 300 && res.status < 400 && res.location) {
        const next = yield* Effect.try({ try: () => new URL(res.location!, asked).toString(), catch: () => new PreviewFailed({ message: `${asked} redirected to a link that is not one` }) });
        url = next;
        continue;
      }
      if (res.status < 200 || res.status > 299) {
        const reason = res.status === 429 ? "refused" : res.status === 404 || res.status === 410 ? "missing" : undefined;
        return yield* new PreviewFailed({ message: `${asked} answered ${res.status}`, status: res.status, ...(reason ? { reason } : {}) });
      }
      return { res, url: asked };
    }
    return yield* new PreviewFailed({ message: `${link} redirected more than ${REDIRECTS} times` });
  }).pipe(
    Effect.catchTags({
      Failed: (error) => Effect.fail(new PreviewFailed({ message: error.message })),
      Lost: (error) => Effect.fail(new PreviewFailed({ message: `${link} was asked, but the visits' host was lost: ${error.message}`, reason: "lost" })),
    }),
  );

const json = (link: string, options: PreviewOptions) =>
  get(link, "application/json", options).pipe(
    Effect.flatMap(({ res }) => Effect.try({ try: () => JSON.parse(new TextDecoder().decode(res.body)) as unknown, catch: () => new PreviewFailed({ message: `${link} gave no JSON` }) })),
    Effect.map((body): Record<string, unknown> => (body && typeof body === "object" ? (body as Record<string, unknown>) : {})),
  );

/** A page's HTML, its first MAX_BYTES, and where it ended up after its redirects. */
const page = (link: string, options: PreviewOptions) =>
  get(link, "text/html,application/xhtml+xml", options).pipe(
    Effect.flatMap(({ res, url }) => {
      if (!/html/i.test(res.contentType ?? "text/html")) return Effect.fail(new PreviewFailed({ message: `${url} is not a page` }));
      return Effect.succeed({ html: new TextDecoder().decode(res.body.subarray(0, MAX_BYTES)), url });
    }),
  );
