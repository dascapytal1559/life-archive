// @vitest-environment jsdom
// The route maps (RouteMap.tsx) follow the skin while open, with no reload and no pointer moving: the live map takes a
// new style in the new look's or skin's colours (the basemap's and the route's), and a thumbnail paints a still in the
// new colours and shows none of the old look meanwhile. MapLibre and the painter are stood in for (no WebGL here).

import { BASEMAP_TOKENS, installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { loadMapLibre, MAP_COLOURS, mapPaletteOf, type MapPalette } from "life-archive/sdk/viewer.ts";
import { act, cleanup, render } from "@testing-library/react";
import type { StyleSpecification } from "maplibre-gl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapPlace, Shape } from "../wire.ts";
import { paintStill, type Still } from "./maplibre.ts";
import { RouteMapLarge, RouteThumb } from "./RouteMap.tsx";

vi.mock("./maplibre.ts", () => ({ paintStill: vi.fn() }));
vi.mock("life-archive/sdk/viewer.ts", async (original) => ({ ...(await original<typeof import("life-archive/sdk/viewer.ts")>()), loadMapLibre: vi.fn() }));

const tokens = readTokens([BASEMAP_TOKENS]);
const paletteIn = (look: "light" | "dark"): MapPalette =>
  mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": tokens.value("--map-flavour", look) });

/** A second skin for the test: the Console skin's day look, its water another colour. */
const PROBE_SKIN = `[data-skin="probe"] { ${tokens
  .names("light")
  .map((name) => `${name}: ${name === "--map-water" ? "#010203" : tokens.value(name, "light")};`)
  .join(" ")} }`;

afterAll(installTokens([BASEMAP_TOKENS]));
beforeAll(() => document.head.append(Object.assign(document.createElement("style"), { textContent: PROBE_SKIN })));

const place: MapPlace = { region: "made-up-sea", maxZoom: 14, south: 0, west: 0 };
const shape: Shape = { width: 100, height: 50, points: [[0, 0], [50, 25], [100, 50]] };

/** The skin's root, as the console draws it, in the day look. */
let root: HTMLDivElement;
beforeEach(() => {
  root = Object.assign(document.createElement("div"), { className: "console" });
  root.dataset.skin = "console";
  root.dataset.theme = "light";
  document.body.append(root);
});
afterEach(() => {
  cleanup();
  root.remove();
  vi.clearAllMocks();
});

/** A change of the root's attribute, heard by the reader as the console's own change is. */
const set = (key: "theme" | "skin", value: string) => act(async () => void (root.dataset[key] = value));

/** A layer's paint in a style. */
const paint = (style: StyleSpecification, id: string) => style.layers.find((layer) => layer.id === id)?.paint as Record<string, unknown>;

describe("the live route map", () => {
  class StandInMap {
    static made: StandInMap[] = [];
    styles: StyleSpecification[];
    constructor(options: { style: StyleSpecification }) {
      this.styles = [options.style];
      StandInMap.made.push(this);
    }
    addControl = () => this;
    on = () => this;
    remove = vi.fn();
    setStyle = vi.fn((style: StyleSpecification) => void this.styles.push(style));
  }

  beforeEach(() => {
    StandInMap.made = [];
    vi.mocked(loadMapLibre).mockResolvedValue({ Map: StandInMap, NavigationControl: class {}, ScaleControl: class {} } as never);
  });

  const drawn = async () => {
    render(<RouteMapLarge shape={shape} place={place} label="The route" />, { container: root });
    await act(() => Promise.resolve());
    expect(StandInMap.made).toHaveLength(1);
    return StandInMap.made[0]!;
  };

  it("is made in the look's colours: the basemap's and the route's", async () => {
    const map = await drawn();
    const style = map.styles[0]!;
    expect(paint(style, "background")).toMatchObject({ "background-color": "#f3f3f1" });
    expect(paint(style, "route-line")).toMatchObject({ "line-color": "#157d3d" });
    expect(paint(style, "route-halo")).toMatchObject({ "line-color": "#ffffff" });
    expect(paint(style, "route-ends")).toMatchObject({
      "circle-color": ["match", ["get", "end"], "start", "#157d3d", "#ffffff"],
      "circle-stroke-color": ["match", ["get", "end"], "start", "#ffffff", "#0f0f0f"],
    });
  });

  it("takes the other look's style when the look changes while it is open, and back", async () => {
    const map = await drawn();
    await set("theme", "dark");
    expect(map.setStyle).toHaveBeenCalledTimes(1);
    const night = map.styles.at(-1)!;
    expect(paint(night, "background")).toMatchObject({ "background-color": "#121212" });
    expect(paint(night, "water")).toMatchObject({ "fill-color": "#14222c" });
    expect(paint(night, "route-line")).toMatchObject({ "line-color": "#4ade80" });
    expect(paint(night, "route-ends")).toMatchObject({ "circle-stroke-color": ["match", ["get", "end"], "start", "#0f0f0f", "#f5f5f5"] });
    await set("theme", "light");
    expect(map.setStyle).toHaveBeenCalledTimes(2);
    expect(paint(map.styles.at(-1)!, "background")).toMatchObject({ "background-color": "#f3f3f1" });
    expect(StandInMap.made).toHaveLength(1);
  });

  it("takes a new skin's colours while it is open", async () => {
    const map = await drawn();
    await set("skin", "probe");
    expect(paint(map.styles.at(-1)!, "water")).toMatchObject({ "fill-color": "#010203" });
  });
});

describe("a route's thumbnail", () => {
  let resized: (size: { width: number; height: number }) => void;
  let seen: (near: boolean) => void;
  let painted: Array<{ still: Still; done: (url: string) => void }>;

  beforeEach(() => {
    painted = [];
    vi.mocked(paintStill).mockImplementation((still) => new Promise((done) => painted.push({ still, done })));
    globalThis.ResizeObserver = class {
      constructor(callback: (entries: Array<{ contentRect: { width: number; height: number } }>) => void) {
        resized = (size) => callback([{ contentRect: size }]);
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    } as never;
    globalThis.IntersectionObserver = class {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        seen = (near) => callback([{ isIntersecting: near }]);
      }
      observe() {}
      disconnect() {}
    } as never;
  });

  const picture = () => root.querySelector<HTMLImageElement>(".route-box__map");

  it("paints a still in the look's palette, read at its own box", async () => {
    render(<RouteThumb shape={shape} place={place} label="The route" />, { container: root });
    await act(async () => (resized({ width: 320, height: 140 }), seen(true)));
    expect(painted).toHaveLength(1);
    expect(painted[0]!.still.palette).toEqual(paletteIn("light"));
    await act(async () => painted[0]!.done("blob:made-up-day"));
    expect(picture()?.getAttribute("src")).toBe("blob:made-up-day");
  });

  it("shows no still of the old look once the look changes, and the new one once painted", async () => {
    render(<RouteThumb shape={shape} place={place} label="The route" />, { container: root });
    await act(async () => (resized({ width: 320, height: 140 }), seen(true)));
    await act(async () => painted[0]!.done("blob:made-up-day"));
    await set("theme", "dark");
    expect(picture()).toBeNull();
    expect(painted).toHaveLength(2);
    expect(painted[1]!.still.palette).toEqual(paletteIn("dark"));
    await act(async () => painted[1]!.done("blob:made-up-night"));
    expect(picture()?.getAttribute("src")).toBe("blob:made-up-night");
  });
});
