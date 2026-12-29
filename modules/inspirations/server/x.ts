// X's previews' picture: one small picture of each X post, its first photo, else its video's (or GIF's) still, as
// FxTwitter's answer for the post names it (fxtwitter.ts), asked at X's 360 px size and kept as the item's preview file,
// as Instagram's picture is (files.ts). Read on this Mac, like every X post (previews.ts). A post with no photo or video
// keeps no picture, and says so (X_TEXT_ONLY), so `inspiration x start` never asks it again.
//
// Politely: X's previews go one post at a time, 10 to 20 s apart (X_PACE, held by the worker, worker.ts), each post
// FxTwitter's answer and its picture, two requests; when one refuses (429) the post waits, first in line, and X's lane
// stops for an hour. `npm run archive -- inspiration x start` asks for every X post without a picture (the back-fill),
// at that pace.

/** The platform's name, as canonicalLink gives it (links.ts). */
export const X = "x";

/** How slowly X is asked (see the top). */
export interface XPace {
  /** Between one X post and the next: gapMs, plus up to jitterMs more. */
  gapMs: number;
  jitterMs: number;
  /** How long X's lane stops after X refuses one. */
  pauseMs: number;
}

export const X_PACE: XPace = { gapMs: 10_000, jitterMs: 10_000, pauseMs: 60 * 60_000 };

/** What a post with no photo or video says (its preview_note): it has no picture to have, and is not asked again. */
export const X_TEXT_ONLY = "no picture: the post has no photo or video";

/** The largest picture kept, as for Instagram's: X's 360 px size is about 10 to 40 KB. */
export const MAX_X_PICTURE_BYTES = 400 * 1024;

/** The post's id in a canonical X link (https://x.com/i/status/<id>), or null. */
export function xPostId(link: string): string | null {
  return /^https:\/\/x\.com\/i\/status\/(\d{1,25})$/.exec(link)?.[1] ?? null;
}

/**
 * The picture at X's 360 px size (its longest side at most 360 px; the link's own format kept), or the link as it is
 * when it names no format. X's picture server takes `format` and `name` for every photo and still.
 */
export function smallXPicture(link: string): string {
  const url = new URL(link);
  const format = /\.(jpe?g|png|webp)$/i.exec(url.pathname)?.[1]?.toLowerCase();
  if (!format) return link;
  url.pathname = url.pathname.slice(0, -(format.length + 1));
  url.search = `?format=${format === "jpeg" ? "jpg" : format}&name=360x360`;
  return url.toString();
}
