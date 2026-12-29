// X's previews (x.ts, previews.ts, worker.ts, store.ts's queue): the post as FxTwitter gives it, which picture it names
// and how that is asked for, what a post with none, one X will not show or a refusal comes to, how the worker keeps it
// and paces X, and the back-fill. Every post, answer and picture is made up; nothing is asked of FxTwitter or X.

import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeSite, madeUpJpeg, madeUpXPost, madeUpXUnavailable, type MadeUpPage } from "../fixtures/madeUpSites.ts";
import { fakeInstagram } from "../fixtures/instagramEmbeds.ts";
import { newTestInspirations, type TestInspirations } from "../testing/open.ts";
import type { Ai } from "life-archive/sdk/server.ts";
import { tryInstagram } from "./instagram.ts";
import { fetchPreview } from "./previews.ts";
import type { PreviewWork } from "./store.ts";
import { type HostLane, workOnce } from "./worker.ts";
import { fxLink } from "./fxtwitter.ts";
import { smallXPicture, X_TEXT_ONLY, xPostId } from "./x.ts";

const NOW = Date.parse("2026-11-14T09:00:00+11:00");
const ID = "1790000000000000001";
const GIVEN = `https://x.com/somebody/status/${ID}`;
const PHOTO = "https://pbs.twimg.com/media/MadeUpPhotoOne.jpg";
const STILL = "https://pbs.twimg.com/ext_tw_video_thumb/1790000000000000009/pu/img/MadeUpStill.jpg";
const VIDEO = "https://video.twimg.com/ext_tw_video/1790000000000000009/pu/vid/720x720/MadeUpWheel.mp4";
const work = (id = ID, given = GIVEN): PreviewWork => ({ id: 1, link: `https://x.com/i/status/${id}`, platform: "x", given: [given] });

describe("an X post's picture", () => {
  it("is read from the post's canonical link", () => {
    expect(xPostId(`https://x.com/i/status/${ID}`)).toBe(ID);
    expect(xPostId("https://x.com/somebody")).toBeNull();
  });

  it("is asked for at X's 360 px size, in its own format", () => {
    expect(smallXPicture(PHOTO)).toBe("https://pbs.twimg.com/media/MadeUpPhotoOne?format=jpg&name=360x360");
    expect(smallXPicture("https://pbs.twimg.com/media/MadeUp.png")).toBe("https://pbs.twimg.com/media/MadeUp?format=png&name=360x360");
    expect(smallXPicture("https://pbs.twimg.com/media/MadeUp?format=jpg")).toBe("https://pbs.twimg.com/media/MadeUp?format=jpg");
  });
});

describe("an X post's preview, read through FxTwitter", () => {
  it("keeps the post's author and whole text, and its first photo's bytes at X's 360 px size", async () => {
    const asked: string[] = [];
    const found = await Effect.runPromise(fetchPreview(work(), { get: fakeSite(madeUpXPost(ID, "Somebody", "Kiln & glaze", { photos: [PHOTO], videos: [{ url: VIDEO, poster: STILL }] }), asked) }));
    expect(found).toEqual({ state: "done", preview: { author: "Somebody (@somebody)", description: "Kiln & glaze" }, picture: { bytes: madeUpJpeg(), mime: "image/jpeg" }, note: null });
    expect(asked).toEqual([fxLink(ID), "https://pbs.twimg.com/media/MadeUpPhotoOne?format=jpg&name=360x360"]);
  });

  it("keeps its video's still when it has no photo, and a quoted post's words after its own", async () => {
    const found = await Effect.runPromise(fetchPreview(work(), { get: fakeSite(madeUpXPost(ID, "Somebody", "A made-up wheel", { videos: [{ url: VIDEO, poster: STILL }], quote: { author: "Quinn Madeup", words: "throwing off the hump" } })) }));
    expect(found).toMatchObject({ preview: { description: "A made-up wheel\n\nQuoting Quinn Madeup (@quinn_madeup): throwing off the hump" }, picture: { mime: "image/jpeg" } });
  });

  it("says a post of text alone has no picture, and asks for none", async () => {
    const asked: string[] = [];
    const found = await Effect.runPromise(fetchPreview(work(), { get: fakeSite(madeUpXPost(ID, "Somebody", "words alone"), asked) }));
    expect(found).toEqual({ state: "done", preview: { author: "Somebody (@somebody)", description: "words alone" }, picture: null, note: X_TEXT_ONLY });
    expect(asked).toHaveLength(1);
  });

  it("asks for the picture as the post names it when X makes no 360 px size of it, and refuses one too big", async () => {
    const pages = madeUpXPost(ID, "Somebody", "an old one", { photos: [PHOTO] });
    delete pages["https://pbs.twimg.com/media/MadeUpPhotoOne?format=jpg&name=360x360"];
    const asked: string[] = [];
    const found = await Effect.runPromise(fetchPreview(work(), { get: fakeSite({ ...pages, [PHOTO]: { type: "image/jpeg", body: madeUpJpeg(100) } }, asked) }));
    expect(found.picture?.bytes.length).toBe(100);
    expect(asked.slice(1)).toEqual(["https://pbs.twimg.com/media/MadeUpPhotoOne?format=jpg&name=360x360", PHOTO]);
    const big = await Effect.runPromise(fetchPreview(work(), { get: fakeSite({ ...pages, [PHOTO]: { type: "image/jpeg", body: madeUpJpeg(500 * 1024) } }) }));
    expect(big).toMatchObject({ state: "done", picture: null, note: "no picture: its picture is more than 400 KB, more than a small picture" });
  });

  it("says a post X will not show as FxTwitter's words for it, and fails whole when FxTwitter refuses", async () => {
    const gone = await Effect.runPromise(Effect.flip(fetchPreview(work(), { get: fakeSite(madeUpXUnavailable(ID, 404)) })));
    expect(gone).toMatchObject({ _tag: "PreviewFailed", reason: "missing", message: expect.stringMatching(/^X has no such post/) });
    const shut = await Effect.runPromise(Effect.flip(fetchPreview(work(), { get: fakeSite(madeUpXUnavailable(ID, 401)) })));
    expect(shut).toMatchObject({ _tag: "PreviewFailed", reason: "missing", message: expect.stringMatching(/^the post is protected/) });
    const refused = await Effect.runPromise(Effect.flip(fetchPreview(work(), { get: fakeSite({ [fxLink(ID)]: { status: 429 } }) })));
    expect(refused).toMatchObject({ _tag: "PreviewFailed", reason: "refused" });
  });
});

const noAi: Ai = { model: "made-up-model", ask: async () => JSON.stringify({ tags: ["made-up"] }) };

describe("the worker and the back-fill", () => {
  let t: TestInspirations & { remove(): Promise<void> };
  beforeEach(async () => {
    t = await newTestInspirations("inspirations-x");
  });
  afterEach(async () => {
    await t.remove();
  });

  const pass = (pages: Record<string, MadeUpPage>, lane: HostLane, gapMs = 60_000) =>
    Effect.runPromise(workOnce(t.kept, noAi, {
      preview: (w) => fetchPreview(w, { get: fakeSite(pages) }),
      instagram: (code, pace) => tryInstagram(code, fakeInstagram({}), pace),
      xPace: { gapMs, jitterMs: 0, pauseMs: 3_600_000 },
    }, lane));

  it("keeps an X post's picture as its preview file, one X post at a time", async () => {
    const store = t.part.store;
    const second = "1790000000000000002";
    store.capture({ link: GIVEN, origin: "grok-bot", savedAt: NOW, now: NOW });
    store.capture({ link: `https://x.com/somebody/status/${second}`, origin: "grok-bot", savedAt: NOW, now: NOW });
    const pages = { ...madeUpXPost(ID, "Somebody", "first", { photos: [PHOTO] }), ...madeUpXPost(second, "Somebody", "second") };
    const lane: HostLane = { hostWaitUntil: 0 };
    await pass(pages, lane);
    expect(store.get(1)).toMatchObject({ previewState: "done", author: "Somebody (@somebody)", description: "first", previewNote: null, image: { fileId: expect.any(Number) } });
    expect(store.get(1)!.files).toMatchObject([{ role: "preview", mime: "image/jpeg", bytes: 64 }]);
    // The second waits for X's pace.
    expect(store.get(2)).toMatchObject({ previewState: "pending" });
    lane.xNextAt = 0;
    await pass(pages, lane);
    expect(store.get(2)).toMatchObject({ previewState: "done", description: "second", previewNote: X_TEXT_ONLY, image: null });
    expect(store.xStatus()).toEqual({ posts: 2, pictured: 1, textOnly: 1, waiting: 0, failed: 0, without: 0 });
  });

  it("keeps a post X refused waiting, first in line, and stops X's lane", async () => {
    const store = t.part.store;
    store.capture({ link: GIVEN, origin: "grok-bot", savedAt: NOW, now: NOW });
    store.capture({ link: "https://blog.example.com/glaze", origin: "grok-bot", savedAt: NOW, now: NOW });
    const pages = { ...madeUpXPost(ID, "Somebody", "first", { photos: [PHOTO] }), [fxLink(ID)]: { status: 429 } };
    const lane: HostLane = { hostWaitUntil: 0 };
    await pass(pages, lane, 0);
    expect(store.get(1)!.previewState).toBe("pending");
    expect(store.get(1)!.previewNote).toMatch(/^X refused \(.* answered 429\); asked again after /);
    expect(lane.xNextAt).toBeGreaterThan(Date.now() + 3_000_000);
    // Other links go on.
    expect(store.get(2)!.previewState).not.toBe("pending");
  });

  it("asks again for X's posts without a picture, never those of text alone or pictured, and stops", async () => {
    const store = t.part.store;
    for (const n of [1, 2, 3, 4]) store.capture({ link: `https://x.com/somebody/status/179000000000000000${n}`, origin: "grok-bot", savedAt: NOW, now: NOW });
    store.capture({ link: "https://x.com/somebody", origin: "grok-bot", savedAt: NOW, now: NOW });
    store.setPreview(1, "done", { author: "Somebody", description: "words" });
    store.setPreview(2, "done", { author: "Somebody" }, { tries: 0, retryAt: 0, note: X_TEXT_ONLY });
    store.setPreview(3, "done", {}, undefined, { file: { path: "files/ab/made-up.jpg", mime: "image/jpeg", bytes: 64, sha256: "ab".repeat(32) }, at: NOW });
    store.setPreview(4, "failed");
    store.setPreview(5, "none");
    expect(store.queueX()).toBe(2);
    expect([1, 2, 3, 4, 5].map((id) => store.get(id)!.previewState)).toEqual(["pending", "done", "done", "pending", "none"]);
    expect(store.xStatus()).toEqual({ posts: 4, pictured: 1, textOnly: 1, waiting: 2, failed: 0, without: 0 });
    expect(store.queueX()).toBe(0);
    expect(store.stopX()).toBe(2);
    expect([1, 4].map((id) => store.get(id)!.previewState)).toEqual(["done", "none"]);
    expect(store.queueX()).toBe(2);
  });
});
