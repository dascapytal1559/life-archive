// inspirations_download, at the archive's MCP door (agents.ts lists it with the inspirations' others): a post's media,
// downloaded as files for the owner when he asks an agent for the video or the pictures themselves ("help me get this
// video and send it to me in a file"), on the visits' host (visits/download.ts), an X post's through FxTwitter on this
// Mac (xPosts.ts). Its files are kept a
// week where he can open them, on this Mac and on his phone over the tailnet (downloads.ts), and are no record of the
// archive's: nothing of them goes in its database, and the post is not saved as an inspiration unless he asks for that
// too (inspirations_save). inspirations_fetch is the other one: it keeps what a saved item shows (its words, frames, a
// transcript) for the archive, and hands back no video.
//
// A download runs apart from the call that asked for it, as a fetch does (fetchRuns.ts), one at a time, once per link:
// a call waits for it about 40 seconds at most, under every MCP client's limit, and a call for a link being downloaded
// waits for that same download. A link downloaded within the week answers what was downloaded, unless `again`; a
// failure is told until it is tried again. It writes no store, but visits a site on the owner's behalf and makes files
// he is handed, so it is a write: for a key granted `write:inspirations`.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Deferred, type Duration, Option, type Scope } from "effect";
import { Clock, defineTool, Effect, Schema, ToolRefused, type AgentTool } from "life-archive/sdk/server.ts";
import { type Download, type DownloadOrigins, downloadLink, downloadsFolder, finishDownload, findDownload, newDownloadFolder, sweepDownloads } from "./downloads.ts";
import { type FetchFibers, FetchRuns } from "./fetchRuns.ts";
import { type CanonicalLink, canonicalLink, loggedLink } from "./links.ts";
import type { Brought } from "./visits/download.ts";
import { type DownloadRefused, REASON_WORDS } from "./visits/postMedia.ts";
import type { VisitFailed } from "./visits/host.ts";

/** How a post's media is downloaded: its link (canonical) and platform, into a folder of this Mac. Live, the visits' host (visits/download.ts) or FxTwitter (xPosts.ts); in tests, made up. */
export type Downloader = (link: string, platform: string, folder: string) => Effect.Effect<Brought, DownloadRefused | VisitFailed, Scope.Scope>;

/** A size as a person reads it: "820 KB", "12.4 MB". */
export const sizeWords = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** A download as the tool answers it: each file with its path on this Mac and its links, and what to do with them. */
export function downloadAnswer(download: Download, root: string, origins: DownloadOrigins) {
  return {
    state: "done" as const,
    link: download.link,
    downloadedAt: new Date(download.at).toISOString(),
    keptUntil: new Date(download.keptUntil).toISOString(),
    folder: join(root, download.id),
    files: download.files.map((file) => ({
      name: file.name,
      kind: file.kind,
      mime: file.mime,
      bytes: file.bytes,
      size: sizeWords(file.bytes),
      seconds: file.seconds,
      path: join(root, download.id, file.name),
      macLink: downloadLink(origins.mac, download.id, file.name),
      phoneLink: origins.phone ? downloadLink(origins.phone, download.id, file.name) : null,
    })),
    notes: download.notes,
    next: `Send the owner each file: attach it from its path where your channel takes files, else give its ${origins.phone ? "phoneLink (it opens on his phone over his tailnet) and macLink" : "macLink (this archive has no tailnet name in LIFE_ARCHIVE_ALLOWED_HOSTS, so there is no link for his phone)"}. The files are kept until keptUntil, then removed; they are not saved in his archive (inspirations_save does that, if he asks).`,
  };
}

/** What a refused download tells the agent: why, as a reason and in words, and what yt-dlp or the site said. */
export const refusalMessage = (link: string, error: DownloadRefused | VisitFailed): string =>
  error._tag === "DownloadRefused"
    ? `could not download ${link} (reason: ${error.reason}): ${REASON_WORDS[error.reason]}. What was said: ${error.message.slice(0, 400)}`
    : `could not download ${link} (reason: failed): the visits' host could not do it: ${error.message.slice(0, 400)}`;

/**
 * The tool, its downloads kept in the downloads' folder of the module's folder `folder` and answered at `origins`,
 * downloading with `downloader`; a call waits `answerWithin` for its download (agents.ts's ANSWER_WITHIN; tests shorten it).
 */
export function downloadTool({ folder, downloader, origins, answerWithin }: { folder: string; downloader: Downloader; origins: DownloadOrigins; answerWithin: Duration.Input }): AgentTool<FetchFibers> {
  const root = downloadsFolder(folder);
  const runs = new FetchRuns<Download, string>((link) => `the download of ${link}`);

  /** One download of `link`: its folder made, what the host brought finished into it; the folder removed when it fails. */
  const download = (link: CanonicalLink): Effect.Effect<Download, ToolRefused> =>
    Effect.gen(function* () {
      const made = yield* Effect.promise(() => newDownloadFolder(root));
      return yield* Effect.gen(function* () {
        const brought = yield* Effect.scoped(downloader(link.link, link.platform, made.parts));
        return yield* finishDownload(brought, made.dir, made.id, link, yield* Clock.currentTimeMillis);
      }).pipe(
        Effect.mapError((error) => new ToolRefused({ message: refusalMessage(link.link, error) })),
        // Done, only the host's files brought in go; failed or stopped, the whole folder.
        Effect.onExit((exit) => Effect.promise(() => rm(exit._tag === "Success" ? made.parts : made.dir, { recursive: true, force: true }))),
      );
    });

  return defineTool({
    name: "inspirations_download",
    title: "Download a post's video or pictures as files",
    description:
      "Downloads the media of a post the owner links (an X post, an Instagram post or reel, a TikTok, a YouTube video, or a page with a video) as files for him: the video itself, or a picture post's or carousel's pictures, at their best (a video up to 1080p, with its sound). Use it when he wants the media itself (\"get me this video\", \"send me the file\", \"download these pictures\"); to take a post in as an inspiration (its words, frames and transcript kept in his archive), use inspirations_save and inspirations_fetch instead, which hand back no video. Every visit to the site runs in a place of the archive's own, apart from the owner's browsers (an X post through FxTwitter), signed in to nothing. The files are not saved in his archive: they are kept for a week where he can open them, and the answer gives each file's `path` on this computer, `macLink`, and `phoneLink` (on his tailnet, for his phone), its size and a video's length in `seconds`: send him the files or their links. A download can take minutes, so a call waits about 40 seconds at most: `state: \"running\"` means it carries on, and calling again with the same link waits for that same download. A link downloaded in the last week answers that download, unless `again: true`. A post it cannot download is refused with its reason: `deleted` (gone), `private`, `login-wall` (shown only to someone signed in: never worked around), `no-media`, `unsupported` (a kind yt-dlp cannot read) or `failed`; tell him the reason. A failure is told again until `again: true`.",
    access: "write",
    input: {
      link: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The post's link as the owner gave it." }),
      again: Schema.optionalKey(Schema.Boolean.annotate({ description: "Download afresh though it was downloaded in the last week, or its last download failed (default false). A download in progress is never started twice." })),
    },
    scope: ({ link, again }) => ({ op: "download", link: loggedLink(link), ...(again ? { again } : {}) }),
    run: ({ link, again }) =>
      Effect.gen(function* () {
        const canonical = yield* Effect.try({ try: () => canonicalLink(link), catch: (error) => new ToolRefused({ message: (error as Error).message }) });
        const now = yield* Clock.currentTimeMillis;
        yield* Effect.promise(() => sweepDownloads(root, now).catch(() => 0));
        if (!again && !runs.inFlight(canonical.link)) {
          const failure = runs.failure(canonical.link);
          if (failure) return yield* new ToolRefused({ message: `the last download of ${canonical.link} failed at ${new Date(failure.at).toISOString()}: ${failure.message}. Call inspirations_download with again: true to try once more.` });
          const before = yield* Effect.promise(() => findDownload(root, canonical.link, now));
          if (before) return downloadAnswer(before, root, origins);
        }
        const { run, started } = yield* runs.start(canonical.link, download(canonical));
        const ended = yield* Deferred.await(run.done).pipe(Effect.timeoutOption(answerWithin));
        if (Option.isSome(ended)) return downloadAnswer(ended.value, root, origins);
        return {
          link: canonical.link,
          state: run.state,
          since: new Date(run.since).toISOString(),
          startedByThisCall: started,
          next: `still ${run.state === "running" ? "downloading" : "waiting behind another download"}: it carries on by itself and is not started again. Call inspirations_download with the same link again to wait for it.`,
        };
      }),
  }) as AgentTool<FetchFibers>;
}
