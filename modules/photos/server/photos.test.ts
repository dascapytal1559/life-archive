import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendarDayOf, Context, Effect, serve } from "life-archive/sdk/server.ts";
import { showMadeUp } from "../fixtures/madeUp.ts";
import { standInHelper } from "../testing/helper.ts";
import { appleSeconds, thumbnailFile, writeMadeUpLibrary, type MadeUpAsset } from "../testing/library.ts";
import { ATLAS_COLUMNS, PHOTOS_API, TILE, TILE_BYTES, type PhotosIndex } from "../wire.ts";
import { photosRoute } from "./http.ts";
import { LibraryUnreadable, readAssets, readFacts } from "./library.ts";
import { loadOnce, splitBatch } from "./loader.ts";
import { PhotoMemory, type LoadedPhoto } from "./memory.ts";
import { DEFAULTS, leftOutBy, ownPhoto, sourceWord } from "./rules.ts";
import { atlasJpeg, meanColour, picturesOf } from "./thumbs.ts";
import { Tickets, type HelperOrder } from "./tickets.ts";

// A made-up library: two photographs of the owner's own, one of each thing a rule speaks of, and a chat and a social
// save by another edition or an extension of the app.
const ASSETS: MadeUpAsset[] = [
  { uuid: "A0000000-0000-4000-8000-000000000001", created: appleSeconds("2024-03-02T01:30:00Z"), lat: -41.29, lon: 174.78, zoneSeconds: 46800, make: "Apple", model: "iPhone 12 mini", place: "Wellington", savedBy: "com.apple.camera", favourite: true, fileName: "IMG_0412.HEIC", fileBytes: 2_045_297 },
  { uuid: "B0000000-0000-4000-8000-000000000002", created: appleSeconds("2021-07-10T09:00:00Z"), subtype: 2 },
  { uuid: "C0000000-0000-4000-8000-000000000003", created: appleSeconds("2022-01-01T00:00:00Z"), screenshot: true, savedBy: "com.apple.springboard" },
  { uuid: "D0000000-0000-4000-8000-000000000004", created: appleSeconds("2022-02-01T00:00:00Z"), savedBy: "net.whatsapp.WhatsApp" },
  { uuid: "E0000000-0000-4000-8000-000000000005", created: appleSeconds("2022-03-01T00:00:00Z"), savedBy: "com.burbn.instagram" },
  { uuid: "F0000000-0000-4000-8000-000000000006", created: appleSeconds("2022-04-01T00:00:00Z"), hidden: true },
  { uuid: "10000000-0000-4000-8000-000000000007", created: appleSeconds("2022-05-01T00:00:00Z"), savedType: 12 },
  { uuid: "20000000-0000-4000-8000-000000000008", created: appleSeconds("2022-06-01T00:00:00Z"), kind: 1, edited: 700000000 },
  { uuid: "30000000-0000-4000-8000-000000000009", created: appleSeconds("2022-07-01T00:00:00Z"), savedBy: "com.apple.sharingd", thumbnail: false },
  { uuid: "40000000-0000-4000-8000-00000000000A", created: appleSeconds("2022-08-01T00:00:00Z"), trashed: true },
  { uuid: "50000000-0000-4000-8000-00000000000B", created: appleSeconds("2022-09-01T00:00:00Z"), unseen: true },
  { uuid: "60000000-0000-4000-8000-00000000000C", created: appleSeconds("2022-10-01T00:00:00Z"), savedBy: "net.whatsapp.WhatsAppSMB" },
  { uuid: "70000000-0000-4000-8000-00000000000D", created: appleSeconds("2022-11-01T00:00:00Z"), savedBy: "com.burbn.instagram.shareextension" },
];

let work: string;
let library: string;
let server: Server;
let port: number;
const memory = new PhotoMemory();
const tickets = new Tickets();
const trail: Array<{ what: string; scope: Record<string, unknown> }> = [];
const orders: HelperOrder[] = [];

interface Answer { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }
function call(path: string, options: { method?: string; headers?: Record<string, string>; body?: Buffer } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end(options.body);
  });
}
const base = () => `http://127.0.0.1:${port}`;

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "photos-test-"));
  library = join(work, "Made-up.photoslibrary");
  await writeMadeUpLibrary(library, ASSETS);
  const record = { record: (read: { what: string; scope: unknown }) => { trail.push({ what: read.what, scope: read.scope as Record<string, unknown> }); } };
  const route = photosRoute(memory, tickets, record, async (order) => { orders.push(order); return { bytes: Buffer.from("a photo at full size"), permission: "allowed" }; });
  server = createServer(serve(Context.empty(), route));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(work, { recursive: true, force: true });
});

describe("reading the library", () => {
  it("reads each item's facts from the copy of the database, oldest first, and leaves out what the library does not show", async () => {
    const copy = join(work, "copy");
    await mkdir(copy);
    await copyFile(join(library, "database", "Photos.sqlite"), join(copy, "Photos.sqlite"));
    const assets = readFacts(copy);
    expect(assets.map((a) => a.uuid.slice(0, 1))).toEqual(["B", "C", "D", "E", "F", "1", "2", "3", "6", "7", "A"]); // not the binned one, nor the unseen part
    const own = assets.at(-1)!;
    expect(own).toMatchObject({ taken: Date.parse("2024-03-02T01:30:00Z"), zone: 780, lat: -41.29, lon: 174.78, kind: "photo", favourite: true, camera: "iPhone 12 mini", place: "Wellington", savedBy: "com.apple.camera", fileName: "IMG_0412.HEIC", fileBytes: 2_045_297 });
    expect(assets[0]).toMatchObject({ kind: "live", lat: null, lon: null, zone: null, camera: null, place: null, savedBy: null, edited: null, fileName: null, fileBytes: null });
    expect(assets.find((a) => a.uuid.startsWith("2"))).toMatchObject({ kind: "video", edited: 700000000 });
    expect(assets.find((a) => a.uuid.startsWith("1"))!.sharedWithYou).toBe(true);
  });

  it("says which column is missing of a database laid out another way, and that there is no library where there is none", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE ZASSET (Z_PK INTEGER, ZUUID TEXT)");
    expect(() => readAssets(db)).toThrow(/ZASSET has no ZDATECREATED/);
    db.close();
    expect(() => readFacts(join(work, "no-copy-here"))).toThrow(LibraryUnreadable);
  });
});

describe("the rules", () => {
  const asset = { uuid: "x", taken: 0, zone: null, lat: null, lon: null, kind: "photo", width: 1, height: 1, favourite: false, hidden: false, screenshot: false, savedBy: null, sharedWithYou: false, camera: null, place: null, edited: null, fileName: null, fileBytes: null } as const;
  it("leave out screenshots, what chat and social apps saved, and what is hidden, until the settings say otherwise", () => {
    expect(leftOutBy(asset, DEFAULTS)).toBeNull();
    expect(leftOutBy({ ...asset, screenshot: true }, DEFAULTS)).toBe("screenshots");
    expect(leftOutBy({ ...asset, savedBy: "com.facebook.Messenger" }, DEFAULTS)).toBe("savedByChat");
    expect(leftOutBy({ ...asset, sharedWithYou: true }, DEFAULTS)).toBe("savedByChat");
    expect(leftOutBy({ ...asset, savedBy: "com.atebits.Tweetie2" }, DEFAULTS)).toBe("savedBySocial");
    for (const savedBy of ["net.whatsapp.WhatsAppSMB", "net.whatsapp.WhatsApp.ShareExtension", "com.apple.MobileSMS.notification", "NET.WHATSAPP.WHATSAPP"]) {
      expect(leftOutBy({ ...asset, savedBy }, DEFAULTS), savedBy).toBe("savedByChat");
    }
    for (const savedBy of ["com.burbn.instagram.shareextension", "com.facebook.Facebook.ShareExtension", "COM.ATEBITS.TWEETIE2"]) {
      expect(leftOutBy({ ...asset, savedBy }, DEFAULTS), savedBy).toBe("savedBySocial");
    }
    expect(leftOutBy({ ...asset, savedBy: "net.whatsapp" }, DEFAULTS)).toBeNull();
    // An app whose id merely begins with a listed one is another app.
    for (const savedBy of ["jp.naver.linecamera", "net.whatsapp.WhatsAppX", "com.burbn.instagramish"]) expect(leftOutBy({ ...asset, savedBy }, DEFAULTS), savedBy).toBeNull();
    expect(leftOutBy({ ...asset, savedBy: "com.apple.camera" }, DEFAULTS)).toBeNull();
    expect(leftOutBy({ ...asset, hidden: true }, DEFAULTS)).toBe("hidden");
    expect(leftOutBy({ ...asset, kind: "video" }, DEFAULTS)).toBeNull();
    expect(leftOutBy({ ...asset, kind: "video" }, { ...DEFAULTS, videos: false })).toBe("videos");
    expect(leftOutBy({ ...asset, screenshot: true }, { ...DEFAULTS, screenshots: true })).toBeNull();
    // What the page may be set to show is not his own photograph: its place is not where he was.
    const all = { screenshots: true, savedByChat: true, savedBySocial: true, hidden: true, videos: true };
    for (const kept of [{ hidden: true }, { screenshot: true }, { sharedWithYou: true }, { savedBy: "net.whatsapp.WhatsApp" }, { savedBy: "com.burbn.instagram" }]) {
      expect(leftOutBy({ ...asset, ...kept }, all)).toBeNull();
      expect(ownPhoto({ ...asset, ...kept }), JSON.stringify(kept)).toBe(false);
    }
    expect([ownPhoto(asset), ownPhoto({ ...asset, kind: "video" })]).toEqual([true, true]);
  });
  it("name what saved a photo when it was not the camera", () => {
    expect(sourceWord("com.apple.camera")).toBeNull();
    expect(sourceWord("com.apple.sharingd")).toBe("AirDrop");
    expect(sourceWord("com.adobe.PSMobile")).toBe("PSMobile");
  });
});

describe("pictures", () => {
  it("makes a tile and a small picture of a picture, a colour of a tile, and an atlas page of tiles", async () => {
    const { tile, thumb } = await picturesOf(thumbnailFile(library, ASSETS[0]!.uuid));
    expect(tile.length).toBe(TILE_BYTES);
    expect(thumb.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8])); // a JPEG
    const red = Buffer.alloc(TILE_BYTES);
    for (let i = 0; i < TILE_BYTES; i += 3) red[i] = 200;
    expect(meanColour(red)).toEqual([200, 0, 0]);
    const page = await atlasJpeg([red, tile], 0);
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(page).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([ATLAS_COLUMNS * TILE, ATLAS_COLUMNS * TILE]);
    // The first tile is the red one; the place past the last photo is black.
    expect(data[0]).toBeGreaterThan(170);
    expect(data[(TILE * 4) * 3]).toBeLessThan(20);
  });
  it("reads a batch the app handed over, a picture (or none) for each photo asked for, and refuses one that is not whole", () => {
    const part = (bytes: string) => { const length = Buffer.alloc(4); length.writeUInt32BE(bytes.length); return Buffer.concat([length, Buffer.from(bytes)]); };
    const body = Buffer.concat([part("abc"), part(""), part("de")]);
    expect(splitBatch(body, 3).map((one) => one.toString())).toEqual(["abc", "", "de"]);
    expect(() => splitBatch(body.subarray(0, body.length - 1), 3)).toThrow(/runs past its end/);
    expect(() => splitBatch(body, 4)).toThrow(/held 3 of the 4/);
    expect(() => splitBatch(body, 2)).toThrow(/more than the pictures asked for/);
  });
});

describe("a load, and what the page is answered", () => {
  it("loads the photos the rules show through the app, keeps no file, and keeps no read in the trail", async () => {
    const root = join(work, "runs");
    await mkdir(root);
    const app = standInHelper(base, library);
    const report = await Effect.runPromise(loadOnce({ memory, tickets, settings: () => ({ library, show: DEFAULTS, colour: true }), unready: () => null, launch: app.launch, workRoot: root }));
    expect(report).toMatchObject({ seen: 11, shown: 4, loaded: 3, read: 3, kept: 0, failed: 0, changed: true, leftOut: { screenshots: 1, savedByChat: 3, savedBySocial: 2, hidden: 1, videos: 0, noThumbnail: 1 } });
    expect(await Promise.all(app.runs)).toEqual(["done"]);
    // Only the photos the rules show were asked for, as PhotoKit names them.
    expect(app.asked.flat().sort()).toEqual(["20000000-0000-4000-8000-000000000008/L0/001", "30000000-0000-4000-8000-000000000009/L0/001", "A0000000-0000-4000-8000-000000000001/L0/001", "B0000000-0000-4000-8000-000000000002/L0/001"]);
    expect(await readdir(root)).toEqual([]);
    const index = JSON.parse((await call(`${PHOTOS_API}/index`)).body.toString()) as PhotosIndex;
    expect(index.source).toBe("photos-library");
    expect(index.taken).toHaveLength(3);
    expect(index.taken).toEqual([...index.taken].sort((a, b) => a - b));
    expect(index.places).toEqual(["Wellington"]);
    expect(index.cameras).toEqual(["iPhone 12 mini"]);
    expect(index.leftOut).toMatchObject({ screenshots: 1, savedByChat: 3, savedBySocial: 2, hidden: 1, noThumbnail: 1 });
    expect(index.loading).toBeNull();
    // The index is facts: nothing in it is made of a picture.
    expect(Object.keys(index).sort()).toEqual(["camera", "cameras", "colour", "favourite", "from", "height", "hidden", "kind", "lat", "leftOut", "load", "loadedAt", "loading", "lon", "place", "places", "source", "sources", "taken", "version", "width", "zone"]);
    expect(JSON.stringify(index)).not.toMatch(/uuid|A0000000|tiles|@/);
    expect(trail).toEqual([]);
  });

  it("answers no picture to another site's page, and asks no approval of its own: there is no session to open", async () => {
    const v = `?v=${memory.loaded()!.version}`;
    for (const path of ["index", "colours", "atlas/0", "thumb/2", "full/2"]) {
      expect((await call(`${PHOTOS_API}/${path}${v}`, { headers: { "sec-fetch-site": "cross-site" } })).status, path).toBe(403);
      expect((await call(`${PHOTOS_API}/${path}${v}`, { headers: { origin: "http://elsewhere.example" } })).status, path).toBe(403);
    }
    expect((await call(`${PHOTOS_API}/session`, { method: "POST", headers: { "sec-fetch-site": "same-origin" } })).status).toBe(405);
    expect(trail).toEqual([]);
    expect(orders).toEqual([]);
  });

  it("answers pictures to the archive's own pages as friend map's messages are, never to be kept, and keeps each look in the trail first", async () => {
    const v = `?v=${memory.loaded()!.version}`;
    // The page (its browser names it the same site) and a program of this Mac with no page at all are answered alike.
    const page = { "sec-fetch-site": "same-origin", origin: base() };
    const atlas = await call(`${PHOTOS_API}/atlas/0${v}`, { headers: page });
    expect([atlas.status, atlas.headers["content-type"], atlas.headers["cache-control"], atlas.headers["set-cookie"]]).toEqual([200, "image/jpeg", "no-store", undefined]);
    const colours = await call(`${PHOTOS_API}/colours${v}`);
    expect([colours.status, colours.body.length, colours.headers["cache-control"]]).toEqual([200, 9, "no-store"]);
    const thumb = await call(`${PHOTOS_API}/thumb/2${v}`, { headers: page });
    expect([thumb.status, thumb.headers["content-type"]]).toEqual([200, "image/jpeg"]);
    expect((await call(`${PHOTOS_API}/thumb/3${v}`)).status).toBe(404);
    expect((await call(`${PHOTOS_API}/atlas/1${v}`)).status).toBe(404);
    // Each small picture answered is in the trail (the same look again adds to its row).
    expect(trail).toEqual([
      { what: "photos-small", scope: { picture: "atlas" } },
      { what: "photos-small", scope: { picture: "colours" } },
      { what: "photos-small", scope: { picture: "thumb" } },
    ]);
    // A picture asked for by another load's version (or none) is refused, and no look at full size is kept or fetched.
    const kept = trail.length;
    for (const path of ["colours", "atlas/0", "thumb/2", "full/2", "full/2?v=0123456789ab"]) expect((await call(`${PHOTOS_API}/${path}`)).status, path).toBe(409);
    expect(trail).toHaveLength(kept);
    expect(orders).toEqual([]);
    // A photo at full size: fetched live by the server's order, its look kept in the trail first, by its place and its
    // time, never its id in Photos.
    const full = await call(`${PHOTOS_API}/full/2${v}`, { headers: page });
    expect([full.status, full.body.toString(), full.headers["cache-control"]]).toEqual([200, "a photo at full size", "no-store"]);
    expect(orders).toEqual([{ task: "fetch", photo: `${ASSETS[0]!.uuid}/L0/001`, edge: 2560 }]);
    expect(trail.at(-1)).toEqual({ what: "photos-full", scope: { slot: 2, taken: "2024-03-02T01:30:00.000Z" } });
    expect(JSON.stringify(trail)).not.toMatch(/0000-4000-8000/);
  });

  it("takes what the app hands over only from this Mac, never from a page or through a proxy, and only on a ticket of its own", async () => {
    const body = Buffer.from("anything");
    for (const tail of ["whatever", "whatever/claim", "whatever/next", "whatever/asking"]) {
      expect((await call(`${PHOTOS_API}/deliver/${tail}`, { method: "POST", headers: { origin: base() }, body })).status, tail).toBe(403);
      expect((await call(`${PHOTOS_API}/deliver/${tail}`, { method: "POST", headers: { "x-forwarded-for": "203.0.113.7" }, body })).status, tail).toBe(403);
      expect((await call(`${PHOTOS_API}/deliver/${tail}`, { method: "POST", headers: { "sec-fetch-site": "same-origin" }, body })).status, tail).toBe(403);
    }
    expect((await call(`${PHOTOS_API}/helper/test`, { method: "POST", headers: { "sec-fetch-site": "same-origin" } })).status).toBe(403);
    for (const tail of ["no-such-ticket", "no-such-ticket/claim", "no-such-ticket/next", "no-such-ticket/asking"]) expect((await call(`${PHOTOS_API}/deliver/${tail}`, { method: "POST", body })).status, tail).toBe(404);
    // What the terminal's loader once sent takes nothing now: the page's routes only look.
    for (const tail of ["load/begin", "load/x/batch", "load/x/end"]) expect((await call(`${PHOTOS_API}/${tail}`, { method: "POST", body })).status, tail).toBe(405);
    expect(memory.loaded()!.photos).toHaveLength(3); // still what was loaded
  });

  it("gives a ticket's order once, to the first claim, and takes a photo at full size only on a ticket claimed", async () => {
    const order = { task: "fetch", photo: "X/L0/001", edge: 2560 } as const;
    const { ticket, arrives } = tickets.expect(order, 5000);
    // Nothing is taken on a ticket nobody claimed: what the server ordered comes first.
    expect((await call(`${PHOTOS_API}/deliver/${ticket}`, { method: "POST", body: Buffer.from("early") })).status).toBe(404);
    const claim = await call(`${PHOTOS_API}/deliver/${ticket}/claim`, { method: "POST" });
    expect([claim.status, JSON.parse(claim.body.toString())]).toEqual([200, order]);
    expect((await call(`${PHOTOS_API}/deliver/${ticket}/claim`, { method: "POST" })).status).toBe(404);
    expect((await call(`${PHOTOS_API}/deliver/${ticket}?permission=allowed`, { method: "POST", body: Buffer.from("jpeg") })).status).toBe(200);
    const got = await arrives;
    expect([got.bytes.toString(), got.permission]).toEqual(["jpeg", "allowed"]);
    expect((await call(`${PHOTOS_API}/deliver/${ticket}`, { method: "POST", body: Buffer.from("again") })).status).toBe(404);
    const refused = tickets.expect({ task: "test" }, 5000), refusal = expect(refused.arrives).rejects.toThrow("Photos is refused");
    await call(`${PHOTOS_API}/deliver/${refused.ticket}/claim`, { method: "POST" });
    await call(`${PHOTOS_API}/deliver/${refused.ticket}?error=${encodeURIComponent("Photos is refused")}`, { method: "POST" });
    await refusal;
  });

  it("lets go of a ticket the app never claimed, saying the app is to be rebuilt", async () => {
    const { arrives } = tickets.expect({ task: "test" }, 5000, 10);
    await expect(arrives).rejects.toThrow(/did not ask for its order.*npm run module -- photos helper/);
  });

  it("runs the app's test through the server, for the command", async () => {
    const answer = await call(`${PHOTOS_API}/helper/test`, { method: "POST" });
    expect([answer.status, JSON.parse(answer.body.toString())]).toEqual([200, { bytes: 20, permission: "allowed" }]);
    expect(orders.at(-1)).toEqual({ task: "test" });
  });
});

describe("the days a later load gains photos on", () => {
  const photoOf = (uuid: string, taken: number, hidden: boolean, from: string | null = null): LoadedPhoto => ({
    uuid, taken, zone: null, lat: null, lon: null, kind: "photo", width: 4, height: 3, favourite: false, place: null, camera: null, from, hidden, own: !hidden && from === null,
  });
  const libraryOf = (photos: LoadedPhoto[]) => ({
    source: "photos-library" as const, loadedAt: 1, colour: false, photos, keys: photos.map((one) => `${one.uuid}:${one.hidden}`),
    tiles: photos.map(() => Buffer.alloc(TILE_BYTES)), thumbs: photos.map(() => null),
    leftOut: { screenshots: 0, savedByChat: 0, savedBySocial: 0, hidden: 0, videos: 0, noThumbnail: 0 },
  });

  it("say the day of a photo he unhid, shown hidden in the load before", () => {
    const shown = new PhotoMemory();
    const kept = photoOf("made-up-1", Date.parse("2026-03-10T02:00:00Z"), false);
    const unhid = Date.parse("2026-03-12T02:00:00Z");
    shown.show(libraryOf([kept, photoOf("made-up-2", unhid, true)]));
    const said: string[][] = [];
    shown.watchDays((days) => said.push([...days]));
    shown.show(libraryOf([kept, photoOf("made-up-2", unhid, false)]));
    expect(said).toEqual([[calendarDayOf(unhid)]]);
  });

  it("say both days of a photo of his own he moved to another day, the one it left and the one it is on, and none for one moved within its day", () => {
    const shown = new PhotoMemory();
    const was = Date.parse("2026-03-10T02:00:00Z"), now = Date.parse("2026-03-14T02:00:00Z");
    shown.show(libraryOf([photoOf("made-up-1", was, false), photoOf("made-up-2", was, false)]));
    const said: string[][] = [];
    shown.watchDays((days) => said.push([...days]));
    shown.show(libraryOf([photoOf("made-up-1", was + 30 * 60_000, false), photoOf("made-up-2", now, false)]));
    expect(said).toEqual([[calendarDayOf(was), calendarDayOf(now)]]);
  });

  it("say no day for a picture newly shown that is not his own (a screenshot, or what a chat app saved)", () => {
    const shown = new PhotoMemory();
    const kept = photoOf("made-up-1", Date.parse("2026-03-10T02:00:00Z"), false);
    shown.show(libraryOf([kept]));
    const said: string[][] = [];
    shown.watchDays((days) => said.push([...days]));
    shown.show(libraryOf([kept, photoOf("made-up-2", Date.parse("2026-03-12T02:00:00Z"), false, "WhatsApp")]));
    expect(said).toEqual([[]]);
  });
});

describe("the made-up library", () => {
  it("paints the same photographs every time, with no colours when they are switched off", async () => {
    const one = new PhotoMemory(), two = new PhotoMemory();
    showMadeUp(one, 40, true, 1); showMadeUp(two, 40, false, 1);
    expect(Buffer.concat(one.loaded()!.tiles).equals(Buffer.concat(two.loaded()!.tiles))).toBe(true);
    expect(one.loaded()!.colours).toHaveLength(120);
    expect(two.loaded()!.colours).toBeNull();
    expect(one.index().source).toBe("made-up");
    expect((await one.thumb(3, one.loaded()!))!.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });
});
