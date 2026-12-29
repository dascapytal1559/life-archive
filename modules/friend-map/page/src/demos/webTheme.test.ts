// @vitest-environment jsdom
// The Spider web's colours, pinned to what they were before they came from the skin (stage 8): Amber's whole theme,
// the theme worked out from the default colour and from made-up picks (a strong one, a pale one, a grey, and one near
// each end of the hue wheel), the spider's materials, and the person panel's colours on the web. Each colour is
// compared as the colour it is (its bytes and alpha), not as its spelling. Then, given another skin's palette, the
// themes take its fixed colours and keep the picks' arithmetic, each palette's cached apart.

import { describe, expect, it } from "vitest";
import { css, parseColour } from "life-archive/sdk/page.ts";
import { skinDrawn } from "../../../testing/drawn.tsx";
import type { Drawn } from "./drawnColours.ts";
import { panelGlow } from "./panelGlow.ts";
import { oklch } from "./themeColour.ts";
import { COLOURS, DEFAULT_COLOUR, type WebColour } from "./webColour.ts";
import { materialOf, type SpiderInk } from "./webSpider.ts";
import { customTheme, webTheme, type Ink, type WebTheme } from "./webTheme.ts";

/** A colour as one spelling: `#rrggbb` when opaque, else `rgba(r, g, b, a)`. */
const norm = (text: string) => {
  const colour = parseColour(text);
  if (!colour) throw new Error(`"${text}" is no colour`);
  return css(colour);
};

/** `#rrggbb` at an alpha, spelt as norm spells it. */
const fade = (hex: string, alpha: number) => `rgba(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")}, ${alpha})`;

// The code, as the pins call it: in the colours the page reads from its skin.
const drawn = skinDrawn();
const theme = (colour: WebColour) => webTheme(drawn, colour);
const custom = (colour: string) => customTheme(drawn, colour);
/** The spider's inks as the web gives them (webLook.ts's drawWeb). */
const spiderInk = (ink: Ink): SpiderInk => ({ line: ink.strand, accent: ink.accent, beam: ink.beam, eye: ink.eye, dark: ink.dark, sheen: ink.sheen, shade: ink.shade });
const material = (colour: WebColour) => materialOf(spiderInk(theme(colour).ink));

/** Every colour of a theme that it had before the skin held them, each as the colour it is. */
function seen(t: WebTheme) {
  const { background, grid, strand, rings, accent, beam, scan, eye, split, haze, dark } = t.ink;
  const { sun, body, trail } = t.palette;
  return {
    ink: {
      background: norm(background), grid: norm(grid), strand: norm(strand), rings: norm(rings), accent: norm(accent),
      beam: norm(beam), scan: norm(scan), eye: norm(eye), split: split.map(norm), haze: haze.map(norm), dark: norm(dark),
    },
    palette: {
      sun: sun.map(([at, colour, alpha]) => [at, norm(colour), alpha]),
      body: { lit: norm(body.lit), silent: norm(body.silent), plain: norm(body.plain("#123456")), width: body.width },
      trail: { warm: norm(trail.warm), cool: norm(trail.cool) },
    },
    css: Object.fromEntries(Object.entries(t.css).map(([name, value]) => [name, norm(value)])),
  };
}

const TEAL = "#39d8ff";
const SPLIT = "#ff3b6b";
const WHITE = "#ffffff";

/** A custom colour's theme as it was, from the five colours worked out of the pick; the rest is fixed. */
function worked(c: { background: string; dark: string; strand: string; accent: string; partner: string }) {
  return {
    ink: {
      background: c.background, grid: fade(c.partner, 0.07), strand: c.strand, rings: c.partner, accent: c.accent,
      beam: TEAL, scan: TEAL, eye: TEAL, split: [SPLIT, c.partner], haze: ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.5)"], dark: c.dark,
    },
    palette: {
      sun: [[0, c.partner, 0.22], [0.5, c.partner, 0.06], [1, c.partner, 0]],
      body: { lit: WHITE, silent: fade(c.partner, 0.45), plain: fade(c.strand, 0.75), width: { lit: 1.8, silent: 1, plain: 1 } },
      trail: { warm: c.strand, cool: c.partner },
    },
    css: { "--web-accent": fade(c.accent, 0.8), "--web-ring": fade(c.strand, 0.16), "--web-link": fade(TEAL, 0.55), "--web-circle": fade(c.partner, 0.35) },
  };
}

/** The picks: a blue (the default until Amber took its place), a strong green, a pale lilac, a grey, and two near either end of the hue wheel. */
const PICKS: Record<string, Parameters<typeof worked>[0]> = {
  "#65a5e2": { background: "#010813", dark: "#03101e", strand: "#86c4ff", accent: "#a09efc", partner: "#fca488" },
  "#7cff00": { background: "#030a01", dark: "#081304", strand: "#80d851", accent: "#00c79f", partner: "#b8b4ff" },
  "#f3e9ff": { background: "#0a0511", dark: "#130b1b", strand: "#c3b9ce", accent: "#bca2b2", partner: "#d1be71" },
  "#808080": { background: "#0b0700", dark: "#150e00", strand: "#bebebe", accent: "#ababab", partner: "#80c7f8" },
  "#c0306a": { background: "#110307", dark: "#1b080e", strand: "#ff9bb9", accent: "#ff815f", partner: "#73d78f" },
  "#e6007e": { background: "#100307", dark: "#1b080f", strand: "#ff9abc", accent: "#ff8065", partner: "#79d68a" },
};

describe("the Spider web's colours, as they were before the skin held them", () => {
  it("keeps Amber's whole theme", () => {
    expect(seen(theme("amber"))).toEqual({
      ink: {
        background: "#030812", grid: "rgba(57, 216, 255, 0.07)", strand: "#ffb347", rings: TEAL, accent: "#ffb347",
        beam: TEAL, scan: TEAL, eye: TEAL, split: [SPLIT, TEAL], haze: ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.45)"], dark: "#070c17",
      },
      palette: {
        sun: [[0, TEAL, 0.22], [0.5, TEAL, 0.06], [1, TEAL, 0]],
        body: { lit: WHITE, silent: "rgba(57, 216, 255, 0.45)", plain: "rgba(255, 179, 71, 0.75)", width: { lit: 1.8, silent: 1, plain: 1 } },
        trail: { warm: "#ffb347", cool: TEAL },
      },
      css: { "--web-accent": "rgba(255, 179, 71, 0.8)", "--web-ring": "rgba(255, 179, 71, 0.16)", "--web-link": "rgba(57, 216, 255, 0.55)", "--web-circle": "rgba(57, 216, 255, 0.35)" },
    });
  });

  it("opens in Amber until a colour is chosen", () => {
    expect(DEFAULT_COLOUR).toBe("amber");
  });

  it("works the theme out of each pick as it did", () => {
    for (const [pick, colours] of Object.entries(PICKS)) {
      expect([pick, seen(custom(pick))]).toEqual([pick, worked(colours)]);
      // webTheme gives the same for the pick (as the page asks for it).
      expect([pick, seen(theme(pick as WebColour))]).toEqual([pick, worked(colours)]);
    }
  });

  it("takes picks near either end of the hue wheel and a grey", () => {
    expect(oklch("#c0306a")[2]).toBeLessThan(2);
    expect(oklch("#e6007e")[2]).toBeGreaterThan(358);
    expect(oklch("#808080")[1]).toBeLessThan(1e-6);
  });

  it("mixes the spider's materials from Amber's ink and a custom colour's", () => {
    expect(material("amber")).toEqual({
      shell: "#232022", lit: "#454a54", deep: "#070c17", spec: "#d9f6ff", rim: "#ffb347", core: "#ffb347", coreBright: "#ffdeb7", eye: TEAL, glass: "#102332", line: "#ffb347",
    });
    expect(material("#c0306a")).toEqual({
      shell: "#361922", lit: "#58474b", deep: "#1b080e", spec: "#d9f6ff", rim: "#ff9bb9", core: "#ff815f", coreBright: "#ffcbbc", eye: TEAL, glass: "#282129", line: "#ff9bb9",
    });
  });

  it("gives the person panel the web's strands and rings", () => {
    const glows = Object.fromEntries((["amber", ...Object.keys(PICKS)] as WebColour[]).map((colour) => [colour, panelGlow(drawn, "web", colour, "#f4b860")]));
    expect(glows).toEqual({
      amber: { "--panel-glow": "#ffb347", "--panel-beam": TEAL },
      ...Object.fromEntries(Object.entries(PICKS).map(([pick, c]) => [pick, { "--panel-glow": c.strand, "--panel-beam": c.partner }])),
    });
  });

  it("offers Amber in the settings in the colour of Amber's strands", () => {
    const amber = COLOURS.find((c) => c.colour === "amber")!;
    expect(amber.swatch).toBe(theme("amber").ink.strand);
  });
});

describe("the Spider web's colours follow the skin they are given", () => {
  /** Another skin's palette: another light and shadow, and another web. */
  const other: Drawn = {
    ...drawn,
    marks: { ...drawn.marks, sheen: "#fff4e0", shade: "#0a0010" },
    web: { ground: "#101820", dark: "#14202c", strand: "#e0c050", beam: "#40e0a0", split: "#ff6040" },
  };

  it("draws Amber in that skin's web, light and shadow", () => {
    const { ink, palette, css } = webTheme(other, "amber");
    expect(ink).toEqual({
      background: "#101820", grid: "rgba(64, 224, 160, 0.070)", strand: "#e0c050", rings: "#40e0a0", accent: "#e0c050", beam: "#40e0a0", scan: "#40e0a0", eye: "#40e0a0",
      split: ["#ff6040", "#40e0a0"], haze: ["rgba(10, 0, 16, 0.000)", "rgba(10, 0, 16, 0.450)"], dark: "#14202c", sheen: "#fff4e0", shade: "#0a0010",
    });
    expect([palette.sun[0], palette.body.lit, palette.body.plain("#123456"), palette.trail]).toEqual([[0, "#40e0a0", 0.22], "#fff4e0", "rgba(224, 192, 80, 0.750)", { warm: "#e0c050", cool: "#40e0a0" }]);
    expect(css["--web-link"]).toBe("rgba(64, 224, 160, 0.550)");
  });

  it("keeps a pick's arithmetic and takes that skin's fixed colours, never another palette's cached theme", () => {
    // Asked for the same pick with each palette in turn: a cache keyed by the colour alone would hand one to the other.
    const mine = webTheme(drawn, "#65a5e2");
    const theirs = webTheme(other, "#65a5e2");
    expect([theirs.ink.strand, theirs.ink.rings, theirs.ink.background]).toEqual([mine.ink.strand, mine.ink.rings, mine.ink.background]);
    expect([theirs.ink.beam, theirs.ink.split[0], theirs.ink.sheen, theirs.ink.shade, theirs.ink.haze[1], theirs.palette.body.lit]).toEqual(["#40e0a0", "#ff6040", "#fff4e0", "#0a0010", "rgba(10, 0, 16, 0.500)", "#fff4e0"]);
    expect(webTheme(drawn, "#65a5e2").ink.beam).toBe(TEAL);
    expect(webTheme(drawn, "amber")).toBe(webTheme(drawn, "amber"));
    expect(webTheme(other, "amber")).not.toBe(webTheme(drawn, "amber"));
  });

  it("mixes the spider's lit faces and shine toward that skin's light", () => {
    const ink = spiderInk(webTheme(other, "amber").ink);
    const m = materialOf(ink);
    expect(m.lit).not.toBe(materialOf(spiderInk(theme("amber").ink)).lit);
    expect([m.deep, m.rim, m.eye]).toEqual(["#14202c", "#e0c050", "#40e0a0"]);
    // The same inks but the light: never the other light's materials.
    expect(materialOf({ ...ink, sheen: "#ffffff" }).spec).not.toBe(m.spec);
  });
});
