// A post's media downloaded for the owner, on the visits' host (host.ts: this Mac or the site host; the agents'
// inspirations_download, ../downloadTool.ts): every visit to the post's site runs there, by its pinned yt-dlp
// (ytdlp.ts), never on this Mac; an X post's are downloaded on this Mac through FxTwitter instead (../xPosts.ts). What
// it does, in one session with the host, for one link:
//
//   1. yt-dlp, in a folder of the download's own on the host, writes every media of the post (postMedia.ts): its videos
//      at their best up to 1080p, an Instagram post's pictures at full size; a video with no whole file (YouTube) as
//      its picture and its sound apart
//   2. each file is brought to this Mac, into the folder it is given, and the host's folder removed however it ends
//
// It reads nothing but the post, keeps no cookie, and signs in to nothing: a post behind a sign-in, private or gone is
// refused with why (DownloadRefused), never worked around. What it brought is the caller's to finish and keep
// (../downloads.ts): a picture and a sound apart joined into one file there, each file's length read there.

import { Effect, type Scope } from "effect";
import { imageType } from "../instagram.ts";
import { apartArgs, DownloadRefused, mediaIn, postArgs, reasonOf, wantsApart } from "./postMedia.ts";
import type { Reach, VisitHost } from "./host.ts";
import { VisitFailed } from "./host.ts";
import { head, inWork, VISIT_BUDGETS, type Work } from "./ytdlp.ts";

/** One of a post's media brought to this Mac: a video (its sound in a file of its own when it came apart), or a picture. */
export type BroughtMedia =
  | { readonly kind: "video"; readonly path: string; readonly sound: string | null }
  | { readonly kind: "picture"; readonly path: string; readonly mime: string };

/** What a download brought, in the post's order, and what it could not bring, in a line each. */
export interface Brought {
  readonly media: readonly BroughtMedia[];
  readonly notes: readonly string[];
}

/** What yt-dlp wrote of the post in `work`, brought out: every media in order, and the places it wrote nothing for. */
const ytDlpMedia = (work: Work, link: string, platform: string) =>
  Effect.gen(function* () {
    const apart = () =>
      Effect.gen(function* () {
        yield* work.ytDlp(apartArgs(link, "media"), VISIT_BUDGETS.downloadSeconds);
        yield* work.ytDlp(apartArgs(link, "sound"), VISIT_BUDGETS.downloadSeconds);
      });
    // YouTube has no whole file at its best now (only a small one), so it is fetched apart at once.
    if (platform === "youtube") yield* apart();
    else {
      yield* work.ytDlp(postArgs(link, platform === "instagram"), VISIT_BUDGETS.downloadSeconds).pipe(
        Effect.catch((error: VisitFailed) => (wantsApart(error.message) ? apart() : Effect.fail(error))),
      );
    }
    const { media, unwritten } = mediaIn(yield* work.list());
    const brought = yield* Effect.forEach(media, (one) =>
      Effect.gen(function* () {
        if (one.video) return { kind: "video", path: yield* work.bringOut(one.video), sound: one.sound ? yield* work.bringOut(one.sound) : null } satisfies BroughtMedia;
        const path = yield* work.bringOut(one.picture!);
        const mime = imageType(yield* head(path, one.picture!));
        if (!mime) return yield* new VisitFailed({ message: `yt-dlp's ${one.picture} is not a JPEG, PNG or WebP` });
        return { kind: "picture", path, mime } satisfies BroughtMedia;
      }),
    );
    const notes = unwritten.length > 0 ? [`yt-dlp wrote ${media.length} of the post's ${media.length + unwritten.length} media (not ${unwritten.join(", ")})`] : [];
    return { media: brought, notes };
  });

/**
 * The post at `link` (canonical, of `platform`)'s media, downloaded on `host` and brought
 * into `folder` of this Mac (see the top). Refused, with why, when it brought nothing: the post gone, private, behind
 * a sign-in, with no media, of a kind yt-dlp cannot read, or a failure. What it brought stands whatever else failed,
 * that part said in its notes.
 */
export const downloadPost = (host: VisitHost, link: string, platform: string, folder: string): Effect.Effect<Brought, DownloadRefused> =>
  Effect.gen(function* () {
    const notes: string[] = [];
    const media: BroughtMedia[] = [];
    let refusal: DownloadRefused | null = null;
    const fromYtDlp = yield* Effect.result(inWork(host, folder, (work) => ytDlpMedia(work, link, platform)));
    if (fromYtDlp._tag === "Success") {
      media.push(...fromYtDlp.success.media);
      notes.push(...fromYtDlp.success.notes);
    } else refusal = new DownloadRefused({ reason: fromYtDlp.failure.timedOut ? "failed" : reasonOf(fromYtDlp.failure.message, platform), message: fromYtDlp.failure.message });
    if (media.length === 0) return yield* (refusal ?? new DownloadRefused({ reason: "no-media", message: "yt-dlp wrote no video or picture of it" }));
    if (refusal) notes.push(`not every media of it could be downloaded (${refusal.reason}): ${refusal.message}`);
    return { media, notes };
  });

/** The post at `link`'s media on the host `reach` reaches, brought into `folder`. */
export const downloadOnHost = (link: string, platform: string, folder: string, reach: Reach): Effect.Effect<Brought, DownloadRefused | VisitFailed, Scope.Scope> =>
  Effect.flatMap(reach(), (host) => downloadPost(host, link, platform, folder));
