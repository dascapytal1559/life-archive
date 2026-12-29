// The globe the Globe arrangement stands its towers on, as guide dots: the land filled in with dots evenly over the
// sphere (land.ts, a bit a square degree), over that its outlines, the coasts and the borders between countries
// (outlines.ts), as dots close together along each line, so the continents and the countries read from far, and a few
// faint dots at sea, so the ball reads as a ball. Natural Earth's public-domain data, built in: the page asks no map
// service anything.

import { isLand } from "./land.ts";
import { allOutlines } from "./outlines.ts";

/** The globe's radius in the Cloud's own units. */
export const GLOBE_RADIUS = 0.78;

/** A place on a sphere of radius `r` about the middle: north is up (y), longitude 0 faces +z, east is +x. */
export function onGlobe(lat: number, lon: number, r: number): [number, number, number] {
  const p = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180;
  return [r * Math.cos(p) * Math.sin(l), r * Math.sin(p), r * Math.cos(p) * Math.cos(l)];
}

/** What a dot of the globe draws: the land's fill, a coast, a border between countries, or the sea (a few faint dots, so the ball reads as one). */
export const LAND = 0, COAST = 1, BORDER = 2, SEA = 3;

export interface GlobeDots {
  /** Each dot's latitude and longitude, in degrees. */
  readonly lat: Float32Array;
  readonly lon: Float32Array;
  /** What each dot draws: LAND, COAST, BORDER or SEA. */
  readonly kind: Uint8Array;
}

/** Points evenly over the whole sphere, before the sea is taken out: about one degree apart. */
const SPHERE_POINTS = 40_000;
/** Of the points at sea, one in this many is drawn. */
const SEA_EVERY = 5;
/** How far apart (degrees of arc) the dots along a coast or a border are. */
const LINE_STEP = 0.5;

/** Points spread evenly over the sphere (a Fibonacci lattice): those on land, and one in SEA_EVERY of those at sea. */
export function fillDots(points = SPHERE_POINTS): { land: Array<[number, number]>; sea: Array<[number, number]> } {
  const land: Array<[number, number]> = [], sea: Array<[number, number]> = [];
  for (let i = 0; i < points; i++) {
    const y = 1 - (2 * (i + 0.5)) / points, lat = (Math.asin(y) * 180) / Math.PI, lon = ((((i * 137.50776405) % 360) + 360) % 360) - 180;
    if (isLand(lat, lon)) land.push([lat, lon]);
    else if (i % SEA_EVERY === 0) sea.push([lat, lon]);
  }
  return { land, sea };
}

/** Whether a stretch of an outline is no shore at all: the cut along the 180th meridian, or Antarctica's edge at the pole. */
const cut = (a: readonly [number, number], b: readonly [number, number]): boolean =>
  (Math.abs(a[1]) > 179.9 && Math.abs(b[1]) > 179.9) || (a[0] < -89.9 && b[0] < -89.9);

/** Dots `step` degrees of arc apart along every coast and border, each stretch walked along the sphere. */
export function lineDots(step = LINE_STEP): { coast: Array<[number, number]>; border: Array<[number, number]> } {
  const coast: Array<[number, number]> = [], border: Array<[number, number]> = [];
  for (const outline of allOutlines()) {
    const { points } = outline, dots = outline.border ? border : coast;
    let carry = 0;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1]!, b = points[k]!;
      if (cut(a, b)) { carry = 0; continue; }
      const pa = onGlobe(a[0], a[1], 1), pb = onGlobe(b[0], b[1], 1);
      const arc = Math.acos(Math.min(1, pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2])) * (180 / Math.PI);
      for (let d = carry; d < arc; d += step) {
        // Along the great circle from a to b (a straight line between them is close enough at this scale, pushed back out to the sphere).
        const t = arc > 0 ? d / arc : 0, x = pa[0] + (pb[0] - pa[0]) * t, y = pa[1] + (pb[1] - pa[1]) * t, z = pa[2] + (pb[2] - pa[2]) * t, r = Math.hypot(x, y, z) || 1;
        dots.push([(Math.asin(y / r) * 180) / Math.PI, (Math.atan2(x / r, z / r) * 180) / Math.PI]);
      }
      carry = (carry - arc) % step;
      if (carry < 0) carry += step;
    }
  }
  return { coast, border };
}

let made: GlobeDots | null = null;

/** The globe's dots, made once: the land's fill, then the coasts, the borders, and the sea. */
export function globeDots(): GlobeDots {
  if (made) return made;
  const { land, sea } = fillDots(), { coast, border } = lineDots(), all = [...land.map((p) => [p, LAND] as const), ...coast.map((p) => [p, COAST] as const), ...border.map((p) => [p, BORDER] as const), ...sea.map((p) => [p, SEA] as const)];
  const lat = new Float32Array(all.length), lon = new Float32Array(all.length), kind = new Uint8Array(all.length);
  all.forEach(([[la, lo], k], j) => { lat[j] = la; lon[j] = lo; kind[j] = k; });
  return (made = { lat, lon, kind });
}
