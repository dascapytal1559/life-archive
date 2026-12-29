// @vitest-environment jsdom
// What a press on the day's map picks, and what the pointer resting there says (DayMap.tsx): one thing, a dot under the
// pointer before the empty inside of a recorder visit's ring round it, and the ring where nothing else is. MapLibre is
// stood in for (no WebGL here) by what its own contract says of a press: every feature hit, the topmost first, a
// listener on one layer called when that layer is hit and a listener on the map called always.

import { BASEMAP_TOKENS, installTokens } from "life-archive/sdk/testingDom.ts";
import { loadMapLibre } from "life-archive/sdk/viewer.ts";
import { act, cleanup, render } from "@testing-library/react";
import type { StyleSpecification } from "maplibre-gl";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DayAnswer } from "../wire.ts";
import { DayMap } from "./DayMap.tsx";

vi.mock("life-archive/sdk/viewer.ts", async (original) => ({ ...(await original<typeof import("life-archive/sdk/viewer.ts")>()), loadMapLibre: vi.fn() }));

afterAll(installTokens([BASEMAP_TOKENS, join(import.meta.dirname, "location.tokens.css")]));

type Feature = { layer: { id: string }; properties: Record<string, unknown> };
type Listener = (event: object) => void;

/** How far from its middle a feature is hit, in pixels: its radius and its stroke, its inside empty or not. */
const reach = (layer: string, properties: Record<string, unknown>): number =>
  layer === "loc-recorder" ? (properties.kind === "visit" ? 12.5 : 6.5) : layer === "loc-places" ? (properties.end === "visit" ? 8 : 7) : 4;

/** A pixel is a hundred-thousandth of a degree. */
const pixel = (degrees: number) => degrees * 100_000;

class StandInMap {
  static made: StandInMap[] = [];
  style: StyleSpecification;
  canvas = document.createElement("canvas");
  listeners: Array<{ type: string; layer: string | null; listener: Listener }> = [];
  constructor(options: { style: StyleSpecification }) {
    this.style = options.style;
    StandInMap.made.push(this);
  }
  addControl = () => this;
  fitBounds = () => this;
  remove = () => {};
  getCanvas = () => this.canvas;
  setStyle = (style: StyleSpecification) => void (this.style = style);
  getLayer = (id: string) => this.style.layers.find((layer) => layer.id === id);
  on = (type: string, ...rest: [Listener] | [string, Listener]) => {
    this.listeners.push(rest.length === 1 ? { type, layer: null, listener: rest[0] } : { type, layer: rest[0], listener: rest[1] });
    return this;
  };
  queryRenderedFeatures = (at: { x: number; y: number }, { layers }: { layers: readonly string[] }): Feature[] =>
    [...this.style.layers].reverse().flatMap((layer) => {
      if (!layers.includes(layer.id) || !("source" in layer)) return [];
      const { data } = this.style.sources[layer.source as string] as unknown as { data: { features: Array<{ properties: Record<string, unknown>; geometry: { coordinates: [number, number] } }> } };
      return [...data.features].reverse().flatMap(({ properties, geometry: { coordinates: [lng, lat] } }) =>
        Math.hypot(pixel(lng - 10.5) - at.x, pixel(lat - 50.5) - at.y) <= reach(layer.id, properties) ? [{ layer: { id: layer.id }, properties }] : [],
      );
    });
  fire(type: string, x: number, y: number) {
    for (const { type: of, layer, listener } of this.listeners) {
      if (of !== type) continue;
      const features = layer === null ? undefined : this.queryRenderedFeatures({ x, y }, { layers: [layer] });
      if (layer === null || features!.length > 0) listener({ point: { x, y }, features, originalEvent: { clientX: x, clientY: y } });
    }
  }
}

const at = (x: number, y = 0): [number, number] => [50.5 + y / 100_000, 10.5 + x / 100_000];
const AT = Date.parse("2026-03-05T00:00:00Z");
const DAY: DayAnswer = {
  day: "2026-03-05", start: AT - 5 * 3_600_000, end: AT + 19 * 3_600_000, snapshot: 1, named: [],
  // Google's visit at the middle, a trip starting 40 px right of it, and a path point 80 px right.
  entries: [
    { kind: "visit", id: "visit-1", start: AT, end: AT + 60_000, label: "Home", semantic: "Home", labelled: true, placeId: null, address: null, level: 0, probability: 0.9, placeProbability: 0.6, place: at(0), points: 0 },
    { kind: "trip", id: "trip-1", start: AT, end: AT + 60_000, mode: "walking", label: "Walking", modeUncertain: false, long: false, meters: 100, probability: 0.9, modeProbability: 0.9, from: at(40), to: at(400), path: [] },
  ],
  points: [[AT, ...at(80)]],
  // A recorder visit's ring round each (its middle a few px off), and one round a recorder point, 120 px right.
  recorder: {
    points: [{ id: "point-4", at: AT, place: at(120), accuracyM: 40 }],
    rough: [],
    visits: [3, 43, 83, 123].map((x, n) => ({ id: `ring-${n + 1}`, capturedAt: AT, arrivedAt: AT, departedAt: null, place: at(x), accuracyM: 30, from: AT, to: AT, ends: "now" as const })),
    trips: [],
  },
};

/** The skin's root, as the console draws it, in the day look. */
let root: HTMLDivElement;
beforeEach(() => {
  StandInMap.made = [];
  vi.mocked(loadMapLibre).mockResolvedValue({ Map: StandInMap, NavigationControl: class {}, ScaleControl: class {} } as never);
  root = Object.assign(document.createElement("div"), { className: "console" });
  Object.assign(root.dataset, { skin: "console", theme: "light" });
  document.body.append(root);
});
afterEach(() => {
  cleanup();
  root.remove();
});

/** The map drawn, and what each press on it picks, in order. */
async function drawn() {
  const picked: string[] = [];
  render(
    <DayMap
      day={DAY}
      region={null}
      selection={null}
      layers="both"
      rough={false}
      frame={0}
      onEntry={(entry) => picked.push(entry.id)}
      onPoint={() => picked.push("path point")}
      onRecorder={(hit) => picked.push(hit.kind === "recorder-visit" ? hit.visit.id : hit.point.id)}
    />,
    { container: root },
  );
  await act(() => Promise.resolve());
  const map = StandInMap.made.at(-1)!;
  return { map, press: (x: number, y = 0) => (map.fire("click", x, y), picked.splice(0)) };
}

test("a press picks one thing: the dot under it before the ring round it, the ring where no dot is, nothing elsewhere", async () => {
  const { press } = await drawn();
  expect([press(0), press(40), press(80), press(120)]).toEqual([["visit-1"], ["trip-1"], ["path point"], ["point-4"]]);
  expect([press(3, 10), press(43, 10), press(83, 6), press(123, 10)]).toEqual([["ring-1"], ["ring-2"], ["ring-3"], ["ring-4"]]);
  expect(press(200)).toEqual([]);
});

test("the pointer resting says the one thing a press there picks, and nothing once it is off it or off the map", async () => {
  const { map } = await drawn();
  const rest = async (type: string, x: number, y = 0) => {
    await act(async () => map.fire(type, x, y));
    return [map.canvas.style.cursor, document.querySelector('[data-part="tip"]')?.textContent ?? ""];
  };
  expect(await rest("mousemove", 0)).toEqual(["pointer", "Home"]);
  expect(await rest("mousemove", 40)).toEqual(["pointer", "Trip start · Walking"]);
  expect((await rest("mousemove", 3, 10))[1]).toMatch(/^Recorder visit · arrived/);
  expect((await rest("mousemove", 200))[0]).toBe("");
  expect((await rest("mousemove", 80))[1]).toMatch(/^Path point/);
  expect((await rest("mouseout", 80))[0]).toBe("");
});
