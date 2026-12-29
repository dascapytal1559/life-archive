// @vitest-environment jsdom
// The Spider web as it is drawn, without a browser: drawWeb and drawWebOver on recording 2D contexts, over a small
// made-up scene (testing/webScene.ts) played through the boot, a hover's beam, a hold and their letting go, in Amber
// and in a pick. The record is every colour set, in order (each fillStyle, strokeStyle and shadowColor, each gradient's
// stops, and which off-page canvas, a pattern's tile, the picture kept of the ground or of the web, or a halo's sprite,
// is drawn in), each colour spelt as the canvas reads it; pinned by its digest and by how often each colour is set. The
// colours are those it drew in before they came from the skin (stage 8); how often each is set fell on 8 December 2026,
// when the ground and the web began to be painted once and kept (webLook.ts), not painted again in every frame.
// And drawn in another skin's palette, none of this skin's colours is left in it.

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { css, parseColour } from "life-archive/sdk/page.ts";
import { skinDrawn } from "../../../testing/drawn.tsx";
import { sceneOf } from "../../../testing/webScene.ts";
import type { Drawn } from "./drawnColours.ts";
import type { WebColour } from "./webColour.ts";
import type { LookState, WebMotion, WebScene } from "./webLook.ts";

/** A colour as the canvas reads it back: `#rrggbb` when opaque, else `rgba(r, g, b, a)`. */
const norm = (text: string) => {
  const colour = parseColour(text);
  if (!colour) throw new Error(`"${text}" is no colour`);
  return css(colour);
};

const COLOUR_PROPS = new Set(["fillStyle", "strokeStyle", "shadowColor"]);

/** What a scenario's drawing set, in order, and the names given to the canvases it drew on. */
let record: string[] = [];
let names = new WeakMap<object, string>();
let canvases = 0;

/** A 2D context that keeps every colour set on it in `record`, and does nothing else. */
function recorder(name: string): CanvasRenderingContext2D {
  let gradients = 0;
  const kept: Record<string | symbol, unknown> = {};
  const nameOf = (source: unknown) => names.get(source as object) ?? "an unnamed source";
  return new Proxy(kept, {
    get(target, prop) {
      if (prop === "createLinearGradient" || prop === "createRadialGradient") {
        return () => {
          const gradient = { id: `${name} gradient ${gradients++}`, addColorStop: (at: number, colour: string) => record.push(`${gradient.id} stop ${at} ${norm(colour)}`) };
          return gradient;
        };
      }
      if (prop === "createPattern") return (tile: unknown) => ({ id: `pattern of ${nameOf(tile)}` });
      if (prop === "drawImage") return (source: unknown) => record.push(`${name} draws ${nameOf(source)}`);
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop, value) {
      if (typeof prop === "string" && COLOUR_PROPS.has(prop)) record.push(`${name} ${prop} ${typeof value === "string" ? norm(value) : (value as { id: string }).id}`);
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** A seeded run of numbers, for Math.random: the spider's idle life and its eyes, the same every run. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) % 4294967296;
    return a / 4294967296;
  };
}

beforeEach(() => {
  record = [];
  names = new WeakMap();
  canvases = 0;
  // jsdom has neither Path2D nor a 2D context: a path that does nothing, and a recorder for every canvas made off the page.
  vi.stubGlobal("Path2D", function Path2D() {
    return new Proxy({}, { get: () => () => {} });
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let name = names.get(this);
    if (!name) {
      name = `canvas ${++canvases}`;
      names.set(this, name);
    }
    return recorder(name) as never;
  } as never);
  vi.spyOn(Math, "random").mockImplementation(seeded(7));
  vi.spyOn(performance, "now").mockReturnValue(0);
  // A fresh copy of the drawing's modules, so no cache (a halo's sprite, a theme, a material) is carried from another scenario.
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * The frames drawn, ms from the boot's start, with who is hovered and who held: the boot (its flicker, the scan, the
 * lock-in brackets), booted, a hover's beam running out, locking, flashing and held, a hold laid out, reaching,
 * snapping and held, someone else hovered while it holds, and both let go of.
 */
const TIMELINE: Array<[number, number | null, number | null]> = [
  [10, null, null], [130, null, null], [700, null, null], [1300, null, null], [1950, null, null], [2000, null, null],
  [2050, 1, null], [2150, 1, null], [2300, 1, null], [2430, 1, null], [2600, 1, null],
  [2700, 1, 1], [2850, 1, 1], [3150, 1, 1], [3400, 1, 1], [3450, 2, 1],
  [3500, null, null], [3600, null, null],
];

/** The record of the scene played through the timeline in `colour`. */
async function played(colour: WebColour, drawn: Drawn = skinDrawn()): Promise<string[]> {
  const look = await import("./webLook.ts");
  const under = recorder("under");
  const over = recorder("over");
  const motion: WebMotion = { bootStart: 0 };
  const state: LookState = look.newLookState(look.UP);
  const scenes = new Map<string, WebScene>();
  for (const [now, hoverId, heldId] of TIMELINE) {
    // The same scene while nothing changes, as Orbits gives it: a scene not drawn before stirs the web (webLook.ts).
    const key = `${hoverId} ${heldId}`;
    if (!scenes.has(key)) scenes.set(key, sceneOf(colour, hoverId, heldId));
    const scene = scenes.get(key)!;
    record.push(`frame ${now}`);
    look.drawWeb(under, drawn, scene, motion, now, state, 1);
    look.drawWebOver(over, drawn, scene, now, state);
  }
  return record;
}

const digest = (lines: string[]) => createHash("sha256").update(lines.join("\n")).digest("hex");

/** How often each colour is set (or a gradient's stop or a pattern given), by the colour. */
function tally(lines: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const line of lines) {
    const colour = /(#[0-9a-f]{6}|rgba\([^)]*\))$/.exec(line)?.[1];
    if (colour) counts[colour] = (counts[colour] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

describe("the Spider web, drawn on a recording canvas", () => {
  it("draws in Amber as it did", async () => {
    const lines = await played("amber");
    // How often each colour is set first, so a change says which colour moved; then the whole record, in order.
    expect(tally(lines)).toEqual({
      "#000000": 54, "#030812": 37, "#070c17": 810, "#102332": 18, "#232022": 1098, "#39d8ff": 340, "#454a54": 614, "#b0ecff": 4,
      "#d9f6ff": 956, "#ddf7ff": 2, "#ff3b6b": 15, "#ffb347": 2681, "#ffdeb7": 306, "#ffefdc": 2, "#ffffff": 219,
      "rgba(0, 0, 0, 0.22)": 1, "rgba(0, 0, 0, 0.45)": 5, "rgba(0, 0, 0, 0)": 30,
      "rgba(245, 169, 127, 0.08)": 1, "rgba(245, 169, 127, 0.4)": 1, "rgba(245, 169, 127, 0.85)": 1, "rgba(245, 169, 127, 0)": 1,
      "rgba(255, 179, 71, 0.08)": 1, "rgba(255, 179, 71, 0.3)": 18, "rgba(255, 179, 71, 0.4)": 1, "rgba(255, 179, 71, 0.85)": 19, "rgba(255, 179, 71, 0)": 1,
      "rgba(3, 8, 18, 0.42)": 5, "rgba(3, 8, 18, 0)": 23,
      "rgba(57, 216, 255, 0.06)": 1, "rgba(57, 216, 255, 0.07)": 1, "rgba(57, 216, 255, 0.08)": 1, "rgba(57, 216, 255, 0.4)": 1, "rgba(57, 216, 255, 0.85)": 1, "rgba(57, 216, 255, 0)": 1,
    });
    expect([lines.length, digest(lines)]).toEqual([8005, "96fbec81479e90d90ed914ebb95efed4dfe71a5317ceb7adaeb25d5b9dd8fd48"]);
  });

  it("draws in a pick as it did", async () => {
    const lines = await played("#c0306a");
    expect(tally(lines)).toEqual({
      "#000000": 54, "#110307": 37, "#1b080e": 810, "#282129": 18, "#361922": 1098, "#39d8ff": 305, "#58474b": 614, "#73d78f": 35, "#b0ecff": 4,
      "#d9f6ff": 956, "#ddf7ff": 2, "#ff3b6b": 15, "#ff815f": 696, "#ff9bb9": 1985, "#ffcbbc": 306, "#ffe6de": 2, "#ffffff": 219,
      "rgba(0, 0, 0, 0.22)": 1, "rgba(0, 0, 0, 0.5)": 5, "rgba(0, 0, 0, 0)": 30, "rgba(115, 215, 143, 0.07)": 1, "rgba(17, 3, 7, 0.42)": 5, "rgba(17, 3, 7, 0)": 23,
      "rgba(245, 169, 127, 0.08)": 1, "rgba(245, 169, 127, 0.4)": 1, "rgba(245, 169, 127, 0.85)": 1, "rgba(245, 169, 127, 0)": 1,
      "rgba(255, 129, 95, 0.08)": 1, "rgba(255, 129, 95, 0.4)": 1, "rgba(255, 129, 95, 0.85)": 1, "rgba(255, 129, 95, 0)": 1,
      "rgba(255, 155, 185, 0.3)": 18, "rgba(255, 155, 185, 0.85)": 18,
      "rgba(57, 216, 255, 0.06)": 1, "rgba(57, 216, 255, 0.08)": 1, "rgba(57, 216, 255, 0.4)": 1, "rgba(57, 216, 255, 0.85)": 1, "rgba(57, 216, 255, 0)": 1,
    });
    expect([lines.length, digest(lines)]).toEqual([8005, "99b2263fea0aa52d3b919fe00b75f26b8bc1e86e0fa1efdace97ecee40f8db07"]);
  });

  it("draws with nothing of its own: in another skin, none of this skin's web, light or shadow is left", async () => {
    const drawn = skinDrawn();
    const other: Drawn = {
      ...drawn,
      marks: { ...drawn.marks, sheen: "#fff4e0", shade: "#0a0010" },
      web: { ground: "#101820", dark: "#14202c", strand: "#e0c050", beam: "#40e0a0", split: "#ff6040" },
    };
    for (const colour of ["amber", "#c0306a"] as const) {
      const counts = tally(await played(colour, other));
      const ours = [drawn.marks.sheen, drawn.marks.shade, ...Object.values(drawn.web)].map((hex) => norm(hex));
      const bytes = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ");
      const left = Object.keys(counts).filter((c) => ours.includes(c) || ours.some((hex) => c.startsWith(`rgba(${bytes(hex)}, `)));
      expect([colour, left]).toEqual([colour, []]);
      expect([colour, counts["#fff4e0"]! > 0, counts["#0a0010"]! > 0, counts["rgba(10, 0, 16, 0.22)"]]).toEqual([colour, true, true, 1]);
      record = [];
    }
  });
});
