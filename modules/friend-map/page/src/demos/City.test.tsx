// @vitest-environment jsdom
// The City's colours (City.tsx, cityGl.ts) as the skin gives them: its two lights in linear light as its shaders get
// them (spliced into four shaders: the buildings, the ground, the mist and the far roof lights), within a byte's
// rounding of the floats they were before and nothing else in the shaders changed; the legend's key in the glow; and
// the City's map hands the scene the skin's lights and the names' atlas its signs. A scene is made here on a WebGL 2
// context that only keeps its shaders' sources: jsdom has no WebGL.

import { installSkin, OnSkin, skinDrawn } from "../../../testing/drawn.tsx";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { City, CityLegend, lightsOf, linearOf, signLook, type SignKind } from "./City.tsx";
import { CityGl } from "./cityGl.ts";
import { qualityFor } from "./cityScene.ts";
import type { DemoModel } from "./model.ts";
import { NameAtlas, type NameLook } from "./orbits3dNames.ts";

/** A WebGL 2 context that draws nothing and keeps each shader's source, in the order the scene gives them. */
function recordingGl(sources: string[]): WebGL2RenderingContext {
  return new Proxy({} as WebGL2RenderingContext, {
    get: (_gl, name) => {
      if (name === "shaderSource") return (_shader: unknown, source: string) => sources.push(source);
      if (name === "getExtension") return () => null;
      if (name === "isContextLost") return () => false;
      if (name === "getShaderParameter" || name === "getProgramParameter") return () => true;
      if (typeof name === "string" && /^[A-Z0-9_]+$/.test(name)) return 0;
      return () => ({});
    },
  });
}

/** A canvas whose WebGL 2 context is a recording one. */
function recordingCanvas(sources: string[]): HTMLCanvasElement {
  const gl = recordingGl(sources);
  return { getContext: (kind: string) => (kind === "webgl2" ? gl : null) } as unknown as HTMLCanvasElement;
}

/** Where a light is spliced into a shader: the cyan's and the white's constants, and the far roof lights' colour. */
const SPLICED = /(const vec3 CYAN = vec3\(|const vec3 WHITE_CYAN = vec3\(|v_rgb = vec3\()([^)]*)\)/g;

/** The lights as the shaders were given them (each place's three numbers), and the shaders with them taken out. */
function lightsIn(sources: readonly string[]): { neon: number[][]; white: number[][]; rest: string } {
  const neon: number[][] = [];
  const white: number[][] = [];
  const rest = sources
    .map((source) =>
      source.replace(SPLICED, (_all, head: string, rgb: string) => {
        (head.includes("WHITE") ? white : neon).push(rgb.split(",").map(Number));
        return `${head}<light>)`;
      }),
    )
    .join("\n----\n");
  return { neon, white, rest };
}

/** A short fingerprint of a text (FNV-1a, 32 bits), to hold the shaders' text without writing it out. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

/** The two lights as they were before the skin gave them: floats written in cityGl.ts. */
const BEFORE = { neon: [0.07, 0.62, 1], white: [0.55, 0.88, 1] };
/** A byte's rounding in linear light, at its widest for these channels (the green near 1: 1/255 · 2.4 · 0.88^(1/2.4)…). */
const BYTE = 0.005;

/** That each scene's shaders (twenty, in four of which the cyan, in two its white) got lights within a byte of today's. */
function expectToday({ neon, white }: { neon: number[][]; white: number[][] }, scenes = 1): void {
  expect(neon).toHaveLength(4 * scenes);
  expect(white).toHaveLength(2 * scenes);
  for (const rgb of neon) rgb.forEach((v, i) => expect(Math.abs(v - BEFORE.neon[i])).toBeLessThanOrEqual(BYTE));
  for (const rgb of white) rgb.forEach((v, i) => expect(Math.abs(v - BEFORE.white[i])).toBeLessThanOrEqual(BYTE));
}

/** A scene made as the City makes one (the phone's quality: its mist the smaller, the shaders the same), and what its shaders were given. */
let scene: ReturnType<typeof lightsIn> | null = null;
function sceneLights(): ReturnType<typeof lightsIn> {
  if (scene) return scene;
  const sources: string[] = [];
  new CityGl(recordingCanvas(sources), qualityFor(true, 1), lightsOf(skinDrawn().city));
  scene = lightsIn(sources);
  return scene;
}

describe("the City's lights, as its shaders get them", () => {
  it("splices the cyan into four shaders and its white into two, within a byte's rounding of today's floats", () => {
    expectToday(sceneLights());
  });

  it("gives the shaders the skin's two lights in linear light, to the last digit", () => {
    const { neon, white } = sceneLights();
    const skin = lightsOf(skinDrawn().city);
    for (const rgb of neon) expect(rgb).toEqual(skin.neon);
    for (const rgb of white) expect(rgb).toEqual(skin.white);
  });

  it("draws with the lights it is given, not its own", () => {
    const sources: string[] = [];
    new CityGl(recordingCanvas(sources), qualityFor(true, 1), lightsOf({ ...skinDrawn().city, neon: "#ff8000", neonWhite: "#000000" }));
    const { neon, white } = lightsIn(sources);
    for (const rgb of neon) expect(rgb).toEqual([1, linearOf("#808080")[0], 0]);
    for (const rgb of white) expect(rgb).toEqual([0, 0, 0]);
  });

  it("leaves every shader as it was but for the lights", () => {
    const { rest } = sceneLights();
    expect(rest.split("\n----\n")).toHaveLength(20);
    expect(fingerprint(rest)).toBe("5025acb7");
  });
});

/** sRGB's curve written out (IEC 61966-2-1), from a byte to linear light and back to the nearest byte. */
const toLinear = (byte: number) => (byte / 255 <= 0.04045 ? byte / 255 / 12.92 : Math.pow((byte / 255 + 0.055) / 1.055, 2.4));
const toByte = (linear: number) => Math.round(255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055));
const hex = (bytes: number[]) => `#${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}`;

describe("linearOf", () => {
  it("is sRGB's curve, for every byte in every channel", () => {
    for (let b = 0; b < 256; b++) {
      const [r, g, bl] = [linearOf(hex([b, 0, 0])), linearOf(hex([0, b, 0])), linearOf(hex([0, 0, b]))];
      expect([r[0], g[1], bl[2]].map((v) => v - toLinear(b)).every((d) => Math.abs(d) < 1e-12)).toBe(true);
      expect([r[1], r[2], g[0], g[2], bl[0], bl[1]]).toEqual([0, 0, 0, 0, 0, 0]);
    }
    expect(linearOf("#000000")).toEqual([0, 0, 0]);
    expect(linearOf("#ffffff")).toEqual([1, 1, 1]);
    expect(linearOf("#808080")[0]).toBeCloseTo(0.2158605, 7);
    expect(linearOf("#0A0A0A")[0]).toBeCloseTo(10 / 255 / 12.92, 12);
  });

  it("comes back to the same byte, both ways", () => {
    for (let b = 0; b < 256; b++) expect(toByte(linearOf(hex([b, b, b]))[1])).toBe(b);
  });

  it("puts the skin's lights a byte's rounding from today's floats, whose nearest bytes the skin holds", () => {
    expect(hex(BEFORE.neon.map(toByte))).toBe(skinDrawn().city.neon);
    expect(hex(BEFORE.white.map(toByte))).toBe(skinDrawn().city.neonWhite);
    const { neon, white } = lightsOf(skinDrawn().city);
    [0.0704, 0.6172, 1].forEach((v, i) => expect(neon[i]).toBeCloseTo(v, 4));
    [0.552, 0.8796, 1].forEach((v, i) => expect(white[i]).toBeCloseTo(v, 4));
  });
});

/** A sign as the City's map makes one (the call adapter: the one line that changes with signLook's signature). */
const sign = (kind: SignKind, text: string, boost: number | null = null) => signLook(skinDrawn().city, kind, text, boost);

describe("the City's signs", () => {
  it("draws a name in pale cyan, whoever is picked out in white and bold, the tower's you and the avenues in theirs", () => {
    expect(sign("name", "Ada Quill")).toEqual({ text: "Ada Quill", colour: "#cdf3ff", scale: 1, bold: false, glow: null, boost: 0 });
    expect(sign("picked", "Ada Quill")).toEqual({ text: "Ada Quill", colour: "#ffffff", scale: 1, bold: true, glow: null, boost: 0 });
    expect(sign("you", "you")).toEqual({ text: "you", colour: "#bdf4ff", scale: 1, bold: true, glow: null, boost: 0 });
    expect(sign("avenue", "top 25")).toEqual({ text: "top 25", colour: "#5fc4d8", scale: 0.8, bold: false, glow: null, boost: 0 });
  });

  it("glows over someone to reach out to in the City's cyan, as strongly as asked, picked out or not", () => {
    expect(sign("name", "Ada Quill", 0.6)).toEqual({ text: "Ada Quill", colour: "#cdf3ff", scale: 1, bold: false, glow: "#4de3ff", boost: 0.6 });
    expect(sign("picked", "Ada Quill", 0)).toEqual({ text: "Ada Quill", colour: "#ffffff", scale: 1, bold: true, glow: "#4de3ff", boost: 0 });
  });

  it("takes each colour from the skin it is given", () => {
    const other = { ...skinDrawn().city, name: "#010203", picked: "#040506", you: "#070809", avenue: "#0a0b0c", glow: "#0d0e0f" } as const;
    expect((["name", "picked", "you", "avenue"] as const).map((kind) => signLook(other, kind, "x").colour)).toEqual(["#010203", "#040506", "#070809", "#0a0b0c"]);
    expect(signLook(other, "name", "x", 1).glow).toBe("#0d0e0f");
  });
});

/** A map with nobody on it: the City draws your tower, its "you" and the roads. */
const MODEL = { now: Date.now(), months: ["2026-01", "2026-02"], people: [], groups: [], links: [], settings: DEFAULT_SETTINGS, archivedCount: 0, hideEntries: [], hiddenCount: 0 } as unknown as DemoModel;
const PROPS = { model: MODEL, width: 800, height: 600, inset: 60, hover: () => {}, open: () => {} };

let remove: () => void = () => {};
beforeAll(() => {
  remove = installSkin();
});
afterAll(() => remove());
afterEach(() => vi.restoreAllMocks());

describe("the City on the skin", () => {
  it("keys its legend in the City's glow", () => {
    const { container } = render(
      <OnSkin>
        <CityLegend avenues={["10", "25"]} count={40} />
      </OnSkin>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Legend" }));
    const swatch = container.querySelector<HTMLElement>(".city-key .demo-swatch")!;
    expect(swatch.style.background).toBe("rgb(77, 227, 255)");
    expect(swatch.style.boxShadow).toBe("rgb(77, 227, 255) 0px 0px 8px 3px");
    const strokes = [...container.querySelectorAll("svg.city-key rect")].map((rect) => rect.getAttribute("stroke"));
    expect(strokes).toHaveLength(12);
    expect(new Set(strokes)).toEqual(new Set(["#4de3ff"]));
  });

  it("gives its scene the skin's lights and its names' atlas the tower's sign", () => {
    const sources: string[] = [];
    const gl = recordingGl(sources);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((kind: string) => (kind === "webgl2" ? gl : null)) as never);
    const looks: NameLook[] = [];
    vi.spyOn(NameAtlas.prototype, "build").mockImplementation((given) => {
      looks.push(...given);
      return { canvas: document.createElement("canvas"), slots: new Map() };
    });
    // No frames (the scene draws nothing here), and a phone's screen, whose smaller mist is quicker to make.
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const { unmount } = render(
      <OnSkin>
        <City {...PROPS} />
      </OnSkin>,
    );
    unmount();
    vi.unstubAllGlobals();
    expect(sources.length).toBeGreaterThan(0);
    const given = lightsIn(sources);
    expectToday(given, sources.length / 20);
    const skin = lightsOf(skinDrawn().city);
    expect(new Set([...given.neon, ...given.white].map(String))).toEqual(new Set([String(skin.neon), String(skin.white)]));
    expect(looks.find((look) => look.text === "you")).toEqual({ text: "you", colour: "#bdf4ff", scale: 1, bold: true, glow: null, boost: 0 });
  });
});
