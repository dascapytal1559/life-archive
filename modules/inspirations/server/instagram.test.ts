// Instagram's previews (instagram.ts), against a made-up Instagram (fixtures/instagramEmbeds.ts), never the real one:
// what an embed page says in each shape it comes in, the picture chosen, the pace (spacing, the day's cap, the pause
// after a refusal), what each outcome does to an item, and the worker taking one post at a time, its picture kept by
// content hash, its import's placeholder title gone, and nothing asked while Instagram's refusal pauses it.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Ai, UnavailableError } from "life-archive/sdk/server.ts";
import { runAt } from "../testing/clock.ts";
import { newTestInspirations, type TestInspirations } from "../testing/open.ts";
import type { FetchRecord, InstagramWork } from "./store.ts";
import { embedPage, fakeInstagram, LOGIN_PAGE, pictureLink, SHELL_PAGE, type MadeUpPost } from "../fixtures/instagramEmbeds.ts";
import { choosePicture, INSTAGRAM_PACE, imageType, instagramCode, paceAt, readEmbed, settle, tryInstagram, type AskedTry, type InstagramPace, type TryPost } from "./instagram.ts";
import { type HavePreview, type HostLane, workOnce } from "./worker.ts";
import { fetchPreview } from "./previews.ts";
import { Unreachable } from "./siteGet.ts";
import { fakeSite } from "../fixtures/madeUpSites.ts";

const NOW = Date.parse("2026-10-19T09:00:00+11:00");
const HOUR = 3_600_000;

const POTTER: MadeUpPost = { username: "made.up.potter", caption: "A tall vase in one pull\n#pottery", colours: [[124, 82, 58], [214, 186, 150]] };

describe("an embed page", () => {
  it("says the post's author, words and its smallest picture of 320 or more, from its contextJSON", () => {
    expect(readEmbed(embedPage("MadeUpA001", POTTER))).toEqual({
      kind: "post", author: "@made.up.potter", description: "A tall vase in one pull\n#pottery", picture: pictureLink("MadeUpA001", 320),
    });
  });

  it("says the author and picture from its HTML when it has no contextJSON", () => {
    expect(readEmbed(embedPage("MadeUpA002", { ...POTTER, htmlOnly: true }))).toEqual({
      kind: "post", author: "@made.up.potter", description: null, picture: pictureLink("MadeUpA002", 320),
    });
  });

  it("is no post when it is Instagram's empty shell, and a refusal when it is its login wall", () => {
    expect(readEmbed(SHELL_PAGE)).toEqual({ kind: "empty" });
    expect(readEmbed(LOGIN_PAGE)).toEqual({ kind: "blocked", why: "its embed page asks for a login" });
  });

  it("gives a picture only from Instagram's own picture server, the widest when none is 320 across", () => {
    const at = (host: string, width: number) => ({ src: `https://${host}/v/a_${width}.jpg`, width });
    expect(choosePicture([at("scontent.cdninstagram.com", 640), at("scontent.cdninstagram.com", 320), at("scontent.cdninstagram.com", 150)])).toBe("https://scontent.cdninstagram.com/v/a_320.jpg");
    expect(choosePicture([at("scontent.cdninstagram.com", 150), at("scontent.cdninstagram.com", 240)])).toBe("https://scontent.cdninstagram.com/v/a_240.jpg");
    expect(choosePicture([at("pictures.example.com", 320), { src: "http://scontent.cdninstagram.com/v/a.jpg", width: 320 }])).toBeNull();
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageType(new TextEncoder().encode("<html>"))).toBeNull();
  });

  it("is read only for a post's link", () => {
    expect(instagramCode("https://www.instagram.com/p/MadeUpA001/")).toBe("MadeUpA001");
    expect(instagramCode("https://www.instagram.com/madeupaccount")).toBeNull();
    expect(instagramCode("https://www.youtube.com/watch?v=MadeUpVid01")).toBeNull();
  });
});

const fetchAt = (at: number, outcome: FetchRecord["outcome"], nextAt: number): FetchRecord => ({ platform: "instagram", inspirationId: 1, at, outcome, note: null, nextAt });

describe("the pace", () => {
  it("waits out the last fetch's spacing, a pause after a refusal, and the day's cap", () => {
    expect(paceAt([], null, NOW)).toEqual({ due: true });
    expect(paceAt([NOW - 10_000], fetchAt(NOW - 10_000, "found", NOW + 12_000), NOW)).toEqual({ due: false, at: NOW + 12_000, why: "spacing" });
    expect(paceAt([NOW - 10_000], fetchAt(NOW - 10_000, "blocked", NOW + 6 * HOUR), NOW)).toEqual({ due: false, at: NOW + 6 * HOUR, why: "paused" });
    const day = Array.from({ length: INSTAGRAM_PACE.dailyCap }, (_, i) => NOW - 20 * HOUR + i * 60_000);
    expect(paceAt(day, fetchAt(day.at(-1)!, "found", day.at(-1)! + 20_000), NOW)).toEqual({ due: false, at: day[0] + 24 * HOUR, why: "cap" });
    expect(paceAt(day.slice(1), fetchAt(day.at(-1)!, "found", day.at(-1)! + 20_000), NOW)).toEqual({ due: true });
  });
});

describe("a try's outcome", () => {
  const work: InstagramWork = { id: 7, link: "https://www.instagram.com/p/MadeUpA001/", title: "Instagram save MadeUpA001", tries: 0, pictured: false };
  const found: AskedTry = { outcome: "found", author: "@made.up.potter", description: "A tall vase", picture: null, note: null, refused: null };
  const settleNow = (tried: AskedTry, recent: FetchRecord[] = [], tries = 0) => settle({ ...work, tries }, "MadeUpA001", tried, recent, NOW, 20_000);

  it("keeps a found post's author and words, its placeholder title to go, and spaces the next", () => {
    expect(settleNow(found)).toEqual({
      state: "done",
      preview: { author: "@made.up.potter", description: "A tall vase", placeholderTitle: "Instagram save MadeUpA001", wordsRead: true },
      progress: { tries: 1, retryAt: 0, note: null },
      record: { platform: "instagram", inspirationId: 7, at: NOW, outcome: "found", note: null, nextAt: NOW + 20_000 },
    });
  });

  it("pauses for 6 hours on a refusal, twice as long each time in a row, up to two days, the post kept for after", () => {
    const blocked: AskedTry = { outcome: "blocked", note: "Instagram refused: it answered 429" };
    expect(settleNow(blocked)).toMatchObject({ state: "pending", progress: { tries: 0, retryAt: 0 }, record: { outcome: "blocked", nextAt: NOW + 6 * HOUR } });
    expect(settleNow(blocked).progress.note).toBe(`blocked: Instagram refused: it answered 429; paused until ${new Date(NOW + 6 * HOUR).toISOString()}`);
    expect(settleNow(blocked, [fetchAt(NOW - HOUR, "blocked", 0), fetchAt(NOW - 7 * HOUR, "blocked", 0)]).record.nextAt).toBe(NOW + 24 * HOUR);
    expect(settleNow(blocked, Array.from({ length: 6 }, () => fetchAt(NOW - HOUR, "blocked", 0))).record.nextAt).toBe(NOW + 48 * HOUR);
    // A picture refused after its page: the post is found, and the lane still pauses.
    expect(settleNow({ ...found, note: "its picture was refused: it answered 403", refused: "it answered 403" })).toMatchObject({
      state: "done", record: { outcome: "blocked", nextAt: NOW + 6 * HOUR },
    });
  });

  it("tries a post that shows nothing twice more, a day apart, then skips it; five in a row is a refusal", () => {
    const empty: AskedTry = { outcome: "empty", note: "its embed page shows no post" };
    expect(settleNow(empty)).toMatchObject({ state: "pending", progress: { tries: 1, retryAt: NOW + 24 * HOUR, note: "its embed page shows no post (try 1 of 3); tried again in a day" } });
    expect(settleNow(empty, [], 2)).toMatchObject({ state: "none", progress: { tries: 3, note: "skipped: its embed page shows no post after 3 tries (removed, private, or not to be embedded)" } });
    const fourEmpty = Array.from({ length: 4 }, () => fetchAt(NOW - 60_000, "empty", 0));
    expect(settleNow(empty, fourEmpty)).toMatchObject({ state: "pending", progress: { tries: 0 }, record: { outcome: "blocked", nextAt: NOW + 6 * HOUR } });
    // Newest first: a post found before the run does not break it, one found within it does.
    expect(settleNow(empty, [...fourEmpty, fetchAt(NOW - HOUR, "found", 0)]).record.outcome).toBe("blocked");
    expect(settleNow(empty, [...fourEmpty.slice(1), fetchAt(NOW - HOUR, "found", 0), fourEmpty[0]]).record.outcome).toBe("empty");
  });

  it("tries a failed fetch again after a growing wait, then gives up", () => {
    const failed: AskedTry = { outcome: "failed", note: "could not reach Instagram: offline" };
    expect(settleNow(failed)).toMatchObject({ state: "pending", progress: { tries: 1, retryAt: NOW + HOUR } });
    expect(settleNow(failed, [], 2)).toMatchObject({ state: "pending", progress: { tries: 3, retryAt: NOW + 4 * HOUR } });
    expect(settleNow(failed, [], 3)).toMatchObject({ state: "failed", progress: { tries: 4, note: "given up on: could not reach Instagram: offline" } });
  });
});

/** A model that is never asked: these tests are of previews. */
const NO_AI: Ai = { model: "made-up-model", ask: async () => { throw new UnavailableError("not in these tests"); } };
/** Every other preview: a made-up web with no pages (these tests hold only Instagram posts). */
const NO_PREVIEWS: HavePreview = (work) => fetchPreview(work, { get: fakeSite({}) });

/** Quick for a test: no wait between a page and its picture, nor between posts. */
const QUICK: InstagramPace = { ...INSTAGRAM_PACE, gapMs: 0, jitterMs: 0, pictureGapMs: 0, pictureJitterMs: 0 };

let opened: TestInspirations & { remove(): Promise<void> };

beforeAll(async () => {
  opened = await newTestInspirations("instagram");
});

afterAll(async () => {
  await opened.remove();
});

describe("the worker", () => {
  it("asks only once started, one post at a time, keeps its small picture, and asks nothing while Instagram's refusal pauses it", async () => {
    const store = opened.part.store;
    // As the import left them: a placeholder title, no author, the preview given up on.
    for (const code of ["MadeUpA001", "MadeUpA002", "MadeUpA003"]) {
      const { id } = store.capture({ link: `https://www.instagram.com/p/${code}/`, title: `Instagram save ${code}`, origin: "instagram-saves-import", nativeId: code, savedAt: NOW, now: NOW });
      store.setPreview(id, "none");
    }
    const asked: Array<{ url: string; headers: Record<string, string> }> = [];
    const get = fakeInstagram({ MadeUpA001: POTTER, MadeUpA002: "refuse", MadeUpA003: { ...POTTER, username: "made.up.weaver" } }, asked);
    const work = () => Effect.runPromise(workOnce(opened.kept, NO_AI, { preview: NO_PREVIEWS, instagram: (code, pace) => tryInstagram(code, get, pace), instagramPace: QUICK }));

    // Nothing is asked of Instagram before the back-fill is started.
    await work();
    expect(asked).toEqual([]);
    expect(store.instagramStatus(NOW)).toMatchObject({ notAsked: 3, waiting: 0 });

    expect(store.queueInstagram()).toBe(3);
    await work();
    expect(asked.map((a) => a.url)).toEqual(["https://www.instagram.com/p/MadeUpA001/embed/", pictureLink("MadeUpA001", 320)]);
    expect(asked[0].headers).toMatchObject({ "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" });
    for (const { headers } of asked) expect(Object.keys(headers).filter((name) => /cookie|authorization/.test(name))).toEqual([]);
    const first = store.get(1)!;
    expect(first).toMatchObject({ title: null, author: "@made.up.potter", description: "A tall vase in one pull\n#pottery", previewState: "done", previewNote: null });
    expect(first.files).toMatchObject([{ role: "preview", mime: "image/png" }]);
    expect(first.image).toEqual({ fileId: first.files[0].id });
    const kept = store.file(first.files[0].id)!;
    expect(kept.path).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f]{64}\.png$/);
    expect(existsSync(join(opened.folder, kept.path))).toBe(true);
    expect(kept.bytes).toBeLessThan(400 * 1024);

    // Instagram refuses the next: it pauses, the post waits to be tried first after.
    await work();
    expect(asked.at(-1)!.url).toBe("https://www.instagram.com/p/MadeUpA002/embed/");
    expect(store.get(2)).toMatchObject({ previewState: "pending", title: "Instagram save MadeUpA002" });
    expect(store.get(2)!.previewNote).toMatch(/^blocked: Instagram refused: it answered 429; paused until /);
    const before = asked.length;
    await work();
    await work();
    expect(asked.length).toBe(before);
    expect(store.instagramStatus(NOW)).toMatchObject({ found: 1, waiting: 2, lastDay: 2, last: { outcome: "blocked" } });

    // Stopped, nothing waits; started again, only what has no picture is asked for.
    expect(store.stopInstagram()).toBe(2);
    expect(store.get(3)).toMatchObject({ previewState: "none", previewNote: "stopped: inspiration instagram start asks again" });
    expect(store.queueInstagram()).toBe(2);
  });

  it("waits for a host it cannot reach, with no try counted and nothing recorded, then goes on with the same post", async () => {
    const store = opened.part.store;
    const { id } = store.capture({ link: "https://www.instagram.com/p/MadeUpU001/", caption: "a glaze test", origin: "grok-bot", savedAt: NOW, now: NOW });
    const fetchesBefore = store.recentFetches("instagram", 100).length;
    let hostUp = false;
    const tried: string[] = [];
    const instagram: TryPost = (code, pace) =>
      Effect.suspend(() => {
        tried.push(code);
        return hostUp ? tryInstagram(code, fakeInstagram({ MadeUpU001: POTTER }), pace) : Effect.succeed({ outcome: "unreachable" as const, note: "the made-up host is off" });
      });
    // Earlier tests left posts waiting and a refusal's pause: this lane starts clear, with only this post waiting.
    for (const other of [2, 3]) store.setPreview(other, "none");
    const due = QUICK;
    const lane: HostLane = { hostWaitUntil: 0 };
    const work = () => Effect.runPromise(workOnce(opened.kept, NO_AI, { preview: NO_PREVIEWS, instagram, instagramPace: due, hostWaitMs: HOUR }, lane));
    store.recordFetch({ platform: "instagram", inspirationId: null, at: NOW, outcome: "found", note: "made up: the lane is due", nextAt: 0 });

    await work();
    expect(tried).toEqual(["MadeUpU001"]);
    expect(store.get(id)).toMatchObject({ previewState: "pending" });
    expect(store.get(id)!.previewNote).toMatch(/^waiting for the visits' host \(the made-up host is off\); asked again after /);
    expect(store.recentFetches("instagram", 100).length).toBe(fetchesBefore + 1);
    expect(lane.hostWaitUntil).toBeGreaterThan(Date.now() + HOUR - 60_000);

    // While it waits, the host is not asked again, by this post or the next.
    await work();
    expect(tried).toEqual(["MadeUpU001"]);

    // Once the wait is over and the host is back, the same post is asked, its tries untouched by the wait.
    hostUp = true;
    lane.hostWaitUntil = 0;
    await work();
    expect(tried).toEqual(["MadeUpU001", "MadeUpU001"]);
    expect(store.get(id)).toMatchObject({ previewState: "done", author: "@made.up.potter", previewNote: null });
    expect(store.recentFetches("instagram", 1)[0]).toMatchObject({ outcome: "found", inspirationId: id });
  });

  it("sets a post aside after five waits for the host in a row, so the next post is asked, and asks it again on a wait of its own that holds nothing back", async () => {
    // An archive of its own, with no fetches yet: Instagram's pace is due.
    const own = await newTestInspirations("instagram-set-aside");
    const store = own.part.store;
    const away = store.capture({ link: "https://www.instagram.com/p/MadeUpU002/", caption: "a kiln", origin: "grok-bot", savedAt: NOW, now: NOW }).id;
    const next = store.capture({ link: "https://www.instagram.com/p/MadeUpU003/", caption: "a loom", origin: "grok-bot", savedAt: NOW, now: NOW }).id;
    const tried: string[] = [];
    const instagram: TryPost = (code, pace) =>
      Effect.suspend(() => {
        tried.push(code);
        return code === "MadeUpU002" ? Effect.succeed({ outcome: "unreachable" as const, note: "the made-up host did not answer in time" }) : tryInstagram(code, fakeInstagram({ MadeUpU003: POTTER }), pace);
      });
    const lane: HostLane = { hostWaitUntil: 0 };
    const time = { now: NOW };
    const work = () => runAt(time, workOnce(own.kept, NO_AI, { preview: NO_PREVIEWS, instagram, instagramPace: QUICK, hostWaitMs: HOUR }, lane));
    for (let tries = 1; tries <= 4; tries++) {
      await work();
      expect(store.get(away)!.previewNote).toMatch(new RegExp(`\\(try ${tries} of 5 before it is set aside\\)$`));
      expect(store.nextInstagram(time.now)).toMatchObject({ id: away, tries: 0 });
      time.now += HOUR;
    }
    await work();
    expect(tried).toEqual(Array(5).fill("MadeUpU002"));
    expect(store.get(away)).toMatchObject({ previewState: "pending" });
    expect(store.get(away)!.previewNote).toMatch(/^set aside: the visits' host could not be reached for it 5 times in a row \(the made-up host did not answer in time\); /);
    expect(store.recentFetches("instagram", 100)).toEqual([]);
    // The next post is asked once the host's wait is over, then the one set aside again, still no try counted, on a
    // wait of its own: the lane's is not moved, so a link captured after has its preview at once.
    expect(store.nextInstagram(time.now)).toMatchObject({ id: next });
    time.now += HOUR;
    await work();
    expect(store.get(next)).toMatchObject({ previewState: "done", author: "@made.up.potter" });
    const lanesWait = lane.hostWaitUntil;
    await work();
    expect(tried.slice(5)).toEqual(["MadeUpU003", "MadeUpU002"]);
    expect(lane.hostWaitUntil).toBe(lanesWait);
    expect(store.nextInstagram(time.now)).toBeNull();
    expect(store.nextInstagram(time.now + HOUR)).toMatchObject({ id: away, tries: 0, aside: true });
    const fresh = store.capture({ link: "https://journal.example.org/loom", caption: "a loom's warp", origin: "grok-bot", savedAt: NOW, now: NOW }).id;
    await work();
    expect(store.get(fresh)!.previewState).not.toBe("pending");
    await own.remove();
  });

  it("asks Instagram's posts while a link set aside keeps finding the host away", async () => {
    const own = await newTestInspirations("instagram-link-aside");
    const store = own.part.store;
    const LINK = "https://journal.example.org/studio";
    const link = store.capture({ link: LINK, caption: "a studio", origin: "grok-bot", savedAt: NOW, now: NOW }).id;
    const post = store.capture({ link: "https://www.instagram.com/p/MadeUpU004/", caption: "a vase", origin: "grok-bot", savedAt: NOW, now: NOW }).id;
    const asked: string[] = [];
    const preview: HavePreview = (work) => Effect.sync(() => asked.push(work.link)).pipe(Effect.andThen(Effect.fail(new Unreachable({ message: "the made-up host did not answer in time" }))));
    const lane: HostLane = { hostWaitUntil: 0 };
    const time = { now: NOW };
    const work = () => runAt(time, workOnce(own.kept, NO_AI, { preview, instagram: (code, pace) => tryInstagram(code, fakeInstagram({ MadeUpU004: POTTER }), pace), instagramPace: QUICK, hostWaitMs: HOUR }, lane));
    // Until the link is set aside the host's wait holds the post back too: the host may well be away for both.
    for (let tries = 1; tries <= 5; tries++) {
      await work();
      time.now += HOUR;
    }
    expect(store.get(link)!.previewNote).toMatch(/^set aside: /);
    expect(store.get(post)).toMatchObject({ previewState: "pending" });
    // Set aside, it is asked again in its turn, and the post right after it.
    await work();
    expect(asked).toEqual(Array(6).fill(LINK));
    expect(store.get(post)).toMatchObject({ previewState: "done", author: "@made.up.potter" });
    await own.remove();
  });

  it("never holds an Instagram item's AI tags back for its slow preview, and leaves Instagram to its own lane", async () => {
    const store = opened.part.store;
    const { id } = store.capture({ link: "https://www.instagram.com/p/MadeUpA004/", caption: "the loom", origin: "grok-bot", savedAt: NOW, now: NOW });
    expect(store.get(id)!.previewState).toBe("pending");
    expect(store.nextPreview(NOW)).toBeNull();
    // The others' AI tags failed above (this model never answers) and wait their turn; this one is due at once.
    expect(store.nextAiTags(NOW)?.id).toBe(id);
  });
});

describe("an import's stand-in for the post's words", () => {
  const STAND_IN = "Instagram reel saved by @made.up.potter; bulk import, title, author and caption not yet filled";

  it("gives way to the caption a fetch finds, and is asked for again even with its picture kept", async () => {
    const store = opened.part.store;
    const { id } = store.capture({
      link: "https://www.instagram.com/p/MadeUpS001/", title: "Instagram save MadeUpS001", description: STAND_IN,
      origin: "instagram-saves-import", nativeId: "MadeUpS001", savedAt: NOW, now: NOW,
    });
    // Its picture came before this fix, and the caption with it was dropped: it is asked for again.
    store.keepPreviewFile(id, { path: "files/00/made-up.png", mime: "image/png", bytes: 10, sha256: "0".repeat(64) }, NOW);
    store.setPreview(id, "done");
    expect(store.get(id)).toMatchObject({ description: STAND_IN, previewState: "done" });
    store.queueInstagram();
    expect(store.get(id)).toMatchObject({ previewState: "pending" });

    // A fetch that finds no words leaves the stand-in; one that finds them replaces it.
    store.setPreview(id, "pending", { author: "@made.up.potter" });
    expect(store.get(id)!.description).toBe(STAND_IN);
    store.setPreview(id, "done", { author: "@made.up.potter", description: "A tall vase in one pull", placeholderTitle: "Instagram save MadeUpS001" });
    expect(store.get(id)).toMatchObject({ title: null, description: "A tall vase in one pull", previewState: "done" });

    // Its own words are never cleared, nor asked for again.
    store.setPreview(id, "done", { description: "something else" });
    expect(store.get(id)!.description).toBe("A tall vase in one pull");
    store.queueInstagram();
    expect(store.get(id)!.previewState).toBe("done");
  });

  it("goes once the post is read with no words (no caption, or read from its HTML), its kept picture not asked for again, and start asks no more", async () => {
    const store = opened.part.store;
    const asked: Array<{ url: string; headers: Record<string, string> }> = [];
    const get = fakeInstagram({ MadeUpS002: { ...POTTER, caption: "" }, MadeUpS003: { ...POTTER, htmlOnly: true } }, asked);
    const ids = ["MadeUpS002", "MadeUpS003"].map((code) => {
      const { id } = store.capture({
        link: `https://www.instagram.com/p/${code}/`, title: `Instagram save ${code}`, description: STAND_IN,
        origin: "instagram-saves-import", nativeId: code, savedAt: NOW, now: NOW,
      });
      store.keepPreviewFile(id, { path: `files/00/${code}.png`, mime: "image/png", bytes: 10, sha256: code.padEnd(64, "0") }, NOW);
      store.setPreview(id, "done");
      return id;
    });
    const asks = () => {
      store.queueInstagram();
      return ids.map((id) => store.get(id)!.previewState);
    };
    expect(asks()).toEqual(["pending", "pending"]);
    // Earlier tests' posts are put aside: only these two wait.
    for (let other = 1; other < ids[0]!; other++) store.setPreview(other, "none");
    const work = () => Effect.runPromise(workOnce(opened.kept, NO_AI, { preview: NO_PREVIEWS, instagram: (code, pace, wants) => tryInstagram(code, get, pace, wants), instagramPace: QUICK }));
    await work();
    await work();
    // Only the posts' pages were asked for: each keeps its picture.
    expect(asked.map((a) => a.url)).toEqual(["https://www.instagram.com/p/MadeUpS002/embed/", "https://www.instagram.com/p/MadeUpS003/embed/"]);
    for (const id of ids) {
      expect(store.get(id)).toMatchObject({ title: null, author: "@made.up.potter", description: null, previewState: "done" });
      expect(store.get(id)!.files).toHaveLength(1);
    }
    // Read once, they are not asked about again.
    expect(asks()).toEqual(["done", "done"]);
  });
});
