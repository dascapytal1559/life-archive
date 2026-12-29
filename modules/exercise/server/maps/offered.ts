// The maps kept on this Mac as the exercise module offers them to the other modules (../../services.ts's LocalMaps):
// each region's box, a tile of its map and a range of its labels' glyphs, read where they lie (tiles.ts's store, the
// fonts' folder). Only reads; a region, font or range that is no name of one answers none, never a path outside maps/.

import { readFile } from "node:fs/promises";
import { Effect } from "life-archive/sdk/server.ts";
import type { LocalMaps } from "../../services.ts";
import { glyphFile, MAP_FONTS, REGION_ID } from "./regions.ts";
import type { MapStore } from "./tiles.ts";

/** A range of a font's glyphs as a style names one: "0-255". */
const RANGE = /^\d{1,5}-\d{1,5}$/;

/** The maps of the archive kept at `folder`, from its open store `maps`, as LocalMaps offers them. */
export const localMaps = (folder: string, maps: MapStore): LocalMaps["Service"] => ({
  regions: Effect.promise(() => maps.regions()),
  tile: (region, z, x, y) => (REGION_ID.test(region) ? Effect.promise(() => maps.tile(region, z, x, y)) : Effect.succeed(null)),
  glyphs: (font, range) =>
    (MAP_FONTS as readonly string[]).includes(font) && RANGE.test(range)
      ? Effect.promise(() => readFile(glyphFile(folder, font, range)).then((bytes) => new Uint8Array(bytes), () => null))
      : Effect.succeed(null),
});
