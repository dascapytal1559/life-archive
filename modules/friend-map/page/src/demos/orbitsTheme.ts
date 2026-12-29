// A look's colours for Orbits' own SVG marks (Orbits.tsx), and Orbits' theme
// colour: the sun's warm orange until another is chosen under Theme in
// Orbits' settings in the menu (viewSettings.ts), kept on this device as the
// app's other settings are. The theme colours the sun and the guide rings
// (ringColours.ts: the gradient starts at it and keeps its turn of hue
// outward), and the ring round your photo; everyone's own colours,
// the trails' warm and cool, and the names stay as they are. Its lightness is
// kept within what reads on the night sky (themeSun), so a dark pick still
// shows. Orbits alone: Circles and Orbits 3D keep the orange. The colours a
// look is made from are the skin's (drawnColours.ts); the setting's values (the
// orange preset, the first custom colour offered) are its data, and the orange
// preset draws the sun in the skin's own sun colour.

import { oklchHex } from "../../../identicon.ts";
import { keptAs } from "../demoMode.ts";
import { keptSetting, useStore } from "../keptSetting.ts";
import { drawnCache, type Drawn } from "./drawnColours.ts";
import { hexIn, oklch, rgba, turned, type Hex } from "./themeColour.ts";

/** A look's colours for Orbits' own SVG marks. */
export interface LookPalette {
  /** The sun's gradient: offset, colour, opacity. */
  sun: Array<[number, string, number]>;
  /** The markers' rims: whoever is picked out, the belt, and everyone else (by their main colour). */
  body: { lit: string; silent: string; plain: (main: string) => string; width: { lit: number; silent: number; plain: number } };
  /** The comet trails: moved in, moved out. */
  trail: { warm: string; cool: string };
}

/**
 * Orbits' look for a sun of colour `sun`: its warm gradient from the white-hot core (turned with a sun of another
 * hue), dark rims, and warm and cool trails.
 */
function nightPalette(drawn: Drawn, sun: string): LookPalette {
  const { me, sunCore, text, muted, ground, warm, cool } = drawn.marks;
  const core = sun === me ? sunCore : turned(sunCore, oklch(sun)[2] - oklch(me)[2]);
  const plain = rgba(ground, 0.55);
  return {
    sun: [[0, core, 1], [0.35, sun, 1], [0.7, sun, 0.18], [1, sun, 0]],
    body: { lit: text, silent: muted, plain: () => plain, width: { lit: 1.6, silent: 1, plain: 0.8 } },
    trail: { warm, cool },
  };
}

/** The theme until another is chosen, and the preset offered first: the sun's orange (the setting's value; it draws the skin's --fm-me). */
export const ORANGE: Hex = "#f4b860";

/** The presets, in the order offered, with what each is called and a line on it. */
export const ORBITS_PRESETS: readonly { colour: Hex; title: string; about: string }[] = [
  { colour: ORANGE, title: "Orange", about: "The sun's own warm orange" },
];

/** How light the sun may be, in OKLCH: never so dark it sinks into the night, nor so light it loses its colour. */
const SUN_LIGHTNESS = { min: 0.72, max: 0.9 };

/**
 * The sun's colour for a chosen theme colour: the skin's sun for the orange preset, else the colour's hue and chroma,
 * its lightness kept where it reads on the night.
 */
export function themeSun(drawn: Drawn, chosen: string): string {
  if (chosen === ORANGE) return drawn.marks.me;
  const [l, c, h] = oklch(chosen);
  const kept = Math.max(SUN_LIGHTNESS.min, Math.min(SUN_LIGHTNESS.max, l));
  return kept === l ? chosen : oklchHex(kept, c, h);
}

/** Orbits' look for each sun, palette by palette. */
const palettes = drawnCache(nightPalette);

/** Orbits' look in a theme colour: the sun's gradient in it, the rest as Orbits' own. */
export function orbitsPalette(drawn: Drawn, chosen: string): LookPalette {
  return palettes(drawn, themeSun(drawn, chosen));
}

/** Orbits' theme colour, kept on this device (apart in the demo). */
export const orbitsThemeStore = keptSetting<Hex>(keptAs("friend-map.orbits.theme"), ORANGE, (kept) => hexIn(kept) ?? ORANGE);

/** The custom colour offered until one is chosen (the setting's value): the teal Orbits uses for the other person, far from the orange. */
export const DEFAULT_ORBITS_CUSTOM: Hex = "#6fd0c6";

/** The last custom colour chosen, kept on this device, so the Custom swatch offers it again after Orange. */
export const orbitsCustomStore = keptSetting<Hex>(keptAs("friend-map.orbits.customColour"), DEFAULT_ORBITS_CUSTOM, (kept) => hexIn(kept) ?? DEFAULT_ORBITS_CUSTOM);

export function useOrbitsTheme(): Hex {
  return useStore(orbitsThemeStore);
}
