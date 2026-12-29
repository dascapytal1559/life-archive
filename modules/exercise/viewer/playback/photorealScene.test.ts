// @vitest-environment jsdom
// The photoreal city's colours (photorealScene.ts) from the skin's tokens: exactly what it drew before (the line ahead
// white at 0.75, the trail and its glow, the trail hidden at 0.45, the halo at 0.3, the marker white ringed in the
// trail), the same by day and at night, and a new palette set on the same lines and points while it is open (Cesium's
// colour classes stood in for: no WebGL here).

import { BASEMAP_TOKENS, readTokens } from "life-archive/sdk/testingDom.ts";
import { MAP_COLOURS, mapPaletteOf } from "life-archive/sdk/viewer.ts";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { paintPhotoreal, photorealColours, photorealLook, type CesiumColours, type PhotorealParts } from "./photorealScene.ts";
import { SCENE_COLOURS, SCENE_NUMBERS, type ScenePalette } from "./scene.ts";

const tokens = readTokens([BASEMAP_TOKENS, join(import.meta.dirname, "playback.tokens.css")]);
const paletteIn = (look: "light" | "dark"): ScenePalette => ({
  map: mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": tokens.value("--map-flavour", look) }),
  colours: tokens.colours(SCENE_COLOURS, look),
  numbers: tokens.numbers(SCENE_NUMBERS, look),
});

/** What it drew before, as Cesium's floats: fromCssColorString("#ffffff").withAlpha(0.75), "#ff7a2f" and its fades, Color.WHITE. */
const TRAIL = [255 / 255, 122 / 255, 47 / 255] as const;
const BEFORE = {
  ahead: [1, 1, 1, 0.75],
  trail: [...TRAIL, 1],
  trailHidden: [...TRAIL, 0.45],
  halo: [...TRAIL, 0.3],
  marker: [1, 1, 1, 1],
  ring: [...TRAIL, 1],
};

/** Cesium's colour classes, stood in for: each keeps what it was made with. */
class Color {
  readonly rgba: number[];
  constructor(...rgba: number[]) {
    this.rgba = rgba;
  }
}
const C = {
  Color,
  ColorMaterialProperty: class {
    readonly color: Color;
    constructor(color: Color) {
      this.color = color;
    }
  },
  PolylineGlowMaterialProperty: class {
    readonly options: { glowPower: number; taperPower: number; color: Color };
    constructor(options: { glowPower: number; taperPower: number; color: Color }) {
      this.options = options;
    }
  },
} as unknown as CesiumColours;

describe("the photoreal city's colours", () => {
  it.each(["light", "dark"] as const)("are what it drew before in the %s look", (look) => {
    expect(photorealColours(paletteIn(look))).toEqual(BEFORE);
  });

  it("make Cesium's materials and colours as before: the glow's power and taper kept", () => {
    const look = photorealLook(C, paletteIn("light")) as unknown as Record<string, { color?: Color; options?: { glowPower: number; taperPower: number; color: Color }; rgba?: number[] }>;
    expect(look.ahead!.color!.rgba).toEqual(BEFORE.ahead);
    expect(look.trail!.options).toMatchObject({ glowPower: 0.22, taperPower: 1 });
    expect(look.trail!.options!.color.rgba).toEqual(BEFORE.trail);
    expect(look.trailHidden!.options!.color.rgba).toEqual(BEFORE.trailHidden);
    expect(look.halo!.rgba).toEqual(BEFORE.halo);
    expect(look.marker!.rgba).toEqual(BEFORE.marker);
    expect(look.ring!.rgba).toEqual(BEFORE.ring);
  });

  it("are set on the same lines and points when a new palette comes while it is open", () => {
    const parts: PhotorealParts = {
      ahead: { polyline: { material: null } },
      trail: { polyline: { material: null, depthFailMaterial: null } },
      halo: { color: null },
      marker: { color: null, outlineColor: null },
    };
    const day = paletteIn("light");
    paintPhotoreal(C, parts, { ...day, colours: { ...day.colours, "--pb-trail": { r: 1, g: 2, b: 3, a: 1 }, "--pb-marker": { r: 0, g: 0, b: 0, a: 1 } } });
    const ring = [1 / 255, 2 / 255, 3 / 255, 1];
    expect((parts.trail.polyline!.material as { options: { color: Color } }).options.color.rgba).toEqual(ring);
    expect((parts.trail.polyline!.depthFailMaterial as { options: { color: Color } }).options.color.rgba).toEqual([...ring.slice(0, 3), 0.45]);
    expect((parts.ahead.polyline!.material as { color: Color }).color.rgba).toEqual(BEFORE.ahead);
    expect((parts.halo.color as Color).rgba).toEqual([...ring.slice(0, 3), 0.3]);
    expect((parts.marker.color as Color).rgba).toEqual([0, 0, 0, 1]);
    expect((parts.marker.outlineColor as Color).rgba).toEqual(ring);
  });
});
