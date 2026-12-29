// Where each particle of the Cloud goes in each arrangement: plain arithmetic over the index's columns, with no
// drawing in it, so it is tested as numbers (layouts.test.ts). A particle is a photo; after the photos come the guide
// dots, the same number in every arrangement, which draw what the photos stand on (the years' rings, the globe's land,
// coasts and borders, the axis of the colours), so that changing the arrangement moves every particle and adds none.
//
//   rings   a ring is a year, the oldest in the middle; January is at the top, so one spoke is one day of every year;
//           a day's photos stand in a stack, so a busy day stands tall
//   globe   the world as a globe, its land, coasts and borders as dots (globe.ts); the photos of one part of the world
//           stand on it as a tower, newest at the top; the photos with no place go round it in a ring, in orbit
//   colour  the hue goes round, strong colour sits outside, and black to white runs up the middle

import { globeDots, GLOBE_RADIUS, onGlobe } from "./globe.ts";

export type Arrangement = "rings" | "globe" | "colour";
export const ARRANGEMENTS: readonly Arrangement[] = ["rings", "globe", "colour"];

/** What a layout reads of the photos: a column each, in slot order. */
export interface LayoutInput {
  readonly taken: readonly number[];
  readonly zone: readonly (number | null)[];
  readonly lat: readonly (number | null)[];
  readonly lon: readonly (number | null)[];
  /** The library's own word for each photo's place, or null. */
  readonly placeName: readonly (string | null)[];
  /** Three bytes a photo, or null when colours are switched off. */
  readonly colours: Uint8Array | null;
}

export interface Label {
  readonly at: readonly [number, number, number];
  readonly text: string;
  readonly small?: string;
  /** A place's name or a count: drawn larger. */
  readonly big?: boolean;
  /** Drawn with a halo, over particles. */
  readonly halo?: boolean;
  /** Left out on a phone, where there is less room. */
  readonly desk?: boolean;
  /** Drawn ending at its place, rather than centred on it. */
  readonly end?: boolean;
  /** Stands outside the arrangement: moved out along its line from the middle, past any particle in its way (outside.ts). */
  readonly outside?: boolean;
  /** A continent's name, written over the land: spaced out, with a halo. */
  readonly region?: boolean;
  /** For a label on the globe, the way its ground faces: it is hidden while that faces away. */
  readonly facing?: readonly [number, number, number];
}

export interface Layout {
  /** x, y, z of every particle: the photos in slot order, then the guide dots. */
  readonly positions: Float32Array;
  readonly labels: readonly Label[];
  /** Where the camera rests: its turn, its tilt, the radius it must take in, what it looks at, and how fast it idles round. */
  readonly camera: { readonly yaw: number; readonly pitch: number; readonly fit: number; readonly target: readonly [number, number, number]; readonly spin: number };
  /** The radius of a solid ball about the middle (the globe) that hides what is behind it, if there is one. */
  readonly solid?: number;
}

const TAU = Math.PI * 2;
const DAY = 86_400_000;

/** A number in [0, 1) from a particle's place and a salt: the same every time, so a layout is the same every time. */
export const hash = (i: number, salt: number): number => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

// ---- The guide dots ----------------------------------------------------------------------------------------------------

/** How many guide dots every arrangement has: the globe's (its land, coasts and borders). */
export const guideCount = (): number => globeDots().lat.length;

/**
 * How many distinct guide dots Rings and Colour draw their shapes with. The globe needs more than their shapes do, so
 * there the rest lie exactly on these, in turn, and each shape looks as it did with fewer; changing arrangement parts them.
 */
export const SHAPE_DOTS = 7200;
const shapeDot = (j: number, L: number): { k: number; of: number } => ({ k: j % Math.min(L, SHAPE_DOTS), of: Math.min(L, SHAPE_DOTS) });

// ---- Time ------------------------------------------------------------------------------------------------------------------

/** A photo's own day and year as its camera's clock had them: the year, how far through it (0 to 1), and the day's number. */
export function ownTime(taken: number, zone: number | null): { year: number; through: number; day: number } {
  const local = taken + (zone ?? 0) * 60_000, year = new Date(local).getUTCFullYear();
  const begins = Date.UTC(year, 0, 1), ends = Date.UTC(year + 1, 0, 1);
  return { year, through: (local - begins) / (ends - begins), day: Math.floor(local / DAY) };
}

export function rings(input: LayoutInput): Layout {
  const n = input.taken.length, L = guideCount(), positions = new Float32Array((n + L) * 3), labels: Label[] = [];
  const times = input.taken.map((t, i) => ownTime(t, input.zone[i] ?? null));
  let first = Infinity, last = -Infinity;
  for (const t of times) { first = Math.min(first, t.year); last = Math.max(last, t.year); }
  if (n === 0) { first = last = new Date().getUTCFullYear(); }
  const span = last - first + 1, inner = 0.15, outer = 1.0;
  const radius = (year: number, through: number) => inner + ((outer - inner) * (year - first + through)) / span;
  // A day's photos stand in a stack, three to a storey. The photos come oldest first, but a camera's own clock can put
  // two days out of that order, so each day keeps its own count.
  const inDay = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const { year, through, day } = times[i]!, k = inDay.get(day) ?? 0;
    inDay.set(day, k + 1);
    const r = radius(year, through) + (hash(i, 1) - 0.5) * 0.012, a = TAU * through + (hash(i, 2) - 0.5) * 0.004;
    positions[i * 3] = r * Math.sin(a); positions[i * 3 + 1] = Math.floor(k / 3) * 0.0072 + hash(i, 3) * 0.003; positions[i * 3 + 2] = -r * Math.cos(a);
  }
  // The guide dots draw the years' spiral, evenly along its length.
  for (let j = 0; j < L; j++) {
    const { k, of } = shapeDot(j, L), turn = Math.sqrt((k + 0.5) / of) * span, year = Math.floor(turn), through = turn - year, r = radius(first + year, through) - 0.027, a = TAU * through, q = (n + j) * 3;
    positions[q] = r * Math.sin(a); positions[q + 1] = -0.004; positions[q + 2] = -r * Math.cos(a);
  }
  const every = Math.max(1, Math.ceil(span / 6));
  for (let year = first; year <= last; year += every) labels.push({ at: [0, 0, -radius(year, 0) + 0.02], text: String(year), halo: true });
  ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].forEach((month, i) => {
    const a = TAU * ((i + 0.5) / 12);
    labels.push({ at: [1.13 * Math.sin(a), 0, -1.13 * Math.cos(a)], text: month, outside: true });
  });
  // The camera looks a little under the ground, which lifts the rings: the month at the foot stands clear of the view's
  // edge and the count there, and the months at the top keep room to go up past a tall day. It takes in the months' ring
  // as it sees it, 3% wider than it is (the ground is nearer than what it looks at, and the ring's near side nearer
  // still); the Cloud keeps room past it for the words.
  return { positions, labels, camera: { yaw: 0, pitch: 0.92, fit: 1.17, target: [0, -0.06, 0], spin: 0.012 } };
}

// ---- Places ----------------------------------------------------------------------------------------------------------------

/** Photos this near each other (degrees) stand in one tower: a city and what is around it. */
const TOWER_REACH = 1.5;
/** The room one photo takes in a tower, in the Cloud's units cubed. */
const PHOTO_ROOM = 4.2e-7;

export interface Tower {
  readonly lat: number;
  readonly lon: number;
  readonly photos: number[];
}

/** The photos with a place, gathered into towers: the fullest quarter-degree square first, each square joining the tower it is within reach of. */
export function towersOf(lat: readonly (number | null)[], lon: readonly (number | null)[]): { towers: Tower[]; unplaced: number[] } {
  const cells = new Map<string, { lat: number; lon: number; photos: number[] }>(), unplaced: number[] = [];
  for (let i = 0; i < lat.length; i++) {
    const la = lat[i], lo = lon[i];
    if (la == null || lo == null) { unplaced.push(i); continue; }
    const key = `${Math.round(la * 4)},${Math.round(lo * 4)}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = { lat: Math.round(la * 4) / 4, lon: Math.round(lo * 4) / 4, photos: [] }));
    cell.photos.push(i);
  }
  const towers: Tower[] = [];
  for (const cell of [...cells.values()].sort((a, b) => b.photos.length - a.photos.length)) {
    const reach = (tower: Tower) => Math.hypot(tower.lat - cell.lat, ((((tower.lon - cell.lon + 540) % 360) - 180) * Math.cos((cell.lat * Math.PI) / 180)));
    const near = towers.find((tower) => reach(tower) <= TOWER_REACH);
    if (near) near.photos.push(...cell.photos);
    else towers.push({ lat: cell.lat, lon: cell.lon, photos: [...cell.photos] });
  }
  // In a tower the photos stand oldest at the foot: slot order is oldest first.
  for (const tower of towers) tower.photos.sort((a, b) => a - b);
  return { towers, unplaced };
}

/** The name most of `photos` carry, or null when none carries one. */
function commonName(photos: readonly number[], names: readonly (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const i of photos) { const name = names[i]; if (name) counts.set(name, (counts.get(name) ?? 0) + 1); }
  let best: string | null = null, most = 0;
  for (const [name, count] of counts) if (count > most) { best = name; most = count; }
  return best;
}

/** The continents' names, where each is written on the globe. */
const CONTINENTS: ReadonlyArray<readonly [string, number, number]> = [
  ["NORTH AMERICA", 47, -102], ["SOUTH AMERICA", -12, -58], ["EUROPE", 53, 18], ["AFRICA", 6, 19],
  ["ASIA", 50, 92], ["AUSTRALIA", -23, 127], ["ANTARCTICA", -80, 20],
];

/** The ring in orbit that holds the photos with no place: its radius, and how far its band spreads at most. */
const ORBIT = 1.08;
const ORBIT_SPREAD = 0.15;

type Vec = [number, number, number];
const scaled = (v: readonly number[], s: number): Vec => [v[0]! * s, v[1]! * s, v[2]! * s];
const plus = (...vs: ReadonlyArray<readonly number[]>): Vec => vs.reduce<Vec>((sum, v) => [sum[0] + v[0]!, sum[1] + v[1]!, sum[2] + v[2]!], [0, 0, 0]);

/** Where the camera rests over the globe: facing where most of the photos were taken, tilted only part of the way to it. */
function facingPhotos(towers: readonly Tower[]): { yaw: number; pitch: number } {
  let sum: Vec = [0, 0, 0];
  for (const tower of towers) sum = plus(sum, onGlobe(tower.lat, tower.lon, tower.photos.length));
  const length = Math.hypot(...sum);
  if (length === 0) return { yaw: 0, pitch: 0.3 };
  return { yaw: Math.atan2(sum[0], sum[2]), pitch: Math.max(-0.5, Math.min(0.5, Math.asin(sum[1] / length) * 0.55)) };
}

export function globe(input: LayoutInput): Layout {
  const n = input.taken.length, dots = globeDots(), L = dots.lat.length, positions = new Float32Array((n + L) * 3), labels: Label[] = [];
  const { towers, unplaced } = towersOf(input.lat, input.lon);
  towers.forEach((tower, t) => {
    const lat = (tower.lat * Math.PI) / 180, lon = (tower.lon * Math.PI) / 180, count = tower.photos.length;
    const up: Vec = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)], east: Vec = [Math.cos(lon), 0, -Math.sin(lon)], north: Vec = [-Math.sin(lat) * Math.sin(lon), Math.cos(lat), -Math.sin(lat) * Math.cos(lon)];
    // A tower's room grows with its photos: seven times as tall as it is wide.
    const wide = Math.cbrt((count * PHOTO_ROOM) / (7 * Math.PI)), tall = 7 * wide;
    tower.photos.forEach((i, k) => {
      const h = GLOBE_RADIUS + 0.006 + ((k + 0.5) / count) * tall, r = wide * Math.sqrt(hash(i, 4)), a = TAU * hash(i, 5);
      positions.set(plus(scaled(up, h), scaled(east, r * Math.cos(a)), scaled(north, r * Math.sin(a))), i * 3);
    });
    if (t < 8) {
      const name = commonName(tower.photos, input.placeName);
      labels.push({ at: scaled(up, GLOBE_RADIUS + tall + 0.045), text: name ?? count.toLocaleString(), small: name ? count.toLocaleString() : undefined, big: true, desk: t >= 4, facing: up });
    }
  });
  for (const [name, lat, lon] of CONTINENTS) labels.push({ at: onGlobe(lat, lon, GLOBE_RADIUS + 0.01), text: name, region: true, facing: onGlobe(lat, lon, 1) });

  // The photos with no place go round the globe in a ring, oldest first, seen from the camera at rest a little from
  // above and turned a little, so that it reads as an orbit: its near side passes in front of the globe, low.
  const { yaw, pitch } = facingPhotos(towers), roll = 0.18, open = 0.52;
  const toward: Vec = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
  const right0: Vec = [Math.cos(yaw), 0, -Math.sin(yaw)], up0: Vec = [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)];
  const right = plus(scaled(right0, Math.cos(roll)), scaled(up0, Math.sin(roll))), up = plus(scaled(up0, Math.cos(roll)), scaled(right0, -Math.sin(roll)));
  const across = plus(scaled(toward, Math.cos(open)), scaled(up, -Math.sin(open))), normal = plus(scaled(up, Math.cos(open)), scaled(toward, Math.sin(open)));
  // A bigger ring of photos is a wider band, so that they do not pile up.
  const spread = Math.min(ORBIT_SPREAD, Math.max(0.045, unplaced.length * 1.1e-5));
  unplaced.forEach((i, k) => {
    const a = (k / unplaced.length) * TAU, r = ORBIT + hash(i, 6) * spread, off = (hash(i, 7) - 0.5) * (0.014 + spread * 0.2);
    positions.set(plus(scaled(right, r * Math.cos(a)), scaled(across, r * Math.sin(a)), scaled(normal, off)), i * 3);
  });
  // Its name sits above the ring's right end and ends there, so that on a narrow screen it stays on it.
  if (unplaced.length > 0) labels.push({ at: plus(scaled(right, ORBIT + spread), scaled(up, 0.1)), text: "No location", small: unplaced.length.toLocaleString(), big: true, end: true });

  for (let j = 0; j < L; j++) positions.set(onGlobe(dots.lat[j]!, dots.lon[j]!, GLOBE_RADIUS), (n + j) * 3);
  return { positions, labels, camera: { yaw, pitch, fit: ORBIT + spread + 0.06, target: [0, 0, 0], spin: 0.02 }, solid: GLOBE_RADIUS };
}

// ---- Colour ----------------------------------------------------------------------------------------------------------------

/** A colour (0..1 each) as hue, strength and lightness, each 0..1. */
export function hsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

export function colour(input: LayoutInput): Layout {
  const n = input.taken.length, L = guideCount(), positions = new Float32Array((n + L) * 3), labels: Label[] = [], colours = input.colours;
  for (let i = 0; i < n; i++) {
    const [h, s, l] = colours ? hsl(colours[i * 3]! / 255, colours[i * 3 + 1]! / 255, colours[i * 3 + 2]! / 255) : [0, 0, 0.5];
    // A grey has no hue to place it by: it stands in the column up the middle.
    const r = s < 0.09 ? hash(i, 11) * 0.05 : 0.08 + 0.92 * Math.pow(Math.min(1, s * (0.85 + hash(i, 9) * 0.3)), 0.62), a = TAU * (h + (hash(i, 8) - 0.5) * 0.02);
    positions[i * 3] = r * Math.sin(a); positions[i * 3 + 1] = (Math.min(1, Math.max(0, l + (hash(i, 10) - 0.5) * 0.06)) - 0.5) * 1.3; positions[i * 3 + 2] = -r * Math.cos(a);
  }
  for (let j = 0; j < L; j++) {
    const { k, of } = shapeDot(j, L), q = (n + j) * 3, u = k / of;
    if (u < 0.3) { positions[q] = 0; positions[q + 1] = (u / 0.3 - 0.5) * 1.5; positions[q + 2] = 0; }
    else { const a = ((u - 0.3) / 0.7) * TAU; positions[q] = 1.06 * Math.sin(a); positions[q + 1] = 0; positions[q + 2] = -1.06 * Math.cos(a); }
  }
  for (const [name, h] of [["RED", 0], ["ORANGE", 0.08], ["YELLOW", 0.16], ["GREEN", 0.33], ["CYAN", 0.5], ["BLUE", 0.62], ["VIOLET", 0.76], ["PINK", 0.9]] as const) {
    const a = TAU * h;
    labels.push({ at: [1.17 * Math.sin(a), 0, -1.17 * Math.cos(a)], text: name });
  }
  labels.push({ at: [0, 0.84, 0], text: "WHITE" }, { at: [0, -0.84, 0], text: "BLACK" });
  return { positions, labels, camera: { yaw: 0.5, pitch: 0.34, fit: 1.2, target: [0, 0, 0], spin: 0.03 } };
}

export const LAYOUTS: Record<Arrangement, (input: LayoutInput) => Layout> = { rings, globe, colour };
