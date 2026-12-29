// The console as a phone's home-screen app (viewer/app.webmanifest; docs/console.md's "The shell"): the html the server
// sends at every one of the console's addresses names the manifest, through the server's door (archive/server.ts) and
// the one Vite it starts (vite.ts); the manifest's scope is VIEWER_BASE/, so every page of the console's and every
// module's page under MODULE_PAGES stays in the app with no browser bar, and the icons it and the html name are served.

import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MODULE_PAGES, VIEWER_BASE } from "../viewer/wire.ts";
import { archiveServer } from "./archive/server.ts";
import { sendJson } from "./jsonApi.ts";
import { startVite } from "./vite.ts";

interface Manifest {
  id: string;
  name: string;
  start_url: string;
  scope: string;
  display: string;
  icons: { src: string; sizes: string; type: string }[];
}

/** The `href` of the html's one `<link rel="…">`, or why there is not one. */
function linked(html: string, rel: string): string {
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => tag.includes(`rel="${rel}"`));
  expect(links, `one <link rel="${rel}">`).toHaveLength(1);
  return /href="([^"]+)"/.exec(links[0]!)![1]!;
}

/** A PNG's width and height, from its IHDR. */
const pngSize = (bytes: Buffer): string => `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;

describe("the console as a home-screen app", { timeout: 60_000 }, () => {
  let scratch: string;
  let vite: ViteDevServer;
  let close: () => Promise<unknown>;
  let base: string;

  beforeAll(async () => {
    scratch = await mkdtemp(join(tmpdir(), "life-archive-app-manifest-"));
    const started = await startVite({ server: false, hosts: [], pages: [], folder: scratch }, {
      cacheDir: join(scratch, "cache"),
      logLevel: "silent",
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    if (started instanceof Error) throw started;
    vite = started;
    const server = archiveServer({
      hosts: [],
      viewer: { api: async (_req, res) => sendJson(res, 404, { error: "no API here" }), page: (req, res) => vite.middlewares(req, res), consolePages: ["garden"] },
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise((resolve) => server.close(resolve));
  });

  afterAll(async () => {
    await vite?.close();
    await close?.();
    await rm(scratch, { recursive: true, force: true });
  });

  const get = async (path: string, type: RegExp): Promise<Response> => {
    const answer = await fetch(`${base}${path}`);
    expect([path, answer.status]).toEqual([path, 200]);
    expect(answer.headers.get("content-type")).toMatch(type);
    return answer;
  };

  it("is named by the console's html at each of its addresses, the same manifest from every depth", async () => {
    const hrefs = new Set<string>();
    for (const path of [`${VIEWER_BASE}/`, `${VIEWER_BASE}/events`, `${VIEWER_BASE}/events/tables`, `${VIEWER_BASE}/garden`]) {
      hrefs.add(linked(await (await get(path, /text\/html/)).text(), "manifest"));
    }
    expect([...hrefs]).toEqual([`${VIEWER_BASE}/app.webmanifest`]);
  });

  it("keeps every page under VIEWER_BASE/ in one app, opening at the console's home", async () => {
    const manifest = (await (await get(`${VIEWER_BASE}/app.webmanifest`, /^application\/manifest\+json/)).json()) as Manifest;
    expect(manifest).toMatchObject({ id: `${VIEWER_BASE}/`, start_url: `${VIEWER_BASE}/`, scope: `${VIEWER_BASE}/`, display: "standalone", name: "Life archive" });
    // A module's own page (a made-up garden's) is under it too.
    expect(`${MODULE_PAGES}/garden/`.startsWith(manifest.scope)).toBe(true);
    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      expect(pngSize(Buffer.from(await (await get(icon.src, /^image\/png/)).arrayBuffer()))).toBe(icon.sizes);
    }
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(["192x192", "512x512"]);
  });

  it("names the 180 px icon iOS puts on the home screen", async () => {
    const html = await (await get(`${VIEWER_BASE}/events`, /text\/html/)).text();
    const href = linked(html, "apple-touch-icon");
    expect(href).toBe(`${VIEWER_BASE}/apple-touch-icon.png`);
    expect(pngSize(Buffer.from(await (await get(href, /^image\/png/)).arrayBuffer()))).toBe("180x180");
  });

  it("names the browser's icons, the mark as an SVG and as a 32 px PNG, and serves them", async () => {
    const html = await (await get(`${VIEWER_BASE}/events`, /text\/html/)).text();
    const icons = [...html.matchAll(/<link\b[^>]*rel="icon"[^>]*>/g)].map(([tag]) => /href="([^"]+)"/.exec(tag)![1]!);
    expect(icons).toEqual([`${VIEWER_BASE}/favicon-32.png`, `${VIEWER_BASE}/favicon.svg`]);
    expect(pngSize(Buffer.from(await (await get(icons[0]!, /^image\/png/)).arrayBuffer()))).toBe("32x32");
    await get(icons[1]!, /^image\/svg\+xml/);
  });
});
