// The Spider web's colours (webColour.ts): the canvas's inks (webLook.ts, and the
// spider's, webSpider.ts, made from them), Orbits' own SVG marks restyled
// (LookPalette), and the stylesheet's (orbits.css, as custom properties on the
// SVG). Amber is the skin's (friendMap.tokens.css's --fm-web-*, read as
// drawnColours.ts's `web`), tuned by hand. A custom colour is worked out from its hue
// alone (customTheme): the strands in it, light and strong, the accents a
// little further round the wheel, a partner across the wheel for the rings,
// the sun's glow and the cool trails, and the ground and the spider's dark
// faintly tinted with it. The beam, the eyes and the scan line are the
// skin's teal (--fm-web-beam) in every colour, a teal custom colour included,
// and so are the split's pink, the light a flash goes toward (--fm-sheen) and
// the shadow a haze, the scanlines and the spider's shadow are made of (--fm-shade).
// Every theme is worked out once for each palette (drawnOnce, drawnCache).

import { oklchHex } from "../../../identicon.ts";
import { drawnCache, drawnOnce, type Drawn } from "./drawnColours.ts";
import type { LookPalette } from "./orbitsTheme.ts";
import { oklch, rgba } from "./themeColour.ts";
import type { WebColour } from "./webColour.ts";

/** A colour's inks for the canvas. */
export interface Ink {
  background: string;
  grid: string;
  /** The spokes, the rings, and the accents (brackets, the reticle). */
  strand: string;
  rings: string;
  accent: string;
  /** The threads' beam, the scan line, the spider's eyes. */
  beam: string;
  scan: string;
  eye: string;
  /** The chromatic split's two copies. */
  split: [string, string];
  /** The haze over the ground: at the sun, and at the edges. */
  haze: [string, string];
  /** The dark the spider is made of. */
  dark: string;
  /** The light a flash, a spark and a glint go toward, and the shadow the scanlines and the spider's shadow are made of: the skin's, in every colour. */
  sheen: string;
  shade: string;
}

/** The stylesheet's colours for the Spider web (orbits.css): ring labels and accents, the rings, the held person's links, the friend circles. */
export interface WebCss {
  "--web-accent": string;
  "--web-ring": string;
  "--web-link": string;
  "--web-circle": string;
}

export interface WebTheme {
  ink: Ink;
  palette: LookPalette;
  css: WebCss;
}

/** Amber's theme: the skin's ground, dark, amber strands and teal rings. */
const amberTheme = drawnOnce((drawn): WebTheme => {
  const { ground, dark, strand, beam, split } = drawn.web;
  const { sheen, shade } = drawn.marks;
  return {
    ink: {
      background: ground, grid: rgba(beam, 0.07), strand, rings: beam, accent: strand, beam, scan: beam, eye: beam,
      split: [split, beam], haze: [rgba(shade, 0), rgba(shade, 0.45)], dark, sheen, shade,
    },
    palette: {
      sun: [[0, beam, 0.22], [0.5, beam, 0.06], [1, beam, 0]],
      body: { lit: sheen, silent: rgba(beam, 0.45), plain: () => rgba(strand, 0.75), width: { lit: 1.8, silent: 1, plain: 1 } },
      trail: { warm: strand, cool: beam },
    },
    css: { "--web-accent": rgba(strand, 0.8), "--web-ring": rgba(strand, 0.16), "--web-link": rgba(beam, 0.55), "--web-circle": rgba(beam, 0.35) },
  };
});

/** The whole theme worked out from one colour (#rrggbb), with the skin's fixed colours: see the head of this file. */
export function customTheme(drawn: Drawn, colour: string): WebTheme {
  const { beam, split } = drawn.web;
  const { sheen, shade } = drawn.marks;
  const [, chroma, hue] = oklch(colour);
  // Strong enough to glow, whatever was picked; a grey stays nearly grey.
  const c = Math.min(0.19, chroma);
  const strand = oklchHex(0.8, c, hue);
  const accent = oklchHex(0.74, Math.max(c, Math.min(0.2, chroma * 1.2)), hue + 35);
  const partner = oklchHex(0.8, Math.max(0.1, Math.min(0.14, c)), hue + 150);
  const background = oklchHex(0.13, 0.03, hue);
  return {
    ink: {
      background, grid: rgba(partner, 0.07), strand, rings: partner, accent, beam, scan: beam, eye: beam,
      split: [split, partner], haze: [rgba(shade, 0), rgba(shade, 0.5)], dark: oklchHex(0.17, 0.035, hue), sheen, shade,
    },
    palette: {
      sun: [[0, partner, 0.22], [0.5, partner, 0.06], [1, partner, 0]],
      body: { lit: sheen, silent: rgba(partner, 0.45), plain: () => rgba(strand, 0.75), width: { lit: 1.8, silent: 1, plain: 1 } },
      trail: { warm: strand, cool: partner },
    },
    css: { "--web-accent": rgba(accent, 0.8), "--web-ring": rgba(strand, 0.16), "--web-link": rgba(beam, 0.55), "--web-circle": rgba(partner, 0.35) },
  };
}

/** Custom colours' themes, for each palette; a colour picker dragged makes a new one every step, so only the latest few are kept. */
const custom = drawnCache(customTheme);

/** The Spider web's theme in a colour, in the skin's palette: Amber's, or one worked out from a custom colour. */
export function webTheme(drawn: Drawn, colour: WebColour): WebTheme {
  return colour === "amber" ? amberTheme(drawn) : custom(drawn, colour);
}
