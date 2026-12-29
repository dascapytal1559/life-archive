// @vitest-environment jsdom
// The basemap (basemap.ts) in the skin's colours: its palette, read from the token files (basemap.tokens.css over the
// console's), draws exactly what the literals drew before, by day and at night; what the tokens do not set stays
// Protomaps' own; a skin's mistaken flavour is said loudly, and in a built page the map is still drawn; the reader finds
// it in a skin's root; and the style names the tiles and glyphs at the addresses the page serves them from.

import { layers, namedFlavor, type Flavor } from "@protomaps/basemaps";
import { afterAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { BASEMAP_TOKENS, installTokens, readTokens } from "../skin/testing/tokens.ts";
import { pageSettings, setPageSettings } from "../pageSettings.ts";
import { basemapStyle, MAP_COLOURS, mapFlavour, mapPaletteKey, mapPaletteOf, readMapPalette, type MapPalette } from "./basemap.ts";

const tokens = readTokens([BASEMAP_TOKENS]);
const LOOKS = ["light", "dark"] as const;

/** The basemap's palette in a look, as the reader gives it a view. */
const paletteIn = (look: (typeof LOOKS)[number]): MapPalette =>
  mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": tokens.value("--map-flavour", look) });

/** What the Fitness page's map drew before the tokens, copied from its code: each look's flavour over Protomaps' white and black. */
const BEFORE: Record<(typeof LOOKS)[number], () => Flavor> = {
  light: () => ({
    ...namedFlavor("white"),
    background: "#f3f3f1",
    earth: "#f3f3f1",
    park_a: "#e6efe3",
    park_b: "#e6efe3",
    wood_a: "#e9f0e5",
    wood_b: "#e9f0e5",
    scrub_a: "#edf1ea",
    scrub_b: "#edf1ea",
    water: "#d5e1e9",
    buildings: "#e8e8e6",
    pedestrian: "#f7f7f6",
    minor_a: "#ffffff",
    minor_b: "#ffffff",
    minor_service: "#fbfbfb",
    other: "#fbfbfb",
    link: "#ffffff",
    major: "#ffffff",
    highway: "#ffffff",
    minor_casing: "#e4e4e2",
    minor_service_casing: "#e9e9e7",
    major_casing_early: "#dcdcda",
    major_casing_late: "#dcdcda",
    highway_casing_early: "#d6d6d4",
    highway_casing_late: "#d6d6d4",
    railway: "#dadad8",
  }),
  dark: () => ({
    ...namedFlavor("black"),
    background: "#121212",
    earth: "#121212",
    park_a: "#15201a",
    park_b: "#15201a",
    wood_a: "#141d17",
    wood_b: "#141d17",
    scrub_a: "#141a15",
    scrub_b: "#141a15",
    water: "#14222c",
    buildings: "#0c0c0c",
    pedestrian: "#171717",
    minor_a: "#232323",
    minor_b: "#1e1e1e",
    minor_service: "#1c1c1c",
    other: "#1c1c1c",
    link: "#262626",
    major: "#2a2a2a",
    highway: "#2e2e2e",
    railway: "#262626",
  }),
};

describe("the basemap's palette", () => {
  it.each(LOOKS)("gives the flavour it drew before, key for key, in the %s look", (look) => {
    expect(mapFlavour(paletteIn(look))).toEqual(BEFORE[look]());
  });

  it("sets at night the casings the night look took from the black flavour, written out", () => {
    const night = mapFlavour(paletteIn("dark"));
    for (const key of ["minor_casing", "minor_service_casing", "major_casing_early", "major_casing_late", "highway_casing_early", "highway_casing_late"] as const) {
      expect(night[key]).toBe(namedFlavor("black")[key]);
      expect(night[key]).toBe("#141414");
    }
  });

  it("leaves every colour it does not set to Protomaps' flavour (the labels among them)", () => {
    const day = mapFlavour(paletteIn("light"));
    expect(day.city_label).toBe(namedFlavor("white").city_label);
    expect(mapFlavour(paletteIn("dark")).roads_label_minor).toBe(namedFlavor("black").roads_label_minor);
  });

  it.each(LOOKS)("draws the style's layers as it did in the %s look", (look) => {
    const style = basemapStyle({ tiles: "/made-up/map/made-up-sea/{z}/{x}/{y}.mvt", glyphs: "/made-up/fonts/{fontstack}/{range}.pbf", maxZoom: 14 }, paletteIn(look), "http://made-up.test");
    const LEFT_OUT = new Set(["pois", "roads_shields", "roads_oneway", "address_label", "boundaries_country", "boundaries", "places_country", "places_region"]);
    expect(style.layers).toEqual(layers("protomaps", BEFORE[look](), { lang: "en" }).filter((layer) => !LEFT_OUT.has(layer.id)));
    expect(style.layers.find((layer) => layer.id === "water")?.paint).toMatchObject({ "fill-color": look === "light" ? "#d5e1e9" : "#14222c" });
    expect(style.glyphs).toBe("http://made-up.test/made-up/fonts/{fontstack}/{range}.pbf");
    expect(style.sources.protomaps).toMatchObject({ tiles: ["http://made-up.test/made-up/map/made-up-sea/{z}/{x}/{y}.mvt"], maxzoom: 14 });
  });

  it("draws the place names in the archive's map language", () => {
    setPageSettings({ ...pageSettings(), mapLanguage: "de" });
    try {
      const style = basemapStyle({ tiles: "/made-up/map/made-up-sea/{z}/{x}/{y}.mvt", glyphs: "/made-up/fonts/{fontstack}/{range}.pbf", maxZoom: 14 }, paletteIn("light"), "http://made-up.test");
      const LEFT_OUT = new Set(["pois", "roads_shields", "roads_oneway", "address_label", "boundaries_country", "boundaries", "places_country", "places_region"]);
      expect(style.layers).toEqual(layers("protomaps", BEFORE.light(), { lang: "de" }).filter((layer) => !LEFT_OUT.has(layer.id)));
      expect(JSON.stringify(style.layers.find((layer) => layer.id === "places_locality")?.layout)).toContain('["get","name:de"]');
    } finally {
      setPageSettings({ ...pageSettings(), mapLanguage: "en" });
    }
  });

  it("follows a skin that writes a token another way, as its colour", () => {
    const palette = paletteIn("light");
    const recoloured = { ...palette, colours: { ...palette.colours, "--map-water": { r: 1, g: 2, b: 3, a: 1 } } };
    expect(mapFlavour(recoloured).water).toBe("#010203");
  });

  it("says loudly when a skin names no flavour of Protomaps'", () => {
    expect(() => mapPaletteOf(tokens.colours(MAP_COLOURS, "light"), { "--map-flavour": "sepia" })).toThrow(/^--map-flavour is "sepia"/);
  });

  it("in a built page, says so and draws the map over white or black as its earth is light or dark", async () => {
    vi.stubEnv("DEV", false);
    vi.resetModules();
    onTestFinished(() => void vi.unstubAllEnvs());
    const built = await import("./basemap.ts");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => said.mockRestore());
    const flavourIn = (look: (typeof LOOKS)[number]) => built.mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": "sepia" }).flavour;
    expect(LOOKS.map(flavourIn)).toEqual(["white", "black"]);
    expect(said.mock.calls.map(([text]) => String(text))).toEqual(Array(2).fill(`TokenError: --map-flavour is "sepia": it names one of Protomaps' flavours, light, dark, white, grayscale, black`));
  });

  it("has a key that tells the looks apart and is the same for the same colours", () => {
    expect(mapPaletteKey(paletteIn("light"))).not.toBe(mapPaletteKey(paletteIn("dark")));
    expect(mapPaletteKey(paletteIn("dark"))).toBe(mapPaletteKey(paletteIn("dark")));
  });
});

describe("the basemap's palette read where the map sits", () => {
  afterAll(installTokens([BASEMAP_TOKENS]));

  it.each(LOOKS)("is the token files' in the %s look", (look) => {
    const root = Object.assign(document.createElement("div"), { className: "console" });
    root.dataset.skin = "console";
    root.dataset.theme = look;
    const box = root.appendChild(document.createElement("div"));
    document.body.append(root);
    expect(readMapPalette(box)).toEqual(paletteIn(look));
    root.remove();
  });

  it("is an error outside the skin's root, not a grey", () => {
    const stray = document.body.appendChild(document.createElement("div"));
    expect(() => readMapPalette(stray)).toThrow(/is not set where/);
    stray.remove();
  });
});
