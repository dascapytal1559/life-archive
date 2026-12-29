// The guide rings' colours (Orbits, Circles and Orbits 3D; the City's
// avenues): one family that starts at the sun's orange (the skin's --fm-me)
// and cools ring by ring through amber and dusky rose to a muted violet (the
// skin's ring stops, drawnColours.ts), the lines fainter outward, each label
// in its line's colour, faded only as far as words still read. On Orbits in another theme
// colour (orbitsTheme.ts) the family starts at that sun instead, every step
// after it turned round the wheel as far as the sun was, so the gradient keeps
// its shape and its lightness.

import { contrast, mix } from "../../../identicon.ts";
import { drawnCache, type Drawn } from "./drawnColours.ts";
import { oklch, rgba, turned } from "./themeColour.ts";

/** The bands the rings mark, nearest first (rings() in orbitsLayout.ts); the gradient runs over these six. */
const BANDS = [10, 25, 50, 100, 250, 500];

/**
 * How far out a ring is in the gradient: 0 for "top 10", a step further for
 * each band out, 1 for "top 500" and beyond. A ring's colour depends on its
 * band alone, so the Query bar narrowing who is shown drops rings without
 * changing the others' colours.
 */
export function ringShare(rank: number): number {
  const band = BANDS.findIndex((n) => Math.floor(rank) <= n);
  return band === -1 ? 1 : band / (BANDS.length - 1);
}

/** How strongly a ring's line is drawn, nearest the sun first: nearly flat, so the inner rings do not stand out. */
const RING_LINE = { near: 0.16, far: 0.13 };
/**
 * How strongly a label is drawn at the least: faded, so the labels mark the rings without competing with the names.
 * A label is words, so each is drawn at the least strength from here up at which it has the contrast text needs on
 * the night (LABEL_CONTRAST): the sun's orange a little over this, the furthest, the violet, most of the way to full.
 */
export const RING_LABEL = 0.5;
/** The contrast a label has on the ground at the least: WCAG's 4.5:1, what text of its size needs. */
export const LABEL_CONTRAST = 4.5;

/** `colour` at strength `alpha` laid over `ground` (each #rrggbb), as the browser mixes it: channel by channel in sRGB. */
function over(colour: string, ground: string, alpha: number): string {
  const channel = (at: number) => {
    const [top, under] = [parseInt(colour.slice(at, at + 2), 16), parseInt(ground.slice(at, at + 2), 16)];
    return Math.round(under + (top - under) * alpha).toString(16).padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/**
 * How strongly a label of `colour` is drawn on `ground`: the least strength, in hundredths from RING_LABEL up, at
 * which it reaches LABEL_CONTRAST, and full strength for a colour that never does.
 */
export function labelStrength(colour: string, ground: string): number {
  for (let hundredths = Math.round(RING_LABEL * 100); hundredths < 100; hundredths++) {
    if (contrast(over(colour, ground, hundredths / 100), ground) >= LABEL_CONTRAST) return hundredths / 100;
  }
  return 1;
}

/**
 * The gradient's stops, from the ring nearest the sun to the furthest, spread evenly along `ringShare`, for a sun of
 * colour `sun`: the sun, then the skin's stops, turned as far round the wheel as the sun is from the orange.
 */
const stopsFor = drawnCache((drawn, sun): string[] => {
  const { me } = drawn.marks;
  if (sun === me) return [me, ...drawn.rings];
  const by = oklch(sun)[2] - oklch(me)[2];
  return [sun, ...drawn.rings.map((stop) => turned(stop, by))];
});

/** A ring's colour, and its line's and label's (rgba), by its rank (rings(): 10.5 for the top 10), from a sun of colour `sun`. */
export function ringColours(drawn: Drawn, rank: number, sun: string = drawn.marks.me): { colour: string; line: string; label: string } {
  const stops = stopsFor(drawn, sun);
  const t = ringShare(rank);
  const at = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(at));
  const colour = mix(stops[i], stops[i + 1], at - i);
  return {
    colour,
    line: rgba(colour, RING_LINE.near + (RING_LINE.far - RING_LINE.near) * t),
    label: rgba(colour, labelStrength(colour, drawn.marks.ground)),
  };
}
