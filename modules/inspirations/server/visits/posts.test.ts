// Which platform a saved link is fetched as (platforms.ts), and reading a YouTube watch page and a TikTok post
// (posts.ts), on made-up outlines shaped as the hosts' browsers write them (semantic_v2) for those pages logged out.

import { describe, expect, it } from "vitest";
import { canonicalLink } from "../links.ts";
import { outlineNodes } from "./page.ts";
import { asksForUnshownVideo, fetchPlan, readWith, saysNoVideo } from "./platforms.ts";
import { readTikTok, readYouTube } from "./posts.ts";

const plan = (raw: string) => {
  const canonical = canonicalLink(raw);
  return fetchPlan(canonical.link, canonical.platform);
};

describe("a saved link's platform", () => {
  it("opens an Instagram post or reel as its embed, and anything else of Instagram as a page", () => {
    expect(plan("https://www.instagram.com/reel/MADEUP001/?igsh=x")).toEqual({ reader: "instagram", opened: "https://www.instagram.com/p/MADEUP001/embed/captioned/", video: "shown" });
    expect(plan("https://www.instagram.com/quinn.made.up/")).toMatchObject({ reader: "page", video: "shown" });
  });

  it("reads an X link as a page (an X post is read through FxTwitter, never here)", () => {
    expect(plan("https://x.com/quinn_madeup")).toMatchObject({ reader: "page" });
  });

  it("takes a YouTube video or Short as a video always, opened as its watch page", () => {
    expect(plan("https://youtu.be/AbCdEf12345")).toEqual({ reader: "youtube", opened: "https://www.youtube.com/watch?v=AbCdEf12345", video: "always" });
    expect(plan("https://www.youtube.com/shorts/AbCdEf12345")).toEqual({ reader: "youtube", opened: "https://www.youtube.com/watch?v=AbCdEf12345", video: "always" });
    expect(plan("https://www.youtube.com/@madeupchannel")).toMatchObject({ reader: "page" });
  });

  it("takes a TikTok video as a video, a photo post by what it shows, and a short link by what it shows, else yt-dlp", () => {
    expect(plan("https://www.tiktok.com/@quinn.made.up/video/7300000000000000001?is_from_webapp=1")).toMatchObject({ reader: "tiktok", video: "always" });
    expect(plan("https://www.tiktok.com/@quinn.made.up/photo/7300000000000000002")).toMatchObject({ reader: "tiktok", video: "shown" });
    expect(plan("https://vm.tiktok.com/ZMmadeup1/")).toMatchObject({ reader: "tiktok", video: "shown-else-ask" });
    expect(plan("https://www.tiktok.com/@quinn.made.up")).toMatchObject({ reader: "page" });
  });

  it("reads any other link as a page", () => {
    for (const raw of ["https://vimeo.com/123456", "https://www.reddit.com/r/madeup/comments/abc/", "https://example.com/made-up-studio"]) {
      expect(plan(raw)).toMatchObject({ reader: "page", video: "shown" });
    }
  });

  it("asks yt-dlp only of a post that showed no media, and knows its answer that there is no video", () => {
    const short = plan("https://vm.tiktok.com/ZMmadeup1/");
    expect(asksForUnshownVideo(short, { kind: "page", author: null, text: null, alt: [], sound: null })).toBe(true);
    expect(asksForUnshownVideo(short, { kind: "picture", author: null, text: null, alt: [], sound: null })).toBe(false);
    expect(asksForUnshownVideo(plan("https://example.com/"), { kind: "page", author: null, text: null, alt: [], sound: null })).toBe(false);
    expect(saysNoVideo("on this Mac, yt-dlp failed: ERROR: [twitter] 1: No video could be found in this tweet")).toBe(true);
    expect(saysNoVideo("on this Mac, yt-dlp failed: ERROR: unable to download webpage: timed out")).toBe(false);
  });
});

describe("a YouTube watch page", () => {
  const watch = `- generic "YouTube Video Player" [focusable=true]
  - video [focusable=true]
  - button "Play" [focusable=true]
- heading "Made-up lake timelapse"
  - statictext "Made-up lake timelapse"
- link "madeupchannel" [focusable=true]
  - generic
    - image "madeupchannel"
- statictext "6.7K subscribers"
- button "Subscribe to Made-up Channel." [focusable=true]
- heading "Another made-up video 4 minutes"
- link "othermadeup" [focusable=true]
  - image "othermadeup"`;

  it("is a video, its channel from the Subscribe button, its words its title", () => {
    expect(readYouTube(outlineNodes(watch), "Made-up lake timelapse - YouTube")).toEqual({ kind: "video", author: "Made-up Channel", text: "Made-up lake timelapse", alt: [], sound: null });
  });

  it("takes the channel's link beside its avatar when there is no Subscribe button", () => {
    expect(readYouTube(outlineNodes(watch.replace(/- button "Subscribe.*\n/, "")), "YouTube").author).toBe("madeupchannel");
  });
});

describe("a TikTok post", () => {
  const post = `- link "Go to TikTok For You feed" [focusable=true]
- searchbox "made-up search" [focusable=true]
  - article
- region "Watch in full screen" [focusable=true]
- link "Quinn Madeup" [focusable=true]
- paragraph
  - statictext "Quinn Madeup"
- statictext "· 2026-11-3"
- generic
  - generic
    - statictext "fog over the made-up lake"
    - link "Watch more videos of the fog category" [focusable=true]
      - statictext "#fog"
  - button "more" [expanded=false,focusable=true]
- link "Watch more videos with music original sound - quinn" [focusable=true]
- paragraph
  - statictext "original sound - quinn"
- slider "Video progress" [focusable=true]
- generic
  - link "quinn.made.up" [focusable=true]
    - generic
- image "quinn.made.up"
- button "Like video 35.2K likes" [focusable=true]`;

  it("reads its author, words and sound, a video by its progress slider", () => {
    expect(readTikTok(outlineNodes(post))).toEqual({ kind: "video", author: "Quinn Madeup (@quinn.made.up)", text: "fog over the made-up lake #fog", alt: [], sound: "original sound - quinn" });
  });

  it("is a picture with no player, unless its link says it is a video", () => {
    const still = outlineNodes(post.replace('- slider "Video progress" [focusable=true]\n', ""));
    expect(readTikTok(still).kind).toBe("picture");
    expect(readWith(fetchPlan("https://www.tiktok.com/@quinn.made.up/video/7300000000000000001", "tiktok"), still, null).kind).toBe("video");
  });
});
