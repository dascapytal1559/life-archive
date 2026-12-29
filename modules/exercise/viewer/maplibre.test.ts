// @vitest-environment jsdom
// A thumbnail's still (maplibre.ts's stillKey) is remembered by its palette, so one painted in one look or skin is never
// shown in another.

import { BASEMAP_TOKENS, readTokens } from "life-archive/sdk/testingDom.ts";
import { MAP_COLOURS, mapPaletteOf, type MapPalette } from "life-archive/sdk/viewer.ts";
import { describe, expect, it } from "vitest";
import { stillKey, type Still } from "./maplibre.ts";

const tokens = readTokens([BASEMAP_TOKENS]);
const paletteIn = (look: "light" | "dark"): MapPalette => mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": tokens.value("--map-flavour", look) });

describe("a thumbnail's still", () => {
  const still = (palette: MapPalette): Still => ({ region: "made-up-sea", maxZoom: 14, palette, width: 320, height: 140, center: [0.01, 0], zoom: 13 });

  it("is remembered by its palette: one painted by day is not the one shown at night", () => {
    expect(stillKey(still(paletteIn("light")), 2)).not.toBe(stillKey(still(paletteIn("dark")), 2));
    expect(stillKey(still(paletteIn("dark")), 2)).toBe(stillKey(still(paletteIn("dark")), 2));
  });
});
