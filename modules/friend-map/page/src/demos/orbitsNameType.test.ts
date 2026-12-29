// @vitest-environment jsdom
// The maps' names are measured at the sizes they are drawn at: Orbits' (orbits.css's .orbits__name at the skin's
// --c-size-sm, its minor at --c-size-xs), the Spider web's (--c-size-xs and --c-size-2xs) and Orbits 3D's names in the
// scene (at Orbits' size, so a name does not change size as it fades from the flat layer into the scene). The sizes
// are read from the Friend map skin (friendMap.tokens.css), the page's one look.

import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { readTokens } from "life-archive/sdk/testingDom.ts";
import { NAME_TYPE } from "./orbits3dNames.ts";
import { MINOR_SCALE, NAME_FONT, WEB_NAME_FONT } from "./orbitsSky.ts";

const skin = readTokens([join(import.meta.dirname, "../friendMap.tokens.css")], "friend-map");
const px = (name: string): number => {
  const value = skin.value(name, "dark");
  expect(value).toMatch(/^\d+(\.\d+)?px$/);
  return Number.parseFloat(value);
};

describe("the maps' names' type", () => {
  it("measures Orbits' names at the skin's sizes, full and minor", () => {
    expect([NAME_FONT.size, NAME_FONT.minor]).toEqual([px("--c-size-sm"), px("--c-size-xs")]);
    expect(MINOR_SCALE).toBeCloseTo(px("--c-size-xs") / px("--c-size-sm"), 6);
  });

  it("measures the Spider web's names at the skin's sizes, full and minor", () => {
    expect([WEB_NAME_FONT.size, WEB_NAME_FONT.minor]).toEqual([px("--c-size-xs"), px("--c-size-2xs")]);
  });

  it("draws Orbits 3D's names in the scene at Orbits' size", () => {
    expect(NAME_TYPE.size).toBe(px("--c-size-sm"));
    expect(NAME_TYPE.size * MINOR_SCALE).toBeCloseTo(px("--c-size-xs"), 6);
  });
});
