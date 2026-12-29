// @vitest-environment jsdom
// Orbits 3D's own colours, pinned to what they drew before they came from the skin (stage 8): the sun's core and rim
// as the shader is handed them, the spheres' rims (strokesOf), and the names' outline as the names atlas draws it (the
// City's names too). No GPU and no canvas here: a stub WebGL 2 context keeps the uniforms it is given, and a recording
// 2D context keeps every colour a name is drawn with, as a canvas takes it (its bytes and alpha, not its spelling).

import { describe, expect, it, vi } from "vitest";
import { skinDrawn } from "../../../testing/drawn.tsx";
import { css, parseColour } from "life-archive/sdk/page.ts";
import type { Drawn } from "./drawnColours.ts";
import { SkyGl, sunColours } from "./orbits3dGl.ts";
import { NameAtlas, type NameLook } from "./orbits3dNames.ts";
import { strokesOf } from "./Orbits3D.tsx";

const drawn = skinDrawn();

/** A WebGL 2 context that answers as a working one, does nothing, and keeps each vec3 uniform it is given, by name. */
function stubGl() {
  const vec3s: Record<string, number[]> = {};
  const gl = new Proxy({}, {
    get(_, key) {
      if (typeof key !== "string") return undefined;
      if (/^[A-Z0-9_]+$/.test(key)) return 0;
      switch (key) {
        case "getShaderParameter":
        case "getProgramParameter":
          return () => true;
        case "getUniformLocation":
          return (_program: unknown, name: string) => ({ name });
        case "getAttribLocation":
          return () => 0;
        case "uniform3fv":
          return (at: { name: string }, value: ArrayLike<number>) => void (vec3s[at.name] = [...Array.from(value)]);
        default:
          return () => ({});
      }
    },
  });
  const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;
  return { canvas, vec3s };
}

/** The vec3 uniforms a new sky is made with, in the palette `colours`. */
function skyUniforms(colours: Drawn): Record<string, number[]> {
  const { canvas, vec3s } = stubGl();
  expect(SkyGl.on(canvas, colours)).not.toBeNull();
  return vec3s;
}

/** What drawing names into the atlas sets on its 2D contexts, in order: each colour as a canvas takes it, and each stroke and fill of text. */
function atlasSteps(build: () => void): string[] {
  const steps: string[] = [];
  const asTaken = (value: string) => {
    const colour = parseColour(value);
    return colour ? css(colour) : value;
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (key === "measureText") return (text: string) => ({ width: 7 * text.length, actualBoundingBoxAscent: 9, actualBoundingBoxDescent: 3 });
      if (key === "strokeText" || key === "fillText") return (text: string) => void steps.push(`${key} ${text}`);
      if (typeof key === "string" && key in target) return target[key];
      return () => undefined;
    },
    set(target, key, value) {
      if (key === "strokeStyle" || key === "fillStyle" || key === "shadowColor") steps.push(`${key} ${asTaken(String(value))}`);
      target[key as string] = value;
      return true;
    },
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  try {
    build();
  } finally {
    spy.mockRestore();
  }
  return steps;
}

/** Two made-up names: one plain, one picked out and glowing at half the Reach-out boost. */
const LOOKS: NameLook[] = [
  { text: "Ada", colour: "#7fb3e0", scale: 1, bold: false, glow: null, boost: 0 },
  { text: "Bruno", colour: "#e0a07f", scale: 0.85, bold: true, glow: "#e0a07f", boost: 0.5 },
];

describe("Orbits 3D's colours", () => {
  it("makes the sky with the sun's core and rim", () => {
    expect(skyUniforms(drawn)).toEqual({
      uSunCore: [1, 248 / 255, 232 / 255],
      uSunRim: [244 / 255, 184 / 255, 96 / 255],
    });
  });

  it("strokes the spheres' rims: the lit, the silent, the plain and your photo's, as the shader takes them", () => {
    expect(strokesOf(drawn)).toEqual({
      lit: [232 / 255, 238 / 255, 252 / 255, 1],
      silent: [141 / 255, 151 / 255, 173 / 255, 1],
      body: [7 / 255, 11 / 255, 22 / 255, 0.55],
      photo: [244 / 255, 184 / 255, 96 / 255, 0.85],
    });
  });

  it("outlines the names in the ground at 0.9, under their fill and glow", () => {
    const steps = atlasSteps(() => new NameAtlas(drawn.marks.ground).build(LOOKS, 2, "serif"));
    // Taken on the code before the outline came from the skin: each name's outline, its fill, then its glows and text.
    expect(steps).toEqual([
      "strokeStyle rgba(7, 11, 22, 0.9)",
      "fillStyle #7fb3e0",
      "strokeText Ada",
      "shadowColor rgba(0, 0, 0, 0)",
      "fillText Ada",
      "strokeStyle rgba(7, 11, 22, 0.9)",
      "fillStyle #e0a07f",
      "shadowColor rgba(224, 160, 127, 0.302)",
      "strokeText Bruno",
      "shadowColor rgba(224, 160, 127, 0.902)",
      "strokeText Bruno",
      "shadowColor rgba(0, 0, 0, 0)",
      "fillText Bruno",
    ]);
  });
});

describe("Orbits 3D follows the skin it is given", () => {
  /** The skin's palette with another ground, sun and core: made-up values no field holds today. */
  const other: Drawn = {
    ...drawn,
    marks: { ...drawn.marks, ground: "#102030", me: "#c04dd8", sunCore: "#f0f8ff", text: "#fafafa", muted: "#808080" },
  };

  it("gives the shader the sun's colours from the palette (sunColours, as the sky is made with them)", () => {
    expect(sunColours(drawn)).toEqual({ core: [1, 248 / 255, 232 / 255], rim: [244 / 255, 184 / 255, 96 / 255] });
    const { core, rim } = sunColours(other);
    expect(core).toEqual([240 / 255, 248 / 255, 1]);
    expect(skyUniforms(other)).toEqual({ uSunCore: core, uSunRim: rim });
  });

  it("strokes the plain rim in the palette's ground, and every rim in its colours", () => {
    expect(strokesOf(other)).toEqual({
      lit: [250 / 255, 250 / 255, 250 / 255, 1],
      silent: [128 / 255, 128 / 255, 128 / 255, 1],
      body: [16 / 255, 32 / 255, 48 / 255, 0.55],
      photo: [192 / 255, 77 / 255, 216 / 255, 0.85],
    });
  });

  it("outlines the names in the ground it is made with", () => {
    const steps = atlasSteps(() => new NameAtlas(other.marks.ground).build(LOOKS.slice(0, 1), 1, "serif"));
    expect(steps[0]).toBe("strokeStyle rgba(16, 32, 48, 0.9)");
  });
});
