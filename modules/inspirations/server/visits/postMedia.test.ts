// What a post's download asks of yt-dlp, and how it reads its answers (postMedia.ts): each way a post can refuse read
// from words of the kind yt-dlp and the sites say (made up, never a real post's), and yt-dlp's files in the post's order.

import { describe, expect, it } from "vitest";
import { words } from "../../testing/madeUpHost.ts";
import { apartArgs, BEST_WHOLE, mediaIn, postArgs, reasonOf, wantsApart } from "./postMedia.ts";

describe("why a post could not be downloaded", () => {
  it("reads each reason from what yt-dlp or the site said", () => {
    const cases: Array<[string, string, ReturnType<typeof reasonOf>]> = [
      ["ERROR: [twitter] 1: Error(s) while querying API: _Missing: No status found with that ID.", "x", "deleted"],
      ["ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader", "youtube", "deleted"],
      ["ERROR: [TikTok] 7: HTTP Error 404: Not Found", "tiktok", "deleted"],
      ["ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video", "youtube", "private"],
      ["You're unable to view this Post because this account owner limits who can view their Posts. Posts are protected", "x", "private"],
      ["ERROR: [twitter] 1: NSFW tweet requires authentication. Use --cookies, --cookies-from-browser, --username and --password", "x", "login-wall"],
      ["ERROR: [Instagram] MADEUP001: Requested content is not available, rate-limit reached or login required", "instagram", "login-wall"],
      ["ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users.", "youtube", "login-wall"],
      ["ERROR: [twitter] 1: No video could be found in this tweet", "x", "no-media"],
      ["ERROR: [Instagram] MADEUP001: There's no video in this post", "instagram", "no-media"],
      ["ERROR: Unsupported URL: https://www.tiktok.com/@made.up/photo/7", "tiktok", "unsupported"],
      ["ERROR: Unsupported URL: https://example.com/a-page", "web", "no-media"],
      ["ERROR: [youtube] abc: Video unavailable. The uploader has not made this video available in your country", "youtube", "failed"],
      ["on this Mac, yt-dlp failed: Connection reset by peer", "x", "failed"],
    ];
    for (const [said, platform, reason] of cases) expect([said, reasonOf(said, platform)]).toEqual([said, reason]);
  });

  it("knows a video with no whole file, to fetch its picture and sound apart", () => {
    expect(wantsApart("on this Mac, yt-dlp failed: ERROR: [youtube] abc: Requested format is not available. Use --list-formats")).toBe(true);
    expect(wantsApart("ERROR: [twitter] 1: No video could be found in this tweet")).toBe(false);
  });
});

describe("what yt-dlp is asked", () => {
  it("asks for every media of the post at its best up to 1080p, an Instagram post's pictures too, signed in to nothing", () => {
    const link = "https://www.instagram.com/p/MADEUP001/";
    const asked = words(postArgs(link, true));
    expect(asked).toEqual(expect.arrayContaining(["--ignore-no-formats-error", "--write-thumbnail", "-f", BEST_WHOLE, "media-%(playlist_index|1)s-of-%(playlist_count|1)s.%(ext)s", link]));
    expect(words(postArgs("https://x.com/i/status/1", false))).not.toContain("--write-thumbnail");
    expect(words(postArgs("https://x.com/i/status/1", false))).not.toContain("--ignore-no-formats-error");
    expect(BEST_WHOLE).toContain("height<=1080");
    for (const args of [postArgs(link, true), apartArgs(link, "media"), apartArgs(link, "sound")]) expect(words(args).filter((w) => /cookie|username|password|netrc|login/i.test(w))).toEqual([]);
    expect(words(apartArgs(link, "sound"))).toEqual(expect.arrayContaining(["--no-playlist", "sound-1-of-1.%(ext)s"]));
  });
});

describe("what yt-dlp wrote", () => {
  it("reads a video, a carousel in its order (a video's poster dropped), a video apart from its sound, and what it left unfinished", () => {
    expect(mediaIn(["media-1-of-1.mp4"])).toEqual({ media: [{ n: 1, video: "media-1-of-1.mp4", sound: null, picture: null }], unwritten: [] });
    expect(mediaIn(["media-3-of-3.webp", "media-2-of-3.mp4", "media-2-of-3.jpg", "media-01-of-3.jpg", "media-3-of-3.mp4.part", "notes.txt"])).toEqual({
      media: [
        { n: 1, video: null, sound: null, picture: "media-01-of-3.jpg" },
        { n: 2, video: "media-2-of-3.mp4", sound: null, picture: null },
        { n: 3, video: null, sound: null, picture: "media-3-of-3.webp" },
      ],
      unwritten: [],
    });
    expect(mediaIn(["sound-1-of-1.m4a", "media-1-of-1.mp4"]).media).toEqual([{ n: 1, video: "media-1-of-1.mp4", sound: "sound-1-of-1.m4a", picture: null }]);
    expect(mediaIn(["media-1-of-3.mp4", "media-3-of-3.mp4"]).unwritten).toEqual([2]);
    expect(mediaIn([])).toEqual({ media: [], unwritten: [] });
  });
});
