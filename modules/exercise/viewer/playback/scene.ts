// What a playback's renderer is to the player (Playback.tsx): it draws a moment (the marker, the trail behind it and
// the camera's view), says how high the ground is where it knows, and takes a new palette when the look or the skin
// changes while it is open. Two renderers: the archive's own 3D (localScene.ts, MapLibre over the maps and terrain
// kept on this Mac) and the photorealistic city (photorealScene.ts, CesiumJS over Google's Photorealistic 3D Tiles).
//
// Their colours are the skin's (playback.tokens.css, and the core's basemap.tokens.css), read where the player sits and
// handed in as a ScenePalette (docs/skins.md's "Drawn views").

import type { Numbers, Palette } from "life-archive/sdk/viewer.ts";
import type { MapPalette } from "life-archive/sdk/viewer.ts";
import type { CameraState } from "./camera.ts";
import type { Frame } from "./timeline.ts";

export type SceneKind = "local" | "photoreal";

/**
 * The scenes a playback offers, in the order its buttons show them, the first the one it opens on: This Mac's 3D,
 * which asks no other server for anything, then the photoreal city when the archive has its credentials. The city is
 * the owner's to choose each time: its camera follows the route, so its tile requests to Google retrace it.
 */
export const sceneKinds = (track: { photoreal?: unknown }): SceneKind[] => (track.photoreal ? ["local", "photoreal"] : ["local"]);

/** The scenes' colour tokens (playback.tokens.css). */
export const SCENE_COLOURS = [
  "--pb-ahead",
  "--pb-trail",
  "--pb-glow",
  "--pb-marker",
  "--pb-building-low",
  "--pb-building-mid",
  "--pb-building-high",
  "--pb-relief-shadow",
  "--pb-relief-light",
  "--pb-sky",
  "--pb-horizon",
  "--pb-fog",
] as const;
/** The scenes' number tokens: how the 3D's sky blends. */
export const SCENE_NUMBERS = ["--pb-horizon-fog-blend", "--pb-atmosphere-blend"] as const;

/** A scene's look: the basemap's palette (the archive's own 3D draws on it), the scene's own colours, and its sky's blends. */
export interface ScenePalette {
  readonly map: MapPalette;
  readonly colours: Palette<(typeof SCENE_COLOURS)[number]>;
  readonly numbers: Numbers<(typeof SCENE_NUMBERS)[number]>;
}

export interface PlaybackScene {
  kind: SceneKind;
  /** Draws the moment `frame` from `camera`. */
  show(frame: Frame, camera: CameraState): void;
  /** Draws in `palette` from now on, keeping its place (the moment, the trail, the view). */
  setPalette(palette: ScenePalette): void;
  /** The ground's height above sea level at a point, metres, where the renderer knows it; null otherwise. */
  groundAt(lng: number, lat: number): number | null;
  resize(): void;
  destroy(): void;
}
