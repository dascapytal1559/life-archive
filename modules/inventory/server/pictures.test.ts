// The pictures' files (pictures.ts) and their table (store.ts): a picture is known by its own first bytes, never by its
// name or what a server says, and anything a browser does not draw (an SVG, a HEIC, a web page, a model) is refused,
// saying why; one is kept once under its SHA-256 and its type's extension; an address that is no web address is refused;
// and an archive that had 3D models comes up with their table gone and an empty one for pictures in its place.

import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openModuleDatabase } from "life-archive/sdk/server.ts";
import { MADE_UP_PICTURES } from "../fixtures/inventory.ts";
import { keepPicture, pictureAddress, pictureFileAt, pictureTypeOf, picturesFolder, typeOfFile } from "./pictures.ts";
import { Inventory, INVENTORY_SCHEMA } from "./store.ts";

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-pictures-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const bytes = (...parts: Array<string | number[]>): Uint8Array =>
  Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part))).concat([Buffer.alloc(16)]));

describe("a picture's type", () => {
  it("is read from its own first bytes", () => {
    expect(pictureTypeOf(bytes([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ type: "image/jpeg" });
    expect(pictureTypeOf(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({ type: "image/png" });
    expect(pictureTypeOf(bytes("GIF89a"))).toEqual({ type: "image/gif" });
    expect(pictureTypeOf(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toEqual({ type: "image/webp" });
    expect(pictureTypeOf(bytes([0, 0, 0, 0x1c], "ftypavif"))).toEqual({ type: "image/avif" });
  });

  it("refuses what a browser does not draw, saying why", () => {
    expect(pictureTypeOf(bytes([0, 0, 0, 0x18], "ftypheic"))).toEqual({ problem: expect.stringContaining("HEIC") });
    expect(pictureTypeOf(bytes('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toEqual({ problem: expect.stringContaining("SVG") });
    expect(pictureTypeOf(bytes("<!doctype html><html><body>a maker's page</body></html>"))).toEqual({ problem: expect.stringContaining("web page") });
    expect(pictureTypeOf(bytes("glTF", [2, 0, 0, 0]))).toEqual({ problem: expect.stringContaining("no picture") });
    expect(pictureTypeOf(new Uint8Array([0xff, 0xd8]))).toEqual({ problem: expect.stringContaining("too short") });
  });
});

describe("keeping a picture", () => {
  it("keeps it once, under its SHA-256 and its type's extension, its bytes as they came", async () => {
    const png = await readFile(MADE_UP_PICTURES.riceCooker);
    const kept = await keepPicture(root, png, "the made-up rice cooker");
    expect(kept).toEqual({ file: expect.stringMatching(/^[0-9a-f]{64}\.png$/), type: "image/png", bytes: png.byteLength });
    expect(await keepPicture(root, png, "again")).toEqual(kept);
    expect(await readdir(picturesFolder(root))).toEqual([kept.file]);
    expect((await readFile(pictureFileAt(root, kept.file)!)).equals(png)).toBe(true);
    expect(typeOfFile(kept.file)).toBe("image/png");
    await expect(keepPicture(root, bytes("<svg></svg>"), "a drawing")).rejects.toThrow("a drawing cannot be a picture: it is an SVG");
    expect(pictureFileAt(root, "../inventory.sqlite")).toBeNull();
  });

  it("takes only a web address", () => {
    expect(pictureAddress(" https://example.com/made-up/pan.jpg ").href).toBe("https://example.com/made-up/pan.jpg");
    expect(() => pictureAddress("file:///etc/hosts")).toThrow("is not a web address (http or https)");
    expect(() => pictureAddress("a pan")).toThrow("is not a web address");
    expect(() => pictureAddress("https://someone:secret@example.com/pan.jpg")).toThrow("carries no sign-in");
  });
});

describe("an archive that had 3D models", () => {
  it("comes up with their table gone, its items kept, and no picture yet", () => {
    const file = join(root, "old.sqlite");
    const old = openModuleDatabase(file, { ...INVENTORY_SCHEMA, migrations: INVENTORY_SCHEMA.migrations.slice(0, 6) }).db;
    old.prepare("INSERT INTO item (what, domain, status, told_at, status_told_at, added_at, added_by) VALUES ('hatchback', 'car', 'owned', 1, 1, 1, 'a-test')").run();
    old.prepare(`INSERT INTO model3d (item_id, file, bytes, source, licence, set_at, set_by) VALUES (1, '${"a".repeat(64)}.glb', 10, 'made up', 'MIT', 1, 'a-test')`).run();
    old.close();
    const db = openModuleDatabase(file, INVENTORY_SCHEMA).db;
    try {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('model3d', 'picture')").all()).toEqual([{ name: "picture" }]);
      const inventory = new Inventory(db);
      expect(inventory.items().map((item) => item.what)).toEqual(["hatchback"]);
      expect(inventory.pictures().size).toBe(0);
    } finally {
      db.close();
    }
  });
});

describe("an archive whose pictures came from the web and his email only", () => {
  it("comes up able to keep a photo he sent, each picture it had kept with where it came from", () => {
    const file = join(root, "before-photos.sqlite");
    const old = openModuleDatabase(file, { ...INVENTORY_SCHEMA, migrations: INVENTORY_SCHEMA.migrations.slice(0, 8) }).db;
    old.prepare("INSERT INTO item (what, domain, status, told_at, status_told_at, added_at, added_by) VALUES ('hatchback', 'car', 'owned', 1, 1, 1, 'a-test'), ('kettle', 'kitchen', 'owned', 1, 1, 1, 'a-test')").run();
    old.prepare(`INSERT INTO picture (item_id, file, type, bytes, url, set_at, set_by) VALUES (1, '${"a".repeat(64)}.png', 'image/png', 10, 'https://example.com/made-up/hatchback.png', 1, 'a-test')`).run();
    old.prepare(`INSERT INTO picture (item_id, file, type, bytes, mail_message, mail_image, mail_name, set_at, set_by) VALUES (2, '${"b".repeat(64)}.jpg', 'image/jpeg', 10, 7, 1, 'IMG_0001.JPG', 1, 'a-test')`).run();
    old.close();
    const db = openModuleDatabase(file, INVENTORY_SCHEMA).db;
    try {
      const inventory = new Inventory(db);
      expect(inventory.picture(1)?.source).toEqual({ url: "https://example.com/made-up/hatchback.png" });
      expect(inventory.picture(2)?.source).toEqual({ mail: 7, image: 1, name: "IMG_0001.JPG" });
      const kept = { file: `${"c".repeat(64)}.jpg`, type: "image/jpeg" as const, bytes: 10, setAt: 2, setBy: "a-test" };
      inventory.setPicture(2, { ...kept, source: { attached: 3, name: "IMG_0101.jpg" } });
      expect(inventory.picture(2)?.source).toEqual({ attached: 3, name: "IMG_0101.jpg" });
      // One source each, as the table holds.
      expect(() => db.prepare(`UPDATE picture SET url = 'https://example.com/x.png' WHERE item_id = 2`).run()).toThrow(/CHECK/);
    } finally {
      db.close();
    }
  });
});
