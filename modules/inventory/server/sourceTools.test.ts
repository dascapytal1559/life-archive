// inventory_picture (pictureTools.ts) from a photo he sent an agent, by its number, through the attached photos module's
// AttachedPhotoFiles (a made-up one here, with the made-up pictures, which hands a photo to the agent he sent it to
// alone): kept byte for byte with where it came from, its read asked of that module as the agent's with why; one replaces
// another, its undo the call that gives the first back; and what that module refuses (a number that names nothing, a
// photo sent to another agent) is refused as it says, the picture the item had kept. With the module off, the door's own
// test (pictureTools.test.ts) holds that it is refused, saying so.

import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_PICTURES } from "../fixtures/inventory.ts";
import inventoryModule from "../module.ts";
import { AttachedPhotoFiles } from "../services.ts";
import { itemsAnswer } from "./http.ts";
import { picturesFolder } from "./pictures.ts";
import { Inventory, NO_SETUP } from "./store.ts";

let root: string;
let life: TestingLifeArchive;
let cooker: Buffer;
let pan: Buffer;
const reads: Array<{ photo: number; reader: string; why: string }> = [];

/** A made-up attached photos module: photos 3 and 4 he sent albert (the rice cooker, the frying pan), photo 5 another agent. */
const attached = AttachedPhotoFiles.of({
  original: (photo, reader, why) =>
    Effect.suspend(() => {
      if (photo === 5 && reader !== "made-up-agent") return Effect.fail(new Error(`attached photo 5 was sent to another agent, not ${reader}: a photo he sent is given back only to the agent he sent it to`));
      reads.push({ photo, reader, why });
      if (photo === 3) return Effect.succeed({ name: "IMG_0101.png", type: "image/png", content: new Uint8Array(cooker) });
      if (photo === 4) return Effect.succeed({ name: "IMG_0102.png", type: "image/png", content: new Uint8Array(pan) });
      return Effect.fail(new Error(`there is no attached photo ${photo}`));
    }),
});

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-inventory-sent-pictures-"));
  life = await testingLifeArchive(root, inventoryModule);
  const filing = { by: "a-test", now: Date.now(), toldAt: Date.now() };
  new Inventory(life.module.db!).add([{ what: "hatchback", brand: "Fictimotors", model: "2015 sport", domain: "car", status: "owned", owner: null, ...NO_SETUP, words: null }], [], filing);
  cooker = await readFile(MADE_UP_PICTURES.riceCooker);
  pan = await readFile(MADE_UP_PICTURES.fryingPan);
}, 60_000);

afterAll(async () => {
  life?.close();
  await rm(root, { recursive: true, force: true });
});

const tool = () => life.module.answers.agents!.tools.find((one) => one.name === "inventory_picture")!;
/** The tool's answer to albert, or its refusal's words, with the attached photos module on. */
const run = (input: Record<string, unknown>): Promise<unknown> =>
  Effect.runPromise(
    (tool().run(input as never, { agent: "albert", grants: ["write:inventory"] }) as Effect.Effect<unknown, Error, AttachedPhotoFiles>).pipe(
      Effect.provideService(AttachedPhotoFiles, attached),
      Effect.match({ onFailure: (error) => ({ refused: error.message }), onSuccess: (value) => value }),
    ),
  );
const kept = () => readdir(picturesFolder(root)).catch(() => [] as string[]);
const pageItem = () => itemsAnswer(new Inventory(life.module.db!)).items.find((item) => item.id === 1)!;

describe("a photo he sent an agent, as an item's picture", () => {
  it("is kept byte for byte by its number, with the number and its file's name, read as the agent's with the item it is for", async () => {
    expect(await run({ item: 1, attached_photo: 3 })).toEqual({
      item: 1,
      picture: { from: "a photo he sent: attached photo 3 (IMG_0101.png)", type: "image/png", bytes: cooker.byteLength },
      undo: 'inventory_picture_remove with {"item":1}',
    });
    expect(reads.at(-1)).toEqual({ photo: 3, reader: "albert", why: "the picture of inventory item 1" });
    const files = await kept();
    expect(files).toHaveLength(1);
    expect((await readFile(join(picturesFolder(root), files[0]!))).equals(cooker)).toBe(true);
    expect(new Inventory(life.module.db!).picture(1)?.source).toEqual({ attached: 3, name: "IMG_0101.png" });
    expect(pageItem().picture?.source).toBe("a photo he sent: attached photo 3 (IMG_0101.png)");
  });

  it("is replaced by another, the first's file gone and its undo the call that gives it back", async () => {
    expect(await run({ item: 1, attached_photo: 4 })).toEqual({
      item: 1,
      picture: { from: "a photo he sent: attached photo 4 (IMG_0102.png)", type: "image/png", bytes: pan.byteLength },
      replaced: { from: "a photo he sent: attached photo 3 (IMG_0101.png)", type: "image/png", bytes: cooker.byteLength },
      undo: 'inventory_picture with {"item":1,"attached_photo":3}',
    });
    const files = await kept();
    expect(files).toHaveLength(1);
    expect((await readFile(join(picturesFolder(root), files[0]!))).equals(pan)).toBe(true);
  });

  it("refuses a number that names no photo, and a photo he sent another agent, keeping the one it had", async () => {
    const readsBefore = reads.length;
    expect(await run({ item: 1, attached_photo: 5 })).toEqual({ refused: "no picture given: attached photo 5 was sent to another agent, not albert: a photo he sent is given back only to the agent he sent it to" });
    expect(reads.length).toBe(readsBefore);
    expect(await run({ item: 1, attached_photo: 8 })).toEqual({ refused: "no picture given: there is no attached photo 8" });
    expect(pageItem().picture?.source).toBe("a photo he sent: attached photo 4 (IMG_0102.png)");
    expect(await kept()).toHaveLength(1);
  });
});
