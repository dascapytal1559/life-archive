// What the archive reads of a photo's file without looking at its picture (picture.ts): its kind from its first bytes,
// and when its EXIF says it was taken, in each container a phone or a camera writes it in, from made-up pictures drawn
// here (fixtures/photos.ts) with a made-up capture time; and nothing at all from a file that says nothing or is no
// picture.

import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { madeUpPhoto } from "../fixtures/photos.ts";
import { pictureKind, takenAt } from "./picture.ts";

const stamped = (format: "jpeg" | "png" | "webp" | "avif" | "tiff", exif?: Record<string, string>) => {
  const image = sharp({ create: { width: 32, height: 24, channels: 3, background: { r: 90, g: 140, b: 60 } } });
  const withTime = exif ? image.withExif({ IFD2: exif }) : image;
  return withTime[format]().toBuffer();
};

/**
 * A TIFF of nothing but its tags, made by hand (libvips writes no EXIF into a TIFF it saves): IFD0 pointing at an EXIF
 * IFD holding DateTimeOriginal and OffsetTimeOriginal, little-endian, as a camera's TIFF or a raw file keeps them.
 */
function handMadeTiff(stamp: string, offset: string): Buffer {
  const out = Buffer.alloc(128);
  out.write("II*\0", 0, "latin1");
  out.writeUInt32LE(8, 4); // IFD0 at 8
  out.writeUInt16LE(1, 8); // one entry: the EXIF IFD's place
  out.writeUInt16LE(0x8769, 10);
  out.writeUInt16LE(4, 12);
  out.writeUInt32LE(1, 14);
  out.writeUInt32LE(26, 18);
  out.writeUInt32LE(0, 22); // no next IFD
  out.writeUInt16LE(2, 26); // the EXIF IFD: two entries
  out.writeUInt16LE(0x9003, 28);
  out.writeUInt16LE(2, 30);
  out.writeUInt32LE(20, 32);
  out.writeUInt32LE(60, 36);
  out.writeUInt16LE(0x9011, 40);
  out.writeUInt16LE(2, 42);
  out.writeUInt32LE(7, 44);
  out.writeUInt32LE(84, 48);
  out.writeUInt32LE(0, 52);
  out.write(`${stamp}\0`, 60, "latin1");
  out.write(`${offset}\0`, 84, "latin1");
  return out;
}

describe("a photo's kind", () => {
  it("is read from its first bytes, never its name", async () => {
    expect(pictureKind(await stamped("jpeg"))).toEqual({ type: "image/jpeg", extension: "jpg" });
    expect(pictureKind(await stamped("png"))).toEqual({ type: "image/png", extension: "png" });
    expect(pictureKind(await stamped("webp"))).toEqual({ type: "image/webp", extension: "webp" });
    expect(pictureKind(await stamped("avif"))).toEqual({ type: "image/avif", extension: "avif" });
    expect(pictureKind(await stamped("tiff"))).toEqual({ type: "image/tiff", extension: "tiff" });
    // A HEIC, as an iPhone writes one, by its brand: its box's head alone is made up here.
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic", "latin1"), Buffer.alloc(12)]);
    expect(pictureKind(heic)).toEqual({ type: "image/heic", extension: "heic" });
    expect(pictureKind(Buffer.from("GIF89a....", "latin1"))).toEqual({ type: "image/gif", extension: "gif" });
  });

  it("is none for what is no picture: a text, a PDF, an MP4, nothing", () => {
    expect(pictureKind(Buffer.from("a made-up note, not a photo"))).toBeNull();
    expect(pictureKind(Buffer.from("%PDF-1.7\n", "latin1"))).toBeNull();
    expect(pictureKind(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(12)]))).toBeNull();
    expect(pictureKind(Buffer.alloc(0))).toBeNull();
  });
});

describe("when a photo was taken", () => {
  it("is its EXIF's DateTimeOriginal with its offset, in a JPEG, a PNG, a WebP, an AVIF and a TIFF", async () => {
    const exif = { DateTimeOriginal: "2026:11:20 08:12:33", OffsetTimeOriginal: "+11:00" };
    for (const format of ["jpeg", "png", "webp", "avif"] as const) {
      expect(takenAt(await stamped(format, exif)), format).toBe("2026-11-20T08:12:33+11:00");
    }
    expect(takenAt(handMadeTiff("2026:11:20 08:12:33", "+11:00"))).toBe("2026-11-20T08:12:33+11:00");
  });

  it("is the camera's own clock when the file gives no offset, and DateTimeDigitized when it has no original", async () => {
    expect(takenAt(await stamped("jpeg", { DateTimeOriginal: "2025:01:02 03:04:05" }))).toBe("2025-01-02T03:04:05");
    expect(takenAt(await stamped("jpeg", { DateTimeDigitized: "2025:06:07 19:40:00", OffsetTimeDigitized: "-04:00" }))).toBe("2025-06-07T19:40:00-04:00");
  });

  it("is the made-up fixture's own time", async () => {
    const taken = Date.parse("2026-11-20T08:12:00+11:00");
    const bytes = await madeUpPhoto({ table: "#c9a27a", plate: "#f4f1ea", food: "#e0a33a", width: 120, height: 90, taken });
    expect(takenAt(bytes)).toMatch(/^2026-11-(19|20)T\d{2}:12:00[+-]\d{2}:\d{2}$/);
  });

  it("is none for a photo that says nothing, a date of zeros, a broken table, or what is no picture", async () => {
    expect(takenAt(await stamped("jpeg"))).toBeNull();
    expect(takenAt(await stamped("jpeg", { DateTimeOriginal: "0000:00:00 00:00:00" }))).toBeNull();
    const broken = Buffer.from(await stamped("jpeg", { DateTimeOriginal: "2026:11:20 08:12:33" }));
    const tiff = broken.indexOf(Buffer.from("Exif\0\0", "latin1")) + 6;
    broken.writeUInt32LE(0x7fffffff, tiff + 4);
    expect(takenAt(broken)).toBeNull();
    expect(takenAt(Buffer.from("Exif\0\0II*\0 not really a picture", "latin1"))).toBeNull();
  });
});
