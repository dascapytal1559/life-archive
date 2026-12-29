// A day on the map, as one MapLibre style: the basemap of the map kept on this Mac that holds the day (sdk/viewer.ts's
// basemapStyle, its tiles and fonts from this module's route), or a plain ground in the basemap's earth colour where
// none does, with the day's things over it: the lines between path points (joined up to ten minutes apart), the path
// points, and, with nothing selected, every visit (a filled dot) and every trip's two ends (a ring); and the iPhone
// recorder's layer apart, in its own colour and drawn as rings where Google's are filled dots: its points (a small
// ring, standing off Google's line), dashed lines between them (joined on the same rule), and its visits (a ring wide
// enough that Google's dot for the same stay shows inside it); and its rough fixes (wire.ts's ROUGH_FIX_M) beneath
// everything, each only as a faded circle as wide as its accuracy on the ground, with no dot in its middle and no line
// to or from it, and nothing a press or the pointer finds. A selected visit's pin and a selected trip's Start and End are the page's own markers
// (DayMap.tsx), labelled. Pure: the page sets the whole style again on each change, and MapLibre changes only what differs.

import { basemapStyle, css, type MapPalette, type Palette } from "life-archive/sdk/viewer.ts";
import type { GeoJSONSourceSpecification, StyleSpecification } from "maplibre-gl";
import { GLYPHS_URL, tilesUrl, type MapRegionInfo, type PathPoint, type RecorderPoint, type RecorderVisit, type TimelineEntry } from "../wire.ts";
import { circleAround, joinedLines, recorderPath } from "./model.ts";

/** The colours the day's things are drawn in (location.tokens.css): a visit's and a trip end's, a path point's, the halo under them, and the recorder's. */
export const DAY_COLOURS = ["--loc-place", "--loc-point", "--loc-halo", "--loc-recorder"] as const;
export type DayColour = (typeof DAY_COLOURS)[number];

/** A GeoJSON source's data, as written here: a collection of features. */
type FeatureCollection = Extract<GeoJSONSourceSpecification["data"], { type: "FeatureCollection" }>;

/** What the map draws over its ground. */
export interface DayOverlay {
  /** The path points drawn, oldest first; the lines join them. */
  points: readonly PathPoint[];
  /** The entries whose places are drawn as dots and rings: the day's, with nothing selected; none otherwise. */
  places: readonly TimelineEntry[];
  /** A trip is selected: its line is drawn bolder, over a halo. */
  focused: boolean;
  /** The point picked, drawn larger; null for none. */
  picked: PathPoint | null;
  /**
   * The recorder's layer: its points (oldest first) and visits drawn, the id of the one picked, drawn larger, and its
   * rough fixes, drawn as their circles alone.
   */
  recorder: { points: readonly RecorderPoint[]; rough: readonly RecorderPoint[]; visits: readonly RecorderVisit[]; picked: string | null };
}

/** The ids of the layers a press or the pointer finds things in. */
export const PLACES_LAYER = "loc-places";
export const POINTS_LAYER = "loc-points";
export const RECORDER_LAYER = "loc-recorder";
/** The source of the recorder's rough fixes' circles, which no press or pointer finds. */
export const ROUGH_SOURCE = "loc-recorder-rough";
export const PRESSED_LAYERS = [PLACES_LAYER, POINTS_LAYER, RECORDER_LAYER] as const;

/**
 * The one feature a press or the pointer is on, of those found there (the topmost first): a dot before a recorder
 * visit's ring, whose empty inside is found too and shows Google's dot for the same stay.
 */
export function pressed<Feature extends { layer: { id: string }; properties: Record<string, unknown> }>(features: readonly Feature[]): Feature | undefined {
  return features.find(({ layer, properties }) => layer.id !== RECORDER_LAYER || properties.kind !== "visit") ?? features[0];
}

/** The ground: the region's basemap, or the basemap's earth alone where no map kept here holds the day. */
export function groundStyle(region: MapRegionInfo | null, palette: MapPalette, origin = window.location.origin): StyleSpecification {
  if (region) return basemapStyle({ tiles: tilesUrl(region.region), glyphs: GLYPHS_URL, maxZoom: region.maxZoom }, palette, origin);
  return { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": css(palette.colours["--map-earth"]) } }] };
}

/** The day's style: `ground` with the overlay's sources and layers on top. */
export function dayStyle(ground: StyleSpecification, overlay: DayOverlay, colours: Palette<DayColour>): StyleSpecification {
  const place = css(colours["--loc-place"]);
  const point = css(colours["--loc-point"]);
  const halo = css(colours["--loc-halo"]);
  const recorder = css(colours["--loc-recorder"]);
  const lines: FeatureCollection = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: joinedLines(overlay.points).map((line) => line.map(([lat, lng]) => [lng, lat])) } }],
  };
  const points: FeatureCollection = {
    type: "FeatureCollection",
    features: overlay.points.map(([at, lat, lng], n) => ({ type: "Feature", properties: { n, at, picked: overlay.picked?.[0] === at && overlay.picked[1] === lat && overlay.picked[2] === lng }, geometry: { type: "Point", coordinates: [lng, lat] } })),
  };
  const places: FeatureCollection = {
    type: "FeatureCollection",
    // The trips' rings first, so a visit's dot where a trip starts or ends is drawn over its ring, not hidden by it.
    features: [...overlay.places].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "trip" ? -1 : 1)).flatMap((entry) =>
      entry.kind === "visit"
        ? [{ type: "Feature" as const, properties: { id: entry.id, end: "visit" }, geometry: { type: "Point" as const, coordinates: [entry.place[1], entry.place[0]] } }]
        : (["start", "end"] as const).map((end) => {
            const [lat, lng] = end === "start" ? entry.from : entry.to;
            return { type: "Feature" as const, properties: { id: entry.id, end }, geometry: { type: "Point" as const, coordinates: [lng, lat] } };
          }),
    ),
  };
  const recorderLines: FeatureCollection = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: joinedLines(recorderPath(overlay.recorder.points)).map((line) => line.map(([lat, lng]) => [lng, lat])) } }],
  };
  const recorderPlaces: FeatureCollection = {
    type: "FeatureCollection",
    // Points over visits, so a fix taken at a visit can still be pressed.
    features: [
      ...overlay.recorder.visits.map((visit) => ({ type: "Feature" as const, properties: { id: visit.id, kind: "visit", picked: visit.id === overlay.recorder.picked }, geometry: { type: "Point" as const, coordinates: [visit.place[1], visit.place[0]] } })),
      ...overlay.recorder.points.map((point) => ({ type: "Feature" as const, properties: { id: point.id, kind: "point", picked: point.id === overlay.recorder.picked }, geometry: { type: "Point" as const, coordinates: [point.place[1], point.place[0]] } })),
    ],
  };
  const roughCircles: FeatureCollection = {
    type: "FeatureCollection",
    features: overlay.recorder.rough.map((fix) => ({ type: "Feature" as const, properties: { id: fix.id }, geometry: { type: "Polygon" as const, coordinates: [circleAround(fix.place, fix.accuracyM)] } })),
  };
  const round = { "line-cap": "round", "line-join": "round" } as const;
  return {
    ...ground,
    sources: {
      ...ground.sources,
      "loc-lines": { type: "geojson", data: lines },
      "loc-points": { type: "geojson", data: points },
      "loc-places": { type: "geojson", data: places },
      "loc-recorder-lines": { type: "geojson", data: recorderLines },
      "loc-recorder": { type: "geojson", data: recorderPlaces },
      [ROUGH_SOURCE]: { type: "geojson", data: roughCircles },
    },
    layers: [
      ...ground.layers,
      // Beneath everything of the day's, faded: a rough fix says only that the phone was somewhere in its circle.
      { id: "loc-recorder-rough", type: "fill", source: ROUGH_SOURCE, paint: { "fill-color": recorder, "fill-opacity": 0.08 } },
      { id: "loc-recorder-rough-edge", type: "line", source: ROUGH_SOURCE, paint: { "line-color": recorder, "line-width": 1, "line-opacity": 0.45, "line-dasharray": [2, 2] } },
      { id: "loc-lines-halo", type: "line", source: "loc-lines", layout: round, paint: { "line-color": halo, "line-width": overlay.focused ? 8 : 0, "line-opacity": 0.95 } },
      { id: "loc-lines", type: "line", source: "loc-lines", layout: round, paint: { "line-color": point, "line-width": overlay.focused ? 4.5 : 2.5, "line-opacity": overlay.focused ? 1 : 0.72 } },
      {
        id: POINTS_LAYER,
        type: "circle",
        source: "loc-points",
        paint: {
          "circle-radius": ["case", ["get", "picked"], 7, overlay.focused ? 4.5 : 3],
          "circle-color": point,
          "circle-stroke-color": overlay.focused ? halo : ["case", ["get", "picked"], halo, point],
          "circle-stroke-width": overlay.focused ? 2 : 1,
        },
      },
      {
        id: PLACES_LAYER,
        type: "circle",
        source: "loc-places",
        paint: {
          "circle-radius": ["match", ["get", "end"], "visit", 6, 5],
          "circle-color": ["match", ["get", "end"], "visit", place, halo],
          "circle-stroke-color": place,
          "circle-stroke-width": 2,
        },
      },
      { id: "loc-recorder-lines", type: "line", source: "loc-recorder-lines", layout: round, paint: { "line-color": recorder, "line-width": 2, "line-opacity": 0.8, "line-dasharray": [1.5, 2] } },
      {
        id: RECORDER_LAYER,
        type: "circle",
        source: "loc-recorder",
        paint: {
          "circle-radius": ["match", ["get", "kind"], "visit", ["case", ["get", "picked"], 12, 10], ["case", ["get", "picked"], 7, 4.5]],
          "circle-color": halo,
          "circle-opacity": ["match", ["get", "kind"], "visit", 0, 0.9],
          "circle-stroke-color": recorder,
          "circle-stroke-width": ["case", ["get", "picked"], 3.5, ["match", ["get", "kind"], "visit", 2.5, 2]],
        },
      },
    ],
  };
}
