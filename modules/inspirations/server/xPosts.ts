// An X post fetched and downloaded on this Mac, through FxTwitter (fxtwitter.ts), never through the visits' host: so an
// X post is taken in whether or not that host is up. What it does, for one post:
//
//   fetch     (an agent's inspirations_fetch, beside visits/fetch.ts's for every other link) the post's author and
//             whole text; its photos at their original size, in its order; its video (or GIF) saved here, a few frames
//             taken of it, its sound transcribed and heard (visits/fetch.ts's videoParts), and the video not kept; its
//             still stands for it when it cannot be had. A post of text alone is a `page` with its words and no picture,
//             which is no part missing: it has none to take
//   download  (an agent's inspirations_download for the owner, beside visits/download.ts's) every photo at its original
//             size and every video, in its order
//
// A post X will not show (not there, or protected) is refused with why; nothing signs in to get it.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Clock, Effect } from "effect";
import type { VoiceTools } from "life-archive/sdk/server.ts";
import { askFx, fxLink, type XPost, type XReader, type XUnavailable } from "./fxtwitter.ts";
import { imageType } from "./instagram.ts";
import type { Heard } from "./visits/listen.ts";
import { soundName } from "./mapText.ts";
import { Failed } from "./siteGet.ts";
import type { Brought, BroughtMedia } from "./visits/download.ts";
import { type Fetched, type FetchedFile, type FetchSetup, type Timed, videoParts } from "./visits/fetch.ts";
import { type MissingPart, noteOf } from "./visits/parts.ts";
import { DownloadRefused } from "./visits/postMedia.ts";
import { VisitFailed } from "./visits/host.ts";
import { VISIT_BUDGETS } from "./visits/ytdlp.ts";
import { xPostId } from "./x.ts";

/** The most a photo is read to (X's originals are a few megabytes at most), and a video (an hour's is well under it). */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
/** A video's own time to download: as long as yt-dlp's on the host (an hour's at 720p is under a gigabyte). */
const VIDEO_MS = VISIT_BUDGETS.downloadSeconds * 1000;

const EXTENSIONS: Readonly<Record<string, string>> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** The post at `link` (canonical) through `x`, or why it cannot be read: a link that names no post is `null`. */
const postOf = (link: string, x: XReader): Effect.Effect<{ id: string; post: XPost } | null, XUnavailable | Failed> =>
  Effect.gen(function* () {
    const id = xPostId(link);
    return id ? { id, post: yield* askFx(id, x.get) } : null;
  });

/** The picture at `url` (on X's media servers), written into `folder` as `name` with its type's extension. */
const keepPicture = (x: XReader, url: string, folder: string, name: string): Effect.Effect<FetchedFile, Failed> =>
  Effect.gen(function* () {
    const got = yield* x.get(url, { accept: "image/jpeg,image/png,image/webp" }, MAX_PHOTO_BYTES).pipe(Effect.mapError((error) => new Failed({ message: error.message })));
    if (got.status !== 200) return yield* new Failed({ message: `it answered ${got.status}` });
    if (got.body.length > MAX_PHOTO_BYTES) return yield* new Failed({ message: `it is over ${MAX_PHOTO_BYTES / 1024 / 1024} MB` });
    const mime = imageType(got.body);
    if (!mime) return yield* new Failed({ message: "it is not a JPEG, PNG or WebP" });
    const file = `${name}.${EXTENSIONS[mime]}`;
    yield* Effect.promise(() => writeFile(join(folder, file), got.body));
    return { path: join(folder, file), name: file, mime };
  });

/**
 * Fetches the X post `link` (canonical) on this Mac into `folder` (see the top): what it found. Fails only when the
 * post could not be read at all; a part it could not get is listed in `missing`, with why, and everything else kept.
 */
export const fetchXPost = (link: string, folder: string, setup: FetchSetup): Effect.Effect<Fetched, VisitFailed, VoiceTools> =>
  Effect.gen(function* () {
    const took: string[] = [];
    const timed: Timed = (what, effect) =>
      Effect.gen(function* () {
        const start = yield* Clock.currentTimeMillis;
        return yield* effect.pipe(Effect.ensuring(Effect.flatMap(Clock.currentTimeMillis, (end) => Effect.sync(() => took.push(`${what} ${((end - start) / 1000).toFixed(1)} s`)))));
      });
    setup.log(`fetching ${link} on this Mac, through FxTwitter`);
    const read = yield* timed("post", postOf(link, setup.x)).pipe(Effect.mapError((error) => new VisitFailed({ message: error.message })));
    if (!read) return yield* new VisitFailed({ message: `${link} is not an X post's link: there is no post to fetch` });
    const { id, post } = read;
    const missing: MissingPart[] = [];
    const files: FetchedFile[] = [];
    for (const [i, photo] of post.photos.entries()) {
      const kept = yield* Effect.result(timed(`photo ${i + 1}`, keepPicture(setup.x, photo.url, folder, `picture-${i + 1}`)));
      if (kept._tag === "Success") files.push(kept.success);
      else missing.push({ part: "pictures", why: `its photo ${i + 1} of ${post.photos.length} could not be fetched (${kept.failure.message})`, cause: "failed" });
    }
    const video = post.videos[0];
    let transcript: Fetched["transcript"] = null;
    let transcriptEngine: string | null = null;
    let heard: Heard | null = null;
    if (video) {
      const file = join(folder, "video.mp4");
      const saved = yield* Effect.result(timed("video", setup.x.save(video.url, file, MAX_VIDEO_BYTES, VIDEO_MS)));
      if (saved._tag === "Failure") {
        missing.push({ part: "video", why: `its video could not be fetched (${saved.failure.message}), so its still stands for it`, cause: "failed" });
        if (video.poster) {
          const still = yield* Effect.result(keepPicture(setup.x, video.poster, folder, "still"));
          if (still._tag === "Success") files.push(still.success);
        }
      } else {
        const made = yield* videoParts({ video: file, sound: file }, post.text, setup, folder, timed);
        files.push(...made.taken.map((frame, i) => ({ path: frame.path, name: `frame-${i + 1}.jpg`, mime: "image/jpeg" })));
        transcript = made.transcript?.text.trim() || null;
        transcriptEngine = made.transcript?.engine ?? null;
        heard = made.heard;
        missing.push(...made.missing);
      }
    }
    const kind = video ? "video" : post.photos.length > 1 ? "pictures" : post.photos.length === 1 ? "picture" : "page";
    if (kind !== "page" && files.length === 0 && !missing.some((part) => part.part === "pictures")) missing.push({ part: "pictures", why: "no picture of it could be taken", cause: "failed" });
    for (const part of missing) if (part.cause === "timed out") setup.log(`configuration error: fetching ${link}, its ${part.part} ran out of time: ${part.why}`);
    setup.log(`fetched ${link}: ${kind}, ${files.length} pictures, ${transcriptEngine ? (transcript ? "a transcript" : "a transcript with no words (nothing to hear)") : "no transcript"}${missing.length ? `, missing ${missing.map((m) => `${m.part} (${m.cause})`).join(", ")}` : ""}; ${took.join(", ")}`);
    return {
      kind,
      author: post.author,
      text: post.text,
      alt: post.photos.flatMap((photo) => (photo.alt ? [photo.alt] : [])),
      sound: soundName(null, heard?.track ?? null),
      opened: fxLink(id),
      transcript,
      transcriptEngine,
      heard: heard?.heard ?? null,
      heardEngine: heard?.engine ?? null,
      missing,
      note: noteOf(missing),
      files,
    };
  });

/**
 * The X post `link`'s media, downloaded on this Mac into `folder` (see the top), in its order: refused, with why, when
 * X will not show it, it has none, or none could be had; what it brought stands whatever else failed, said in its notes.
 */
export const downloadXPost = (link: string, folder: string, x: XReader): Effect.Effect<Brought, DownloadRefused> =>
  Effect.gen(function* () {
    const read = yield* postOf(link, x).pipe(
      Effect.mapError((error) => new DownloadRefused({ reason: error._tag === "XUnavailable" ? error.reason : "failed", message: error.message })),
    );
    if (!read) return yield* new DownloadRefused({ reason: "unsupported", message: `${link} is not an X post's link` });
    const { post } = read;
    if (post.photos.length + post.videos.length === 0) return yield* new DownloadRefused({ reason: "no-media", message: "the post has no photo or video" });
    const media: BroughtMedia[] = [];
    const notes: string[] = [];
    for (const [i, photo] of post.photos.entries()) {
      const kept = yield* Effect.result(keepPicture(x, photo.url, folder, `x-photo-${i + 1}`));
      if (kept._tag === "Success") media.push({ kind: "picture", path: kept.success.path, mime: kept.success.mime });
      else notes.push(`its photo ${i + 1} could not be downloaded: ${kept.failure.message}`);
    }
    for (const [i, video] of post.videos.entries()) {
      const file = join(folder, `x-video-${i + 1}.mp4`);
      const saved = yield* Effect.result(x.save(video.url, file, MAX_VIDEO_BYTES, VIDEO_MS));
      if (saved._tag === "Success") media.push({ kind: "video", path: file, sound: null });
      else notes.push(`its video ${i + 1} could not be downloaded: ${saved.failure.message}`);
    }
    if (media.length === 0) return yield* new DownloadRefused({ reason: "failed", message: notes.join("; ") });
    return { media, notes };
  });
