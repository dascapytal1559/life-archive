// @vitest-environment jsdom
// The drawn views' shared palette, pinned to what it drew before its colours came from the skin (stage 8): the friend
// groups' colours, the guide rings at every band (from the sun's orange and from a picked sun; their labels at the
// strength words need on the night, which they have had since), Orbits' theme (its sun
// and its look) for the orange and made-up picks, the person panel's colours on every view, and Orbits 3D's strokes.
// Each colour is compared as the colour it is (its bytes and alpha), not as its spelling.

import { skinDrawn } from "../../../testing/drawn.tsx";
import { css, parseColour } from "life-archive/sdk/page.ts";
import { describe, expect, it } from "vitest";
import { communityColor, type Drawn } from "./drawnColours.ts";
import { contrast } from "../../../identicon.ts";
import { LABEL_CONTRAST, labelStrength, RING_LABEL, ringColours } from "./ringColours.ts";
import { ORANGE, orbitsPalette, themeSun } from "./orbitsTheme.ts";
import { panelGlow } from "./panelGlow.ts";
import { strokesOf } from "./Orbits3D.tsx";
import type { WebColour } from "./webColour.ts";

/** A colour as one spelling: `#rrggbb` when opaque, else `rgba(r, g, b, a)`. */
const norm = (text: string) => {
  const colour = parseColour(text);
  if (!colour) throw new Error(`"${text}" is no colour`);
  return css(colour);
};

// The palette's code, as the pins call it: in the colours the page reads from its skin.
const drawn = skinDrawn();
const group = (n: number) => communityColor(drawn, n);
const ring = (rank: number, sun?: string) => ringColours(drawn, rank, sun);
const sunOf = (chosen: string) => themeSun(drawn, chosen);
const look = (chosen: string) => orbitsPalette(drawn, chosen);
const glow = (slug: string, web: WebColour, orbits: string) => panelGlow(drawn, slug, web, orbits);
const strokes = () => strokesOf(drawn);

/** A rank in every band the rings mark (rings(): 10.5 for the top 10), and beyond the last. */
const RANKS = [1, 10.5, 25.5, 50.5, 100.5, 250.5, 500.5, 2000];
/** Orbits' theme: the orange, two made-up picks, one too dark for the night and one too light. */
const PICKS = [ORANGE, "#3d7bff", "#c04dd8", "#1a2b4c", "#f0f8ff"];
const SLUGS = ["orbits", "orbits-3d", "circles", "web", "city", "time-river", "river", "reciprocity"];

const ringsOf = (sun?: string) =>
  RANKS.map((rank) => {
    const { colour, line, label } = ring(rank, sun);
    return `${norm(colour)} ${norm(line)} ${norm(label)}`;
  });

/**
 * Each band's colour, line and label, nearest first, for a sun (the orange's line steps are every sun's; a label's
 * strength is its own colour's, `labels`: the least at which it reads on the night).
 */
const bands = (colours: string[], labels: number[]) => {
  const alphas = [0.16, 0.16, 0.154, 0.148, 0.142, 0.136, 0.13, 0.13];
  return colours.map((hex, i) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    return `${hex} rgba(${r}, ${g}, ${b}, ${alphas[i]}) rgba(${r}, ${g}, ${b}, ${labels[i]})`;
  });
};

const RINGS: Record<string, string[]> = {
  "#f4b860": bands(["#f4b860", "#f4b860", "#efa667", "#e59575", "#d0868f", "#b281a7", "#8d7fbf", "#8d7fbf"], [0.6, 0.6, 0.65, 0.7, 0.77, 0.83, 0.88, 0.88]),
  "#73a2ff": bands(["#73a2ff", "#73a2ff", "#6ab1f8", "#5db8e3", "#4eafb5", "#65a385", "#81934f", "#81934f"], [0.72, 0.72, 0.69, 0.68, 0.74, 0.79, 0.86, 0.86]),
  "#df6cf8": bands(["#df6cf8", "#df6cf8", "#c98ef5", "#a9a1ec", "#7aa0d6", "#579fb4", "#3a9d8b", "#3a9d8b"], [0.76, 0.76, 0.71, 0.7, 0.75, 0.8, 0.84, 0.84]),
  "#8fa5ce": bands(["#8fa5ce", "#8fa5ce", "#77b2e4", "#5db8e3", "#4eafb4", "#65a385", "#81934f", "#81934f"], [0.72, 0.72, 0.68, 0.68, 0.74, 0.79, 0.86, 0.86]),
  "#d7dfe6": bands(["#d7dfe6", "#d7dfe6", "#8bcee5", "#4abed4", "#55b1a2", "#76a074", "#958d43", "#958d43"], [0.53, 0.53, 0.6, 0.67, 0.73, 0.8, 0.86, 0.86]),
};

/** A label as it lands on the ground: its `rgba(r, g, b, a)` mixed over `ground` channel by channel, as the browser does. */
const landed = (label: string, ground: string): string => {
  const [r, g, b, a] = label.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
  const under = [1, 3, 5].map((at) => parseInt(ground.slice(at, at + 2), 16));
  return `#${[r, g, b].map((top, i) => Math.round(under[i]! + (top - under[i]!) * a).toString(16).padStart(2, "0")).join("")}`;
};

const SUNS: Record<string, string> = { "#f4b860": "#f4b860", "#3d7bff": "#73a2ff", "#c04dd8": "#df6cf8", "#1a2b4c": "#8fa5ce", "#f0f8ff": "#d7dfe6" };
/** The sun's white-hot core, turned with a picked sun. */
const CORES: Record<string, string> = { "#f4b860": "#fff8e8", "#3d7bff": "#f6f8ff", "#c04dd8": "#fff5fd", "#1a2b4c": "#f6f8ff", "#f0f8ff": "#f5f9ff" };

describe("the shared palette, as it drew before the skin held it", () => {
  it("gives the friend groups their twelve colours in turn, and the lone ones their grey", () => {
    expect(Array.from({ length: 14 }, (_, i) => group(i - 1))).toEqual([
      "#8a93a6", "#f6c177", "#9ccfd8", "#c4a7e7", "#ebbcba", "#a6da95", "#f5a97f", "#8bd5ca", "#b7bdf8", "#eed49f", "#91d7e3", "#f0c6c6", "#c6a0f6", "#f6c177",
    ]);
  });

  it("colours the guide rings band by band from the sun's orange", () => {
    expect(ringsOf()).toEqual(RINGS["#f4b860"]);
  });

  it("turns the rings round the wheel with a picked sun", () => {
    for (const pick of PICKS) expect([pick, ringsOf(sunOf(pick))]).toEqual([pick, RINGS[SUNS[pick]!]]);
  });

  it("draws every ring's label as strongly as words need on the night, and no more", () => {
    const { ground } = drawn.marks;
    for (const pick of PICKS) {
      for (const rank of RANKS) {
        const { colour, label } = ring(rank, sunOf(pick));
        expect([pick, rank, contrast(landed(label, ground), ground) >= LABEL_CONTRAST]).toEqual([pick, rank, true]);
        // A hundredth fainter falls short, unless it is at the labels' least already.
        const strength = labelStrength(colour, ground);
        const fainter = landed(label.replace(/[\d.]+\)$/, `${strength - 0.01})`), ground);
        expect([pick, rank, strength === RING_LABEL || contrast(fainter, ground) < LABEL_CONTRAST]).toEqual([pick, rank, true]);
      }
    }
    // A colour light enough at the least keeps the least; one too dark to read at any strength is drawn in full.
    expect([labelStrength("#ffffff", ground), labelStrength("#3a3a3a", ground)]).toEqual([RING_LABEL, 1]);
  });

  it("keeps a picked sun as light as reads on the night", () => {
    expect(Object.fromEntries(PICKS.map((pick) => [pick, sunOf(pick)]))).toEqual(SUNS);
  });

  it("draws Orbits' look in the theme: the sun's gradient, the rims and the trails", () => {
    for (const pick of PICKS) {
      const palette = look(pick);
      const sun = SUNS[pick]!;
      expect([pick, palette.sun.map(([at, colour, alpha]) => [at, norm(colour), alpha])]).toEqual([pick, [[0, CORES[pick], 1], [0.35, sun, 1], [0.7, sun, 0.18], [1, sun, 0]]]);
      expect([norm(palette.body.lit), norm(palette.body.silent), norm(palette.body.plain("#123456")), palette.body.width]).toEqual([
        "#e8eefc", "#8d97ad", "rgba(7, 11, 22, 0.55)", { lit: 1.6, silent: 1, plain: 0.8 },
      ]);
      expect([norm(palette.trail.warm), norm(palette.trail.cool)]).toEqual(["#ff9e5e", "#6aa8ff"]);
    }
  });

  it("gives the person panel the Spider web's colours on the web, Orbits' theme on Orbits, and the stylesheet's elsewhere", () => {
    const web: Record<string, [string, string]> = { amber: ["#ffb347", "#39d8ff"], "#65a5e2": ["#86c4ff", "#fca488"], "#3dff9a": ["#29e084", "#d0a9ff"] };
    for (const [colour, [strand, rings]] of Object.entries(web)) {
      for (const orbits of [ORANGE, "#3d7bff"]) {
        const glows = Object.fromEntries(SLUGS.map((slug) => [slug, glow(slug, colour as WebColour, orbits)]));
        expect(glows).toEqual({
          orbits: { "--panel-glow": SUNS[orbits], "--panel-beam": "#6fd0c6" },
          "orbits-3d": null,
          circles: null,
          web: { "--panel-glow": strand, "--panel-beam": rings },
          city: null,
          "time-river": null,
          river: null,
          reciprocity: null,
        });
      }
    }
  });

  it("strokes Orbits 3D's rims: the lit, the silent, the plain and your photo's", () => {
    const bytes = (channels: readonly number[]) => [...channels.slice(0, 3).map((x) => Math.round(x * 255)), channels[3]];
    const { lit, silent, body, photo } = strokes();
    expect({ lit: bytes(lit), silent: bytes(silent), body: bytes(body), photo: bytes(photo) }).toEqual({
      lit: [232, 238, 252, 1],
      silent: [141, 151, 173, 1],
      body: [7, 11, 22, 0.55],
      photo: [244, 184, 96, 0.85],
    });
    // Exactly a byte over 255, as the shader takes it.
    expect(lit[0]).toBe(232 / 255);
  });
});

describe("the shared palette follows the skin it is given", () => {
  /** Another skin's palette: another sun, rings and quiet marks. */
  const other: Drawn = { ...drawn, marks: { ...drawn.marks, me: "#3d7bff", muted: "#556070" }, rings: ["#aa5500", "#880088", "#004488"] };

  it("starts the rings at that skin's sun, through its stops, never another palette's cached ones", () => {
    // Asked for the same rank and sun colour with each palette in turn: a cache keyed by the colour alone would mix them.
    expect(ringColours(other, 2000).colour).toBe("#004488");
    expect(ringColours(other, 1).colour).toBe("#3d7bff");
    expect(ringColours(drawn, 2000).colour).toBe("#8d7fbf");
    expect(ringColours(other, 2000, "#3d7bff").colour).toBe("#004488");
    expect(ringColours(drawn, 2000, "#3d7bff").colour).not.toBe("#004488");
  });

  it("draws the orange preset as that skin's sun, and Orbits' look in its marks", () => {
    expect(themeSun(other, ORANGE)).toBe("#3d7bff");
    const palette = orbitsPalette(other, ORANGE);
    expect(palette.sun[1]).toEqual([0.35, "#3d7bff", 1]);
    expect(palette.sun[0]).toEqual([0, "#fff8e8", 1]);
    expect(palette.body.silent).toBe("#556070");
    expect(orbitsPalette(drawn, ORANGE).body.silent).toBe("#8d97ad");
  });

  it("gives the person panel that skin's colours on Orbits", () => {
    expect(panelGlow(other, "orbits", "amber", ORANGE)).toEqual({ "--panel-glow": "#3d7bff", "--panel-beam": "#6fd0c6" });
  });
});
