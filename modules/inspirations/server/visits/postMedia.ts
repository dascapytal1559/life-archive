// What a post's download for the owner (download.ts, the agents' inspirations_download) asks of yt-dlp on the visits'
// host, and how it reads its answers: pure, so tests check each platform's case and each way a post can refuse, with no
// host at all. An X post's are not asked of yt-dlp: they are downloaded on this Mac through FxTwitter (../xPosts.ts).
//
//   yt-dlp     one run for every media of the post at its best up to 1080p, a video with its sound in one file, each
//              written `media-<n>-of-<count>.<ext>` in the post's order (a carousel's several); an
//              Instagram post's pictures too, as each one's largest size (yt-dlp's thumbnail of an entry with no video:
//              ytdlp.ts's PICTURES_ARGS, the same reading). Where there is no such whole file (YouTube's are apart now),
//              its picture and its sound are fetched apart (`media-1-of-1`, `sound-1-of-1`) and joined on this Mac
//
// Its refusals: a post gone, private, behind a sign-in, with no media, or of a kind yt-dlp cannot read, each read from
// what yt-dlp said, and said so to the agent, never worked around: nothing here signs in to anything.

import { Data } from "effect";
import { sh } from "./host.ts";

/** Why a post's media could not be downloaded, as the agent is told it. */
export const DOWNLOAD_REASONS = ["deleted", "private", "login-wall", "no-media", "unsupported", "failed"] as const;
export type DownloadReason = (typeof DOWNLOAD_REASONS)[number];

/** A download refused for `reason`, with what was said of it (yt-dlp's words, X's, the host's). */
export class DownloadRefused extends Data.TaggedError("DownloadRefused")<{ readonly reason: DownloadReason; readonly message: string }> {}

/** Each reason in a sentence, as the agent tells the owner. */
export const REASON_WORDS: Readonly<Record<DownloadReason, string>> = {
  deleted: "the post is gone: deleted, or its link is wrong",
  private: "the post is private (a private or protected account): only people its author lets in can see it",
  "login-wall": "the site shows it only to someone signed in (an age or content gate, or a sign-in wall); nothing here signs in to any site, so it cannot be downloaded",
  "no-media": "the post has no video or picture to download",
  unsupported: "yt-dlp cannot download this kind of post or page",
  failed: "the download failed",
};

/**
 * What yt-dlp's (or a site's) words say of a post: gone, private, behind a sign-in, with no media, of a kind it cannot
 * read, or none of those (`failed`). A page off the social platforms that yt-dlp cannot read has no video it can find.
 */
export function reasonOf(said: string, platform: string): DownloadReason {
  if (/not made this video available in your country|geo.?restrict|not available in your (country|region)/i.test(said)) return "failed";
  if (/\bprivate\b|protected (post|tweet|account)|posts are protected|this account is protected|limits who can view/i.test(said)) return "private";
  if (/\blog ?in\b|\bsign ?in\b|login required|requires authentication|authenticat|age.?restrict|confirm your age|inappropriate for some users|\bNSFW\b|--cookies/i.test(said)) return "login-wall";
  if (/no status found|does not exist|doesn't exist|no longer (exists|available)|has been (removed|deleted)|was deleted|been removed|tweet ?tombstone|video unavailable|this (post|page|content|tweet|video) (isn't|is not|is no longer) available|\b404\b|not found/i.test(said)) return "deleted";
  if (/no video (could be )?found|there's no video|does not (have|contain) (a )?video|no video formats found|no media found|has no (photo|video|media)/i.test(said)) return "no-media";
  if (/unsupported url/i.test(said)) return platform === "web" ? "no-media" : "unsupported";
  return "failed";
}

/** yt-dlp's choices for the owner's copy: a video with its sound in one file at most 1080p, else its best whole one. */
export const BEST_WHOLE = "b[height<=1080][ext=mp4]/b[height<=1080]/b[ext=mp4]/b";
/** Where there is no whole file (YouTube): its picture and its sound apart, joined on this Mac. */
export const BEST_PICTURE = "bv*[height<=1080][ext=mp4]/bv*[height<=1080]/bv*";
export const BEST_SOUND = "ba[ext=m4a]/ba";

/** The name yt-dlp writes each of a post's media under, in its order (1 of 1 for a post of one). */
const MEDIA_NAME = "media-%(playlist_index|1)s-of-%(playlist_count|1)s.%(ext)s";

/**
 * The run for every media of the post at `link` (see the top): an Instagram post's pictures too (`pictures`), an entry
 * with no video then let pass and its largest picture written in its place. Elsewhere an entry with no video is an
 * error, so a post with none says so.
 */
export function postArgs(link: string, pictures: boolean): string {
  return `${pictures ? "--ignore-no-formats-error --write-thumbnail " : ""}--no-write-playlist-metafiles -f ${sh(BEST_WHOLE)} -o ${sh(MEDIA_NAME)} ${sh(link)}`;
}

/** The run for one stream of a video whose picture and sound are apart: `media` its picture, `sound` its sound. */
export function apartArgs(link: string, stream: "media" | "sound"): string {
  return `--no-playlist -f ${sh(stream === "media" ? BEST_PICTURE : BEST_SOUND)} -o ${sh(`${stream}-1-of-1.%(ext)s`)} ${sh(link)}`;
}

/** Whether yt-dlp's failure says the format asked for is not there (a video with no whole file), to fetch it apart. */
export const wantsApart = (message: string): boolean => /Requested format is not available/i.test(message);

const PICTURE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
/** What yt-dlp leaves of a download it did not finish, never media. */
const UNFINISHED = /\.(part|ytdl|temp|tmp)$|\.part-Frag\d+$/i;

/** One of a post's media as yt-dlp wrote it: its place, its video (and its sound when apart), or its picture. */
export interface WrittenMedia {
  readonly n: number;
  readonly video: string | null;
  readonly sound: string | null;
  readonly picture: string | null;
}

/**
 * The media yt-dlp wrote, as a folder's listing names them, in the post's order: each place's video (with its sound,
 * when fetched apart), else its picture (an entry with a video keeps no picture: that is its poster); and the places
 * the post has that it wrote nothing for.
 */
export function mediaIn(listing: readonly string[]): { media: WrittenMedia[]; unwritten: number[] } {
  const places = new Map<number, { video: string | null; sound: string | null; picture: string | null }>();
  let count = 0;
  for (const name of listing) {
    const said = /^(media|sound)-(\d+)-of-(\d+)\.([A-Za-z0-9]+)$/.exec(name);
    if (!said || UNFINISHED.test(name)) continue;
    const n = Number(said[2]);
    count = Math.max(count, n, Number(said[3]));
    const place = places.get(n) ?? { video: null, sound: null, picture: null };
    if (said[1] === "sound") place.sound = name;
    else if (PICTURE_EXTENSIONS.has(said[4]!.toLowerCase())) place.picture = name;
    else place.video = name;
    places.set(n, place);
  }
  const media = [...places.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([n, place]): WrittenMedia[] => (place.video ? [{ n, video: place.video, sound: place.sound, picture: null }] : place.picture ? [{ n, video: null, sound: null, picture: place.picture }] : []));
  const written = new Set(media.map((m) => m.n));
  return { media, unwritten: Array.from({ length: count }, (_, i) => i + 1).filter((n) => !written.has(n)) };
}
