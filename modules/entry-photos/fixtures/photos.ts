// The attached photos' made-up data, for `npm run testing-data` and the tests: pictures drawn here (a plate on a table,
// shapes and colours alone, nobody's photograph), each a JPEG whose EXIF says when it was "taken", attached to the day
// before today, the made-up journal's day (the journal module's fixture writes it), as an agent would attach a
// breakfast (with his word for it, its caption) and a dinner (with none) the owner sent it.

import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { addDays, dayKey, isoAt, wallClock } from "life-archive/sdk/server.ts";
import { pictureKind, takenAt } from "../server/picture.ts";
import { photoStore } from "../server/store.ts";

/** A made-up photo: a table of `table`, a plate of `plate` with `food` on it, `width` by `height`, taken at `taken` (ms). */
export async function madeUpPhoto({ table, plate, food, width = 1200, height = 900, taken, format = "jpeg" }: {
  table: string; plate: string; food: string; width?: number; height?: number; taken?: number; format?: "jpeg" | "png" | "webp";
}): Promise<Buffer> {
  const r = Math.round(Math.min(width, height) * 0.36);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${table}"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${r}" fill="${plate}"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${Math.round(r * 0.78)}" fill="none" stroke="#00000018" stroke-width="6"/>
    <ellipse cx="${width / 2 - r * 0.15}" cy="${height / 2}" rx="${r * 0.42}" ry="${r * 0.3}" fill="${food}"/>
    <circle cx="${width / 2 + r * 0.35}" cy="${height / 2 - r * 0.2}" r="${r * 0.16}" fill="${food}" opacity="0.7"/>
  </svg>`;
  const image = sharp(Buffer.from(svg));
  const stamped = taken === undefined ? image : image.withExif({ IFD2: { DateTimeOriginal: exifStamp(taken), OffsetTimeOriginal: isoAt(taken).slice(-6) } });
  return format === "png" ? stamped.png().toBuffer() : format === "webp" ? stamped.webp().toBuffer() : stamped.jpeg({ quality: 88 }).toBuffer();
}

/** An instant as EXIF writes a capture time, the archive's clock's: "2026:11:20 08:12:33". */
const exifStamp = (ms: number): string => isoAt(ms).slice(0, 19).replace("T", " ").replace(/-/g, ":");

/** Writes the made-up photos into the module's database `db` and its folder in the testing folder `dataDir`. */
export async function writeMadeUpPhotos(dataDir: string, db: DatabaseSync, now = Date.now()): Promise<void> {
  const day = addDays(dayKey(now), -1);
  const store = photoStore(db, dataDir, { rowsAt: () => [] });
  const drawn = [
    { name: "IMG_0101.jpg", caption: "Breakfast", bytes: await madeUpPhoto({ table: "#c9a27a", plate: "#f4f1ea", food: "#e0a33a", taken: wallClock(day, "08:12") }) },
    { name: "IMG_0107.jpg", caption: null, bytes: await madeUpPhoto({ table: "#3b4a5a", plate: "#efe9df", food: "#9b3b2f", taken: wallClock(day, "19:40") }) },
  ];
  const handed = drawn.map(({ name, caption, bytes }) => ({ bytes, name, caption, ...pictureKind(bytes)!, takenAt: takenAt(bytes) }));
  await store.attach({ day }, day, handed, "testing-data", wallClock(day, "21:05"));
}
