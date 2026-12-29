// The attached photos' routes (http.ts) over a folder of the test's own with the module's made-up photos
// (fixtures/photos.ts): a day's and an entry's photos as facts; each picture, its smaller version and its original
// byte for byte, answered to the archive's own page alone, never kept by a browser, and kept in the trail of content
// reads before it is answered; a request from another site's page, or one that does not say it comes from the
// archive's own, is refused a picture.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, Context, dayKey, serve } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { writeMadeUpPhotos } from "../fixtures/photos.ts";
import entryPhotosModule from "../module.ts";
import { ENTRY_PHOTOS_API, type PhotosAnswer } from "../wire.ts";
import { entryPhotosRoute, SMALL_EDGE } from "./http.ts";
import { photoStore } from "./store.ts";

const NOW = Date.parse("2026-12-05T01:00:00Z");

let root: string;
let life: TestingLifeArchive;
let server: Server;
let port: number;
const trail: Array<{ what: string; scope: Record<string, unknown> }> = [];
// The made-up journal's day, as the fixture attaches to it (the date before today's).
const day = addDays(dayKey(NOW), -1);

interface Answer { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }
function call(path: string, headers: Record<string, string> = { "sec-fetch-site": "same-origin" }, method = "GET"): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-entry-photos-http-"));
  life = await testingLifeArchive(root, entryPhotosModule);
  await writeMadeUpPhotos(root, life.module.db!, NOW);
  const store = photoStore(life.module.db!, root, life.module.context.calendar);
  const record = { record: (read: { what: string; scope: unknown }) => void trail.push({ what: read.what, scope: read.scope as Record<string, unknown> }) };
  server = createServer(serve(Context.empty(), entryPhotosRoute(store, record)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  life.close();
  await rm(root, { recursive: true, force: true });
});

describe("the attached photos' routes", () => {
  it("answer a day's photos as facts, the made-up breakfast (with its caption) and dinner (with none), with when their files say they were taken", async () => {
    const answer = await call(`${ENTRY_PHOTOS_API}/day?day=${day}`);
    expect(answer.status).toBe(200);
    const { photos } = JSON.parse(answer.body.toString("utf8")) as PhotosAnswer;
    expect(photos.map((p) => [p.id, p.name, p.caption, p.type, p.attachedBy, p.to])).toEqual([
      [1, "IMG_0101.jpg", "Breakfast", "image/jpeg", "testing-data", { day }],
      [2, "IMG_0107.jpg", null, "image/jpeg", "testing-data", { day }],
    ]);
    expect(photos[0]!.takenAt).toMatch(new RegExp(`^${day}T08:12:00`));
    expect(JSON.parse((await call(`${ENTRY_PHOTOS_API}/entry?module=logbook&origin=logbook&native_id=entry%2F1`)).body.toString("utf8"))).toEqual({ photos: [] });
    expect((await call(`${ENTRY_PHOTOS_API}/day?day=yesterday`)).status).toBe(400);
  });

  it("answer a photo's original byte for byte and a smaller version of it, never kept by a browser, each kept in the trail first", async () => {
    trail.length = 0;
    const full = await call(`${ENTRY_PHOTOS_API}/full/1`);
    expect(full.status).toBe(200);
    expect(full.headers["content-type"]).toBe("image/jpeg");
    expect(full.headers["cache-control"]).toBe("no-store");
    expect(full.headers["content-disposition"]).toContain('filename="IMG_0101.jpg"');
    const [file] = (life.module.db!.prepare("SELECT file FROM photo WHERE id = 1").all() as Array<{ file: string }>).map((row) => row.file);
    expect(full.body.equals(await readFile(join(root, "modules", "entry-photos", file!)))).toBe(true);
    const small = await call(`${ENTRY_PHOTOS_API}/small/2`, { "sec-fetch-site": "none" });
    expect(small.status).toBe(200);
    expect(small.headers["cache-control"]).toBe("no-store");
    const meta = await sharp(small.body).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBe(SMALL_EDGE);
    expect(trail).toEqual([
      { what: "entry-photos-full", scope: { photo: 1 } },
      { what: "entry-photos-small", scope: { photo: 2 } },
    ]);
  });

  it("refuse a picture to another site's page and to what does not say it is the archive's own page, and keep nothing of it", async () => {
    trail.length = 0;
    expect((await call(`${ENTRY_PHOTOS_API}/full/1`, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await call(`${ENTRY_PHOTOS_API}/full/1`, { "sec-fetch-site": "same-origin", origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await call(`${ENTRY_PHOTOS_API}/small/1`, {})).status).toBe(403);
    expect(trail).toEqual([]);
    expect((await call(`${ENTRY_PHOTOS_API}/full/99`)).status).toBe(404);
    expect((await call(`${ENTRY_PHOTOS_API}/day?day=${day}`, {}, "POST")).status).toBe(405);
  });
});
