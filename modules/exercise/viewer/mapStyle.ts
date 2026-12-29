// The map the Fitness page lays routes on: the archive's basemap (sdk/viewer.ts's basemapStyle, its colours the skin's
// basemap tokens), its tiles and its labels' fonts served by this module's own route from the region's map kept on this
// Mac (../wire.ts's tilesUrl and GLYPHS_URL; server/maps/).

import { basemapStyle, type MapPalette } from "life-archive/sdk/viewer.ts";
import type { StyleSpecification } from "maplibre-gl";
import { GLYPHS_URL, tilesUrl } from "../wire.ts";

/** The style for `region`'s map (tiles to `maxZoom`, enlarged past it) in `palette`'s colours; `origin` is this page's. */
export function mapStyle(region: string, maxZoom: number, palette: MapPalette, origin = window.location.origin): StyleSpecification {
  return basemapStyle({ tiles: tilesUrl(region), glyphs: GLYPHS_URL, maxZoom }, palette, origin);
}
