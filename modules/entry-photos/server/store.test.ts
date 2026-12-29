// The attached photos' store (store.ts) over a database and a folder of the test's own: its caption migration gives
// every photo attached before it no caption and holds a caption to its bounds; a caption is kept as given, set and
// taken away by number, and a photo attached again takes the caption given with it and keeps its own when given none;
// the senders' migration keeps each photo attached before it as sent to its attacher alone, and the same photo
// attached by a second agent is one photo, sent to both, its first caption kept.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { madeUpPhoto } from "../fixtures/photos.ts";
import { pictureKind } from "./picture.ts";
import { ENTRY_PHOTOS_DATABASE, MOST_CAPTION_CHARACTERS, PhotoStore, type Handed } from "./store.ts";

// The step that added the caption, by its place: steps are only ever added after it.
const CAPTION_MIGRATION = 4;

let folder: string;
let plate: Buffer;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-entry-photos-store-"));
  plate = await madeUpPhoto({ table: "#c9a27a", plate: "#f4f1ea", food: "#e0a33a", width: 200, height: 150 });
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

const handed = (bytes: Buffer, caption: string | null): Handed => ({ bytes, name: "IMG_0101.jpg", caption, ...pictureKind(bytes)!, takenAt: null });

function database(upTo = ENTRY_PHOTOS_DATABASE.migrations.length): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const step of ENTRY_PHOTOS_DATABASE.migrations.slice(0, upTo)) db.exec(step);
  return db;
}

describe("the caption migration", () => {
  it("gives each photo attached before it no caption, and holds a caption to between 1 and the most characters", () => {
    const db = database(CAPTION_MIGRATION);
    db.prepare(
      "INSERT INTO photo (day, file, name, type, bytes, sha256, attached_at, attached_by) VALUES ('2026-11-20', 'photos/2026-11-20/x.jpg', 'IMG_0101.jpg', 'image/jpeg', 10, ?, 1, 'albert')",
    ).run("a".repeat(64));
    db.exec(ENTRY_PHOTOS_DATABASE.migrations[CAPTION_MIGRATION]!);
    expect(db.prepare("SELECT caption FROM photo").all()).toEqual([{ caption: null }]);
    expect(() => db.prepare("UPDATE photo SET caption = ''").run()).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE photo SET caption = ?").run("x".repeat(MOST_CAPTION_CHARACTERS + 1))).toThrow(/CHECK/);
    db.prepare("UPDATE photo SET caption = ?").run("x".repeat(MOST_CAPTION_CHARACTERS));
    db.close();
  });
});

describe("the senders' migration", () => {
  it("keeps each photo attached before it as sent to the agent that attached it, and to no other", () => {
    const step = ENTRY_PHOTOS_DATABASE.migrations.findIndex((one) => one.includes("CREATE TABLE photo_sender"));
    expect(step).toBeGreaterThan(CAPTION_MIGRATION);
    const db = database(step);
    db.prepare(
      "INSERT INTO photo (day, file, name, type, bytes, sha256, attached_at, attached_by) VALUES ('2026-11-20', 'photos/2026-11-20/x.jpg', 'IMG_0101.jpg', 'image/jpeg', 10, ?, 7, 'albert')",
    ).run("a".repeat(64));
    for (const later of ENTRY_PHOTOS_DATABASE.migrations.slice(step)) db.exec(later);
    expect(db.prepare("SELECT photo, agent, sent_at FROM photo_sender").all()).toEqual([{ photo: 1, agent: "albert", sent_at: 7 }]);
    expect(new PhotoStore(db, folder, { rowsAt: () => [] }).original(1)?.sentTo).toEqual(["albert"]);
    db.close();
  });
});

describe("a photo he sent to two agents", () => {
  it("is one photo, shown back to each, its first agent's caption never taken by the other's, and gone with both when removed", async () => {
    const db = database();
    const store = new PhotoStore(db, folder, { rowsAt: () => [] });
    const day = "2026-11-21";
    const [first] = await store.attach({ day }, day, [handed(plate, "breakfast")], "albert", 1);
    const [second] = await store.attach({ day }, day, [handed(plate, "lunch")], "made-up-agent", 2);
    expect(second!.replayed).toBe(true);
    expect(second!.photo.id).toBe(first!.photo.id);
    expect(store.of({ day }).map((photo) => [photo.id, photo.caption, photo.attachedBy])).toEqual([[first!.photo.id, "breakfast", "albert"]]);
    expect(store.original(first!.photo.id)?.sentTo).toEqual(["albert", "made-up-agent"]);
    const [again] = await store.attach({ day }, day, [handed(plate, "brunch")], "albert", 3);
    expect(again!.photo.caption).toBe("breakfast");
    store.caption([{ id: first!.photo.id, caption: null }]);
    const [filled] = await store.attach({ day }, day, [handed(plate, "lunch")], "made-up-agent", 4);
    expect(filled!.photo.caption).toBe("lunch");
    expect(store.original(first!.photo.id)?.sentTo).toEqual(["albert", "made-up-agent"]);
    await store.remove([first!.photo.id]);
    expect(db.prepare("SELECT count(*) AS senders FROM photo_sender").get()).toEqual({ senders: 0 });
    db.close();
  });
});

describe("captions", () => {
  it("keeps a caption as given, sets and takes it away by number, and answers what each was", async () => {
    const db = database();
    const store = new PhotoStore(db, folder, { rowsAt: () => [] });
    const [first] = await store.attach({ day: "2026-11-20" }, "2026-11-20", [handed(plate, "breakfast, before the run\nwith tea")], "albert", 1);
    expect(first!.photo.caption).toBe("breakfast, before the run\nwith tea");
    const [changed] = store.caption([{ id: first!.photo.id, caption: "breakfast" }]);
    expect([changed!.was.caption, changed!.now.caption]).toEqual(["breakfast, before the run\nwith tea", "breakfast"]);
    expect(store.of({ day: "2026-11-20" }).map((photo) => photo.caption)).toEqual(["breakfast"]);
    // Attached again with no caption, it keeps its own; with one, it takes it.
    const [kept] = await store.attach({ day: "2026-11-20" }, "2026-11-20", [handed(plate, null)], "albert", 2);
    expect([kept!.replayed, kept!.photo.caption]).toEqual([true, "breakfast"]);
    const [taken] = await store.attach({ day: "2026-11-20" }, "2026-11-20", [handed(plate, "dinner")], "albert", 3);
    expect([taken!.replayed, taken!.photo.caption]).toEqual([true, "dinner"]);
    store.caption([{ id: first!.photo.id, caption: null }]);
    expect(store.of({ day: "2026-11-20" }).map((photo) => photo.caption)).toEqual([null]);
    db.close();
  });
});
