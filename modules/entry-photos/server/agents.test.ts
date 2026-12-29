// The attached photos' tools at the agents' door (agents.ts), served by the door itself (server/mcp/) over a folder of
// the test's own and driven by the official MCP client, with made-up pictures drawn here (fixtures/photos.ts): a facts
// key lists but never attaches; a key granted write:entry-photos attaches photos by their path and inline (base64,
// past the MCP SDK's own 4 MiB) to a day and to an entry of the calendar (a made-up logbook row), each kept byte for
// byte with its name, type, size, the time its EXIF gives and when it was attached; the same again is replayed; what
// cannot be attached attaches nothing, whole; entry_photos_remove takes them out with their files; a photo comes with
// his words for it (its caption) and the name he sent it under; entry_photos_caption sets or changes a caption by
// number, never to nothing, and entry_photos_caption_remove takes one away. Only entry_photos_read answers pictures (smaller versions, as images beside its facts), to the agent that attached
// them alone, each look kept in the trail; the call log keeps no file's name and no caption.

import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, truncate, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MCP_PATH, setClock, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { addDays, calendarDayOf, wallClock, type CalendarRow } from "life-archive/sdk/server.ts";
import { madeUpPhoto } from "../fixtures/photos.ts";
import entryPhotosModule from "../module.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
const NOW = wallClock("2026-12-05", "12:00");

let root: string;
let outside: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let writerKey: string;

const today = calendarDayOf(NOW);
const yesterday = addDays(today, -1);

/** A made-up run on the calendar, as the logbook would push one (a row of another module's, by its key). */
const run: CalendarRow = {
  module: "logbook", origin: "logbook", nativeId: "entry/7", shape: "moment", kind: "logbook_entry", subkind: null,
  at: wallClock(yesterday, "07:10"), atEnd: wallClock(yesterday, "07:55"), day: yesterday, self: true, direction: null, size: null,
  hasContent: false, people: [], facts: { what: "Made-up run" }, summary: null,
};
const runEntry = { module: "logbook", origin: "logbook", native_id: "entry/7" };

let breakfast: Buffer;
let dinner: Buffer;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = await mkdtemp(join(tmpdir(), "life-archive-entry-photos-agents-"));
  outside = await mkdtemp(join(tmpdir(), "life-archive-entry-photos-given-"));
  life = await testingLifeArchive(root, entryPhotosModule);
  life.archive.calendar.sink.push("logbook", [run]);
  breakfast = await madeUpPhoto({ table: "#c9a27a", plate: "#f4f1ea", food: "#e0a33a", width: 400, height: 300, taken: wallClock(yesterday, "08:12") });
  dinner = await madeUpPhoto({ table: "#3b4a5a", plate: "#efe9df", food: "#9b3b2f", width: 300, height: 400, format: "png" });
  await writeFile(join(outside, "IMG_0412.jpg"), breakfast);
  await writeFile(join(outside, "note.txt"), "a made-up note, not a photo");
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], NOW);
  writerKey = keys.add("albert", ["write:entry-photos"], NOW);
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  server?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

/** A call's answer: its text, whether it failed, and the kinds of its parts (an image would be one). */
async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean; kinds: string[] }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as Array<{ type: string; text?: string }>;
  return { text: content.map((c) => c.text ?? "").join("\n"), isError: result.isError === true, kinds: content.map((c) => c.type) };
}

const photosFolder = () => join(root, "modules", "entry-photos", "photos");

describe("attaching photos", () => {
  it("is not offered to a facts key, which lists them, and start_here says how", async () => {
    const client = await connect(factsKey);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toContain("entry_photos_list");
    expect(tools).not.toContain("entry_photos_attach");
    expect(tools).not.toContain("entry_photos_remove");
    expect(tools).not.toContain("entry_photos_caption");
    expect(tools).not.toContain("entry_photos_caption_remove");
    const guide = (await call(client, "start_here", {})).text;
    expect(guide).toContain("`entry_photos_attach` (a write, needs `write:entry-photos` (or `write`)");
    expect(guide).toContain("Photos attached to the owner's days and to the entries of his calendar");
    await client.close();
  });

  it("attaches a photo by its path to a day, byte for byte, with its name, type, size and the time its EXIF gives", async () => {
    const client = await connect(writerKey);
    const answer = await call(client, "entry_photos_attach", { day: yesterday, photos: [{ path: join(outside, "IMG_0412.jpg") }] });
    expect(answer.isError, answer.text).toBe(false);
    expect(answer.kinds).toEqual(["text"]);
    const { attached, undo } = JSON.parse(answer.text) as { attached: Array<Record<string, unknown>>; undo: string };
    expect(attached).toHaveLength(1);
    expect(attached[0]).toMatchObject({ photo: 1, name: "IMG_0412.jpg", caption: null, type: "image/jpeg", bytes: breakfast.length, attached_by: "albert", to: { day: yesterday }, replayed: false });
    expect(attached[0]!.taken_at).toMatch(new RegExp(`^${yesterday}T08:12:00[+-]\\d{2}:\\d{2}$`));
    expect(undo).toBe("entry_photos_remove with photos [1]");
    const [file] = await readdir(join(photosFolder(), yesterday));
    expect((await readFile(join(photosFolder(), yesterday, file!))).equals(breakfast)).toBe(true);
    expect(((await stat(join(photosFolder(), yesterday, file!))).mode & 0o777).toString(8)).toBe("600");
    // The same again is the same photo.
    const again = JSON.parse((await call(client, "entry_photos_attach", { day: yesterday, photos: [{ path: join(outside, "IMG_0412.jpg") }] })).text) as { attached: Array<{ photo: number; replayed: boolean }> };
    expect(again.attached).toEqual([expect.objectContaining({ photo: 1, replayed: true })]);
    await client.close();
  });

  it("attaches photos inline to an entry of the calendar by its key, one past the MCP SDK's own 4 MiB among them", async () => {
    const client = await connect(writerKey);
    // A JPEG's bytes 5 MB long: by its first bytes a JPEG, made up past them.
    const big = Buffer.concat([breakfast.subarray(0, 4), Buffer.alloc(5 * 1024 * 1024, 7)]);
    const answer = await call(client, "entry_photos_attach", {
      entry: runEntry,
      photos: [{ data: dinner.toString("base64"), name: "dinner.png" }, { data: `data:image/jpeg;base64,${big.toString("base64")}`, name: "../../big.jpg" }],
    });
    expect(answer.isError, answer.text).toBe(false);
    const { attached } = JSON.parse(answer.text) as { attached: Array<Record<string, unknown>> };
    expect(attached.map((p) => [p.photo, p.name, p.type, p.bytes, p.taken_at])).toEqual([
      [2, "dinner.png", "image/png", dinner.length, null],
      [3, "big.jpg", "image/jpeg", big.length, null],
    ]);
    expect(attached[0]!.to).toEqual({ entry: runEntry, kind: "logbook_entry", day: yesterday });
    await client.close();
  });

  it("attaches nothing for what cannot be: no such entry, a day's summary, a day to come, a file that is no picture, one in the archive's folder or a Photos library, neither path nor data", async () => {
    const client = await connect(writerKey);
    const library = join(outside, "Made-up.photoslibrary", "originals");
    await mkdir(library, { recursive: true });
    await writeFile(join(library, "IMG_1.jpg"), breakfast);
    await writeFile(join(root, "inside.jpg"), breakfast);
    life.archive.calendar.sink.push("logbook", [{ ...run, nativeId: "day/x", shape: "day", kind: "logbook_day", summary: { entries: 1 } }]);
    const refused = async (args: Record<string, unknown>, says: RegExp) => {
      const answer = await call(client, "entry_photos_attach", args);
      expect(answer.isError, JSON.stringify(args).slice(0, 80)).toBe(true);
      expect(answer.text).toMatch(says);
    };
    const good = { path: join(outside, "IMG_0412.jpg") };
    await refused({ entry: { ...runEntry, native_id: "entry/404" }, photos: [good] }, /^nothing attached: the calendar holds no entry under that key/);
    await refused({ entry: { ...runEntry, native_id: "day/x" }, photos: [good] }, /a day's summary, not an entry/);
    await refused({ day: addDays(today, 2), photos: [good] }, /has not begun yet/);
    await refused({ day: "20 November", photos: [good] }, /day is a date/);
    await refused({ photos: [good] }, /give a day or an entry, one of the two/);
    await refused({ day: yesterday, photos: [good, { path: join(outside, "note.txt") }] }, /photo 2 \(note\.txt\) is no picture this archive keeps/);
    await refused({ day: yesterday, photos: [{ path: join(root, "inside.jpg") }] }, /inside\.jpg is in a private place \(the archive's own folder, a Photos library/);
    await refused({ day: yesterday, photos: [{ path: join(library, "IMG_1.jpg") }] }, /IMG_1\.jpg is in a private place .*, which no agent copies from/);
    // The same words whether a file is there or not.
    await refused({ day: yesterday, photos: [{ path: join(root, "nothing-here.jpg") }] }, /nothing-here\.jpg is in a private place/);
    await refused({ day: yesterday, photos: [{ path: join(outside, "nothing-here.jpg") }] }, /there is no file at/);
    // Photos weighing more than one call holds together, refused before any is read: made-up JPEGs, sparse past their first bytes.
    const heavy = [];
    for (const n of [1, 2, 3, 4, 5]) {
      const path = join(outside, `heavy-${n}.jpg`);
      await writeFile(path, breakfast.subarray(0, 4));
      await truncate(path, 40 * 1024 * 1024);
      heavy.push({ path });
    }
    await refused({ day: yesterday, photos: heavy }, /these photos weigh 200 MB together; one call attaches at most 192 MB/);
    await refused({ day: yesterday, photos: [{}] }, /gives a path or its data/);
    await refused({ day: yesterday, photos: [{ data: "not base64 at all!" }] }, /its data is not base64/);
    await refused({ day: yesterday, photos: [{ path: "IMG_0412.jpg" }] }, /give its full path/);
    // Nothing of those was kept: the day still has its three photos.
    expect((JSON.parse((await call(client, "entry_photos_list", { day: yesterday })).text) as { photos: unknown[] }).photos).toHaveLength(3);
    await client.close();
  });

  it("lists a day's photos (its own, then its entries') and an entry's, as facts alone", async () => {
    const client = await connect(factsKey);
    const day = JSON.parse((await call(client, "entry_photos_list", { day: yesterday })).text) as { photos: Array<{ photo: number; to: unknown }> };
    expect(day.photos.map((p) => p.photo)).toEqual([1, 2, 3]);
    const entry = await call(client, "entry_photos_list", { entry: runEntry });
    expect(entry.kinds).toEqual(["text"]);
    expect((JSON.parse(entry.text) as { photos: Array<{ photo: number }> }).photos.map((p) => p.photo)).toEqual([2, 3]);
    // No answer holds a picture: nothing like the base64 of one.
    expect(entry.text.length).toBeLessThan(4000);
    expect(entry.text).not.toContain(dinner.toString("base64").slice(0, 40));
    // An entry moved to another day takes its photos with it.
    life.archive.calendar.sink.push("logbook", [{ ...run, at: wallClock(addDays(yesterday, -1), "07:10"), atEnd: null, day: addDays(yesterday, -1) }]);
    expect((JSON.parse((await call(client, "entry_photos_list", { day: yesterday })).text) as { photos: Array<{ photo: number }> }).photos.map((p) => p.photo)).toEqual([1]);
    expect((JSON.parse((await call(client, "entry_photos_list", { day: addDays(yesterday, -1) })).text) as { photos: Array<{ photo: number }> }).photos.map((p) => p.photo)).toEqual([2, 3]);
    // An entry no longer on the calendar keeps its photos on the day it was on when they were attached, to be found.
    life.archive.calendar.sink.forget("logbook", [run]);
    const gone = JSON.parse((await call(client, "entry_photos_list", { day: yesterday })).text) as { photos: Array<{ photo: number; to: { gone?: string } }> };
    expect(gone.photos.map((p) => [p.photo, p.to.gone])).toEqual([[1, undefined], [2, "the calendar no longer holds this entry"], [3, "the calendar no longer holds this entry"]]);
    expect((JSON.parse((await call(client, "entry_photos_list", { day: addDays(yesterday, -1) })).text) as { photos: unknown[] }).photos).toEqual([]);
    life.archive.calendar.sink.push("logbook", [run]);
    await client.close();
  });

  it("shows the agent he sent them to the pictures of photos by number, as smaller versions beside their facts, each look kept in the trail; no other", async () => {
    const other = await connect(factsKey);
    expect((await other.listTools()).tools.map((t) => t.name)).toContain("entry_photos_read");
    expect(await call(other, "entry_photos_read", { photos: [1, 2] })).toMatchObject({ isError: true, text: "nothing shown: photo 1, 2 was sent to another agent, not tester, and a photo he sent is shown back only to the agent he sent it to", kinds: ["text"] });
    await other.close();
    const client = await connect(writerKey);
    const seen = await call(client, "entry_photos_read", { photos: [1, 2] });
    expect(seen.isError).toBe(false);
    expect(seen.kinds).toEqual(["text", "image", "image"]);
    const facts = JSON.parse(seen.text) as { photos: Array<{ photo: number; name: string; shown: boolean }> };
    expect(facts.photos.map((p) => [p.photo, p.name, p.shown])).toEqual([[1, "IMG_0412.jpg", true], [2, "dinner.png", true]]);
    const result = await client.callTool({ name: "entry_photos_read", arguments: { photos: [1], size: "large" } });
    const image = (result.content as Array<{ type: string; data?: string; mimeType?: string }>).find((c) => c.type === "image")!;
    expect(image.mimeType).toBe("image/jpeg");
    // A smaller version made for the answer, never the original's bytes.
    expect(image.data).not.toBe(breakfast.toString("base64"));
    expect(await call(client, "entry_photos_read", { photos: [1, 99] })).toMatchObject({ isError: true, text: "nothing shown: no photo numbered 99", kinds: ["text"] });
    const trail = life.archive.contentLog.list({ limit: 10 }).filter((row) => row.what === "entry-photos-read");
    expect(trail.map((row) => [row.surface, row.reader, row.scope])).toEqual([["mcp", "albert", { photos: "1", size: "large" }], ["mcp", "albert", { photos: "1,2", size: "small" }]]);
    await client.close();
  });

  it("keeps each write in the call log by its op, never a file's name", () => {
    const calls = life.archive.coreDb.prepare("SELECT tool, arguments_json FROM mcp_call WHERE tool = 'entry_photos_attach' AND ok = 1").all() as Array<{ tool: string; arguments_json: string }>;
    expect(calls.length).toBeGreaterThan(0);
    for (const one of calls) {
      expect(one.arguments_json).not.toMatch(/IMG_0412|dinner|base64/);
      expect(JSON.parse(one.arguments_json)).toMatchObject({ op: "entry_photos_attach" });
    }
  });

  it("takes photos out for good, their files with them, and nothing when a number names none", async () => {
    const client = await connect(writerKey);
    const none = await call(client, "entry_photos_remove", { photos: [2, 99] });
    expect(none.isError).toBe(true);
    expect(none.text).toBe("nothing removed: no photo numbered 99");
    const files = async () => (await readdir(join(photosFolder(), yesterday))).length;
    expect(await files()).toBe(3);
    const removed = JSON.parse((await call(client, "entry_photos_remove", { photos: [2, 3] })).text) as { removed: Array<{ photo: number; name: string }> };
    expect(removed.removed.map((p) => [p.photo, p.name])).toEqual([[2, "dinner.png"], [3, "big.jpg"]]);
    expect(await files()).toBe(1);
    expect((JSON.parse((await call(client, "entry_photos_list", { entry: runEntry })).text) as { photos: unknown[] }).photos).toEqual([]);
    await client.close();
  });
});

describe("captions and the names he sent", () => {
  it("keeps each photo's caption as he gave it and the name he sent it under over the path's own", async () => {
    const client = await connect(writerKey);
    const lunch = await madeUpPhoto({ table: "#5a7a4b", plate: "#f4f1ea", food: "#c94f3a", width: 320, height: 240 });
    await writeFile(join(outside, "71e612b4-0350e100.jpg"), lunch);
    const answer = await call(client, "entry_photos_attach", {
      day: yesterday,
      photos: [{ path: join(outside, "71e612b4-0350e100.jpg"), name: "IMG_7534.jpg", caption: "  lunch: the made-up soup \n" }],
    });
    expect(answer.isError, answer.text).toBe(false);
    // Number 2 again: photos 2 and 3 were taken out above, and the next number is one past the highest there is.
    const { attached } = JSON.parse(answer.text) as { attached: Array<{ photo: number; name: string; caption: string | null }> };
    expect(attached.map((p) => [p.photo, p.name, p.caption])).toEqual([[2, "IMG_7534.jpg", "lunch: the made-up soup"]]);
    // A caption only of whitespace is none; one too long attaches nothing.
    const blank = JSON.parse((await call(client, "entry_photos_attach", { day: yesterday, photos: [{ path: join(outside, "IMG_0412.jpg"), caption: " \n " }] })).text) as { attached: Array<{ photo: number; caption: string | null; replayed: boolean }> };
    expect(blank.attached).toEqual([expect.objectContaining({ photo: 1, caption: null, replayed: true })]);
    const long = await call(client, "entry_photos_attach", { day: yesterday, photos: [{ data: lunch.toString("base64"), name: "IMG_7535.jpg", caption: "x".repeat(2001) }] });
    expect(long.isError).toBe(true);
    expect(long.text).toBe("nothing attached: photo 1: its caption is 2001 characters; one holds at most 2000");
    await client.close();
  });

  it("sets and changes the captions of photos attached, by number, all or nothing, answering the old ones as the undo", async () => {
    const client = await connect(writerKey);
    const none = await call(client, "entry_photos_caption", { photos: [{ photo: 1, caption: "breakfast" }, { photo: 99, caption: "dinner" }] });
    expect([none.isError, none.text]).toEqual([true, "nothing captioned: no photo numbered 99"]);
    const twice = await call(client, "entry_photos_caption", { photos: [{ photo: 1, caption: "breakfast" }, { photo: 1, caption: "dinner" }] });
    expect([twice.isError, twice.text]).toEqual([true, "nothing captioned: photo 1 is given more than once"]);
    const answer = await call(client, "entry_photos_caption", { photos: [{ photo: 1, caption: "breakfast" }, { photo: 2, caption: "dinner" }] });
    expect(answer.isError, answer.text).toBe(false);
    const { captioned, undo } = JSON.parse(answer.text) as { captioned: Array<{ photo: number; caption: string | null }>; undo: string };
    expect(captioned.map((p) => [p.photo, p.caption])).toEqual([[1, "breakfast"], [2, "dinner"]]);
    expect(undo).toBe('entry_photos_caption with photos [{"photo":2,"caption":"lunch: the made-up soup"}], then entry_photos_caption_remove with photos [1]');
    // An empty caption takes nothing away: it is refused, whole, and every caption stays.
    const empty = await call(client, "entry_photos_caption", { photos: [{ photo: 1, caption: "supper" }, { photo: 2, caption: " " }] });
    expect([empty.isError, empty.text]).toEqual([true, "nothing captioned: photo 2's caption is empty: entry_photos_caption_remove takes a caption away"]);
    const listed = JSON.parse((await call(client, "entry_photos_list", { day: yesterday })).text) as { photos: Array<{ photo: number; caption: string | null }> };
    expect(listed.photos.map((p) => [p.photo, p.caption])).toEqual([[1, "breakfast"], [2, "dinner"]]);
    await client.close();
  });

  it("takes captions away by number with entry_photos_caption_remove, all or nothing, the photos staying, answering the old ones as the undo", async () => {
    const client = await connect(writerKey);
    const none = await call(client, "entry_photos_caption_remove", { photos: [2, 99] });
    expect([none.isError, none.text]).toEqual([true, "no caption taken away: no photo numbered 99"]);
    const answer = await call(client, "entry_photos_caption_remove", { photos: [2] });
    expect(answer.isError, answer.text).toBe(false);
    const { uncaptioned, undo } = JSON.parse(answer.text) as { uncaptioned: Array<{ photo: number; caption: string | null }>; undo: string };
    expect(uncaptioned.map((p) => [p.photo, p.caption])).toEqual([[2, null]]);
    expect(undo).toBe('entry_photos_caption with photos [{"photo":2,"caption":"dinner"}]');
    const listed = JSON.parse((await call(client, "entry_photos_list", { day: yesterday })).text) as { photos: Array<{ photo: number; caption: string | null }> };
    expect(listed.photos.map((p) => [p.photo, p.caption])).toEqual([[1, "breakfast"], [2, null]]);
    await client.close();
  });

  it("keeps a caption's write in the call log by its op and numbers, never the caption or the name", () => {
    const calls = life.archive.coreDb.prepare("SELECT arguments_json FROM mcp_call WHERE tool IN ('entry_photos_attach', 'entry_photos_caption', 'entry_photos_caption_remove')").all() as Array<{ arguments_json: string }>;
    expect(calls.length).toBeGreaterThan(0);
    for (const one of calls) expect(one.arguments_json).not.toMatch(/breakfast|dinner|lunch|IMG_7534|IMG_7535/);
    const captions = (life.archive.coreDb.prepare("SELECT arguments_json FROM mcp_call WHERE tool = 'entry_photos_caption' AND ok = 1").all() as Array<{ arguments_json: string }>).map((one) => JSON.parse(one.arguments_json) as unknown);
    expect(captions).toContainEqual({ op: "entry_photos_caption", photos: "1,2" });
  });
});

it("has its day folder named by the day a photo is attached to, under the module's own folder", async () => {
  expect(await readdir(photosFolder())).toEqual([yesterday]);
});
