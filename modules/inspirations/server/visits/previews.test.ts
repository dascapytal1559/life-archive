// Every other link's preview asked from the visits' host (previews.ts, get.ts), against a made-up host
// (testing/madeUpHost.ts) that answers its curl from made-up sites (fixtures/madeUpSites.ts): never a real host, never
// a site. What a preview asks the host to run, what it reads of the answers, the folders it leaves behind (none), and
// what it comes to when the host cannot be reached, or is lost after a site answered.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { madeUpJpeg, madeUpXPost, type MadeUpPage, siteAnswer } from "../../fixtures/madeUpSites.ts";
import { AT, type HostDown, madeUpHost } from "../../testing/madeUpHost.ts";
import type { PreviewWork } from "../store.ts";
import { curlCommand, curlSaid } from "./get.ts";
import { PREVIEW_RULES, previewOnHost } from "./previews.ts";

const PAGE = `<!doctype html><html><head><title>A made-up kiln</title>
<meta property="og:title" content="Firing a wood kiln, by hand">
<meta property="og:description" content="Three days of stoking">
<meta property="og:image" content="/kiln.jpg">
</head><body>ignored</body></html>`;

const KILN = "https://journal.example.org/kiln";
const web = (link = KILN): PreviewWork => ({ id: 1, link, platform: "web", given: [] });

const hostOf = (pages: Record<string, MadeUpPage>, down: HostDown = {}) => madeUpHost((url) => siteAnswer(pages, url), down);
const run = (host: ReturnType<typeof hostOf>, work: PreviewWork) => Effect.runPromise(Effect.result(previewOnHost(work, host.reach)));

describe("a preview asked from the visits' host", () => {
  it("reads a page's meta tags from curl on the host, logged out, and leaves no folder behind", async () => {
    const host = hostOf({ [KILN]: { body: PAGE } });
    expect(await run(host, web())).toMatchObject({
      _tag: "Success",
      success: { state: "done", preview: { title: "Firing a wood kiln, by hand", description: "Three days of stoking", imageUrl: "https://journal.example.org/kiln.jpg" } },
    });
    expect(host.curled.map((c) => c.url)).toEqual([KILN]);
    const [{ headers, flags }] = host.curled;
    expect(headers).toMatchObject({ accept: "text/html,application/xhtml+xml" });
    expect(Object.keys(headers).filter((name) => /cookie|authorization/i.test(name))).toEqual([]);
    // No cookie sent or kept, no profile, no redirect followed by curl itself; http or https only, 8 s of the site's time.
    expect(flags.filter((flag) => ["-b", "-c", "--cookie", "--cookie-jar", "-u", "--user", "-K", "--config", "-L", "--location"].includes(flag))).toEqual([]);
    const curl = host.ran.find((command) => command.includes(" curl "))!;
    expect(curl).toContain("--proto =http,https --max-time 8 ");
    expect(host.folders.size).toBe(0);
    expect(host.ran.at(-1)).toMatch(/^rm -rf '\/Users\/made-up\/inspirations\/previews\/[0-9a-f-]+'$/);
  });

  it("asks YouTube's public oEmbed from the host (an X post's preview is read on this Mac: x.test.ts)", async () => {
    const pages: Record<string, MadeUpPage> = {
      "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DAbCdEfGhIjK": {
        type: "application/json", body: JSON.stringify({ title: "A made-up glaze test", author_name: "A made-up channel", thumbnail_url: "https://i.ytimg.com/vi/AbCdEfGhIjK/hqdefault.jpg" }),
      },
    };
    const host = hostOf(pages);
    expect(await run(host, { id: 1, link: "https://www.youtube.com/watch?v=AbCdEfGhIjK", platform: "youtube", given: [] })).toMatchObject({
      _tag: "Success", success: { state: "done", preview: { title: "A made-up glaze test", author: "A made-up channel" } },
    });
    expect(host.curled.map((c) => new URL(c.url).hostname)).toEqual(["www.youtube.com"]);
    expect(host.folders.size).toBe(0);
    expect(host.curled[0].headers.accept).toBe("application/json");
  });

  it("follows a redirect as its own curl, checked first, and never one to this Mac or the local network", async () => {
    const moved = hostOf({ "https://short.example.com/k": { status: 301, location: KILN }, [KILN]: { body: PAGE } });
    expect(await run(moved, web("https://short.example.com/k"))).toMatchObject({ _tag: "Success", success: { state: "done" } });
    expect(moved.curled.map((c) => c.url)).toEqual(["https://short.example.com/k", KILN]);
    const local = hostOf({ "https://short.example.com/k": { status: 302, location: "http://192.168.1.1/admin" } });
    expect(await run(local, web("https://short.example.com/k"))).toMatchObject({ _tag: "Failure", failure: { _tag: "PreviewFailed", message: "http://192.168.1.1/admin is not a link the archive fetches" } });
    expect(local.curled.map((c) => c.url)).toEqual(["https://short.example.com/k"]);
  });

  it("says a site's own answers as the Mac's fetch did: a status, not a page, a network failure", async () => {
    expect(await run(hostOf({}), web())).toMatchObject({ failure: { _tag: "PreviewFailed", message: `${KILN} answered 404` } });
    expect(await run(hostOf({ [KILN]: { type: "application/pdf", body: "%PDF" } }), web())).toMatchObject({ failure: { _tag: "PreviewFailed", message: `${KILN} is not a page` } });
    expect(await run(hostOf({ [KILN]: { body: PAGE } }, { curlExit: 6 }), web())).toMatchObject({
      failure: { _tag: "PreviewFailed", message: "could not reach journal.example.org from the made-up host (tried 3 times): curl: (6) Could not resolve host: journal.example.org" },
    });
  });

  it("asks again, a moment later, a request the network cut, and never one the site answered", async () => {
    const cut = hostOf({ [KILN]: { body: PAGE } }, { drops: 2 });
    expect(await run(cut, web())).toMatchObject({ _tag: "Success", success: { state: "done", preview: { title: "Firing a wood kiln, by hand" } } });
    expect(cut.curled.map((c) => c.url)).toEqual([KILN, KILN, KILN]);
    const missing = hostOf({});
    expect(await run(missing, web())).toMatchObject({ failure: { _tag: "PreviewFailed", message: `${KILN} answered 404` } });
    expect(missing.curled).toHaveLength(1);
    const timedOut = hostOf({ [KILN]: { body: PAGE } }, { curlExit: 28 });
    expect(await run(timedOut, web())).toMatchObject({ failure: { _tag: "PreviewFailed", message: expect.not.stringMatching(/tried/) } });
    expect(timedOut.curled).toHaveLength(1);
  });

  it("is Unreachable, nothing asked of the site, when the host cannot be reached, or goes before the site is asked", async () => {
    for (const down of [{ reach: "the made-up host is off" }, { fromCommand: 2 }] satisfies HostDown[]) {
      const host = hostOf({ [KILN]: { body: PAGE } }, down);
      expect(await run(host, web()), JSON.stringify(down)).toMatchObject({ _tag: "Failure", failure: { _tag: "Unreachable" } });
      expect(host.curled).toEqual([]);
    }
  });

  it("is a failed preview when the host is lost after the site answered", async () => {
    const stuck = hostOf({ [KILN]: { body: PAGE } }, { bringOut: true });
    expect(await run(stuck, web())).toMatchObject({ failure: { _tag: "PreviewFailed", message: `${KILN} was asked, but the visits' host was lost: the made-up host went away` } });
    expect(stuck.curled).toHaveLength(1);
  });

  it("is a failed preview, never Unreachable, when its curl ran past its time on the host", async () => {
    const slow = hostOf({ [KILN]: { body: PAGE } }, { curlTimesOut: true });
    expect(await run(slow, web())).toMatchObject({ failure: { _tag: "PreviewFailed", message: expect.stringMatching(new RegExp(`^${KILN} was asked, but the visits' host was lost: ${AT}, curl took longer than`)) } });
    expect(slow.curled).toHaveLength(1);
  });

  it("reads a page whose content type says [timed out] as the page it is", async () => {
    const odd = hostOf({ [KILN]: { type: 'text/html; x="[timed out]"', body: PAGE } });
    expect(await run(odd, web())).toMatchObject({ _tag: "Success", success: { state: "done", preview: { title: "Firing a wood kiln, by hand" } } });
  });

  it("asks for a link's brackets and braces as they are, never as curl's patterns", async () => {
    const asked: string[] = [];
    const site = createServer((req, res) => {
      asked.push(req.url ?? "");
      res.writeHead(200, { "content-type": "text/html" });
      res.end("made up");
    });
    site.listen(0, "127.0.0.1");
    await once(site, "listening");
    const dir = await mkdtemp(join(tmpdir(), "made-up-curl-"));
    try {
      const link = `http://127.0.0.1:${(site.address() as AddressInfo).port}/list?tags[]=clay&p=[1-3]&q={a,b}`;
      const { stdout } = await promisify(execFile)("sh", ["-c", curlCommand(dir, 1, link, {}, PREVIEW_RULES)]);
      expect(curlSaid(stdout)).toMatchObject({ exit: 0, status: 200 });
      expect(asked).toEqual(["/list?tags[]=clay&p=[1-3]&q={a,b}"]);
    } finally {
      site.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
