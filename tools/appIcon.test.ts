// The icons in viewer/ are what tools/appIcon.ts draws from the mark's one drawing, so they cannot drift from it or
// from each other: a PNG is compared pixel by pixel (not byte by byte, as another zlib may pack the same pixels
// otherwise), the SVG as text. When the mark changes, `npm run app-icon` writes them again.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ICON_FILES, iconPixels, iconSvg, VIEWER } from "./appIcon.ts";

/** A PNG this tool wrote (8-bit RGB or RGBA, every row unfiltered) as RGBA rows, with its width. */
function readPng(bytes: Buffer): { pixels: number; rgba: Uint8Array } {
  const pixels = bytes.readUInt32BE(16);
  const channels = { 2: 3, 6: 4 }[bytes[25]!];
  if (bytes[24] !== 8 || channels === undefined) throw new Error("not an 8-bit RGB or RGBA PNG: npm run app-icon");
  const data: Buffer[] = [];
  for (let at = 8; at < bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    if (bytes.toString("ascii", at + 4, at + 8) === "IDAT") data.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const rows = inflateSync(Buffer.concat(data));
  const rgba = new Uint8Array(pixels * pixels * 4);
  for (let y = 0; y < pixels; y += 1) {
    const row = y * (pixels * channels + 1);
    if (rows[row] !== 0) throw new Error("a filtered row, not this tool's: npm run app-icon");
    for (let x = 0; x < pixels; x += 1) {
      const to = (y * pixels + x) * 4;
      for (let i = 0; i < channels; i += 1) rgba[to + i] = rows[row + 1 + x * channels + i]!;
      if (channels === 3) rgba[to + 3] = 255;
    }
  }
  return { pixels, rgba };
}

const pixelAt = (rgba: Uint8Array, pixels: number, x: number, y: number) => [...rgba.subarray((y * pixels + x) * 4, (y * pixels + x) * 4 + 4)];

describe("the life archive's icons outside the page", () => {
  for (const file of ICON_FILES) {
    it(`viewer/${file.name} is the mark as drawn (else: npm run app-icon)`, () => {
      const bytes = readFileSync(join(VIEWER, file.name));
      if (file.pixels === undefined) {
        expect(bytes.toString("utf8")).toBe(iconSvg(file.fullBleed));
        return;
      }
      const read = readPng(bytes);
      expect(read.pixels).toBe(file.pixels);
      expect(Buffer.from(read.rgba).equals(Buffer.from(iconPixels(file.pixels, file.fullBleed)))).toBe(true);
    });
  }

  it("draws a black frame round a pure white middle, square to the edges when full-bleed, clear outside the corners otherwise", () => {
    const full = iconPixels(512, true);
    expect(pixelAt(full, 512, 256, 256)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(full, 512, 0, 0)).toEqual([15, 15, 15, 255]);
    expect(pixelAt(full, 512, 100, 256)).toEqual([15, 15, 15, 255]);
    const tab = iconPixels(32, false);
    expect(pixelAt(tab, 32, 16, 16)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(tab, 32, 0, 0)[3]).toBe(0);
    expect(pixelAt(tab, 32, 4, 16)).toEqual([15, 15, 15, 255]);
  });
});
