import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRegistry, type ConnectorHost } from "life-archive/sdk/testing.ts";
import type { ChatCounts } from "./counts.ts";
import { chatHost } from "../testing/host.ts";
import { type Db, writeZip, zipBytes } from "life-archive/sdk/server.ts";
import { exportFolder, unpackedExport } from "../fixtures/exports.ts";
import { rec, threadFile } from "../fixtures/facebook-dyi.ts";
import { SELF } from "../fixtures/messenger.ts";
import { openArchive } from "./db.ts";
import { unpackExport } from "./platformExports.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-platform-exports-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

describe("unpackExport", () => {
  it("unpacks every zip at the top of the folder there, a zip stored inside a part too, and keeps the zips", async () => {
    await writeZip(join(dir, "part-1.zip"), [
      { name: "a/1.json", data: "{}" },
      { name: "a/photos/1.jpg", data: "photo one" },
      { name: "shared.txt", data: "first" },
      { name: "facebook_1.zip", data: zipBytes([{ name: "b/2.jpg", data: "photo two" }]), stored: true },
    ]);
    await writeZip(join(dir, "part-2.zip"), [{ name: "shared.txt", data: "second!" }, { name: "c/3.jpg", data: "photo three" }]);
    const counts = await unpackExport(dir);
    expect(counts).toEqual({ zips: 3, written: 5, writtenBytes: 2 + 9 + 5 + 9 + 11, present: 0, differ: 1 });
    expect(await readFile(join(dir, "a/photos/1.jpg"), "utf8")).toBe("photo one");
    expect(await readFile(join(dir, "b/2.jpg"), "utf8")).toBe("photo two");
    // A file two parts carry is the first part's.
    expect(await readFile(join(dir, "shared.txt"), "utf8")).toBe("first");
    expect((await readdir(dir)).sort()).toEqual(["a", "b", "c", "part-1.zip", "part-2.zip", "shared.txt"]);

    // Again: nothing is written over, and nothing is missing.
    await writeFile(join(dir, "a/1.json"), "{} ");
    expect(await unpackExport(dir)).toMatchObject({ written: 0, present: 4, differ: 2 });
    expect(await readFile(join(dir, "a/1.json"), "utf8")).toBe("{} ");
  });

  it("refuses an entry that would land outside the folder, and leaves no half-written file", async () => {
    await writeZip(join(dir, "evil.zip"), [{ name: "../outside.txt", data: "x" }]);
    await expect(unpackExport(dir)).rejects.toThrow(/outside the export's folder/);
    expect(await stat(join(dirname(dir), "outside.txt")).catch(() => null)).toBeNull();
  });
});

describe("a second export of a platform (a continuation)", () => {
  let data: string;
  let db: Db;
  let host: ConnectorHost<ChatCounts>;
  const chat = "your_facebook_activity/messages/inbox/adasample_1";
  const day = (n: number) => Date.UTC(2026, 8, 20 + n, 10);
  const photo = (n: number) => ({ photos: [{ uri: `${chat}/photos/${n}.jpg` }] });

  /** A Facebook download of the chat with Ada: its messages, and its photos' bytes. */
  async function download(date: string, messages: ReturnType<typeof rec>[], photos: Record<number, string>): Promise<string> {
    const zip = join(dir, `${date}.zip`);
    await writeZip(zip, [
      { name: `${chat}/message_1.json`, data: threadFile(["Ada Sample", SELF], "Ada Sample", "inbox/adasample_1", messages) },
      ...Object.entries(photos).map(([n, bytes]) => ({ name: `${chat}/photos/${n}.jpg`, data: bytes })),
    ]);
    return unpackedExport(zip, exportFolder(data, "messenger", date));
  }

  beforeEach(async () => {
    data = join(dir, "data");
    db = openArchive(join(data, "archive.sqlite"));
    host = await chatHost(db, data);
    await host.setEnabled("facebook-dyi", true);
    await writeFile(join(data, "connectors", "facebook-dyi.json"), JSON.stringify({ enabled: true, selfName: SELF }));
  });

  afterEach(() => db.close());

  const attachments = () => db.prepare(
    `SELECT m.text, f.origin_path AS path, a.sha256 FROM attachment a JOIN message m ON m.id = a.message_id JOIN media f ON f.sha256 = a.sha256 ORDER BY m.sent_at`,
  ).all() as Array<{ text: string; path: string; sha256: string }>;
  const texts = () => (db.prepare("SELECT text FROM message ORDER BY sent_at").all() as Array<{ text: string }>).map((m) => m.text);

  async function exports() {
    // The first download, to the 25th; the continuation, from the 24th, with the overlap's photo in higher quality.
    const first = await download("2026-09-28", [rec("Ada Sample", day(1), "one", photo(1)), rec(SELF, day(4), "four", photo(4))], { 1: "photo 1", 4: "photo 4" });
    const later = await download("2026-10-06", [rec(SELF, day(4), "four", photo(4)), rec("Ada Sample", day(10), "ten", photo(10))], { 4: "photo 4, sharper", 10: "photo 10" });
    return { first, later };
  }

  it("adds the new messages, keeps the overlap once, and points media at the newest export holding each file", async () => {
    const { first, later } = await exports();
    expect((await host.importHistory("facebook-dyi", first)).counts.messages).toMatchObject({ added: 2 });
    const continued = await host.importHistory("facebook-dyi", later);
    expect(continued.counts.messages).toMatchObject({ added: 1, unchanged: 1 });
    expect(continued.counts.attachments).toMatchObject({ added: 1, updated: 1 });
    expect(texts()).toEqual(["one", "four", "ten"]);
    expect(attachments()).toEqual([
      { text: "one", path: `platform-exports/messenger/2026-09-28/${chat}/photos/1.jpg`, sha256: sha256("photo 1") },
      { text: "four", path: `platform-exports/messenger/2026-10-06/${chat}/photos/4.jpg`, sha256: sha256("photo 4, sharper") },
      { text: "ten", path: `platform-exports/messenger/2026-10-06/${chat}/photos/10.jpg`, sha256: sha256("photo 10") },
    ]);

    // The first download imported again changes nothing: the newer file stays.
    const again = await host.importHistory("facebook-dyi", first);
    expect(again.counts.messages).toMatchObject({ added: 0 });
    expect(again.counts.attachments).toMatchObject({ added: 0, updated: 0 });
    expect(attachments()[1].path).toBe(`platform-exports/messenger/2026-10-06/${chat}/photos/4.jpg`);
  });

  it("comes to the same whichever export is imported first", async () => {
    const { first, later } = await exports();
    await host.importHistory("facebook-dyi", later);
    const older = await host.importHistory("facebook-dyi", first);
    expect(older.counts.messages).toMatchObject({ added: 1, unchanged: 1 });
    expect(texts()).toEqual(["one", "four", "ten"]);
    expect(attachments().map((a) => a.path)).toEqual([
      `platform-exports/messenger/2026-09-28/${chat}/photos/1.jpg`,
      `platform-exports/messenger/2026-10-06/${chat}/photos/4.jpg`,
      `platform-exports/messenger/2026-10-06/${chat}/photos/10.jpg`,
    ]);
  });
});
