// @vitest-environment jsdom
// The names' fade until its settings are moved (nameFade.ts): its steps down the ranking, and that the faintest name
// still reads on the night whoever's colour it is written in, at the least of the setting's steps that does.

import { describe, expect, it } from "vitest";
import { contrast, oklchHex, RANGES } from "../../../identicon.ts";
import { skinDrawn } from "../../../testing/drawn.tsx";
import { DEFAULT_NAME_FADE, NAME_FLOOR, nameHidden, nameOpacity } from "./nameFade.ts";

/** The contrast text needs (WCAG's 4.5:1). */
const TEXT_CONTRAST = 4.5;
/** One step of the Faintest name setting (viewSettings.ts's slider). */
const STEP = 0.05;

const { ground } = skinDrawn().marks;

/** `colour` at strength `alpha` as it lands on the ground: mixed channel by channel, as the browser does. */
const landed = (colour: string, alpha: number): string => {
  const channel = (at: number) => {
    const [top, under] = [parseInt(colour.slice(at, at + 2), 16), parseInt(ground.slice(at, at + 2), 16)];
    return Math.round(under + (top - under) * alpha).toString(16).padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
};

/** The least contrast a name at strength `alpha` has, over every colour a person's can be: each end of the main colours' ranges, at every hue. */
const worst = (alpha: number): number => {
  let least = Infinity;
  for (const lightness of RANGES.main.l) {
    for (const chroma of RANGES.main.c) {
      for (let hue = 0; hue < 360; hue++) least = Math.min(least, contrast(landed(oklchHex(lightness, chroma, hue), alpha), ground));
    }
  }
  return least;
};

describe("the names' fade until moved", () => {
  it("steps down ring by ring from the closest 10 to the closest 100, never under its floor", () => {
    expect(DEFAULT_NAME_FADE).toEqual({ top: 10, bottom: 100, faintest: NAME_FLOOR });
    expect([1, 10, 11, 25, 26, 50, 51, 100, 101, null].map((place) => nameOpacity(place, DEFAULT_NAME_FADE))).toEqual([1, 1, 0.938, 0.938, 0.875, 0.875, 0.813, 0.813, 0.75, 0.75]);
    expect(nameHidden(null, DEFAULT_NAME_FADE)).toBe(false);
  });

  it("keeps the faintest name readable on the night in every colour a person can have", () => {
    expect(worst(NAME_FLOOR)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("is the least of the setting's steps that does", () => {
    expect(Math.round(NAME_FLOOR / STEP) * STEP).toBeCloseTo(NAME_FLOOR, 10);
    expect(worst(NAME_FLOOR - STEP)).toBeLessThan(TEXT_CONTRAST);
  });
});
