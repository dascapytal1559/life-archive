// The basemap a page lays its own things on (a route, a day's visits and trips), as a MapLibre style: Protomaps'
// basemap (@protomaps/basemaps), quietened to sit behind what is drawn over it in the skin's looks (near-white or
// near-black land, soft water and parks, roads drawn thin, place and street names in grey), drawn from this server alone:
// its tiles from a region's map kept on this Mac and its labels' fonts beside it, at the addresses the page that draws
// it serves them from (BasemapSource). Nothing in it names another server; it uses no icons, so it has no sprite (the
// points of interest, road shields and one-way arrows, which need them, are left out). A module's page takes it from
// sdk/viewer.ts: the Fitness page's routes and the Location page's days are drawn on it.
//
// Its colours are the skin's (basemap.tokens.css, docs/skins.md's "Drawn views"): read where the map sits (readMapPalette,
// or useMapPalette in a React view, again on each change of look or skin) and handed in as a MapPalette, so the style
// itself is pure. The tokens set the colours a route is read against; the rest of the flavour (the labels, boundaries,
// tunnels and bridges) is the named Protomaps flavour the skin picks (--map-flavour).

import { layers, namedFlavor, type Flavor } from "@protomaps/basemaps";
import type { StyleSpecification } from "maplibre-gl";
import { useMemo, type RefObject } from "react";
import { css, paletteKey, readColours, readValues, useColours, useValues, wrongToken, type Palette, type Values } from "../skin/read.ts";
import { pageSettings } from "../pageSettings.ts";
import "./basemap.tokens.css";

/** The basemap's layers left out: those that need icons, and what is noise behind a route. */
const LEFT_OUT = new Set(["pois", "roads_shields", "roads_oneway", "address_label", "boundaries_country", "boundaries", "places_country", "places_region"]);

/** Each of the basemap's colour tokens, and the flavour's keys it sets. */
const FLAVOUR_KEYS = {
  "--map-earth": ["background", "earth"],
  "--map-park": ["park_a", "park_b"],
  "--map-wood": ["wood_a", "wood_b"],
  "--map-scrub": ["scrub_a", "scrub_b"],
  "--map-water": ["water"],
  "--map-building": ["buildings"],
  "--map-pedestrian": ["pedestrian"],
  "--map-road-minor-far": ["minor_a"],
  "--map-road-minor-near": ["minor_b"],
  "--map-road-service": ["minor_service", "other"],
  "--map-road-link": ["link"],
  "--map-road-major": ["major"],
  "--map-road-highway": ["highway"],
  "--map-casing-minor": ["minor_casing"],
  "--map-casing-service": ["minor_service_casing"],
  "--map-casing-major": ["major_casing_early", "major_casing_late"],
  "--map-casing-highway": ["highway_casing_early", "highway_casing_late"],
  "--map-rail": ["railway"],
} as const satisfies Record<string, readonly (keyof Flavor)[]>;

/** The basemap's colour tokens (basemap.tokens.css). */
export const MAP_COLOURS = Object.keys(FLAVOUR_KEYS) as (keyof typeof FLAVOUR_KEYS)[];
export type MapColour = keyof typeof FLAVOUR_KEYS;
/** The basemap's other token: which of Protomaps' named flavours gives the colours the tokens do not set. */
export const MAP_VALUES = ["--map-flavour"] as const;

/** Protomaps' named flavours (namedFlavor's names). */
const FLAVOURS = ["light", "dark", "white", "grayscale", "black"] as const;
type FlavourName = (typeof FLAVOURS)[number];

/** The basemap's look where it is drawn: its colours, and the flavour under them. */
export interface MapPalette {
  readonly colours: Palette<MapColour>;
  readonly flavour: FlavourName;
}

/** What the maps are credited with, as OpenStreetMap's licence (ODbL) asks wherever one is shown. */
export const MAP_CREDIT = "© OpenStreetMap contributors";
export const MAP_CREDIT_URL = "https://www.openstreetmap.org/copyright";

/**
 * Where a page's server serves a region's map, each an absolute path on this server: its vector tiles, with `{z}`, `{x}`
 * and `{y}` (".../<region>/{z}/{x}/{y}.mvt"), and its labels' glyphs, with `{fontstack}` and `{range}`; and the map's
 * highest zoom, past which the page enlarges its tiles.
 */
export interface BasemapSource {
  readonly tiles: string;
  readonly glyphs: string;
  readonly maxZoom: number;
}

/**
 * The palette from the tokens' reads. A flavour Protomaps does not name is the skin's mistake, said as the reader says
 * one (wrongToken: thrown while developing); in a built page the map is still drawn, over white or black as its earth
 * is light or dark, as the Console skin's looks pick.
 */
export function mapPaletteOf(colours: Palette<MapColour>, values: Values<(typeof MAP_VALUES)[number]>): MapPalette {
  const flavour = values["--map-flavour"];
  if ((FLAVOURS as readonly string[]).includes(flavour)) return { colours, flavour: flavour as FlavourName };
  wrongToken(`--map-flavour is "${flavour}": it names one of Protomaps' flavours, ${FLAVOURS.join(", ")}`);
  const { r, g, b } = colours["--map-earth"];
  return { colours, flavour: 0.299 * r + 0.587 * g + 0.114 * b >= 128 ? "white" : "black" };
}

/** The basemap's palette where `el` sits (inside the skin's root); null where a read failed in a built page. */
export function readMapPalette(el: Element): MapPalette | null {
  const colours = readColours(el, MAP_COLOURS);
  const values = readValues(el, MAP_VALUES);
  return colours && values ? mapPaletteOf(colours, values) : null;
}

/**
 * The basemap's palette where `ref`'s element sits, read as it mounts and again when the look or the skin changes: a
 * new object only when a colour or the flavour changed (useColours, useValues). Null before the element mounts.
 */
export function useMapPalette(ref: RefObject<Element | null>): MapPalette | null {
  const colours = useColours(ref, MAP_COLOURS);
  const values = useValues(ref, MAP_VALUES);
  return useMemo(() => (colours && values ? mapPaletteOf(colours, values) : null), [colours, values]);
}

/** A palette's signature, equal for palettes that draw alike: a still's cache key, a style's. */
export const mapPaletteKey = (palette: MapPalette): string => `${palette.flavour};${paletteKey(palette.colours)}`;

/** Protomaps' flavour in `palette`'s colours. */
export function mapFlavour(palette: MapPalette): Flavor {
  const flavour: Flavor = { ...namedFlavor(palette.flavour) };
  for (const token of MAP_COLOURS) {
    for (const key of FLAVOUR_KEYS[token]) (flavour as unknown as Record<string, string>)[key] = css(palette.colours[token]);
  }
  return flavour;
}

/** The style for the map `source` serves, in `palette`'s colours, its place names in the archive's map language; `origin` is this page's. */
export function basemapStyle(source: BasemapSource, palette: MapPalette, origin = window.location.origin): StyleSpecification {
  return {
    version: 8,
    // MapLibre's workers fetch these, so they are whole addresses, this page's own.
    glyphs: `${origin}${source.glyphs}`,
    sources: {
      protomaps: { type: "vector", tiles: [`${origin}${source.tiles}`], maxzoom: source.maxZoom, attribution: MAP_CREDIT },
    },
    layers: layers("protomaps", mapFlavour(palette), { lang: pageSettings().mapLanguage }).filter((layer) => !LEFT_OUT.has(layer.id)),
  };
}
