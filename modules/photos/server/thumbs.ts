// What is made of a small picture, by plain image arithmetic (sharp) and no model: a tile (TILE pixels square, raw
// RGB) for the atlas, and the small picture itself made no bigger than THUMB_EDGE; a photo's colour, the mean of its
// tile's pixels; and an atlas page, a square of tiles in one JPEG. Everything here stays in memory: nothing is written.

import sharp from "sharp";
import { ATLAS_COLUMNS, ATLAS_PER_PAGE, THUMB_EDGE, TILE, TILE_BYTES } from "../wire.ts";

/** A photo's tile and small picture, from the picture `source` (a file's path, or its bytes). */
export async function picturesOf(source: string | Buffer): Promise<{ tile: Buffer; thumb: Buffer }> {
  // Turned upright first, by what the file says of how it was held.
  const upright = sharp(source, { failOn: "none", animated: false }).rotate();
  const [tile, thumb] = await Promise.all([
    upright.clone().resize(TILE, TILE, { fit: "cover", position: "centre" }).removeAlpha().toColourspace("srgb").raw().toBuffer(),
    upright.clone().resize(THUMB_EDGE, THUMB_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 72, mozjpeg: true }).toBuffer(),
  ]);
  if (tile.length !== TILE_BYTES) throw new Error(`a tile came out as ${tile.length} bytes, not ${TILE_BYTES}`);
  return { tile, thumb };
}

/** A tile's mean colour, 0..255 each: the photo's colour as the page's dots and its Colour arrangement use it. */
export function meanColour(tile: Uint8Array): [number, number, number] {
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < TILE_BYTES; i += 3) { r += tile[i]!; g += tile[i + 1]!; b += tile[i + 2]!; }
  const n = TILE * TILE;
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

/** How many atlas pages `count` photos take. */
export const pagesFor = (count: number): number => Math.ceil(count / ATLAS_PER_PAGE);

/**
 * Atlas page `page` of `tiles` (every photo's tile, in slot order) as one JPEG: tile `i` of the page at column
 * `i % ATLAS_COLUMNS`, row `i / ATLAS_COLUMNS`; the places past the last photo black.
 */
export async function atlasJpeg(tiles: readonly Uint8Array[], page: number): Promise<Buffer> {
  const side = ATLAS_COLUMNS * TILE, raw = Buffer.alloc(side * side * 3), first = page * ATLAS_PER_PAGE;
  const here = Math.max(0, Math.min(ATLAS_PER_PAGE, tiles.length - first));
  for (let i = 0; i < here; i++) {
    const tile = tiles[first + i]!, left = (i % ATLAS_COLUMNS) * TILE, top = Math.floor(i / ATLAS_COLUMNS) * TILE;
    for (let y = 0; y < TILE; y++) raw.set(tile.subarray(y * TILE * 3, (y + 1) * TILE * 3), ((top + y) * side + left) * 3);
  }
  // Colour kept at full detail (4:4:4): a tile is small, and halved colour would smear one into the next.
  return sharp(raw, { raw: { width: side, height: side, channels: 3 } }).jpeg({ quality: 84, chromaSubsampling: "4:4:4" }).toBuffer();
}
