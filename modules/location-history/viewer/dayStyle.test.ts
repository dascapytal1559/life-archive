// @vitest-environment jsdom
// The day's map style (dayStyle.ts): every address it names is this page's own server's, on the basemap of a map kept
// here and on the plain ground alike, so drawing a day asks no map server for anything; the lines join path points only
// up to ten minutes apart; a selected trip's line is drawn bolder over its halo; the iPhone recorder's layer is drawn
// apart, in its own colour; and its rough fixes, hidden unless asked for, only as faded circles their accuracy wide.

import { BASEMAP_TOKENS, readTokens } from "life-archive/sdk/testingDom.ts";
import { MAP_COLOURS, mapPaletteOf } from "life-archive/sdk/viewer.ts";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { metresBetween, type DayAnswer, type PathPoint } from "../wire.ts";
import { DAY_COLOURS, dayStyle, groundStyle, PRESSED_LAYERS } from "./dayStyle.ts";
import { framed, joinedLines, placesOf, regionHolding, shownRecorder } from "./model.ts";

const tokens = readTokens([BASEMAP_TOKENS, join(import.meta.dirname, "location.tokens.css")]);
const palette = mapPaletteOf(tokens.colours(MAP_COLOURS, "light"), { "--map-flavour": tokens.value("--map-flavour", "light") });
const colours = tokens.colours(DAY_COLOURS, "light");
const ORIGIN = "http://127.0.0.1:4651";
const M = 60_000;
const points: PathPoint[] = [[0, 50.5, 10.5], [5 * M, 50.51, 10.51], [30 * M, 50.52, 10.52], [33 * M, 50.53, 10.53]];
const NO_RECORDER = { points: [], rough: [], visits: [], picked: null };

/** Every address a style names. */
const addresses = (value: unknown): string[] => JSON.stringify(value).match(/https?:\/\/[^"\\]+/g) ?? [];

describe("a day on the map", () => {
  it("names this server alone, on a map kept here and on the plain ground", () => {
    const region = { region: "sample-city", bbox: [10, 50, 11, 51] as [number, number, number, number], maxZoom: 15 };
    for (const ground of [groundStyle(region, palette, ORIGIN), groundStyle(null, palette, ORIGIN)]) {
      const style = dayStyle(ground, { points, places: [], focused: false, picked: null, recorder: NO_RECORDER }, colours);
      expect(addresses(style).every((address) => address.startsWith(`${ORIGIN}/life-archive/api/m/location-history/map/`))).toBe(true);
    }
    expect(addresses(groundStyle(region, palette, ORIGIN))).toHaveLength(2);
    expect(addresses(groundStyle(null, palette, ORIGIN))).toEqual([]);
  });

  it("joins path points only up to ten minutes apart", () => {
    expect(joinedLines(points)).toEqual([[[50.5, 10.5], [50.51, 10.51]], [[50.52, 10.52], [50.53, 10.53]]]);
  });

  it("draws a selected trip's line bolder, over its halo", () => {
    const paint = (focused: boolean, id: string) => dayStyle(groundStyle(null, palette, ORIGIN), { points, places: [], focused, picked: null, recorder: NO_RECORDER }, colours).layers.find((l) => l.id === id)?.paint as Record<string, unknown>;
    expect([paint(false, "loc-lines-halo")["line-width"], paint(true, "loc-lines-halo")["line-width"]]).toEqual([0, 8]);
    expect(paint(true, "loc-lines")["line-width"]).toBeGreaterThan(paint(false, "loc-lines")["line-width"] as number);
  });

  it("draws the recorder's points and visits apart from Google's, in its own colour, its lines joined on the same rule", () => {
    const recorder = {
      points: [{ id: "p1", at: 0, place: [50.5, 10.5] as [number, number], accuracyM: 40 }, { id: "p2", at: 4 * M, place: [50.51, 10.51] as [number, number], accuracyM: 40 }, { id: "p3", at: 60 * M, place: [50.52, 10.52] as [number, number], accuracyM: 40 }],
      visits: [{ id: "v1", capturedAt: 0, arrivedAt: 0, departedAt: null, place: [50.53, 10.53] as [number, number], accuracyM: 30, from: 0, to: 0, ends: "now" as const }],
      rough: [],
      picked: "v1",
    };
    const style = dayStyle(groundStyle(null, palette, ORIGIN), { points: [], places: [], focused: false, picked: null, recorder }, colours);
    const source = (id: string) => (style.sources[id] as { data: { features: Array<{ properties: Record<string, unknown>; geometry: { coordinates: unknown } }> } }).data.features;
    expect(source("loc-recorder").map((f) => [f.properties.id, f.properties.kind, f.properties.picked])).toEqual([["v1", "visit", true], ["p1", "point", false], ["p2", "point", false], ["p3", "point", false]]);
    expect(source("loc-recorder-lines")[0].geometry.coordinates).toEqual([[[10.5, 50.5], [10.51, 50.51]]]);
    expect(source("loc-points")).toEqual([]);
    const layer = style.layers.find((l) => l.id === "loc-recorder") as { paint: Record<string, unknown> };
    expect(layer.paint["circle-color"]).not.toBe((style.layers.find((l) => l.id === "loc-points") as { paint: Record<string, unknown> }).paint["circle-color"]);
  });
});

describe("a rough fix on the map", () => {
  // Two coarse fixes (iOS's 1,414 m) kilometres off, each minutes before a precise one where the phone was, as the
  // archive answers the made-up day: the rough ones apart from its points.
  const TRUE: [number, number] = [50.4876, 10.5193];
  const TOWER: [number, number] = [50.4712, 10.5508];
  const day = {
    day: "2026-03-12", start: 0, end: 24 * 60 * M, snapshot: null, entries: [], points: [], named: [],
    recorder: {
      points: [{ id: "p3", at: 264 * M, place: TRUE, accuracyM: 15 }, { id: "p5", at: 347 * M, place: TRUE, accuracyM: 8 }],
      rough: [{ id: "p2", at: 260 * M, place: TOWER, accuracyM: 1414 }, { id: "p4", at: 340 * M, place: TOWER, accuracyM: 1414 }],
      visits: [],
      trips: [],
    },
  } satisfies DayAnswer;
  const style = dayStyle(groundStyle(null, palette, ORIGIN), { points: [], places: [], focused: false, picked: null, recorder: { ...shownRecorder(day, null, "both", true), picked: null } }, colours);
  const source = (id: string) => (style.sources[id] as { data: { features: Array<{ properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }> } }).data.features;

  it("is a faded circle as wide as its accuracy, never a dot or a line's end", () => {
    const circles = source("loc-recorder-rough");
    expect(circles.map((c) => [c.properties.id, c.geometry.type])).toEqual([["p2", "Polygon"], ["p4", "Polygon"]]);
    for (const circle of circles) {
      const [ring] = circle.geometry.coordinates as Array<Array<[number, number]>>;
      expect(ring.at(0)).toEqual(ring.at(-1));
      for (const [lng, lat] of ring) expect(metresBetween(TOWER, [lat, lng])).toBeCloseTo(1414, 0);
    }
    expect(source("loc-recorder").map((f) => f.properties.id)).toEqual(["p3", "p5"]);
    const ends = JSON.stringify(source("loc-recorder-lines")[0].geometry.coordinates);
    expect(ends).not.toContain(String(TOWER[0]));
    const fill = style.layers.find((l) => l.id === "loc-recorder-rough") as { type: string; paint: Record<string, unknown> };
    expect([fill.type, fill.paint["fill-opacity"]]).toEqual(["fill", 0.08]);
  });

  it("is framed whole with the day when shown, so the circle drawn is seen; a selection frames only itself", () => {
    const places = framed(day, null, "both", true);
    expect(places.slice(0, 2)).toEqual([TRUE, TRUE]);
    expect(places.slice(2)).toHaveLength(8);
    for (const place of places.slice(2)) expect(metresBetween(TOWER, place)).toBeCloseTo(1414, 0);
    expect(framed(day, { kind: "recorder-point", point: day.recorder.points[0] }, "both", true)).toEqual([TRUE]);
  });

  it("chooses no map but by its centre, and only when the day has no other place", () => {
    expect(placesOf(day)).toEqual([TRUE, TRUE]);
    const roughAlone = { ...day, recorder: { ...day.recorder, points: [], visits: [] } };
    expect(placesOf(roughAlone)).toEqual([TOWER, TOWER]);
    // A map that holds the fixes' centre, whose circles run past its edge.
    const region = { bbox: [TOWER[1] - 0.001, TOWER[0] - 0.001, TOWER[1] + 0.001, TOWER[0] + 0.001] } as never;
    expect(regionHolding([region], placesOf(roughAlone))).toBe(region);
  });

  it("is hidden by default: no circle drawn and nothing of it framed, the day's points as they were", () => {
    const hidden = dayStyle(groundStyle(null, palette, ORIGIN), { points: [], places: [], focused: false, picked: null, recorder: { ...shownRecorder(day, null, "both", false), picked: null } }, colours);
    const features = (id: string) => (hidden.sources[id] as { data: { features: Array<{ properties: Record<string, unknown> }> } }).data.features;
    expect(features("loc-recorder-rough")).toEqual([]);
    expect(features("loc-recorder").map((f) => f.properties.id)).toEqual(["p3", "p5"]);
    expect(framed(day, null, "both", false)).toEqual([TRUE, TRUE]);
  });

  it("lies beneath everything of the day's, and nothing a press or the pointer finds", () => {
    const ids = style.layers.map((l) => l.id);
    expect(ids.indexOf("loc-recorder-rough-edge")).toBeLessThan(ids.indexOf("loc-lines-halo"));
    expect(PRESSED_LAYERS.filter((id) => id.startsWith("loc-recorder-rough"))).toEqual([]);
  });
});
