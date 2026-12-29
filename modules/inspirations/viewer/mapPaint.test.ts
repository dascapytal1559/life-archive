// @vitest-environment jsdom
// The Map tab's colours as its canvas paints them (mapDraw.ts, mapScene.ts): the palette read from the token files is
// what the canvas drew with before they were tokens, by day and at night; a tag, a label, a haloed name and the
// placeholders draw the same calls in the same colours as before (a stand-in 2D context records them); the placeholders
// are forgotten with the look; and the scene draws again as it is given a new theme, no pointer moving.

import "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readTokens } from "life-archive/sdk/testingDom.ts";
import type { MapCluster, MapPoint } from "../mapWire.ts";
import * as D from "./mapDraw.ts";
import { fitBox, packPatches, TILE, toScreen } from "./mapLayout.ts";
import { paintPatchNames } from "./mapPatchNames.ts";
import { MapScene } from "./mapScene.ts";

const tokens = readTokens([join(import.meta.dirname, "inspirations.tokens.css")]);
/** The faces stand in (they are not this stage's): what matters here is where they are used. */
const FACES = { "--c-sans": "SANS", "--c-mono": "MONO" } as const;
const themeIn = (look: "light" | "dark") => D.themeOf(tokens.colours(D.MAP_COLOURS, look), FACES);

/** What the canvas drew with before its colours were tokens (mapDraw.ts's COLOURS and the console's tokens as readTheme read them). */
const BEFORE = {
  clusters: [
    "#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7", "#9c755f", "#17becf",
    "#bcbd22", "#d37295", "#8cd17d", "#499894", "#f1ce63", "#86bcb6", "#a0cbe8", "#ffbe7d", "#fabfd2", "#d4a6c8",
  ],
  fogEdge: "rgba(0,0,0,0)",
  light: { surface: "#ffffff", text: "#0f0f0f", muted: "#525252" },
  dark: { surface: "#0f0f0f", text: "#f5f5f5", muted: "#a8a8a8" },
  /** mix(theme.text, cluster, 0.3) for each cluster, as the old mix() wrote it (in hex here). */
  tints: {
    light: ["#222f3d", "#533517", "#4e2525", "#2e4140", "#253b22", "#524720", "#3f2f3b", "#573a3d", "#392e27", "#114449", "#434315", "#4a2d37", "#354930", "#203837", "#534828", "#334341", "#3b4750", "#574430", "#56444a", "#4a3c47"],
    dark: ["#c3d0de", "#f4d6b8", "#efc6c6", "#cfe2e1", "#c6dcc3", "#f3e8c1", "#e0d0dc", "#f8dbde", "#dacfc8", "#b2e5ea", "#e4e4b6", "#ebced8", "#d6ead1", "#c1d9d8", "#f4e9c9", "#d4e4e2", "#dce8f1", "#f8e5d1", "#f7e5eb", "#ebdde8"],
  },
};

/** The calls the old drawing made, recorded from it with the stand-in below before it changed (look: light or dark). */
const drawnBefore = (look: "light" | "dark") => {
  const { surface: s, text: t, muted: m } = BEFORE[look];
  const tint = BEFORE.tints[look][5];
  return [
    `fill ${s} a=0.475`, `stroke ${m} a=0.14 w=1`, "fill #76b7b2 a=0.5", `fillText rain ${t} a=0.5 600 12px SANS`, `fillText 12 ${m} a=0.5 500 10.5px MONO`,
    `fill ${s} a=0.95`, "stroke #76b7b2 a=0.9 w=1", "fill #76b7b2 a=1", `fillText rain ${t} a=1 600 12px SANS`, `fillText 12 ${m} a=1 500 10.5px MONO`,
    `fill ${s} a=0.86`, "fill #f1ce63 a=1", `fillText harbours ${t} a=1 600 13px SANS`, `fillText 7 ${m} a=1 500 11px SANS`,
    `strokeText rain ${s} a=0.92 w=3.5`, `fillText rain ${tint} a=1 500 11px SANS`,
  ];
};
const placeholdersBefore = (look: "light" | "dark") => {
  const s = BEFORE[look].surface;
  const tile = [`fill ${s} a=1`, "fill #ff9da7 a=0.34", "stroke #ff9da7 a=1 w=1.344"];
  const line = "stroke #ff9da7 a=1 w=3.2000000000000006";
  return [...tile, "fill #ff9da7 a=1", ...tile, line, ...tile, line, ...tile, line, "fill #ff9da7 a=1"];
};

/** A stand-in 2D context: what was filled and stroked, and with what (colour, alpha, line width, font). */
function recorder(log: string[]): CanvasRenderingContext2D {
  const ctx: Record<string, unknown> = { fillStyle: "#000000", strokeStyle: "#000000", globalAlpha: 1, font: "", lineWidth: 1 };
  const kept = ["fillStyle", "strokeStyle", "globalAlpha", "font", "lineWidth"];
  const stack: Array<Record<string, unknown>> = [];
  const colour = (style: unknown) => (typeof style === "string" ? style : "gradient");
  const nothing = () => {};
  Object.assign(ctx, {
    save: () => stack.push(Object.fromEntries(kept.map((key) => [key, ctx[key]]))),
    restore: () => Object.assign(ctx, stack.pop()),
    ...Object.fromEntries(["beginPath", "moveTo", "lineTo", "closePath", "arc", "roundRect", "setTransform", "clearRect", "translate", "scale", "drawImage", "strokeRect"].map((name) => [name, nothing])),
    measureText: (text: string) => ({ width: text.length * 6 }),
    createRadialGradient: () => ({ addColorStop: (at: number, stop: string) => log.push(`stop ${at} ${stop}`) }),
    fill: () => log.push(`fill ${colour(ctx.fillStyle)} a=${ctx.globalAlpha}`),
    fillRect: () => log.push(`fillRect ${colour(ctx.fillStyle)} a=${ctx.globalAlpha}`),
    stroke: () => log.push(`stroke ${colour(ctx.strokeStyle)} a=${ctx.globalAlpha} w=${ctx.lineWidth}`),
    fillText: (text: string) => log.push(`fillText ${text} ${colour(ctx.fillStyle)} a=${ctx.globalAlpha} ${ctx.font}`),
    strokeText: (text: string) => log.push(`strokeText ${text} ${colour(ctx.strokeStyle)} a=${ctx.globalAlpha} w=${ctx.lineWidth}`),
  });
  return ctx as unknown as CanvasRenderingContext2D;
}

/** Every canvas made from here on draws into `log`. */
function recordCanvases(log: string[]): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => recorder(log)) as never);
}
afterEach(() => vi.restoreAllMocks());

describe.each(["light", "dark"] as const)("by %s", (look) => {
  test("the palette read from the token files is what the canvas drew with before", () => {
    const theme = themeIn(look);
    expect(theme.clusters).toEqual(BEFORE.clusters);
    expect([theme.surface, theme.text, theme.muted]).toEqual(Object.values(BEFORE[look]));
    // The old fog's edge, written another way: the same transparent black.
    expect(theme.fogEdge).toBe("rgba(0, 0, 0, 0)");
    expect(theme.fogEdge.replaceAll(" ", "")).toBe(BEFORE.fogEdge);
    // The names' tints: the reader's mix is the old one's arithmetic.
    expect(theme.tints).toEqual(BEFORE.tints[look]);
  });

  test("a tag, a label and a haloed name draw the same calls in the same colours as before", () => {
    const theme = themeIn(look);
    const log: string[] = [];
    const ctx = recorder(log);
    const tag = D.measureTag(ctx, theme, "rain", "12", 12);
    D.drawTag(ctx, theme, 50, 50, "rain", "12", D.clusterOf(theme, 3), tag, { alpha: 0.5 });
    D.drawTag(ctx, theme, 50, 50, "rain", "12", D.clusterOf(theme, 3), tag, { strong: true });
    const label = D.measureLabel(ctx, theme, 13, "harbours", "7");
    D.drawLabel(ctx, theme, 13, 40, 40, "harbours", "7", D.clusterOf(theme, 14), label);
    D.haloText(ctx, theme, "rain", 1, 1, D.tintOf(theme, 5), 3.5);
    expect(log).toEqual(drawnBefore(look));
  });

  test("the placeholders draw the same calls in the same colours as before", () => {
    const log: string[] = [];
    recordCanvases(log);
    const theme = themeIn(look);
    for (const glyph of ["play", "text", "page", "picture"] as const) D.placeholder(D.clusterOf(theme, 7), glyph, 90, theme);
    expect(log).toEqual(placeholdersBefore(look));
  });
});

test("a cluster's colour on the canvas and beside it is the same token, the 21st taking the first again", () => {
  const theme = themeIn("light");
  expect([D.clusterOf(theme, 0), D.clusterOf(theme, 19), D.clusterOf(theme, 20)]).toEqual(["#4e79a7", "#d4a6c8", "#4e79a7"]);
  expect([D.clusterColour(0), D.clusterColour(19), D.clusterColour(20), D.clusterColour(null)]).toEqual(["var(--insp-cluster-1)", "var(--insp-cluster-20)", "var(--insp-cluster-1)", "var(--c-faint)"]);
});

test("a placeholder is drawn once in a look, and again in a new one: the old look's are forgotten with it", () => {
  recordCanvases([]);
  const day = themeIn("light");
  const first = D.placeholder("#4e79a7", "play", 90, day);
  expect(D.placeholder("#4e79a7", "play", 90, day)).toBe(first);
  expect(D.placeholder("#4e79a7", "play", 90, themeIn("dark"))).not.toBe(first);
  // A new theme is a new look, even with the same colours (a change of skin): nothing of the old one is reused.
  expect(D.placeholder("#4e79a7", "play", 90, themeIn("light"))).not.toBe(first);
});

describe.each(["light", "dark"] as const)("the Patches view's names, by %s", (look) => {
  test("a name sits in its patch over a fog from the surface to the clear edge, tinted its cluster's colour", () => {
    const theme = themeIn(look);
    // Two clusters of 60 made-up items each, far out (dots): each name fits inside its own patch.
    const points = Array.from({ length: 120 }, (_, i) => ({ item: i, x: (i % 60) / 60, y: i / 120, cluster: i < 60 ? 0 : 1 }));
    const layout = packPatches(points);
    const view = { width: 800, height: 600 };
    const cam = { ...fitBox(layout.bounds, view), k: 16 / TILE };
    const shown = points.map((p) => {
      const cell = layout.cells.get(p.item)!;
      const [x, y] = toScreen(cam, view, cell.x, cell.y);
      return { p: { ...p, name: `thing ${p.item}`, captioned: false, form: "post", thumb: null, tile: null }, x, y };
    });
    const clusters: MapCluster[] = [{ n: 0, name: "rain", blurb: "", size: 60 }, { n: 1, name: "harbours", blurb: "", size: 60 }];
    const log: string[] = [];
    paintPatchNames({ ctx: recorder(log), theme, view, cam, layout, clusters, shown, hits: null, chosen: null, pointed: null, avoid: [] });
    const { surface, text } = BEFORE[look];
    // The fog's stops (the old edge was rgba(0,0,0,0), the same transparent black), then each name's halo and its tint.
    expect(log).toEqual(expect.arrayContaining([`stop 0 ${surface}`, `stop 0.55 ${surface}`, "stop 1 rgba(0, 0, 0, 0)"]));
    expect(log).toContain(`strokeText rain ${surface} a=0.92 w=3.5`);
    expect(log.filter((line) => line.startsWith("fillText rain "))).toEqual([`fillText rain ${BEFORE.tints[look][0]} a=1 600 13.5px SANS`]);
    expect(log.filter((line) => line.startsWith("fillText harbours "))).toEqual([`fillText harbours ${BEFORE.tints[look][1]} a=1 600 13.5px SANS`]);
    expect(log.some((line) => line.includes(text))).toBe(false);
  });
});

describe("the scene", () => {
  const frames: FrameRequestCallback[] = [];
  let sized: ((width: number, height: number) => void) | null = null;
  beforeEach(() => {
    frames.splice(0);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("Path2D", class { rect() {} moveTo() {} arc() {} });
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: (entries: Array<{ contentRect: { width: number; height: number } }>) => void) {
        sized = (width, height) => callback([{ contentRect: { width, height } }]);
      }
      observe() {}
      disconnect() {}
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  /** Runs the frames asked for so far. */
  const flush = () => frames.splice(0).forEach((frame) => frame(0));

  const CLUSTERS: MapCluster[] = [{ n: 0, name: "rain", blurb: "", size: 10 }, { n: 1, name: "harbours", blurb: "", size: 12 }];
  const POINTS: MapPoint[] = [1, 2, 3, 4].map((item) => ({ item, x: item / 5, y: item / 5, cluster: item % 2, name: `thing ${item}`, captioned: false, form: "post", thumb: null, tile: null }));

  /** A scene with the map, its items settled in their places (the clock past their drift in). */
  function scene(log: string[]) {
    recordCanvases(log);
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const made = new MapScene(document.createElement("canvas"), { tap: () => {}, stale: () => {}, preview: () => {} });
    sized!(600, 400);
    made.setData({ set: "made-up", points: POINTS, clusters: CLUSTERS, atlas: null });
    clock = 5000;
    flush();
    expect(frames).toHaveLength(0);
    return made;
  }

  test("draws nothing until it has a theme, and draws as soon as it is given one", () => {
    const log: string[] = [];
    const made = scene(log);
    flush();
    expect(log).toEqual([]);
    made.setTheme(themeIn("light"));
    expect(frames).toHaveLength(1);
    flush();
    expect(log).toContain("fill #4e79a7 a=1");
    expect(log).toContain("fill #ffffff a=0.86");
    made.destroy();
  });

  test("a new theme draws the map again at once, in its colours, with no pointer moving; the same theme again draws nothing", () => {
    const log: string[] = [];
    const made = scene(log);
    const day = themeIn("light");
    made.setTheme(day);
    flush();
    const byDay = log.splice(0);
    // At this zoom: each cluster's ground, its placeholders (drawn anew in the new look) and its name on its pill.
    expect(byDay).toEqual(expect.arrayContaining(["fill #4e79a7 a=0.34", "fill #ffffff a=1", "fill #ffffff a=0.86", "fillText rain #0f0f0f a=1 600 13px SANS"]));
    made.setTheme(day);
    expect(frames).toHaveLength(0);
    made.setTheme(themeIn("dark"));
    expect(frames).toHaveLength(1);
    flush();
    // The same calls, the surface and the text now the night's.
    const night = (line: string) => line.replace("#ffffff", "#0f0f0f").replace("#0f0f0f a=1 600", "#f5f5f5 a=1 600").replace("#525252", "#a8a8a8");
    expect(log).toEqual(byDay.map(night));
    expect(log).toContain("fill #0f0f0f a=0.86");
    made.destroy();
  });

  test("the overview, kept between frames, is drawn again in a new skin's cluster colours", () => {
    const log: string[] = [];
    const made = scene(log);
    const day = themeIn("light");
    made.setTheme(day);
    flush();
    // Zoomed in far enough for the overview, the flight run to its end.
    made.zoomBy(6);
    vi.mocked(performance.now).mockReturnValue(20_000);
    flush();
    const overview = (from: string[]) => from.filter((line) => line.startsWith("fillRect #") && !line.includes("a=0.52"));
    expect(overview(log)).toContain("fillRect #4e79a7 a=1");
    log.splice(0);
    made.setTheme({ ...day, clusters: day.clusters.map(() => "#123456") });
    flush();
    expect(overview(log)).toContain("fillRect #123456 a=1");
    expect(overview(log)).not.toContain("fillRect #4e79a7 a=1");
    made.destroy();
  });
});
