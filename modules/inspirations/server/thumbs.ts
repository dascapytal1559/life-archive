// The map's small pictures (mapHttp.ts's /map/thumbs and /map/atlas): each kept picture cut to a square with rounded
// corners at two sizes, made by sharp (libvips, on macOS and Linux alike) the first time the map asks for one and kept
// on disk in the module's folder, beside its files, by the picture's content hash:
//
//   thumbs/<size>-v<VERSION>/<ab>/<sha256>.webp     one picture: `tile` (96 px) for the map's middle zoom, `close`
//                                                    (320 px) for its close-up
//   thumbs/atlas-v<VERSION>/<set>-<page>-<key>.webp  ATLAS_PER_PAGE tiles in one picture, ATLAS_COLUMNS to a row, so
//                                                    the map draws a few hundred of them from one request; its key is
//                                                    a hash of the pictures in it, in order, and a page made anew
//                                                    removes the page's older pictures
//
// They are copies of his kept pictures, made smaller: derived, made again from the files whenever missing (a folder
// removed whole loses nothing), and never sent anywhere but his own pages. A picture sharp cannot read (a broken
// file, a type it cannot open) has no thumbnail, and the map draws the item's placeholder instead.

import { createHash, randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

/** Each thumbnail's side, in pixels. */
export const THUMB_SIZES = { tile: 96, close: 320 } as const;
export type ThumbSize = keyof typeof THUMB_SIZES;
export const isThumbSize = (value: unknown): value is ThumbSize => typeof value === "string" && Object.hasOwn(THUMB_SIZES, value);

/** The thumbnails' folder, in the module's folder. */
export const THUMBS_FOLDER = "thumbs";

/** Their look's version: raised when it changes, so every thumbnail is made again (the old folders can be removed). */
export const THUMBS_VERSION = 1;

/** An atlas page's tiles across, and how many it holds. */
export const ATLAS_COLUMNS = 16;
export const ATLAS_PER_PAGE = 256;

/** A picture to make thumbnails of: its path from the module's folder, and its content hash. */
export interface ThumbSource {
  path: string;
  sha256: string;
}

/** Where `sha256`'s thumbnail of `size` is kept, from the module's folder. */
export const thumbPath = (sha256: string, size: ThumbSize): string => join(THUMBS_FOLDER, `${size}-v${THUMBS_VERSION}`, sha256.slice(0, 2), `${sha256}.webp`);

/** An atlas page's key: a hash of what it holds, in order, and of how it is drawn. */
export const atlasKey = (shas: readonly string[]): string =>
  createHash("sha256").update(JSON.stringify([THUMBS_VERSION, THUMB_SIZES.tile, ATLAS_COLUMNS, shas])).digest("hex").slice(0, 16);

/** The pictured items of a map, split into atlas pages: each page's key, and each item's place in the atlas (page × ATLAS_PER_PAGE + cell). */
export function atlasPages(pictured: ReadonlyArray<{ item: number; sha256: string }>): { pages: Array<{ key: string; items: number[] }>; tile: Map<number, number> } {
  const sorted = [...pictured].sort((a, b) => a.item - b.item);
  const pages: Array<{ key: string; items: number[] }> = [];
  const tile = new Map<number, number>();
  for (let start = 0; start < sorted.length; start += ATLAS_PER_PAGE) {
    const page = sorted.slice(start, start + ATLAS_PER_PAGE);
    pages.push({ key: atlasKey(page.map((one) => one.sha256)), items: page.map((one) => one.item) });
    page.forEach((one, cell) => tile.set(one.item, start + cell));
  }
  return { pages, tile };
}

/** A square with rounded corners, as a mask: what the thumbnail keeps of the picture. */
const roundMask = (side: number): Buffer => {
  const r = Math.round(side * 0.12);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><rect width="${side}" height="${side}" rx="${r}" ry="${r}"/></svg>`);
};

/** The thumbnails being made now, by their path: two asks for one wait for the same making. */
const making = new Map<string, Promise<string | null>>();

/** The pictures sharp could not read, by hash and size: not tried again until the server starts again. */
const unreadable = new Set<string>();

/** Writes `bytes` (made by `make`) to `target` whole: into a file of its own beside it first, then renamed over it. */
async function writeWhole(target: string, make: (to: string) => Promise<unknown>): Promise<void> {
  await mkdir(join(target, ".."), { recursive: true });
  const part = `${target}.${randomBytes(4).toString("hex")}.part`;
  try {
    await make(part);
    await rename(part, target);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

const exists = (path: string) => stat(path).then(() => true, () => false);

/**
 * The thumbnail of `source` at `size` on disk, made now when it is not there yet; null when the picture cannot be read.
 * `moduleFolder` is the module's folder, which `source.path` is from. A failure of this Mac's own (a system error: too
 * many files open, a full disk) is thrown, and the picture tried again next time.
 */
export function thumbOf(moduleFolder: string, source: ThumbSource, size: ThumbSize): Promise<string | null> {
  const target = join(moduleFolder, thumbPath(source.sha256, size));
  if (unreadable.has(`${source.sha256}:${size}`)) return Promise.resolve(null);
  const already = making.get(target);
  if (already) return already;
  const side = THUMB_SIZES[size];
  const made = (async () => {
    if (await exists(target)) return target;
    try {
      await writeWhole(target, (to) =>
        sharp(join(moduleFolder, source.path), { failOn: "none", animated: false })
          .rotate()
          .resize(side, side, { fit: "cover", position: sharp.strategy.attention })
          .ensureAlpha()
          .composite([{ input: roundMask(side), blend: "dest-in" }])
          .webp({ quality: size === "tile" ? 70 : 78, alphaQuality: 60, effort: 3 })
          .toFile(to),
      );
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code) throw error;
      unreadable.add(`${source.sha256}:${size}`);
      return null;
    }
  })().finally(() => making.delete(target));
  making.set(target, made);
  return made;
}

/** Where an atlas page is kept, from the module's folder. */
export const atlasPath = (set: string, page: number, key: string): string => join(THUMBS_FOLDER, `atlas-v${THUMBS_VERSION}`, `${set}-${page}-${key}.webp`);

/** How many tile thumbnails an atlas page makes at once. */
const ATLAS_MAKING = 4;

/**
 * Atlas page `page` of `set` on disk (its `sources` in order, each a tile thumbnail, a picture that cannot be read left
 * empty), made now when it is not there yet; the page's older pictures (other keys) are removed once it is made. A tile
 * that failed for a reason of this Mac's own (thumbOf) fails the page, which is not written, so no tile is kept empty
 * for it.
 */
export function atlasOf(moduleFolder: string, set: string, page: number, sources: readonly ThumbSource[]): Promise<string> {
  const key = atlasKey(sources.map((one) => one.sha256));
  const name = atlasPath(set, page, key);
  const target = join(moduleFolder, name);
  const already = making.get(target);
  if (already) return already as Promise<string>;
  const made = (async () => {
    if (await exists(target)) return target;
    const tiles: Array<string | null> = new Array(sources.length).fill(null);
    for (let start = 0; start < sources.length; start += ATLAS_MAKING) {
      const batch = sources.slice(start, start + ATLAS_MAKING);
      const done = await Promise.all(batch.map((one) => thumbOf(moduleFolder, one, "tile")));
      done.forEach((path, i) => (tiles[start + i] = path));
    }
    const side = THUMB_SIZES.tile;
    const rows = Math.max(1, Math.ceil(sources.length / ATLAS_COLUMNS));
    await writeWhole(target, (to) =>
      sharp({ create: { width: ATLAS_COLUMNS * side, height: rows * side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite(tiles.flatMap((path, cell) => (path ? [{ input: path, left: (cell % ATLAS_COLUMNS) * side, top: Math.floor(cell / ATLAS_COLUMNS) * side }] : [])))
        .webp({ quality: 72, alphaQuality: 60, effort: 3 })
        .toFile(to),
    );
    // The page's pictures from before (another key) are of no use now.
    const folder = join(target, "..");
    const prefix = `${set}-${page}-`;
    const old = (await readdir(folder)).filter((file) => file.startsWith(prefix) && file.endsWith(".webp") && file !== `${prefix}${key}.webp`);
    await Promise.all(old.map((file) => rm(join(folder, file), { force: true })));
    return target;
  })().finally(() => making.delete(target));
  making.set(target, made);
  return made;
}
