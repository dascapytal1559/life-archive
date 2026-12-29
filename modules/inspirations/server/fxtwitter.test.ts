// An X post as FxTwitter gives it (fxtwitter.ts): its author, its whole text (an Article's, a quoted post's), its media
// on X's own servers alone, what a status says of a post X will not show, and the one set of addresses this Mac's
// reader asks, and its tries again when the network drops a request. Every answer and failure is made up; the
// reader's refusals are checked without asking anything.

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { isTransient, macX, onMac, readableOnMac, readFxPost, TRIES, unavailable, whyFailed } from "./fxtwitter.ts";

describe("FxTwitter's answer", () => {
  it("gives the post's author, words and media, only those on X's media servers", () => {
    const post = readFxPost({
      code: 200,
      tweet: {
        text: "A made-up kiln",
        author: { name: "Somebody", screen_name: "somebody" },
        media: {
          photos: [{ url: "https://pbs.twimg.com/media/MadeUp.jpg?name=orig", altText: "a made-up kiln" }, { url: "https://pictures.example.com/a.jpg" }],
          videos: [{ url: "https://video.twimg.com/made-up.mp4", thumbnail_url: "https://pbs.twimg.com/still.jpg" }, { url: "http://video.twimg.com/plain.mp4" }],
        },
      },
    });
    expect(post).toEqual({
      author: "Somebody (@somebody)",
      text: "A made-up kiln",
      photos: [{ url: "https://pbs.twimg.com/media/MadeUp.jpg?name=orig", alt: "a made-up kiln" }],
      videos: [{ url: "https://video.twimg.com/made-up.mp4", poster: "https://pbs.twimg.com/still.jpg" }],
    });
  });

  it("gives an Article's title and body, and a quoted post's words and media when the post has none", () => {
    expect(readFxPost({ tweet: { text: "https://x.com/i/article/1", author: { screen_name: "somebody" }, article: { title: "Made-up glazes", content: { blocks: [{ text: "First." }, { text: "" }, { text: "Second." }] } } } })).toMatchObject({
      author: "@somebody",
      text: "Made-up glazes\n\nFirst.\n\nSecond.",
    });
    expect(readFxPost({ tweet: { text: "look", author: { name: "Somebody" }, quote: { text: "a made-up wheel", author: { name: "Quinn Madeup", screen_name: "quinn_madeup" }, media: { photos: [{ url: "https://pbs.twimg.com/media/Q.jpg" }] } } } })).toEqual({
      author: "Somebody",
      text: "look\n\nQuoting Quinn Madeup (@quinn_madeup): a made-up wheel",
      photos: [{ url: "https://pbs.twimg.com/media/Q.jpg", alt: null }],
      videos: [],
    });
    expect(readFxPost({ code: 404, message: "NOT_FOUND", tweet: null })).toBeNull();
    expect(readFxPost("not JSON's object")).toBeNull();
  });

  it("says a post not there or protected by its status, and nothing for any other", () => {
    expect(unavailable(404)).toMatchObject({ reason: "deleted" });
    expect(unavailable(401)).toMatchObject({ reason: "private" });
    expect(unavailable(500)).toBeNull();
  });
});

describe("this Mac's reader of X", () => {
  it("asks FxTwitter's API and X's media servers alone, over https", () => {
    expect(["https://api.fxtwitter.com/status/1", "https://pbs.twimg.com/media/A.jpg", "https://video.twimg.com/a.mp4"].map(readableOnMac)).toEqual([true, true, true]);
    expect(["http://api.fxtwitter.com/status/1", "https://x.com/i/status/1", "https://www.instagram.com/p/A/", "https://pbs.twimg.com:8443/a.jpg", "https://evil.example.com/pbs.twimg.com", "not a link"].map(readableOnMac)).toEqual([false, false, false, false, false, false]);
  });

  it("refuses any other address before asking it", async () => {
    const got = await Effect.runPromise(Effect.flip(macX.get("https://www.instagram.com/p/MADEUP/", {}, 10)));
    expect(got.message).toMatch(/is not FxTwitter's API or X's media: nothing else is asked from this Mac$/);
    const saved = await Effect.runPromise(Effect.flip(macX.save("https://x.com/i/status/1", "/nonexistent/made-up.mp4", 10, 1000)));
    expect(saved.message).toMatch(/nothing else is asked from this Mac$/);
  });
});

/** A failure as Node's fetch throws it: "fetch failed", what it failed on as its cause. */
const dropped = (code: string, message = `read ${code}`) => new TypeError("fetch failed", { cause: Object.assign(new Error(message), { code }) });

describe("a request the network drops", () => {
  it("is asked again, a moment later, and answers what the next try got", async () => {
    let tries = 0;
    const got = await Effect.runPromise(onMac("pbs.twimg.com could not be reached from this Mac", async () => (++tries < 3 ? Promise.reject(dropped("ECONNRESET")) : "a made-up photo"), "1 millis"));
    expect(got).toBe("a made-up photo");
    expect(tries).toBe(3);
  });

  it("fails after its tries, saying how many and what the network did", async () => {
    let tries = 0;
    const failed = await Effect.runPromise(Effect.flip(onMac("pbs.twimg.com could not be reached from this Mac", async () => (tries++, Promise.reject(dropped("ECONNRESET"))), "1 millis")));
    expect(tries).toBe(TRIES);
    expect(failed.message).toBe(`pbs.twimg.com could not be reached from this Mac (tried ${TRIES} times): fetch failed (ECONNRESET: read ECONNRESET)`);
  });

  it("is not asked again when it failed on anything but the network: an answer refused, its own time run out", async () => {
    for (const error of [new Error("it answered 404"), new DOMException("The operation was aborted due to timeout", "TimeoutError"), dropped("ERR_INVALID_URL", "Invalid URL")]) {
      let tries = 0;
      const failed = await Effect.runPromise(Effect.flip(onMac("its video could not be downloaded from X", async () => (tries++, Promise.reject(error)), "1 millis")));
      expect(tries).toBe(1);
      expect(failed.message).not.toMatch(/tried/);
    }
  });

  it("knows the network's own failures by their code, one of several (a name looked up twice) included", () => {
    expect(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"].map((code) => isTransient(dropped(code)))).toEqual([true, true, true, true, true, true]);
    expect(isTransient(new TypeError("fetch failed", { cause: new AggregateError([Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" })]) }))).toBe(true);
    expect(isTransient(new Error("it answered 404"))).toBe(false);
    expect(whyFailed(new Error("it answered 404"))).toBe("it answered 404");
  });
});
