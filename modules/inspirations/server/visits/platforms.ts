// What a fetch does with a link, by platform (fetch.ts): the address the host's browser opens, how its page is read
// (page.ts, posts.ts), and how it knows the post is a video. Pure, so tests check every platform a saved link can be on.
//
//   Instagram  a post or reel, opened as its embed; a video when the embed shows one
//   YouTube    a video or a Short, opened as its watch page: always a video
//   TikTok     a post (/video/: a video; /photo/: pictures) or a short link (vm.tiktok.com), which shows which it is
//   any other  a page (Vimeo, Reddit, Facebook, the web): its title and first words, a video when it shows a `video` node
//
// A link of these platforms that is not a post (a profile, a channel) is a page too. An X post never comes here: it is
// read through FxTwitter on this Mac (../xPosts.ts); any other X link is a page.

import { instagramEmbed, type OutlineNode, type PageReading, readInstagramEmbed, readPage } from "./page.ts";
import { readTikTok, readYouTube } from "./posts.ts";

export type Reader = "instagram" | "youtube" | "tiktok" | "page";

/**
 * Whether the post is a video: `always` (the link says so), `shown` (when its page shows one) or `shown-else-ask` (when
 * its page shows one, else when yt-dlp finds one in a post that shows no media).
 */
export type VideoRule = "always" | "shown" | "shown-else-ask";

export interface FetchPlan {
  readonly reader: Reader;
  /** The address the host's browser opens. */
  readonly opened: string;
  readonly video: VideoRule;
}

/** The plan for `link`, canonical (links.ts's canonicalLink), of `platform`. */
export function fetchPlan(link: string, platform: string): FetchPlan {
  if (platform === "instagram") {
    const embed = instagramEmbed(link);
    return embed ? { reader: "instagram", opened: embed, video: "shown" } : { reader: "page", opened: link, video: "shown" };
  }
  if (platform === "youtube" && /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]+$/.test(link)) return { reader: "youtube", opened: link, video: "always" };
  if (platform === "tiktok") {
    const path = safePath(link);
    if (/^\/@[^/]+\/video\/\d+$/.test(path)) return { reader: "tiktok", opened: link, video: "always" };
    if (/^\/@[^/]+\/photo\/\d+$/.test(path)) return { reader: "tiktok", opened: link, video: "shown" };
    if (/^(vm|vt)\.tiktok\.com$/.test(safeHost(link)) || /^\/t\/\w+$/.test(path)) return { reader: "tiktok", opened: link, video: "shown-else-ask" };
  }
  return { reader: "page", opened: link, video: "shown" };
}

/** Reads a page's semantic outline with the plan's reader; `title` is the page's. A video the link says is one is one. */
export function readWith(plan: FetchPlan, nodes: readonly OutlineNode[], title: string | null): PageReading {
  const read = plan.reader === "instagram"
    ? readInstagramEmbed(nodes)
    : plan.reader === "youtube"
        ? readYouTube(nodes, title)
        : plan.reader === "tiktok"
          ? readTikTok(nodes)
          : readPage(nodes, title);
  return plan.video === "always" ? { ...read, kind: "video" } : read;
}

/** Whether a post's page is read once it has settled: a post's reader waits for its author (a page has none). */
export const waitsForAuthor = (plan: FetchPlan): boolean => plan.reader !== "page";

/** Whether yt-dlp is asked for a video the page did not show (see VideoRule). */
export const asksForUnshownVideo = (plan: FetchPlan, read: PageReading): boolean => plan.video === "shown-else-ask" && read.kind === "page";

/** Whether yt-dlp's failure says there is no video, rather than that it could not look. */
export const saysNoVideo = (message: string): boolean => /no video (could be )?found|there's no video|does not (have|contain) (a )?video|No video formats found/i.test(message);

function safePath(link: string): string {
  try {
    return new URL(link).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function safeHost(link: string): string {
  try {
    return new URL(link).hostname.toLowerCase();
  } catch {
    return "";
  }
}
