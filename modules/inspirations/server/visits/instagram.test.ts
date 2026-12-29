// Instagram's previews asked from the visits' host (instagram.ts, get.ts), against a made-up host
// (testing/madeUpHost.ts) that answers its curl from a made-up Instagram (fixtures/instagramEmbeds.ts): never a real
// host, never Instagram. What a try asks the host to run, what it brings back, the folders it leaves behind (none), and
// what it comes to when the host cannot be reached.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { madeUpAnswer, pictureLink, type MadeUpAnswer, type MadeUpPost } from "../../fixtures/instagramEmbeds.ts";
import { HOME, type HostDown, type MadeUpHost, madeUpHost as madeUpHostOf, words } from "../../testing/madeUpHost.ts";
import { INSTAGRAM_PACE, imageType, type InstagramPace } from "../instagram.ts";
import { curlCommand, curlSaid, hostGet } from "./get.ts";
import { INSTAGRAM_RULES, tryInstagramOnHost } from "./instagram.ts";

const POTTER: MadeUpPost = { username: "made.up.potter", caption: "A tall vase in one pull\n#pottery", colours: [[124, 82, 58], [214, 186, 150]] };
const QUICK: InstagramPace = { ...INSTAGRAM_PACE, pictureGapMs: 0, pictureJitterMs: 0 };

/** A made-up host whose curl answers from the made-up Instagram `answers`. */
const madeUpHost = (answers: Record<string, MadeUpAnswer>, down: HostDown = {}) => madeUpHostOf((url) => madeUpAnswer(answers, url), down);

const tryIn = (host: MadeUpHost, code = "MadeUpP001") => Effect.runPromise(tryInstagramOnHost(code, QUICK, { picture: true }, host.reach));

describe("a preview asked from the visits' host", () => {
  it("asks for the embed page and its picture with curl on the host, logged out, and brings them back whole", async () => {
    const host = madeUpHost({ MadeUpP001: POTTER });
    const tried = await tryIn(host);
    expect(tried).toMatchObject({ outcome: "found", author: "@made.up.potter", description: "A tall vase in one pull\n#pottery", note: null, refused: null });
    if (tried.outcome !== "found" || !tried.picture) throw new Error("no picture");
    expect(tried.picture.mime).toBe("image/png");
    expect(imageType(tried.picture.bytes)).toBe("image/png");

    expect(host.curled.map((c) => c.url)).toEqual(["https://www.instagram.com/p/MadeUpP001/embed/", pictureLink("MadeUpP001", 320)]);
    expect(host.curled[0].headers).toMatchObject({ "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" });
    for (const { headers } of host.curled) expect(Object.keys(headers).filter((name) => /cookie|authorization/i.test(name))).toEqual([]);
    // Every command but the folder's making and removing is curl; none sends or keeps a cookie or reads a profile.
    const curls = host.ran.filter((command) => command.includes(" curl "));
    expect(curls).toHaveLength(2);
    for (const command of curls) {
      const said = words(command);
      const flags = said.slice(said.indexOf("curl"), said.findIndex((w) => w.startsWith("2>"))).filter((w) => w.startsWith("-"));
      expect(flags.filter((flag) => ["-b", "-c", "--cookie", "--cookie-jar", "-u", "--user", "-K", "--config", "-L", "--location"].includes(flag))).toEqual([]);
    }
    // Its folder on the host is gone once the try ends.
    expect(host.folders.size).toBe(0);
    expect(host.ran.at(-1)).toMatch(/^rm -rf '\/Users\/made-up\/inspirations\/previews\/[0-9a-f-]+'$/);
  });

  it("follows Instagram's own redirect, and refuses one to its login", async () => {
    const moved = madeUpHost({ MadeUpP001: POTTER }, { redirect: "https://www.instagram.com/p/MadeUpP001/embed/" });
    expect(await tryIn(moved)).toMatchObject({ outcome: "found" });
    expect(moved.curled.map((c) => c.url)).toEqual(["https://www.instagram.com/p/MadeUpP001/embed/", "https://www.instagram.com/p/MadeUpP001/embed/", pictureLink("MadeUpP001", 320)]);
    const login = madeUpHost({ MadeUpP001: POTTER }, { redirect: "https://www.instagram.com/accounts/login/?next=/p/MadeUpP001/" });
    expect(await tryIn(login)).toEqual({ outcome: "blocked", note: "Instagram refused: it sent the request to /accounts/login/" });
  });

  it("says Instagram's own answers as the Mac's fetch did: a refusal, no such post, a network failure", async () => {
    const refusing = madeUpHost({ MadeUpP001: "refuse" });
    expect(await tryIn(refusing)).toEqual({ outcome: "blocked", note: "Instagram refused: it answered 429" });
    // A refusal is never asked again: only a request the network cut is.
    expect(refusing.curled).toHaveLength(1);
    expect(await tryIn(madeUpHost({}))).toEqual({ outcome: "empty", note: "its embed page answered 404: no such post" });
    expect(await tryIn(madeUpHost({ MadeUpP001: POTTER }, { curlExit: 6 }))).toEqual({
      outcome: "failed", note: "could not reach Instagram from the made-up host (tried 3 times): curl: (6) Could not resolve host: www.instagram.com",
    });
  });

  it("is unreachable, never asked another way, when the host cannot be reached or goes before Instagram is asked", async () => {
    expect(await tryIn(madeUpHost({ MadeUpP001: POTTER }, { reach: "the made-up host is off" }))).toEqual({ outcome: "unreachable", note: "the made-up host is off" });
    const before = madeUpHost({ MadeUpP001: POTTER }, { fromCommand: 2 });
    expect(await tryIn(before)).toEqual({ outcome: "unreachable", note: "the made-up host went away" });
    expect(before.curled).toEqual([]);
  });

  it("is a failed fetch, which counts against the pace, when the host goes after Instagram answered", async () => {
    // Its page came, then the host went before its picture: the whole post is tried again, rather than kept without one.
    const gone = madeUpHost({ MadeUpP001: POTTER }, { fromCommand: 3 });
    expect(await tryIn(gone)).toEqual({ outcome: "failed", note: "Instagram answered, but the visits' host was lost: the made-up host went away" });
    expect(gone.curled).toHaveLength(1);
    // Instagram answered its page, which could not be brought out of the host.
    const stuck = madeUpHost({ MadeUpP001: POTTER }, { bringOut: true });
    expect(await tryIn(stuck)).toEqual({ outcome: "failed", note: "Instagram answered, but the visits' host was lost: the made-up host went away" });
    expect(stuck.curled).toHaveLength(1);
  });

  it("reads a refusal from curl's status alone, bringing no body out of the host", async () => {
    expect(await tryIn(madeUpHost({ MadeUpP001: "refuse" }, { bringOut: true }))).toEqual({ outcome: "blocked", note: "Instagram refused: it answered 429" });
    expect(await tryIn(madeUpHost({}, { bringOut: true }))).toEqual({ outcome: "empty", note: "its embed page answered 404: no such post" });
  });

  it("asks only for https links, and reads no more of an answer than asked for and one byte", async () => {
    const host = madeUpHost({ MadeUpP001: POTTER });
    const folder = await mkdtemp(join(tmpdir(), "made-up-host-"));
    try {
      const get = hostGet(host.host, `${HOME}/inspirations/previews/made-up`, folder, INSTAGRAM_RULES);
      expect(await Effect.runPromise(Effect.flip(get("http://www.instagram.com/p/MadeUpP001/embed/", {}, 10)))).toMatchObject({ _tag: "Failed" });
      expect(host.curled).toEqual([]);
      const answer = await Effect.runPromise(get("https://www.instagram.com/p/MadeUpP001/embed/", {}, 10));
      expect(answer.status).toBe(200);
      expect(answer.body.length).toBe(11);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("reads what its curl said", () => {
    expect(curlSaid("answered 302 https://www.instagram.com/accounts/login/\ntype \ncurl 0")).toEqual({ exit: 0, status: 302, location: "https://www.instagram.com/accounts/login/", contentType: null, error: "" });
    expect(curlSaid("answered 200 \ntype text/html; charset=utf-8\ncurl 0")).toEqual({ exit: 0, status: 200, location: null, contentType: "text/html; charset=utf-8", error: "" });
    expect(curlSaid("answered 000 \ntype \ncurl 28\ncurl: (28) Operation timed out")).toEqual({ exit: 28, status: 0, location: null, contentType: null, error: "curl: (28) Operation timed out" });
    expect(curlSaid("")).toBeNull();
    // Quoted for the shell however a header's or link's words go.
    expect(words(curlCommand("/Users/made-up/x", 1, "https://www.instagram.com/p/it's/", { "user-agent": "it's \"made up\"" }, INSTAGRAM_RULES))).toEqual(expect.arrayContaining(["-H", "user-agent: it's \"made up\"", "https://www.instagram.com/p/it's/"]));
  });
});

