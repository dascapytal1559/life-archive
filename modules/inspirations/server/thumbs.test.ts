// The map's small pictures (thumbs.ts, and mapHttp.ts's /map/thumbs and /map/atlas): each kept picture made into a
// square WebP at two sizes once, kept on disk by its hash, and the map's tiles gathered into atlas pages, on a made-up
// archive of the test's own. Every item and picture is made up (striped PNGs drawn here).

import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { Context, Effect } from "effect";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Ai } from "life-archive/sdk/server.ts";
import { serve } from "life-archive/sdk/testing.ts";
import { stripesPng } from "../fixtures/inspirations.ts";
import { MAP_API, type MapAnswer } from "../mapWire.ts";
import { wordsEmbedder, type WordsEmbedder } from "../testing/embedder.ts";
import { newTestInspirations, type TestInspirations } from "../testing/open.ts";
import { Embedder } from "./embedder.ts";
import { keepFile } from "./files.ts";
import { inspirationsRoute } from "./http.ts";
import { recordMap } from "./mapDemo.ts";
import { clusterOnce, embedOnce, type MapKept } from "./mapWork.ts";
import { ATLAS_COLUMNS, ATLAS_PER_PAGE, atlasKey, atlasOf, atlasPages, THUMB_SIZES, thumbOf, thumbPath } from "./thumbs.ts";

const NOW = Date.parse("2026-11-14T09:00:00+11:00");

let opened: TestInspirations & { remove(): Promise<void> };

beforeEach(async () => {
  opened = await newTestInspirations("thumbs");
});

afterEach(async () => {
  await opened.remove();
});

/** Keeps a made-up picture (a striped PNG, or bytes that are no picture at all) and says where. */
async function picture(colours: Array<[number, number, number]> | "broken", width = 400, height = 300) {
  const bytes = colours === "broken" ? Buffer.from("not a picture at all") : stripesPng(width, height, colours);
  return keepFile(opened.folder, Readable.from([bytes]), "picture.png", "image/png");
}

describe("a thumbnail", () => {
  it("is the picture cut to a square at its size, with rounded corners, kept by its hash and made once", async () => {
    const kept = await picture([[200, 120, 40], [20, 40, 90]]);
    const made = await thumbOf(opened.folder, kept, "close");
    expect(made).toBe(join(opened.folder, thumbPath(kept.sha256, "close")));
    expect(made).toMatch(new RegExp(`thumbs/close-v\\d+/${kept.sha256.slice(0, 2)}/${kept.sha256}\\.webp$`));
    const meta = await sharp(made!).metadata();
    expect(meta).toMatchObject({ format: "webp", width: THUMB_SIZES.close, height: THUMB_SIZES.close, hasAlpha: true });
    // A corner is see-through, the middle is not.
    const { data, info } = await sharp(made!).raw().toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3]!;
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(info.width >> 1, info.height >> 1)).toBe(255);
    // Asked again, it is the same file, not made again.
    const before = (await stat(made!)).mtimeMs;
    expect(await thumbOf(opened.folder, kept, "close")).toBe(made);
    expect((await stat(made!)).mtimeMs).toBe(before);
    const tile = await thumbOf(opened.folder, kept, "tile");
    expect(await sharp(tile!).metadata()).toMatchObject({ width: THUMB_SIZES.tile, height: THUMB_SIZES.tile });
  });

  it("asked for twice at once is made once, and nothing half-written is left beside it", async () => {
    const kept = await picture([[10, 200, 90], [240, 240, 240]]);
    const [a, b] = await Promise.all([thumbOf(opened.folder, kept, "close"), thumbOf(opened.folder, kept, "close")]);
    expect(a).toBe(b);
    expect(await readdir(join(a!, ".."))).toEqual([`${kept.sha256}.webp`]);
  });

  it("is null for a picture that cannot be read, and nothing is kept for it", async () => {
    const kept = await picture("broken");
    expect(await thumbOf(opened.folder, kept, "tile")).toBeNull();
    expect(await readdir(join(opened.folder, "thumbs", "tile-v1", kept.sha256.slice(0, 2)))).toEqual([]);
  });
});

describe("the atlas", () => {
  it("puts the pictured items in pages, by item, each page keyed by the pictures in it", () => {
    const pictured = Array.from({ length: ATLAS_PER_PAGE + 3 }, (_, i) => ({ item: 1000 - i, sha256: `${String(i).padStart(4, "0")}`.repeat(16) }));
    const { pages, tile } = atlasPages(pictured);
    expect(pages.map((page) => page.items.length)).toEqual([ATLAS_PER_PAGE, 3]);
    // By item: the smallest number first.
    expect(pages[0]!.items[0]).toBe(1000 - ATLAS_PER_PAGE - 2);
    expect(tile.get(1000 - ATLAS_PER_PAGE - 2)).toBe(0);
    expect(tile.get(1000)).toBe(ATLAS_PER_PAGE + 2);
    // A page's key changes when its pictures do, and the other pages' do not.
    const changed = atlasPages(pictured.map((one) => (one.item === 1000 ? { ...one, sha256: "f".repeat(64) } : one)));
    expect(changed.pages[0]!.key).toBe(pages[0]!.key);
    expect(changed.pages[1]!.key).not.toBe(pages[1]!.key);
    expect(atlasKey([])).toMatch(/^[0-9a-f]{16}$/);
  });

  it("is a picture of its tiles, ATLAS_COLUMNS to a row, a picture that cannot be read left empty; its older pictures go", async () => {
    const sources = [await picture([[255, 0, 0], [255, 0, 0]]), await picture("broken"), await picture([[0, 0, 255], [0, 0, 255]])];
    const made = await atlasOf(opened.folder, "real", 0, sources);
    const side = THUMB_SIZES.tile;
    const { data, info } = await sharp(made).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: ATLAS_COLUMNS * side, height: side });
    const at = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4));
    const middle = side >> 1;
    expect(at(middle, middle)[0]).toBeGreaterThan(200); // red
    expect(at(side + middle, middle)[3]).toBe(0); // the broken one, empty
    expect(at(2 * side + middle, middle)[2]).toBeGreaterThan(200); // blue
    const again = await atlasOf(opened.folder, "real", 0, sources.slice(0, 1));
    expect(again).not.toBe(made);
    expect(await readdir(join(made, ".."))).toEqual([again.split("/").at(-1)]);
  });

  it("is not written while a tile failed for a reason of this Mac's own, and is whole once it can be made", async () => {
    const sources = [await picture([[255, 0, 0], [255, 0, 0]])];
    // A file where the tiles' folder goes: making the tile fails as a full disk or too many open files would.
    const tiles = join(opened.folder, thumbPath(sources[0]!.sha256, "tile"), "..");
    await mkdir(join(tiles, ".."), { recursive: true });
    await writeFile(tiles, "in the way");
    await expect(atlasOf(opened.folder, "real", 0, sources)).rejects.toThrow();
    expect(await readdir(join(opened.folder, "thumbs"))).not.toContain("atlas-v1");
    await rm(tiles);
    const made = await atlasOf(opened.folder, "real", 0, sources);
    const { data, info } = await sharp(made).raw().toBuffer({ resolveWithObject: true });
    const middle = THUMB_SIZES.tile >> 1;
    expect(data[(middle * info.width + middle) * 4]).toBeGreaterThan(200);
  });
});

describe("the routes", () => {
  let server: Server;
  let port: number;
  let embedder: WordsEmbedder;
  const ai: Ai = {
    model: "made-up-model",
    ask: async (question) =>
      JSON.stringify({ clusters: [...question.prompt.matchAll(/Cluster (\d+) \(/g)].map(([, n]) => ({ n: Number(n), name: `neighbourhood ${n}`, blurb: "" })) }),
  };

  beforeEach(async () => {
    const titles = ["Rain on the tram window", "Rain on a cosy window seat", "Neon street at night", "Neon signs at night"];
    for (const [n, title] of titles.entries()) {
      const files = n < 3 ? [await picture([[n * 60, 100, 200 - n * 50], [240, 240, 240]])] : [];
      const { id } = opened.part.store.capture({ link: `https://blog.example.com/${n}`, files, caption: "", title, description: null, origin: "cli", savedAt: NOW, now: NOW });
      opened.part.store.setPreview(id, "done");
    }
    embedder = wordsEmbedder();
    const kept: MapKept = { map: opened.part.map, folder: opened.folder };
    while ((await Effect.runPromise(embedOnce(kept, embedder, "real") as Effect.Effect<number>)) > 0);
    await Effect.runPromise(clusterOnce(kept, ai, embedder, "real") as Effect.Effect<unknown>);
    const handler = serve(Context.make(Embedder, embedder), inspirationsRoute(opened.part, opened.folder));
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const get = (path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, method: "GET", path: `/life-archive/api/inspirations/map${path}`, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on("error", reject);
      req.end();
    });

  it("give each pictured point its picture's version and its place in the atlas, and the atlas its pages", async () => {
    const answer = JSON.parse((await get("")).body.toString()) as MapAnswer;
    const pictured = answer.points.filter((p) => p.thumb !== null).sort((a, b) => a.item - b.item);
    expect(pictured.map((p) => p.tile)).toEqual([0, 1, 2]);
    expect(answer.points.find((p) => p.name === "Neon signs at night")).toMatchObject({ thumb: null, tile: null, form: "article" });
    expect(answer.atlas).toMatchObject({ cell: THUMB_SIZES.tile, columns: ATLAS_COLUMNS, perPage: ATLAS_PER_PAGE });
    expect(answer.atlas!.pages).toHaveLength(1);
    const madeUp = JSON.parse((await get("?set=made-up")).body.toString()) as MapAnswer;
    expect(madeUp.atlas).toBeNull();
  });

  it("serve a thumbnail as WebP, kept for good when asked for at its version, a 304 when the browser has it", async () => {
    const answer = JSON.parse((await get("")).body.toString()) as MapAnswer;
    const point = answer.points.find((p) => p.thumb !== null)!;
    const asked = await get(`/thumbs/${point.item}?v=${point.thumb}`);
    expect(asked.status).toBe(200);
    expect(asked.headers["content-type"]).toBe("image/webp");
    expect(asked.headers["cache-control"]).toMatch(/immutable/);
    expect(await sharp(asked.body).metadata()).toMatchObject({ width: THUMB_SIZES.close, height: THUMB_SIZES.close });
    const small = await get(`/thumbs/${point.item}?size=tile`);
    expect(small.headers["cache-control"]).toBe("private, no-cache");
    expect(await sharp(small.body).metadata()).toMatchObject({ width: THUMB_SIZES.tile });
    expect((await get(`/thumbs/${point.item}?size=tile`, { "if-none-match": String(small.headers.etag) })).status).toBe(304);
    expect((await get(`/thumbs/${point.item}?size=huge`)).status).toBe(400);
    const bare = answer.points.find((p) => p.thumb === null)!;
    expect((await get(`/thumbs/${bare.item}`)).status).toBe(404);
    expect((await get(`/thumbs/1?set=made-up`)).status).toBe(404);
  });

  it("serve an atlas page at its key, and 404 once its pictures have changed", async () => {
    const answer = JSON.parse((await get("")).body.toString()) as MapAnswer;
    const page = await get(`/atlas/0?key=${answer.atlas!.pages[0]}`);
    expect(page.status).toBe(200);
    expect(page.headers["cache-control"]).toMatch(/immutable/);
    expect(await sharp(page.body).metadata()).toMatchObject({ format: "webp", width: ATLAS_COLUMNS * THUMB_SIZES.tile, height: THUMB_SIZES.tile });
    expect((await get(`/atlas/0?key=0000000000000000`)).status).toBe(404);
    expect((await get(`/atlas/1?key=${answer.atlas!.pages[0]}`)).status).toBe(404);
  });

  it("give the demo every picture the map names: each atlas page and each pictured item's close-up, none for the made-up set", async () => {
    const files = new Map<string, number>();
    await recordMap({
      json: async <T>(path: string) => JSON.parse((await get(path.slice(MAP_API.length))).body.toString()) as T,
      file: async (path) => {
        const { status, body } = await get(path.slice(MAP_API.length));
        if (status !== 200) return false;
        files.set(path.split("?")[0]!, (await sharp(body).metadata()).width!);
        return true;
      },
    });
    const answer = JSON.parse((await get("")).body.toString()) as MapAnswer;
    const pictured = answer.points.filter((p) => p.thumb !== null).map((p) => p.item);
    expect(pictured).toHaveLength(3);
    expect(Object.fromEntries(files)).toEqual({
      [`${MAP_API}/atlas/0`]: ATLAS_COLUMNS * THUMB_SIZES.tile,
      ...Object.fromEntries(pictured.map((item) => [`${MAP_API}/thumbs/${item}`, THUMB_SIZES.close])),
    });
  });

  it("refuse to build a demo without a picture the map names", async () => {
    const recorder = { json: async <T>(path: string) => JSON.parse((await get(path.slice(MAP_API.length))).body.toString()) as T, file: async () => false };
    await expect(recordMap(recorder)).rejects.toThrow(`the map names ${MAP_API}/`);
  });
});
