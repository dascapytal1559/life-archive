// The made-up day of the testing data: a few painted photographs (nobody's, like the rest of the made-up library,
// ./madeUp.ts) taken over the day before the testing server starts, which the day reconcile's testing data runs over
// (modules/reconcile/fixtures/madeUpDay.ts says, with stand-ins for the archive's AI, what each shows): a dinner of three
// photos the logbook's made-up "Dinner" tells of (modules/logbook/fixtures/logbook.ts), a dessert taken beside it, a
// lunch the journal's made-up day tells of without naming its dish (modules/journal/fixtures/voiceJournal.ts), an
// afternoon snack nobody described, a receipt, one that is nothing in particular, and one taken during the exercise
// module's made-up morning run of that day (its fixtures/polar.ts's recentRuns: 06:41, 32 minutes). Each is known by its
// id, MADE_UP_DAY_ID and its place in MADE_UP_DAY_TIMES.
//
// Over a testing folder the server shows them with the made-up library (module.ts), so the reconcile, the Events page
// and the public demo show a day as it is worked, and no picture of anyone's is needed for it.

import { addDays, calendarDayOf, wallClock } from "life-archive/sdk/server.ts";
import sharp from "sharp";
import type { LoadedPhoto, PhotoMemory } from "../server/memory.ts";
import { TILE_BYTES } from "../wire.ts";
import { madeUpLibrary, paintTile, sceneSvg } from "./madeUp.ts";

/** When each photo of the made-up day was taken that day (HH:MM; before 06:00 is the small hours after it). */
export const MADE_UP_DAY_TIMES: readonly string[] = ["10:05", "12:40", "16:20", "19:05", "19:08", "19:12", "19:45", "06:55", "15:40"];

/** The id of the made-up day's photo at `at` in MADE_UP_DAY_TIMES. */
export const MADE_UP_DAY_ID = (at: number): string => `MADE-UP-DAY-${String(at).padStart(2, "0")}`;

/** The made-up day: the archive's day before `now`'s. */
export const madeUpDayOf = (now: number): string => addDays(calendarDayOf(now), -1);

/** The made-up library of `count` photographs and the made-up day's, as the testing server shows them. */
export function showMadeUpWithDay(memory: PhotoMemory, count: number, colour: boolean, now = Date.now()): void {
  const library = madeUpLibrary(count);
  const day = madeUpDayOf(now);
  // Each photo named by its place in MADE_UP_DAY_TIMES, and shown in the order taken, as a load shows a library.
  const made = MADE_UP_DAY_TIMES.map((time, i) => {
    const [hour] = time.split(":").map(Number) as [number];
    const photo: LoadedPhoto = {
      uuid: MADE_UP_DAY_ID(i), taken: wallClock(hour < 6 ? addDays(day, 1) : day, time), zone: 720,
      lat: -41.29, lon: 174.78, kind: "photo", width: 4032, height: 3024, favourite: false, place: "Wellington", camera: "iPhone 12 mini", from: null, hidden: false, own: true,
    };
    return { photo, seed: 900_000 + i };
  }).sort((a, b) => a.photo.taken - b.photo.taken);
  const extra = made.map((one) => one.photo);
  const seeds = made.map((one) => one.seed);
  const tiles = Buffer.alloc(extra.length * TILE_BYTES);
  seeds.forEach((seed, i) => paintTile(seed, tiles, i * TILE_BYTES));
  const base = library.photos.length;
  memory.show({
    source: "made-up", loadedAt: now, leftOut: { screenshots: 0, savedByChat: 0, savedBySocial: 0, hidden: 0, videos: 0, noThumbnail: 0 },
    photos: [...library.photos, ...extra], keys: [...library.photos, ...extra].map((photo) => photo.uuid),
    tiles: [...library.tiles, ...extra.map((_, i) => tiles.subarray(i * TILE_BYTES, (i + 1) * TILE_BYTES))],
    thumbs: [...library.photos, ...extra].map(() => null),
    paint: (slot, edge) => (slot < base ? library.paint(slot, edge) : sharp(Buffer.from(sceneSvg(seeds[slot - base]!, edge, Math.round(edge * 0.75)))).jpeg({ quality: 80 }).toBuffer()),
    colour,
  });
}
