// Reading a page from the host browser's semantic snapshot (page.ts), on made-up outlines shaped as the hosts' browsers write them for
// an Instagram embed (a video, a carousel, a picture) and for another page; and a fetched video's frame times and
// ffprobe's answer (media.ts).

import { describe, expect, it } from "vitest";
import { frameTimes, readProbe } from "./media.ts";
import { instagramEmbed, outlineNodes, readInstagramEmbed, readPage } from "./page.ts";

/** A made-up embed's outline, as semantic_v2 writes one, its media's part given. */
const embed = (media: string, caption: string) => `- generic
- link "quinn.made.up" [focusable=true]
  - image "quinn.made.up"
- link "quinn.made.up" [focusable=true]
- statictext "quinn.made.up"
- generic
  - statictext "Original audio"
- link "View profile" [focusable=true]
- generic
${media}
- generic
  - link "quinn.made.up quinn.made.up 12 posts · 300 followers" [focusable=true]
- link "Like" [focusable=true]
- statictext "Like"
- link "Comment" [focusable=true]
- link "Share" [focusable=true]
- link "Save" [focusable=true]
  - generic
    - generic
      - statictext "Save"
- link "1,204 likes" [focusable=true]
- link "quinn.made.up" [focusable=true]
${caption}
- generic
  - link "View all 31 comments" [focusable=true]
- link "Add a comment..." [focusable=true]
- link "Instagram" [focusable=true]`;

const CAPTION = `- linebreak
- linebreak
- statictext "A \\"quiet\\" morning by the made-up lake"
- linebreak
- linebreak
- statictext "with"
- link "@riley.made.up" [focusable=true]
- link "#fog" [focusable=true]`;

describe("an Instagram embed", () => {
  it("reads a video's author and caption, its mentions and hashtags kept, nothing after the caption", () => {
    const read = readInstagramEmbed(outlineNodes(embed(`  - generic
    - video
    - button "Play"
    - button "Control" [focusable=true]`, CAPTION)));
    expect(read).toEqual({ kind: "video", author: "quinn.made.up", sound: "Original audio", text: 'A "quiet" morning by the made-up lake\n\nwith @riley.made.up #fog', alt: [] });
  });

  it("knows a video its embed will not play by its Watch on Instagram, and names a song as its sound", () => {
    const outline = embed(`  - link "Instagram post shared by @quinn.made.up Play Watch on Instagram" [focusable=true]
    - generic
      - statictext "Play"
- statictext "Watch on Instagram"`, CAPTION).replace('statictext "Original audio"', 'statictext "Made-up Band · Slow Tide"');
    expect(readInstagramEmbed(outlineNodes(outline))).toMatchObject({ kind: "video", sound: "Made-up Band · Slow Tide" });
  });

  it("knows a carousel by its Next button, and keeps a picture's own description", () => {
    const media = `  - image "Photo by quinn.made.up on November 3, 2026. May be an image of a lake and fog."
  - button "Next" [focusable=true]`;
    const read = readInstagramEmbed(outlineNodes(embed(media, CAPTION)));
    expect(read.kind).toBe("pictures");
    expect(read.alt).toEqual(["Photo by quinn.made.up on November 3, 2026. May be an image of a lake and fog."]);
    expect(readInstagramEmbed(outlineNodes(embed(`  - image "Photo by quinn.made.up"`, CAPTION))).kind).toBe("picture");
  });

  it("takes no sound from a picture post whose header shows the author's follower count instead", () => {
    const media = `  - image "Photo by quinn.made.up on November 3, 2026. May be an image of a lake."
  - button "Next" [focusable=true]`;
    for (const count of ["135K followers", "1,204 posts · 3.2M followers", "12 following"]) {
      const read = readInstagramEmbed(outlineNodes(embed(media, CAPTION).replace('statictext "Original audio"', `statictext "${count}"`)));
      expect(read).toMatchObject({ kind: "pictures", author: "quinn.made.up", sound: null });
    }
    const bare = embed(`  - image "Photo by quinn.made.up"`, CAPTION).replace('  - statictext "Original audio"\n', "");
    expect(readInstagramEmbed(outlineNodes(bare)).sound).toBeNull();
  });

  it("takes no sound from a follower count split across nodes, nor from a location the header links to", () => {
    const media = `  - image "Photo by quinn.made.up"`;
    const split = embed(media, CAPTION).replace('  - statictext "Original audio"', '  - statictext "135K"\n  - statictext "followers"');
    expect(readInstagramEmbed(outlineNodes(split))).toMatchObject({ kind: "picture", author: "quinn.made.up", sound: null });
    const counts = embed(media, CAPTION).replace('  - statictext "Original audio"', '  - statictext "1,204 posts"\n  - statictext "·"\n  - statictext "3.2M followers"');
    expect(readInstagramEmbed(outlineNodes(counts)).sound).toBeNull();
    const place = `- link "the made-up lake" [focusable=true]\n  - statictext "the made-up lake"`;
    const located = embed(media, CAPTION).replace('- generic\n  - statictext "Original audio"', place);
    expect(readInstagramEmbed(outlineNodes(located)).sound).toBeNull();
    const both = embed(media, CAPTION).replace('- generic\n  - statictext "Original audio"', `- generic\n  - statictext "Original audio"\n${place}`);
    expect(readInstagramEmbed(outlineNodes(both)).sound).toBe("Original audio");
  });

  it("has no caption when the post has none, and no author on a page still loading", () => {
    expect(readInstagramEmbed(outlineNodes(embed("  - video", ""))).text).toBeNull();
    expect(readInstagramEmbed(outlineNodes("- generic\n  - generic"))).toEqual({ kind: "picture", author: null, text: null, alt: [], sound: null });
  });

  it("is opened from a post's canonical link alone", () => {
    expect(instagramEmbed("https://www.instagram.com/p/MADEUP001/")).toBe("https://www.instagram.com/p/MADEUP001/embed/captioned/");
    expect(instagramEmbed("https://www.instagram.com/quinn.made.up/")).toBeNull();
  });
});

describe("another page", () => {
  it("keeps its title and first visible words, up to a limit", () => {
    const nodes = outlineNodes(`- heading "Made-up studio"
- link "Menu"
- statictext "Light studies in"
- statictext "glass."
- video`);
    expect(readPage(nodes, "Made-up studio · Home")).toEqual({ kind: "video", author: null, text: "Made-up studio · Home\n\nMade-up studio Light studies in glass.", alt: [], sound: null });
    expect(readPage(nodes, null, 10).text).toBe("Made-up st");
    expect(readPage([], null).text).toBeNull();
  });
});

describe("a fetched video", () => {
  it("is cut into frames from the middle of equal parts", () => {
    expect(frameTimes(20, 4)).toEqual([2.5, 7.5, 12.5, 17.5]);
    expect(frameTimes(3, 1)).toEqual([1.5]);
  });

  it("is read from ffprobe's answer: its length and whether it has sound", () => {
    expect(readProbe(JSON.stringify({ format: { duration: "12.48" }, streams: [{ codec_type: "video" }, { codec_type: "audio" }] }))).toEqual({ seconds: 12.48, sound: true });
    expect(readProbe(JSON.stringify({ format: {}, streams: [{ codec_type: "video" }] }))).toEqual({ seconds: null, sound: false });
    expect(readProbe("not json")).toEqual({ seconds: null, sound: false });
  });
});
