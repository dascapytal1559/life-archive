// The City's noise textures (cityGl.ts): the ground's is one flat slice of the mist's kind of noise in each of four
// channels, so only that slice is worked out (a whole 256-voxel volume took seconds a channel, each time the scene was
// made). Held here to the bytes the whole volume gave.

import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { groundNoise, mistNoise } from "./cityGl.ts";

test("a noise worked out to a depth is the first slices of the whole volume", () => {
  const whole = mistNoise(16, 4, 21);
  expect(whole).toHaveLength(16 * 16 * 16);
  expect([...mistNoise(16, 4, 21, 1)]).toEqual([...whole.subarray(0, 16 * 16)]);
  expect([...mistNoise(16, 4, 21, 5)]).toEqual([...whole.subarray(0, 16 * 16 * 5)]);
});

test("the ground's noise is each channel's first slice of its own volume", () => {
  const ground = groundNoise(16);
  for (let channel = 0; channel < 4; channel++) {
    const slice = mistNoise(16, 4, 11 + channel * 5).subarray(0, 16 * 16);
    expect(Array.from({ length: 16 * 16 }, (_, i) => ground[i * 4 + channel])).toEqual([...slice]);
  }
});

test("the ground's noise at the size the scene makes it is byte for byte what the whole volumes gave", () => {
  expect(createHash("sha256").update(groundNoise(256)).digest("hex")).toBe("569a1e1734049e18570555f1c2c70b7a9d0178de30dd043c460ab4883b81c95a");
});
