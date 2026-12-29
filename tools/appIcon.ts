// The life archive's icons outside the page, drawn from the mark's one drawing (viewer/console/markDrawing.ts): the
// browser's (favicon.svg, and favicon-32.png for a browser that takes no SVG) and the home screen's
// (apple-touch-icon.png, and the manifest's icon-192.png and icon-512.png). None of them stands on a ground of the
// page's, so the frame is black and its middle pure white, where the page leaves the middle open. The home screen's
// are full-bleed, square to their edges, as iOS and Android round them themselves; the browser's keep the mark's
// rounded corners, clear outside them.
// The PNGs are drawn here, with no image library: each pixel takes the share of it each shape covers, from its
// distance to the shape's edge. appIcon.test.ts holds the files in viewer/ to what this draws.
//   npm run app-icon      writes them

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { REPO } from "../server/dataHome.ts";
import { MARK, markPaths } from "../viewer/console/markDrawing.ts";

/** The frame's colour (the console's text in its light look) and the middle's, as red, green and blue. */
export const FRAME = [0x0f, 0x0f, 0x0f] as const;
export const MIDDLE = [0xff, 0xff, 0xff] as const;
const hex = (rgb: readonly number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** One icon file in viewer/: its name, its width in pixels (PNGs alone) and whether it is full-bleed. */
export interface IconFile {
  name: string;
  pixels?: number;
  fullBleed: boolean;
}

export const ICON_FILES: readonly IconFile[] = [
  { name: "favicon.svg", fullBleed: false },
  { name: "favicon-32.png", pixels: 32, fullBleed: false },
  { name: "apple-touch-icon.png", pixels: 180, fullBleed: true },
  { name: "icon-192.png", pixels: 192, fullBleed: true },
  { name: "icon-512.png", pixels: 512, fullBleed: true },
];

/** The mark as an SVG file: the frame black, the middle pure white. */
export function iconSvg(fullBleed: boolean): string {
  const { outer, inner } = markPaths(fullBleed);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MARK.size} ${MARK.size}" width="${MARK.size}" height="${MARK.size}">`,
    `<!-- The life archive's mark, written by tools/appIcon.ts from viewer/console/markDrawing.ts: npm run app-icon. -->`,
    `<path d="${outer}" fill="${hex(FRAME)}"/>`,
    `<path d="${inner}" fill="${hex(MIDDLE)}"/>`,
    `</svg>`,
    "",
  ].join("\n");
}

/** Signed distance from (x, y) to a rounded square centred at (c, c), `half` its half-width: negative inside. */
function roundedSquareDistance(x: number, y: number, c: number, half: number, r: number): number {
  const qx = Math.abs(x - c) - half + r;
  const qy = Math.abs(y - c) - half + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** How much of a pixel a shape covers, from its centre's distance to the shape's edge in pixels. */
const coverage = (distance: number) => Math.min(1, Math.max(0, 0.5 - distance));

/**
 * The icon `pixels` wide, as RGBA rows, top first: each pixel the frame's colour, mixed toward the middle's by how much
 * of it the middle covers, and as opaque as the frame covers it (a full-bleed icon's frame covers it all).
 */
export function iconPixels(pixels: number, fullBleed: boolean): Uint8Array {
  const scale = pixels / MARK.size;
  const c = pixels / 2;
  const out = new Uint8Array(pixels * pixels * 4);
  for (let y = 0; y < pixels; y += 1) {
    for (let x = 0; x < pixels; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const frame = fullBleed ? 1 : coverage(roundedSquareDistance(px, py, c, c, MARK.radius * scale));
      const middle = coverage(roundedSquareDistance(px, py, c, c - MARK.inset * scale, MARK.innerRadius * scale));
      const at = (y * pixels + x) * 4;
      for (let i = 0; i < 3; i += 1) out[at + i] = Math.round(FRAME[i]! + (MIDDLE[i]! - FRAME[i]!) * middle);
      out[at + 3] = Math.round(255 * frame);
    }
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** The icon as a PNG: RGB when it is opaque throughout (full-bleed), else RGBA; every row unfiltered. */
export function iconPng(pixels: number, fullBleed: boolean): Buffer {
  const rgba = iconPixels(pixels, fullBleed);
  const channels = fullBleed ? 3 : 4;
  const rows = Buffer.alloc(pixels * (pixels * channels + 1));
  for (let y = 0; y < pixels; y += 1) {
    const row = y * (pixels * channels + 1);
    for (let x = 0; x < pixels; x += 1) {
      for (let i = 0; i < channels; i += 1) rows[row + 1 + x * channels + i] = rgba[(y * pixels + x) * 4 + i]!;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(pixels, 0);
  header.writeUInt32BE(pixels, 4);
  header.set([8, channels === 3 ? 2 : 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", new Uint8Array()),
  ]);
}

/** A file's contents as this draws it. */
export const iconFile = (file: IconFile): Buffer =>
  file.pixels === undefined ? Buffer.from(iconSvg(file.fullBleed)) : iconPng(file.pixels, file.fullBleed);

export const VIEWER = join(REPO, "viewer");

if (import.meta.main) {
  for (const file of ICON_FILES) {
    writeFileSync(join(VIEWER, file.name), iconFile(file));
    console.log(`wrote viewer/${file.name}`);
  }
}
