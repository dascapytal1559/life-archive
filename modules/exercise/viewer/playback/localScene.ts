// The playback's own 3D, from what the archive keeps on this Mac and nothing else (MapLibre GL): the region's map
// (OpenStreetMap's, Protomaps' style, ../mapStyle.ts) laid over its terrain (Mapterhorn's, maps/terrain/), every
// building raised to its height (OpenStreetMap's height, else its levels; Protomaps' buildings layer carries both as
// metres), a sky, and the route on the ground: all of it dim ahead, bright behind the marker, the bright part ending
// exactly at the marker (MapLibre's line-progress, which the timeline measures the same way). Viewing it asks no
// server but this one.
//
// Its colours are the palette it is given (scene.ts's ScenePalette); a new one, when the look or the skin changes
// while it is open, sets the whole style again with the trail where it was, and the camera and the marker stay put.

import type { GeoJSONSourceSpecification, Map as MapLibreMap, Marker, StyleSpecification } from "maplibre-gl";
import { css, loadMapLibre, MAP_CREDIT, MAP_CREDIT_URL } from "life-archive/sdk/viewer.ts";
import { TERRAIN_CREDIT, TERRAIN_CREDIT_URL, terrainUrl, type PlaybackTrack } from "../../wire.ts";
import { mapStyle } from "../mapStyle.ts";
import { maplibreView, type CameraState } from "./camera.ts";
import type { PlaybackScene, ScenePalette } from "./scene.ts";
import type { Frame, Timeline } from "./timeline.ts";

/** A building OpenStreetMap gives no height: about two storeys. */
const UNKNOWN_HEIGHT_M = 6;

/** The buildings, raised: each its own height from its base, softly lit, a touch see-through so the route shows behind. */
function buildings({ colours }: ScenePalette) {
  return {
    id: "buildings-3d",
    type: "fill-extrusion" as const,
    source: "protomaps",
    "source-layer": "buildings",
    minzoom: 13,
    filter: ["in", ["get", "kind"], ["literal", ["building", "building_part"]]] as unknown as never,
    paint: {
      "fill-extrusion-color": [
        "interpolate",
        ["linear"],
        ["coalesce", ["get", "height"], UNKNOWN_HEIGHT_M],
        0,
        css(colours["--pb-building-low"]),
        60,
        css(colours["--pb-building-mid"]),
        200,
        css(colours["--pb-building-high"]),
      ],
      "fill-extrusion-height": ["coalesce", ["get", "height"], UNKNOWN_HEIGHT_M],
      "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
      "fill-extrusion-opacity": 0.92,
      "fill-extrusion-vertical-gradient": true,
    },
  } as never;
}

/**
 * The trail's colour to the marker and none past it: `progress` the share of the line behind. (Past it the line has no
 * colour at all, the gradient's mechanism, not a colour of the skin's.)
 */
export const trailGradient = (colour: string, progress: number) =>
  ["step", ["line-progress"], colour, Math.max(1e-6, Math.min(1, progress)), "rgba(0,0,0,0)"] as never;

/** The style of the playback's map in `palette`, the trail drawn to `progress` (the share of the line behind the marker). */
export function playbackStyle(track: PlaybackTrack, timeline: Timeline, palette: ScenePalette, progress = 0, origin = window.location.origin): StyleSpecification {
  const { colours, numbers } = palette;
  const style = mapStyle(track.map.region, track.map.maxZoom, palette.map, origin);
  // The flat buildings give way to raised ones.
  style.layers = style.layers.filter((layer) => layer.id !== "buildings");
  if (track.terrain) {
    style.sources.terrain = {
      type: "raster-dem",
      tiles: [`${origin}${terrainUrl(track.map.region)}`],
      tileSize: 512,
      encoding: "terrarium",
      maxzoom: track.terrain.maxZoom,
      bounds: track.terrain.bbox,
      attribution: `<a href="${TERRAIN_CREDIT_URL}" target="_blank" rel="noreferrer">${TERRAIN_CREDIT}</a>`,
    };
    style.terrain = { source: "terrain", exaggeration: 1 };
    // The relief has a source of its own: MapLibre draws both better than from one.
    style.sources.relief = { ...style.sources.terrain };
    // A light relief under the map, so hills read as hills.
    const firstLine = style.layers.findIndex((layer) => layer.type === "line");
    style.layers.splice(Math.max(0, firstLine), 0, {
      id: "relief",
      type: "hillshade",
      source: "relief",
      paint: {
        "hillshade-exaggeration": 0.25,
        "hillshade-shadow-color": css(colours["--pb-relief-shadow"]),
        "hillshade-highlight-color": css(colours["--pb-relief-light"]),
      },
    });
  }
  style.sky = {
    "sky-color": css(colours["--pb-sky"]),
    "horizon-color": css(colours["--pb-horizon"]),
    "fog-color": css(colours["--pb-fog"]),
    "fog-ground-blend": 0.6,
    "horizon-fog-blend": numbers["--pb-horizon-fog-blend"],
    "sky-horizon-blend": 0.6,
    "atmosphere-blend": numbers["--pb-atmosphere-blend"],
  };
  style.sources.route = { type: "geojson", lineMetrics: true, data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: timeline.line } } } satisfies GeoJSONSourceSpecification;
  const round = { "line-cap": "round", "line-join": "round" } as const;
  style.layers.push(buildings(palette));
  style.layers.push(
    { id: "route-ahead", type: "line", source: "route", layout: round, paint: { "line-color": css(colours["--pb-ahead"]), "line-width": 4, "line-opacity": 0.75 } },
    { id: "route-glow", type: "line", source: "route", layout: round, paint: { "line-gradient": trailGradient(css(colours["--pb-glow"]), progress), "line-width": 14, "line-blur": 8 } },
    { id: "route-trail", type: "line", source: "route", layout: round, paint: { "line-gradient": trailGradient(css(colours["--pb-trail"]), progress), "line-width": 5 } },
  );
  return style;
}

/** The parts of MapLibre's map the scene's drawing touches once the map is made (a stand-in's, in a test). */
export type SceneMap = Pick<MapLibreMap, "jumpTo" | "setPaintProperty" | "setStyle">;

/**
 * The scene's drawing over a made map: each moment's view and trail, and a new palette set in place. The trail is
 * re-drawn only when its end has moved enough to see; a new palette's style carries the trail where it was, so nothing
 * of the playback's place is lost, and the next moment is drawn whether or not the view moved.
 */
export function sceneDrawing(map: SceneMap, track: PlaybackTrack, timeline: Timeline, first: ScenePalette, moveMarker: (lng: number, lat: number) => void, height: () => number) {
  let palette = first;
  let shownProgress = -1;
  let shownView = "";
  const trailTo = (progress: number) => {
    map.setPaintProperty("route-trail", "line-gradient", trailGradient(css(palette.colours["--pb-trail"]), progress));
    map.setPaintProperty("route-glow", "line-gradient", trailGradient(css(palette.colours["--pb-glow"]), progress));
  };
  return {
    show(frame: Frame, camera: CameraState) {
      const view = maplibreView(camera, height());
      // Paused, the view does not change, and the map is left to draw only what it loads.
      const key = `${view.center[0]},${view.center[1]},${view.zoom},${view.bearing},${view.pitch}`;
      if (key === shownView) return;
      shownView = key;
      map.jumpTo(view);
      moveMarker(frame.lng, frame.lat);
      // The trail is re-drawn only when its end has moved enough to see (a ten-thousandth of the line).
      if (Math.abs(frame.progress - shownProgress) > 1e-4) {
        try {
          trailTo(frame.progress);
          shownProgress = frame.progress;
        } catch {
          // A new style still loading (MapLibre could not set it in place): the trail is drawn on a later moment.
        }
      }
    },
    setPalette(next: ScenePalette) {
      palette = next;
      map.setStyle(playbackStyle(track, timeline, palette, Math.max(0, shownProgress)));
      shownView = "";
    },
    resized() {
      shownView = "";
    },
  };
}

/** The playback's own 3D in `element`, in `palette`. */
export async function localScene(element: HTMLElement, track: PlaybackTrack, timeline: Timeline, palette: ScenePalette): Promise<PlaybackScene> {
  const maplibre = await loadMapLibre();
  const first = timeline.frameAt(0);
  const map: MapLibreMap = new maplibre.Map({
    container: element,
    style: playbackStyle(track, timeline, palette),
    center: [first.lng, first.lat],
    zoom: 15,
    pitch: 60,
    bearing: first.heading,
    maxPitch: 85,
    interactive: false,
    fadeDuration: 0,
    attributionControl: {
      compact: true,
      customAttribution: `<a href="${MAP_CREDIT_URL}" target="_blank" rel="noreferrer">${MAP_CREDIT}</a>`,
    },
    canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
  });
  map.on("error", (event) => console.warn("the playback's map:", event.error?.message));

  const dot = document.createElement("div");
  dot.className = "pb-marker";
  dot.innerHTML = '<span class="pb-marker__pulse"></span><span class="pb-marker__dot"></span>';
  const marker: Marker = new maplibre.Marker({ element: dot, subpixelPositioning: true }).setLngLat([first.lng, first.lat]).addTo(map);

  await new Promise<void>((resolve) => (map.loaded() ? resolve() : map.once("load", () => resolve())));
  const drawing = sceneDrawing(map, track, timeline, palette, (lng, lat) => marker.setLngLat([lng, lat]), () => element.clientHeight || 600);

  return {
    kind: "local",
    show: drawing.show,
    setPalette: drawing.setPalette,
    groundAt: (lng, lat) => (track.terrain ? map.queryTerrainElevation([lng, lat]) : null),
    resize() {
      map.resize();
      drawing.resized();
    },
    destroy: () => map.remove(),
  };
}
