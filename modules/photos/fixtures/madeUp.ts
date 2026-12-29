// The made-up library of the testing data: photographs that are nobody's, each a small painted scene (a sky, a sun,
// two ridges, a ground) worked out from its number alone, with made-up facts (a time, a city's place, a camera). It
// stands in for a Photos library wherever the page is tried or tested, so no real picture is ever needed for either,
// and it is the only library a demo could ever show.
//
// A scene is painted twice from the one description: as a tile, pixel by pixel in plain arithmetic, and as an SVG at
// any size (a small picture, or the "full size" one), which sharp draws when it is asked for.
//
// `npm run testing-data` writes only a marker saying how many (MADE_UP_FILE, in the module's folder of the testing
// folder); the server paints them into its memory as it starts over that folder (module.ts's work).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { TILE, TILE_BYTES, type PhotoKind } from "../wire.ts";
import type { LoadedPhoto, PhotoMemory } from "../server/memory.ts";

/** The marker `npm run testing-data` leaves in the module's folder: how many made-up photographs the server paints. */
export const MADE_UP_FILE = "made-up.json";

type Rgb = readonly [number, number, number];

/** A seeded source of numbers in [0, 1): the same seed, the same library. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a scene is made of, each colour and place worked out from its seed. */
interface Scene {
  readonly skyTop: Rgb;
  readonly skyBottom: Rgb;
  readonly groundTop: Rgb;
  readonly groundBottom: Rgb;
  /** Where the sky meets the ground, 0 (top) to 1. */
  readonly horizon: number;
  readonly sun: { readonly x: number; readonly y: number; readonly r: number; readonly colour: Rgb } | null;
  readonly ridges: ReadonlyArray<{ readonly base: number; readonly amp: number; readonly a: number; readonly f: number; readonly colour: Rgb }>;
}

// Moods: a sky (top, bottom), a far and a near ridge, a ground (top, bottom).
const MOODS: ReadonlyArray<readonly [Rgb, Rgb, Rgb, Rgb, Rgb, Rgb]> = [
  [[46, 132, 214], [176, 220, 246], [96, 138, 170], [58, 110, 84], [70, 160, 190], [30, 96, 150]], // a clear day by water
  [[240, 150, 70], [252, 224, 150], [150, 96, 90], [70, 50, 70], [222, 150, 100], [90, 60, 80]], // golden hour
  [[70, 50, 120], [240, 130, 110], [60, 40, 80], [26, 20, 40], [40, 30, 60], [14, 12, 26]], // dusk
  [[150, 160, 170], [206, 212, 218], [120, 130, 138], [80, 92, 96], [110, 122, 120], [70, 80, 78]], // overcast
  [[120, 190, 120], [214, 236, 180], [60, 130, 70], [30, 84, 46], [90, 150, 70], [40, 90, 44]], // among trees
  [[60, 140, 220], [200, 226, 248], [232, 240, 248], [250, 252, 255], [246, 249, 253], [208, 222, 240]], // snow
  [[230, 180, 110], [250, 226, 170], [200, 140, 90], [170, 104, 64], [224, 180, 120], [186, 132, 80]], // sand
  [[12, 16, 40], [50, 40, 90], [24, 26, 54], [10, 12, 26], [30, 30, 50], [8, 8, 16]], // a city at night
  [[230, 90, 140], [250, 200, 120], [120, 60, 110], [50, 30, 70], [200, 110, 120], [70, 40, 80]], // a pink evening
];

function sceneOf(seed: number): Scene {
  const r = rng(7919 * (seed + 1)), mood = MOODS[Math.floor(r() * MOODS.length)]!;
  const tint = (colour: Rgb): Rgb => colour.map((v) => Math.max(0, Math.min(255, Math.round(v + (r() - 0.5) * 26)))) as unknown as Rgb;
  const horizon = 0.5 + r() * 0.22;
  return {
    skyTop: tint(mood[0]), skyBottom: tint(mood[1]), groundTop: tint(mood[4]), groundBottom: tint(mood[5]), horizon,
    sun: r() < 0.6 ? { x: 0.15 + r() * 0.7, y: horizon * (0.2 + r() * 0.6), r: 0.04 + r() * 0.05, colour: [255, 246, 214] } : null,
    ridges: [
      { base: horizon - 0.02, amp: 0.1 + r() * 0.1, a: r() * 9, f: 3 + r() * 5, colour: tint(mood[2]) },
      { base: horizon + 0.08, amp: 0.05 + r() * 0.07, a: r() * 9, f: 4 + r() * 6, colour: tint(mood[3]) },
    ],
  };
}

const ridgeAt = (ridge: Scene["ridges"][number], u: number) => ridge.base - ridge.amp * (0.6 * Math.sin(ridge.a + u * ridge.f) + 0.4 * Math.sin(2.3 * ridge.a + u * ridge.f * 2.7));
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Scene `seed` as a tile: TILE pixels square, raw RGB, written into `into` at `at`. */
export function paintTile(seed: number, into: Uint8Array, at = 0): void {
  const scene = sceneOf(seed);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const u = (x + 0.5) / TILE, v = (y + 0.5) / TILE;
      let colour = v < scene.horizon ? mix(scene.skyTop, scene.skyBottom, v / scene.horizon) : mix(scene.groundTop, scene.groundBottom, (v - scene.horizon) / (1 - scene.horizon));
      if (scene.sun && v < scene.horizon && Math.hypot(u - scene.sun.x, v - scene.sun.y) < scene.sun.r) colour = scene.sun.colour;
      // The far ridge stands against the sky; the near one runs down into the ground.
      if (v > ridgeAt(scene.ridges[0]!, u) && v < scene.horizon + 0.03) colour = scene.ridges[0]!.colour;
      if (v > ridgeAt(scene.ridges[1]!, u) && v < scene.horizon + 0.16) colour = scene.ridges[1]!.colour;
      const i = at + (y * TILE + x) * 3;
      into[i] = Math.round(colour[0]); into[i + 1] = Math.round(colour[1]); into[i + 2] = Math.round(colour[2]);
    }
  }
}

const css = (colour: Rgb) => `rgb(${colour.map((v) => Math.round(v)).join(",")})`;

/** Scene `seed` as an SVG `width` by `height`. */
export function sceneSvg(seed: number, width: number, height: number): string {
  const scene = sceneOf(seed), hy = scene.horizon * height;
  const ridge = (which: Scene["ridges"][number], foot: number) => {
    const points = Array.from({ length: 33 }, (_, i) => `${((i / 32) * width).toFixed(1)},${(ridgeAt(which, i / 32) * height).toFixed(1)}`);
    return `<polygon points="0,${foot} ${points.join(" ")} ${width},${foot}" fill="${css(which.colour)}"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${css(scene.skyTop)}"/><stop offset="1" stop-color="${css(scene.skyBottom)}"/></linearGradient>
      <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${css(scene.groundTop)}"/><stop offset="1" stop-color="${css(scene.groundBottom)}"/></linearGradient>
    </defs>
    <rect width="${width}" height="${hy + 1}" fill="url(#sky)"/>
    <rect y="${hy}" width="${width}" height="${height - hy}" fill="url(#ground)"/>
    ${scene.sun ? `<circle cx="${scene.sun.x * width}" cy="${scene.sun.y * height}" r="${scene.sun.r * width}" fill="${css(scene.sun.colour)}"/>` : ""}
    ${ridge(scene.ridges[0]!, (scene.horizon + 0.03) * height)}
    ${ridge(scene.ridges[1]!, (scene.horizon + 0.16) * height)}
  </svg>`;
}

// Cities the made-up owner has been to (public places), the first their home.
const CITIES: ReadonlyArray<readonly [string, number, number]> = [
  ["Wellington", -41.29, 174.78], ["Queenstown", -45.03, 168.66], ["Auckland", -36.85, 174.76], ["Hobart", -42.88, 147.33], ["Sydney", -33.87, 151.21],
  ["Tokyo", 35.68, 139.69], ["Kyoto", 35.01, 135.77], ["Hanoi", 21.03, 105.85], ["Ubud", -8.51, 115.26], ["Lisbon", 38.72, -9.14],
  ["Reykjavik", 64.15, -21.94], ["Vancouver", 49.28, -123.12], ["Nairobi", -1.29, 36.82], ["Toronto", 43.65, -79.38], ["Lima", -12.05, -77.04],
];
const CAMERAS = ["iPhone 12 mini", "iPhone XS", "iPhone SE", "ILCE-6000"] as const;
const DAY = 86_400_000;

/** `count` made-up photographs, oldest first: their facts, their tiles, and how one is painted at a size. */
export function madeUpLibrary(count: number, seed = 20261116): { photos: LoadedPhoto[]; tiles: Buffer[]; paint: (slot: number, edge: number) => Promise<Buffer> } {
  const r = rng(seed), first = Date.UTC(2012, 2, 1), last = Date.UTC(2026, 10, 15);
  // A few trips, each a run of days somewhere else with many photographs; the rest at home.
  const trips = Array.from({ length: 14 }, () => ({ at: first + r() * (last - first), days: 4 + Math.floor(r() * 10), city: 1 + Math.floor(r() * (CITIES.length - 1)) }));
  const made = Array.from({ length: count }, (_, i) => {
    const onTrip = r() < 0.42 ? trips[Math.floor(r() * trips.length)]! : null;
    // More photographs in the later years, as a real library has.
    const taken = onTrip ? onTrip.at + r() * onTrip.days * DAY : first + Math.pow(r(), 0.6) * (last - first);
    const city = CITIES[onTrip ? onTrip.city : 0]!, placed = r() < 0.8, tall = r() < 0.66, kind: PhotoKind = r() < 0.1 ? "video" : r() < 0.3 ? "live" : "photo";
    return {
      seed: i,
      tall,
      photo: {
        uuid: `MADE-UP-${String(i).padStart(6, "0")}`, taken: Math.round(taken), zone: 720,
        lat: placed ? city[1] + (r() - 0.5) * 0.3 : null, lon: placed ? city[2] + (r() - 0.5) * 0.4 : null,
        kind, width: tall ? 3024 : 4032, height: tall ? 4032 : 3024, favourite: r() < 0.01,
        place: placed ? city[0] : null, camera: CAMERAS[Math.floor(r() * r() * CAMERAS.length)]!, from: r() < 0.03 ? "AirDrop" : null, hidden: false, own: true,
      } satisfies LoadedPhoto,
    };
  }).sort((a, b) => a.photo.taken - b.photo.taken);
  // One buffer for them all, each tile a view of its part.
  const all = Buffer.alloc(count * TILE_BYTES);
  made.forEach((one, slot) => paintTile(one.seed, all, slot * TILE_BYTES));
  const tiles = made.map((_, slot) => all.subarray(slot * TILE_BYTES, (slot + 1) * TILE_BYTES));
  const paint = (slot: number, edge: number) => {
    const one = made[slot]!, width = one.tall ? Math.round(edge * 0.75) : edge, height = one.tall ? edge : Math.round(edge * 0.75);
    return sharp(Buffer.from(sceneSvg(one.seed, width, height))).jpeg({ quality: 80 }).toBuffer();
  };
  return { photos: made.map((one) => one.photo), tiles, paint };
}

/** Shows `count` made-up photographs in `memory`. */
export function showMadeUp(memory: PhotoMemory, count: number, colour = true, now = Date.now()): void {
  const library = madeUpLibrary(count);
  memory.show({ source: "made-up", loadedAt: now, leftOut: { screenshots: 0, savedByChat: 0, savedBySocial: 0, hidden: 0, videos: 0, noThumbnail: 0 }, photos: library.photos, keys: library.photos.map((photo) => photo.uuid), tiles: library.tiles, thumbs: library.photos.map(() => null), paint: library.paint, colour });
}

/** Leaves the marker in the testing folder `dataDir`: the server over it paints `count` made-up photographs as it starts. */
export async function writeMadeUpPhotos(dataDir: string, count: number): Promise<void> {
  const folder = join(dataDir, "modules", "photos");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, MADE_UP_FILE), `${JSON.stringify({ photos: count })}\n`);
}

/** How many made-up photographs the folder's marker asks for; null when it has none (any archive but a testing one). */
export async function madeUpCount(dataDir: string): Promise<number | null> {
  try {
    const said = JSON.parse(await readFile(join(dataDir, "modules", "photos", MADE_UP_FILE), "utf8")) as { photos?: unknown };
    return Number.isInteger(said.photos) && (said.photos as number) > 0 ? Math.min(said.photos as number, 30_000) : null;
  } catch {
    return null;
  }
}
