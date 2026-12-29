// AttachedPhotoFiles (originals.ts) over a store of the test's own and a made-up photo: a photo's original handed over
// byte for byte, with its name and type, its read kept in the trail as the asker's with why, to the agent he sent it to
// alone, and to each agent that attached the same photo; a number that names no photo, and a photo sent to another
// agent, refused, saying so, with nothing kept in the trail.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { madeUpPhoto } from "../fixtures/photos.ts";
import { AttachedPhotoFiles } from "../services.ts";
import { attachedPhotoFilesLayer, ORIGINAL_READ } from "./originals.ts";
import { pictureKind } from "./picture.ts";
import { ENTRY_PHOTOS_DATABASE, PhotoStore } from "./store.ts";

let folder: string;
let plate: Buffer;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-entry-photos-originals-"));
  plate = await madeUpPhoto({ table: "#c9a27a", plate: "#f4f1ea", food: "#e0a33a", width: 200, height: 150 });
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("a photo's original, for another module", () => {
  it("is handed over byte for byte by its number to the agent he sent it to, its read kept in the trail with why; no such photo, or another agent, is refused", async () => {
    const db = new DatabaseSync(":memory:");
    for (const step of ENTRY_PHOTOS_DATABASE.migrations) db.exec(step);
    const store = new PhotoStore(db, folder, { rowsAt: () => [] });
    const [attached] = await store.attach({ day: "2026-11-20" }, "2026-11-20", [{ bytes: plate, name: "IMG_0101.jpg", caption: "my bike", ...pictureKind(plate)!, takenAt: null }], "albert", 1);
    const id = attached!.photo.id;
    const trail: Array<{ surface: string; reader: string | null; what: string; scope: unknown; why?: string | null }> = [];
    const layer = attachedPhotoFilesLayer(store, { record: (read) => { trail.push(read); } });
    const ask = (photo: number, reader = "albert") =>
      Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* AttachedPhotoFiles).original(photo, reader, "the picture of inventory item 3");
        }).pipe(Effect.provide(layer), Effect.match({ onFailure: (error) => ({ refused: error.message }), onSuccess: (file) => file })),
      );
    const got = await ask(id);
    expect(got).toMatchObject({ name: "IMG_0101.jpg", type: pictureKind(plate)!.type });
    expect(Buffer.from((got as { content: Uint8Array }).content).equals(plate)).toBe(true);
    expect(trail).toEqual([{ surface: "mcp", reader: "albert", what: ORIGINAL_READ, scope: { photo: id }, why: "the picture of inventory item 3" }]);
    expect(await ask(99)).toEqual({ refused: "there is no attached photo 99 (give its number as entry_photos_list lists it)" });
    expect(await ask(id, "made-up-agent")).toEqual({ refused: `attached photo ${id} was sent to another agent, not made-up-agent: a photo he sent is given back only to the agent he sent it to` });
    expect(trail).toHaveLength(1);
    // He sends the same photo to that agent too, and it attaches it: it is handed over to it as well.
    await store.attach({ day: "2026-11-20" }, "2026-11-20", [{ bytes: plate, name: "IMG_0101.jpg", caption: null, ...pictureKind(plate)!, takenAt: null }], "made-up-agent", 2);
    expect(await ask(id, "made-up-agent")).toMatchObject({ name: "IMG_0101.jpg" });
    expect(await ask(id)).toMatchObject({ name: "IMG_0101.jpg" });
    db.close();
  });
});
