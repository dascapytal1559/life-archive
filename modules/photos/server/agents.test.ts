// The photos module's tools over the made-up library's painted stand-ins (fixtures/madeUp.ts), never a real picture.
// photos_pictures_content, a content read since his word of 7 December 2026: offered only to a key granted
// `content:photos` (or `content`), it shows exactly the photos named by id, each an MCP image beside its facts, takes his
// words as `why` and is kept in the trail of content reads with them before it answers (the core's door, served here
// with the official MCP client); a call naming a photo it cannot show (one of his Hidden album, whatever the grant, or one
// not loaded) shows none. photos_facts, each photo's facts over some days, never a picture, stays every key's.

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendarDayOf, defineModule, Effect, WithImages, type ToolCall } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpLibrary } from "../fixtures/madeUp.ts";
import { PHOTOS, THUMB_EDGE } from "../wire.ts";
import { PhotoPictures } from "../services.ts";
import { MOST_PICTURES, photosAgents } from "./agents.ts";
import { PhotoMemory, PICTURES_FRESH_MS } from "./memory.ts";
import { photoPicturesLayer, SMALL_READ } from "./pictures.ts";

const CALL: ToolCall = { agent: "made-up-agent", grants: ["content:photos"] };
const PICTURES = "photos_pictures_content";
/** The made-up library, its third photo in his Hidden album, and ten photos (BUSY) taken a moment apart on one day. */
const COUNT = 60;
const HIDDEN_AT = 2;
const BUSY = [20, 30] as const;

function setUp({ loaded = true, source = "made-up" as "made-up" | "photos-library", loadedAt = 0 } = {}) {
  const memory = new PhotoMemory();
  const library = madeUpLibrary(COUNT);
  const busy = library.photos[BUSY[0]]!.taken;
  const photos = library.photos.map((photo, slot) => ({
    ...photo,
    ...(slot === HIDDEN_AT ? { hidden: true } : {}),
    ...(slot >= BUSY[0] && slot < BUSY[1] ? { taken: busy + (slot - BUSY[0]) } : {}),
  }));
  if (loaded) {
    memory.show({
      source, loadedAt, leftOut: { screenshots: 0, savedByChat: 0, savedBySocial: 0, hidden: 0, videos: 0, noThumbnail: 0 },
      photos, keys: photos.map((photo) => photo.uuid), tiles: library.tiles, thumbs: photos.map(() => null), paint: library.paint, colour: false,
    });
  }
  const tools = photosAgents(memory).tools;
  const tool = tools.find((one) => one.name === PICTURES)!;
  const facts = tools.find((one) => one.name === "photos_facts")!;
  const ask = (input: object) =>
    Effect.runPromise((tool.run as unknown as (input: object, call: ToolCall) => Effect.Effect<unknown, { message: string }>)(input, CALL).pipe(Effect.catch((error) => Effect.succeed({ refused: error.message }))));
  return { memory, photos, tool, facts, ask };
}

type Shown = { photos: Array<{ id: string; taken_at: string }> };

/** A JPEG's width and height, from its first frame header. */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  for (let at = 2; at < bytes.length;) {
    const marker = bytes[at + 1]!, length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + length;
  }
  throw new Error("no frame header");
}

describe("photos_pictures_content", () => {
  it("is a content read, named as one", () => {
    const { tool } = setUp();
    expect([tool.name, tool.access]).toEqual([PICTURES, "content"]);
    expect(Object.keys(tool.input)).toEqual(["ids"]);
  });

  it("shows exactly the photos named by id, as small JPEGs beside their facts, in their order", async () => {
    const { photos, ask } = setUp();
    const answer = await ask({ ids: [photos[7]!.uuid, photos[5]!.uuid, photos[7]!.uuid] });
    expect(answer).toBeInstanceOf(WithImages);
    const { value, images } = answer as WithImages;
    expect((value as Shown).photos.map((one) => one.id)).toEqual([photos[7]!.uuid, photos[5]!.uuid]);
    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(image.mimeType).toBe("image/jpeg");
      const { width, height } = jpegSize(Buffer.from(image.data, "base64"));
      expect(Math.max(width, height)).toBeLessThanOrEqual(THUMB_EDGE);
    }
  });

  it("shows nothing when any id is one of his Hidden album, whatever the grant, or one the archive did not load", async () => {
    const { photos, ask } = setUp();
    const hidden = photos[HIDDEN_AT]!;
    expect(await ask({ ids: [photos[5]!.uuid, hidden.uuid] })).toEqual({ refused: `nothing shown: ${hidden.uuid} is in his Hidden album: no tool shows it` });
    expect(await ask({ ids: ["MADE-UP-GONE", photos[9]!.uuid] })).toMatchObject({ refused: expect.stringMatching(/^nothing shown: MADE-UP-GONE is not in his library/) });
    expect(await setUp({ loaded: false }).ask({ ids: [photos[5]!.uuid] })).toMatchObject({ refused: expect.stringMatching(/not loaded yet/) });
  });

  it("shows nothing, nor hands the day reconcile a picture, once Photos keeps the archive out or its last good load is old", async () => {
    // His library as a load showed it long ago, unchanged by every load since.
    const { memory, photos, ask } = setUp({ source: "photos-library", loadedAt: Date.now() - PICTURES_FRESH_MS - 1 });
    const id = photos[5]!.uuid;
    const reads: unknown[] = [];
    const pictures = Effect.runSync(PhotoPictures.pipe(Effect.provide(photoPicturesLayer(memory, { record: (read) => void reads.push(read) }))));
    const handed = async () => [...(await Effect.runPromise(pictures.pictures([id], "reconcile"))).keys()];
    memory.setStatus({ state: "loaded", error: null, endedAt: Date.now() });
    expect(await ask({ ids: [id] })).toBeInstanceOf(WithImages);
    expect(await handed()).toEqual([id]);
    // He takes Photos' access away: every load fails, kept out, and memory still holds the last good load.
    memory.setStatus({ state: "failed", error: "Photos is refused for Life Archive Photos: allow it in System Settings", endedAt: Date.now() });
    expect(await ask({ ids: [id] })).toMatchObject({ refused: expect.stringMatching(/^nothing shown: Photos keeps the archive out/) });
    expect(await handed()).toEqual([]);
    // Nor while the next load tries again.
    memory.setStatus({ state: "loading", error: null, nextAt: null });
    expect(await ask({ ids: [id] })).toMatchObject({ refused: expect.stringMatching(/^nothing shown: Photos keeps the archive out/) });
    // Nor once a load fails for another reason: only a load that ends well lets them be shown.
    memory.setStatus({ state: "failed", error: "the app stopped answering", endedAt: Date.now() });
    expect(await ask({ ids: [id] })).toMatchObject({ refused: expect.stringMatching(/^nothing shown: Photos keeps the archive out now \(Photos is refused/) });
    expect(await handed()).toEqual([]);
    // A load that ends well again shows them again.
    memory.setStatus({ state: "loaded", error: null, endedAt: Date.now() });
    expect(await ask({ ids: [id] })).toBeInstanceOf(WithImages);
    // A failure for a while only is no reason by itself, but a last good load older than PICTURES_FRESH_MS is.
    memory.setStatus({ state: "failed", error: "the app stopped answering", endedAt: Date.now() });
    expect(await ask({ ids: [id] })).toBeInstanceOf(WithImages);
    memory.setStatus({ state: "loaded", error: null, endedAt: Date.now() - PICTURES_FRESH_MS - 1 });
    memory.setStatus({ state: "failed", error: "the app stopped answering", endedAt: Date.now() });
    expect(await ask({ ids: [id] })).toMatchObject({ refused: expect.stringMatching(/^nothing shown: his library was last loaded well \d+ minutes ago/) });
    expect(await handed()).toEqual([]);
    expect(reads).toHaveLength(1);
  });
});

describe("photos_pictures_content at the agents' door", () => {
  let root: string;
  let life: TestingLifeArchive;
  let server: Server;
  let url: string;
  let made: ReturnType<typeof setUp>;
  let photos: ReturnType<typeof setUp>["photos"];
  const keys: Record<"facts" | "photos" | "elsewhere", string> = { facts: "", photos: "", elsewhere: "" };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "life-archive-photos-door-"));
    made = setUp();
    photos = made.photos;
    // The module's tools over the made-up library alone: the module itself would load his library as it starts.
    life = await testingLifeArchive(root, defineModule({ id: PHOTOS, agents: () => photosAgents(made.memory) }));
    const door = testingDoor(life);
    keys.facts = door.keys.add("tester", [], Date.now());
    keys.photos = door.keys.add("approved-reader", ["content:photos"], Date.now());
    // Content granted for another module's tools, and every write: still no picture.
    keys.elsewhere = door.keys.add("elsewhere", ["content:friend-map", "write"], Date.now());
    server = createServer((req, res) => void door.handler(req, res));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
  }, 60_000);

  afterAll(async () => {
    server?.close();
    life?.close();
    await rm(root, { recursive: true, force: true });
  });

  async function connect(key: string): Promise<Client> {
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    return client;
  }

  const call = async (client: Client, name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as Array<{ type: string; text?: string; data?: string }>;
    return { text: content.flatMap((part) => (part.type === "text" ? [part.text!] : [])).join("\n"), images: content.filter((part) => part.type === "image").length, isError: result.isError === true };
  };

  const trail = () => life.archive.contentLog.list({ limit: 50 }).filter((row) => row.what === PICTURES);

  it("keeps the facts open to every key, and offers no key a picture without the grant", async () => {
    for (const key of [keys.facts, keys.elsewhere]) {
      const client = await connect(key);
      const tools = (await client.listTools()).tools.map((tool) => tool.name);
      expect(tools).toContain("photos_facts");
      expect(tools).not.toContain(PICTURES);
      const facts = await call(client, "photos_facts", { from: calendarDayOf(photos[BUSY[0]]!.taken) });
      expect([facts.isError, facts.images]).toEqual([false, 0]);
      expect(JSON.parse(facts.text)).toMatchObject({ photos: expect.arrayContaining([expect.objectContaining({ id: photos[BUSY[0]]!.uuid })]) });
      await expect(client.callTool({ name: PICTURES, arguments: { ids: [photos[5]!.uuid], why: "show me that photo" } })).rejects.toThrow(/not found/);
      await client.close();
    }
    expect(trail()).toEqual([]);
  });

  it("leaves the day reconcile's look on this Mac as it was: its service hands the same pictures over with no grant and no approval, each read in the trail as its own", async () => {
    const reads: unknown[] = [];
    const pictures = Effect.runSync(PhotoPictures.pipe(Effect.provide(photoPicturesLayer(made.memory, { record: (read) => void reads.push(read) }))));
    const ids = [photos[5]!.uuid, photos[7]!.uuid, photos[HIDDEN_AT]!.uuid];
    expect([...(await Effect.runPromise(pictures.pictures(ids, "reconcile"))).keys()]).toEqual([photos[5]!.uuid, photos[7]!.uuid]);
    expect(reads).toEqual([{ surface: "job", reader: "reconcile", what: SMALL_READ, scope: { pictures: 2 } }]);
  });

  it("shows the photos he approved to a key granted content for photos, with his words, each call kept in the trail", async () => {
    const client = await connect(keys.photos);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain(PICTURES);
    // His words are asked for: nothing shown, nothing kept.
    expect(await call(client, PICTURES, { ids: [photos[5]!.uuid] })).toMatchObject({ isError: true, images: 0 });
    expect(trail()).toEqual([]);
    const why = "yes, look at those two lunch photos";
    const shown = await call(client, PICTURES, { ids: [photos[7]!.uuid, photos[5]!.uuid], why });
    expect([shown.isError, shown.images]).toEqual([false, 2]);
    expect((JSON.parse(shown.text) as Shown).photos.map((one) => one.id)).toEqual([photos[7]!.uuid, photos[5]!.uuid]);
    expect(trail()).toEqual([expect.objectContaining({ surface: "mcp", reader: "approved-reader", scope: { photos: [photos[5]!.uuid, photos[7]!.uuid].sort().join(",") }, why })]);
    // A hidden photo among them: nothing shown, and the refused call kept too, as every content call is.
    const hidden = await call(client, PICTURES, { ids: [photos[5]!.uuid, photos[HIDDEN_AT]!.uuid], why: "and the one after" });
    expect(hidden).toMatchObject({ isError: true, images: 0, text: expect.stringMatching(/Hidden album/) });
    expect(trail().map((row) => row.why)).toEqual(expect.arrayContaining([why, "and the one after"]));
    // At most MOST_PICTURES a call.
    expect(await call(client, PICTURES, { ids: photos.slice(0, MOST_PICTURES + 1).map((photo) => photo.uuid), why: "all of them" })).toMatchObject({ isError: true, images: 0 });
    await client.close();
  });
});

describe("photos_facts", () => {
  type Facts = { count: number; more?: number; photos: Array<{ id: string; taken_at: string; kind: string; favourite: boolean; hidden?: boolean }> };
  const ask = (facts: ReturnType<typeof setUp>["facts"], input: object) =>
    Effect.runPromise((facts.run as unknown as (input: object, call: ToolCall) => Effect.Effect<Facts, { message: string }>)(input, CALL));

  it("answers each photo's facts over some days, oldest first, never a picture, and says how many were left", async () => {
    const { facts, photos } = setUp();
    const day = calendarDayOf(photos[BUSY[0]]!.taken);
    const shown = await ask(facts, { from: day });
    expect(shown.count).toBeGreaterThanOrEqual(BUSY[1] - BUSY[0]);
    const times = shown.photos.map((photo) => Date.parse(photo.taken_at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const photo of shown.photos) expect(Object.keys(photo).filter((key) => /tile|thumb|colou?r|picture|pixel/i.test(key))).toEqual([]);
    const one = await ask(facts, { from: day, limit: 1 });
    expect([one.photos.length, one.more]).toEqual([1, shown.count - 1]);
  });

  it("refuses days the wrong way round, and says when nothing is loaded", async () => {
    const { facts } = setUp();
    await expect(ask(facts, { from: "2026-12-02", to: "2026-12-01" })).rejects.toThrow(/before from/);
    await expect(ask(setUp({ loaded: false }).facts, { from: "2026-12-02" })).rejects.toThrow(/not loaded yet/);
  });
});
