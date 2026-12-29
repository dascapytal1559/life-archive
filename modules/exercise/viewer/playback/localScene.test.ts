// @vitest-environment jsdom
// The playback's own 3D (localScene.ts) in the skin's colours: its style, from the token files (the core's basemap.tokens.css and
// playback.tokens.css over the console's), draws what the literals drew before, by day and at night (the buildings,
// the relief, the sky, the route); and a new palette reaches a scene made once while it is open (a stand-in map),
// with the trail where it was and the moment drawn again.

import { BASEMAP_TOKENS, readTokens } from "life-archive/sdk/testingDom.ts";
import { MAP_COLOURS, mapPaletteOf } from "life-archive/sdk/viewer.ts";
import { join } from "node:path";
import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import type { PlaybackTrack } from "../../wire.ts";
import { followCamera } from "./camera.ts";
import { playbackStyle, sceneDrawing, trailGradient, type SceneMap } from "./localScene.ts";
import { SCENE_COLOURS, SCENE_NUMBERS, type ScenePalette } from "./scene.ts";
import { timelineOf } from "./timeline.ts";

const tokens = readTokens([BASEMAP_TOKENS, join(import.meta.dirname, "playback.tokens.css")]);
type Look = "light" | "dark";
const paletteIn = (look: Look): ScenePalette => ({
  map: mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": tokens.value("--map-flavour", look) }),
  colours: tokens.colours(SCENE_COLOURS, look),
  numbers: tokens.numbers(SCENE_NUMBERS, look),
});

/** A metre in degrees of longitude at the equator. */
const M = 1 / 111_195;
/** A made-up ride east along the equator, a point a second at 5 m/s for ten minutes, over terrain kept here. */
const t = Array.from({ length: 601 }, (_, i) => i);
const track: PlaybackTrack = {
  id: "made-up-ride",
  title: "Morning ride",
  start: "2026-11-02T07:30",
  family: "ride",
  points: { t, lat: t.map(() => 0), lon: t.map((i) => i * 5 * M), distance: t.map((i) => i * 5), altitude: null },
  heartRate: null,
  heartRateNote: null,
  zones: [],
  map: { region: "made-up-sea", maxZoom: 14, south: 0, west: 0 },
  terrain: { maxZoom: 12, bbox: [0, -0.01, 0.03, 0.01] },
  photoreal: null,
};
const timeline = timelineOf(track);

/** What localScene.ts drew before the tokens, copied from its code. */
const BEFORE = {
  light: {
    buildings: ["#e4e2dd", "#d6d4cf", "#c9c7c2"],
    relief: { "hillshade-shadow-color": "#7d7a73", "hillshade-highlight-color": "#ffffff" },
    sky: { "sky-color": "#a9cdf0", "horizon-color": "#e9eef3", "fog-color": "#f3f3f1", "fog-ground-blend": 0.6, "horizon-fog-blend": 0.5, "sky-horizon-blend": 0.6, "atmosphere-blend": 0.5 },
  },
  dark: {
    buildings: ["#26282c", "#34373d", "#41454c"],
    relief: { "hillshade-shadow-color": "#000000", "hillshade-highlight-color": "#2a2a2a" },
    sky: { "sky-color": "#0b1220", "horizon-color": "#1d2738", "fog-color": "#121212", "fog-ground-blend": 0.6, "horizon-fog-blend": 0.6, "sky-horizon-blend": 0.6, "atmosphere-blend": 0.4 },
  },
} as const;
/** The route's colours before, the same in both looks (Playback.tsx's ahead, and --pb-trail and --pb-glow). */
const AHEAD = "#ffffff";
const TRAIL = "#ff7a2f";
const GLOW = "rgba(255, 122, 47, 0.55)";

const paint = (style: StyleSpecification, id: string) => style.layers.find((layer) => layer.id === id)?.paint as Record<string, unknown>;

describe("the playback's 3D style", () => {
  it.each(["light", "dark"] as const)("draws the buildings, the relief, the sky and the route as before in the %s look", (look) => {
    const style = playbackStyle(track, timeline, paletteIn(look), 0, "http://made-up.test");
    const [low, mid, high] = BEFORE[look].buildings;
    expect(paint(style, "buildings-3d")["fill-extrusion-color"]).toEqual(["interpolate", ["linear"], ["coalesce", ["get", "height"], 6], 0, low, 60, mid, 200, high]);
    expect(paint(style, "relief")).toEqual({ "hillshade-exaggeration": 0.25, ...BEFORE[look].relief });
    expect(style.sky).toEqual(BEFORE[look].sky);
    expect(paint(style, "route-ahead")).toEqual({ "line-color": AHEAD, "line-width": 4, "line-opacity": 0.75 });
    expect(paint(style, "route-glow")["line-gradient"]).toEqual(trailGradient(GLOW, 0));
    expect(paint(style, "route-trail")["line-gradient"]).toEqual(trailGradient(TRAIL, 0));
  });

  it("fogs the distance in the map's own ground colour, in each look", () => {
    for (const look of ["light", "dark"] as const) {
      const style = playbackStyle(track, timeline, paletteIn(look), 0, "http://made-up.test");
      expect(style.sky?.["fog-color"]).toBe(paint(style, "background")["background-color"]);
    }
  });

  it("draws the trail to the share of the line it is given", () => {
    const style = playbackStyle(track, timeline, paletteIn("dark"), 0.4, "http://made-up.test");
    expect(paint(style, "route-trail")["line-gradient"]).toEqual(trailGradient(TRAIL, 0.4));
    expect(paint(style, "route-glow")["line-gradient"]).toEqual(trailGradient(GLOW, 0.4));
  });
});

describe("a palette reaching the 3D while it is open", () => {
  const standIn = () => ({ jumpTo: vi.fn(), setPaintProperty: vi.fn(), setStyle: vi.fn() }) satisfies SceneMap;
  const camera = followCamera({ target: [0, 0], heading: 90 });
  const at = (seconds: number) => {
    const frame = timeline.frameAt(seconds);
    return { frame, view: camera.snap([frame.lng, frame.lat], frame.heading) };
  };

  it("sets the whole style again in the new colours, the trail where it was, and draws the moment again", () => {
    const map = standIn();
    const drawing = sceneDrawing(map, track, timeline, paletteIn("light"), vi.fn(), () => 600);
    const { frame, view } = at(300);
    drawing.show(frame, view);
    expect(map.setPaintProperty).toHaveBeenCalledWith("route-trail", "line-gradient", trailGradient(TRAIL, frame.progress));
    expect(map.jumpTo).toHaveBeenCalledTimes(1);

    drawing.setPalette(paletteIn("dark"));
    expect(map.setStyle).toHaveBeenCalledTimes(1);
    const style = map.setStyle.mock.calls[0]![0] as StyleSpecification;
    expect(style).toEqual(playbackStyle(track, timeline, paletteIn("dark"), frame.progress));
    expect(style.sky?.["sky-color"]).toBe("#0b1220");
    expect(paint(style, "route-trail")["line-gradient"]).toEqual(trailGradient(TRAIL, frame.progress));

    // Paused, the same moment is drawn again (the view is not lost), its trail already in the new style.
    drawing.show(frame, view);
    expect(map.jumpTo).toHaveBeenCalledTimes(2);
    expect(map.setPaintProperty).toHaveBeenCalledTimes(2);
  });

  it("draws the trail on in the new palette's colours", () => {
    const map = standIn();
    const drawing = sceneDrawing(map, track, timeline, paletteIn("light"), vi.fn(), () => 600);
    drawing.show(at(100).frame, at(100).view);
    const night = paletteIn("dark");
    drawing.setPalette({ ...night, colours: { ...night.colours, "--pb-trail": { r: 1, g: 2, b: 3, a: 1 } } });
    const { frame, view } = at(200);
    drawing.show(frame, view);
    expect(map.setPaintProperty).toHaveBeenLastCalledWith("route-glow", "line-gradient", trailGradient(GLOW, frame.progress));
    expect(map.setPaintProperty).toHaveBeenCalledWith("route-trail", "line-gradient", trailGradient("#010203", frame.progress));
  });

  it("draws the trail on a later moment when the map could not take it (a style still loading)", () => {
    const map = standIn();
    map.setPaintProperty.mockImplementationOnce(() => {
      throw new Error("Style is not done loading");
    });
    const drawing = sceneDrawing(map, track, timeline, paletteIn("light"), vi.fn(), () => 600);
    const first = at(100);
    drawing.show(first.frame, first.view);
    const later = at(100.01);
    drawing.show(later.frame, later.view);
    expect(map.setPaintProperty).toHaveBeenLastCalledWith("route-glow", "line-gradient", trailGradient(GLOW, later.frame.progress));
  });

  it("moves the marker to the moment", () => {
    const marker = vi.fn();
    const drawing = sceneDrawing(standIn(), track, timeline, paletteIn("light"), marker, () => 600);
    const { frame, view } = at(60);
    drawing.show(frame, view);
    expect(marker).toHaveBeenCalledWith(frame.lng, frame.lat);
  });
});
