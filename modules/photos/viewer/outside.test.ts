// Where a label outside the Cloud stands (outside.ts), as numbers: which few particles draw an arrangement's outline,
// and how far out along its line a label goes to be clear of what is in its way.

import { expect, test } from "vitest";
import { clearOf, outline } from "./outside.ts";

const points = (...list: Array<[number, number, number]>) => new Float32Array(list.flat());
const kept = (out: Float32Array) => Array.from({ length: out.length / 3 }, (_, k) => [...out.subarray(k * 3, k * 3 + 3)].map((v) => Math.round(v * 1000) / 1000).join(","));

test("an outline keeps a stack's top and foot and the particle furthest out, and drops what stands between them", () => {
  // One stack of four at the far side, and a lone particle further out the same way.
  const out = kept(outline(points([0, 0, -0.5], [0, 0.1, -0.5], [0, 0.2, -0.5], [0, 0.3, -0.5], [0, 0, -1])));
  expect(out.sort()).toEqual(["0,0,-0.5", "0,0,-1", "0,0.3,-0.5"]);
});

test("an outline is a few thousand particles at most, however many there are, and none at all of none", () => {
  const many = new Float32Array(60_000 * 3);
  for (let i = 0; i < 60_000; i++) {
    const a = i * 2.399963, r = Math.sqrt(i / 60_000);
    many[i * 3] = r * Math.sin(a); many[i * 3 + 1] = (i % 7) * 0.01; many[i * 3 + 2] = -r * Math.cos(a);
  }
  const out = outline(many);
  expect(out.length / 3).toBeLessThanOrEqual(180 * 16 * 2 + 180);
  expect(out.length / 3).toBeGreaterThan(1000);
  expect(outline(new Float32Array(0)).length).toBe(0);
});

test("a label goes a gap past what is in its way, less far past what is only beside its line, and nowhere for what is behind it", () => {
  // Up the screen from the middle at 100, 100.
  const up = (list: number[]) => clearOf(list, 100, 100, 0, -1);
  expect(up([])).toBe(0);
  expect(up([100, 40])).toBe(60 + 16);
  // The furthest in its way decides.
  expect(up([100, 40, 100, 20, 100, 70])).toBe(80 + 16);
  // Within 18 px of its line a particle counts in full; past that, 1.2 px less for each px further off.
  expect(up([118, 40])).toBe(76);
  expect(up([128, 40])).toBeCloseTo(76 - 12, 9);
  expect(up([300, 40])).toBe(0);
  // Behind the middle: not in its way.
  expect(up([100, 160])).toBe(0);
});

test("a label's place changes smoothly as a particle crosses its line", () => {
  let before = clearOf([40, 40], 100, 100, 0, -1);
  for (let x = 41; x <= 160; x++) {
    const now = clearOf([x, 40], 100, 100, 0, -1);
    expect(Math.abs(now - before)).toBeLessThanOrEqual(1.2 + 1e-9);
    before = now;
  }
});
