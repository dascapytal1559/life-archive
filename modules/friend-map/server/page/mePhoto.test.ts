// Your photo's files (mePhoto.ts), a plain native helper (docs/effect.md, "Which side of the rule"): it keeps one photo
// at most, and a HEIC conversion's working files are gone whether it works or fails. The bytes are made up: only their
// first few, which say what kind of image they are.

import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InvalidInputError } from "../../page/src/invalidInput.ts";
import { currentPhoto, heicToJpeg, photoDir, removePhoto, savePhoto } from "./mePhoto.ts";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic", "latin1"), Buffer.alloc(12)]);

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-me-photo-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

const kept = async () => (await readdir(photoDir(dataDir))).sort();

describe("your photo", () => {
  it("keeps one photo, the last saved, and removes it", async () => {
    await savePhoto(dataDir, JPEG);
    await savePhoto(dataDir, PNG);
    expect(await kept()).toEqual(["photo.png"]);
    expect(await currentPhoto(dataDir)).toMatchObject({ type: "image/png" });
    await removePhoto(dataDir);
    expect(await currentPhoto(dataDir)).toBeNull();
  });

  it("keeps a HEIC photo as the JPEG its converter makes, and refuses one it cannot convert, keeping the photo before", async () => {
    await savePhoto(dataDir, PNG);
    await savePhoto(dataDir, HEIC, async () => JPEG);
    expect(await kept()).toEqual(["photo.jpg"]);
    await expect(savePhoto(dataDir, HEIC, async () => Promise.reject(new Error("unreadable")))).rejects.toThrow(InvalidInputError);
    expect(await kept()).toEqual(["photo.jpg"]);
  });

  it("refuses what is not a photo", async () => {
    await expect(savePhoto(dataDir, Buffer.from("not an image"))).rejects.toThrow(InvalidInputError);
    await expect(savePhoto(dataDir, Buffer.alloc(0))).rejects.toThrow(InvalidInputError);
  });

  it("leaves no working file when a HEIC conversion fails (sips refuses the bytes)", async () => {
    const work = join(dataDir, "work");
    await mkdir(work);
    await expect(heicToJpeg(HEIC, work)).rejects.toThrow();
    expect(await readdir(work)).toEqual([]);
  });

  it("refuses a HEIC photo off macOS, which has no sips, saying what to send instead", async () => {
    await expect(savePhoto(dataDir, HEIC, (heic, dir) => heicToJpeg(heic, dir, "linux"))).rejects.toThrow(/not a Mac: send a JPEG, PNG or WebP/);
    expect(await kept()).toEqual([]);
  });
});
