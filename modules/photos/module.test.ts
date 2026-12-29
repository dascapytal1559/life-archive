// What the photos module must never grow without the captain's word: any way for an export or the public demo to carry
// a picture of his, or a file of one, and any way for an agent to see one but its own door. His camera roll's pictures
// are sensitive (his word of 7 December 2026: server/privacy.ts), so the module offers no table, no calendar row and no
// connector, and at the agents' MCP door two reads: each photo's facts (photos_facts, every key's) and the small
// pictures of exactly the photos he approved (photos_pictures_content, a content read), never one of his Hidden album,
// each call kept in the trail (server/agents.test.ts holds what they answer); its part of the public demo
// is the made-up library's painted stand-ins alone, refusing any folder without that library's marker (the captain's
// "Yes on all three" of 1 December 2026: the public demo shows every module that has made-up data); and it keeps no file
// of a picture: a load and every look at a picture leave the disk as they found it (a load's copy of the library's
// database, which is facts, is gone again as the load ends).

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Context, Effect, serve } from "life-archive/sdk/server.ts";
import definition from "./module.ts";
import { writeMadeUpPhotos } from "./fixtures/madeUp.ts";
import { appleSeconds, writeMadeUpLibrary, type MadeUpAsset } from "./testing/library.ts";
import { PHOTOS_API } from "./wire.ts";
import { photosRoute } from "./server/http.ts";
import { loadOnce } from "./server/loader.ts";
import { PhotoMemory } from "./server/memory.ts";
import { PHOTOS_PRIVACY } from "./server/privacy.ts";
import { DEFAULTS } from "./server/rules.ts";
import { Tickets } from "./server/tickets.ts";
import { standInHelper } from "./testing/helper.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));

describe("the photos module", () => {
  it("offers agents its facts to every key and its pictures through photos_pictures_content alone, a content read, and puts nothing else where they read", () => {
    const agents = definition.agents!({ folder: "/nowhere", calendar: {} } as never);
    expect(agents.tools.map(({ name, access }) => [name, access])).toEqual([["photos_facts", "facts"], ["photos_pictures_content", "content"]]);
    expect(definition.tabs).toBeUndefined();
    expect(definition.events).toBeUndefined();
    expect(definition.connectors).toBeUndefined();
    expect(definition.commands).toBeUndefined();
    expect(definition.database).toBeUndefined();
  });

  it("keeps nothing for the public demo but the made-up library: a folder without its marker, or a server showing another library, is refused", async () => {
    expect(definition.demo?.real).toBeUndefined();
    expect(existsSync(join(HERE, "demo.ts"))).toBe(false);
    const folder = await mkdtemp(join(tmpdir(), "photos-demo-"));
    try {
      const asked: string[] = [];
      const recorder = (index: object) => ({
        folder,
        network: false,
        json: async <T,>(path: string) => (asked.push(path), index as T),
        file: async (path: string) => (asked.push(path), true),
      });
      // No marker: any archive but a testing one. Nothing is asked of its server.
      await expect(definition.demo!.record(recorder({ source: "photos-library" }))).rejects.toThrow(/made-up library alone.*no testing folder's marker/);
      expect(asked).toEqual([]);
      // A marker, but a server showing a Photos library all the same: refused before any picture is asked for.
      await writeMadeUpPhotos(folder, 3);
      await expect(definition.demo!.record(recorder({ source: "photos-library", version: "v1", colour: true, taken: [1, 2, 3] }))).rejects.toThrow(/made-up library alone, and the server showed "photos-library"/);
      expect(asked).toEqual([`${PHOTOS_API}/index`]);
      // The made-up library: its index, colours, atlas page and each small picture, never a photo at full size.
      asked.length = 0;
      await definition.demo!.record(recorder({ source: "made-up", version: "v1", colour: true, taken: [1, 2, 3] }));
      expect(asked).toEqual([
        `${PHOTOS_API}/index`, `${PHOTOS_API}/colours?v=v1`, `${PHOTOS_API}/atlas/0?v=v1`, ...[0, 1, 2].map((slot) => `${PHOTOS_API}/thumb/${slot}?v=v1`),
      ]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("sends nothing of its folder to the NAS", () => {
    expect(definition.backup?.databases).toEqual([]);
    for (const name of ["made-up.json", "thumbs", "photos.sqlite", "atlas", "anything-at-all"]) {
      expect(definition.backup!.exclude!.some((pattern) => matchesGlob(name, pattern)), name).toBe(true);
    }
  });

  it("declares every picture of his camera roll sensitive, his Hidden album's under a rule of its own, a friend's home's coordinates personal and its facts open, and nothing held back", () => {
    expect(definition.privacy).toBe(PHOTOS_PRIVACY);
    expect(PHOTOS_PRIVACY.sensitive).toEqual([expect.stringMatching(/^the pictures and videos of his camera roll .*7 December 2026/), expect.stringMatching(/Hidden album and of Recently Deleted/)]);
    expect(PHOTOS_PRIVACY.sensitiveGuards?.join("\n")).toMatch(/photos_pictures_content.*`content:photos`/);
    expect(PHOTOS_PRIVACY.personal).toEqual([expect.stringMatching(/^for now, the coordinates of someone else's home/)]);
    expect([...(PHOTOS_PRIVACY.personal ?? []), ...(PHOTOS_PRIVACY.open ?? []), ...(PHOTOS_PRIVACY.guards ?? [])].join("\n")).not.toMatch(/photos_pictures\b(?!_content)/);
    expect(PHOTOS_PRIVACY.open?.length).toBeGreaterThan(0);
    expect(PHOTOS_PRIVACY.heldBack).toBeUndefined();
  });
});

describe("a load and the pictures it shows", () => {
  const ASSETS: MadeUpAsset[] = [
    { uuid: "A1000000-0000-4000-8000-000000000001", created: appleSeconds("2023-05-06T07:00:00Z"), lat: -33.87, lon: 151.21, place: "Sydney", make: "Apple", model: "iPhone 15" },
    { uuid: "A2000000-0000-4000-8000-000000000002", created: appleSeconds("2023-05-07T07:00:00Z"), favourite: true },
    { uuid: "A3000000-0000-4000-8000-000000000003", created: appleSeconds("2023-05-08T07:00:00Z"), kind: 1 },
    { uuid: "A4000000-0000-4000-8000-000000000004", created: appleSeconds("2023-05-09T07:00:00Z"), savedBy: "net.whatsapp.WhatsApp" },
  ];
  const env = { HOME: process.env.HOME, LIFE_ARCHIVE_DATA: process.env.LIFE_ARCHIVE_DATA, TMPDIR: process.env.TMPDIR };
  let root: string, library: string, watched: string[], server: Server, port: number;
  const memory = new PhotoMemory();
  const tickets = new Tickets();

  /** Every file under `folder`, with its size and when it last changed. */
  async function filesIn(folder: string): Promise<string[]> {
    const files: string[] = [];
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name), info = await stat(path);
      files.push(`${path.slice(folder.length)} ${entry.isDirectory() ? "dir" : info.size} ${info.mtimeMs}`);
    }
    return files.sort();
  }

  function call(path: string, options: { method?: string; headers?: Record<string, string> } = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on("error", reject);
      req.end();
    });
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "photos-module-test-"));
    library = join(root, "Made-up.photoslibrary");
    await writeMadeUpLibrary(library, ASSETS);
    watched = ["home", "data", "tmp"].map((name) => join(root, name));
    for (const folder of watched) await mkdir(folder);
    [process.env.HOME, process.env.LIFE_ARCHIVE_DATA, process.env.TMPDIR] = watched;
    const route = photosRoute(memory, tickets, { record: () => {} }, async () => ({ bytes: Buffer.from("a photo at full size"), permission: "allowed" }));
    server = createServer(serve(Context.empty(), route));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise((resolve) => server?.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  it("leaves no file anywhere: not in the home folder, the data folder, the temporary folder or the library", async () => {
    const libraryBefore = await filesIn(library);
    // The load's copy of the database goes into the temporary folder (watched here), and is gone again as it ends.
    const app = standInHelper(() => `http://127.0.0.1:${port}`, library);
    const report = await Effect.runPromise(loadOnce({ memory, tickets, settings: () => ({ library, show: DEFAULTS, colour: true }), unready: () => null, launch: app.launch }));
    expect(report).toMatchObject({ seen: 4, shown: 3, loaded: 3, read: 3 });
    const version = (JSON.parse((await call(`${PHOTOS_API}/index`)).body.toString()) as { version: string }).version;
    for (const path of ["index", "colours", "atlas/0", "thumb/0", "thumb/1", "thumb/2", "full/0"]) {
      const answer = await call(`${PHOTOS_API}/${path}?v=${version}`);
      expect(answer.status, path).toBe(200);
      expect(answer.body.length, path).toBeGreaterThan(0);
    }
    for (const folder of watched) expect(await filesIn(folder), folder).toEqual([]);
    expect(await filesIn(library)).toEqual(libraryBefore);
  });
});
