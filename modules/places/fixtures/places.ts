// The places' made-up data, for `npm run testing-data` and the tests: a made-up open places list for the made-up town of
// Sampletown (the location history's and the plans' made-up town), with two cafes of one name (one his already) and two bakeries of
// one name, to show a lookup that asks which, and what lies about the rests of the location history's made-up evening
// walk, to show a stop named and one that waits for his word; a place book of two places he has been to; and where two of the logbook's made-up entries happened (its coffee
// and its dinner, logbook entries 5 and 6: modules/logbook/fixtures/logbook.ts), so an entry's drawer shows a Where.
// Made up, as everything in a fixture must be: never a real place, and a Google id made up in Google's shape.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { addDays, calendarDayOf } from "life-archive/sdk/server.ts";
import { overtureFile, writeOverture, type OvertureRow } from "../server/overture.ts";
import { PlaceBook } from "../server/store.ts";

/** The made-up open list's release. */
export const MADE_UP_RELEASE = "2026-11-18.0";

const place = (id: string, name: string, category: string, locality: string, address: string, pin: [number, number]): OvertureRow => ({ id, name, category, locality, address, postcode: "0001", pin, closed: false });

/** The made-up open places list: Sampletown's venues. */
export const MADE_UP_OVERTURE: readonly OvertureRow[] = [
  place("made-up-0001", "Lantern Noodle Bar", "restaurant", "Sampletown", "Sample Street", [50.5121, 10.5032]),
  place("made-up-0002", "Corner Cafe", "cafe", "Sampletown", "Market Lane", [50.4881, 10.5188]),
  place("made-up-0003", "Corner Cafe", "cafe", "Otherville", "River Road", [50.4402, 10.6011]),
  place("made-up-0004", "Market hall", "marketplace", "Sampletown", "Market Lane", [50.4876, 10.5193]),
  place("made-up-0005", "Sampletown Park", "park", "Sampletown", "Park Road", [50.5321, 10.4712]),
  place("made-up-0006", "Riverside Bakery", "bakery", "Sampletown", "River Road", [50.5003, 10.5101]),
  place("made-up-0007", "Riverside Bakery", "bakery", "Otherville", "Mill Street", [50.4417, 10.6042]),
  // About the two rests of the location history's made-up evening walk (its fixtures/recorder.ts): one venue beside a
  // path where the phone kept a precise fix, and a street of them where it kept only a visit.
  place("made-up-0008", "Sample Hill Trail", "recreational_trail_or_path", "Sampletown", "Park Road", [50.51266, 10.48086]),
  place("made-up-0009", "Hilltop Kiosk", "cafe", "Sampletown", "Park Road", [50.51252, 10.48105]),
  place("made-up-0010", "Old Mill Bar", "bar", "Sampletown", "12 Example Street", [50.51418, 10.49958]),
  place("made-up-0011", "Mill Street Books", "books_music_and_video_store", "Sampletown", "14 Example Street", [50.51398, 10.49932]),
  place("made-up-0012", "Mill Pond", "lake", "Sampletown", "Example Street", [50.51446, 10.49903]),
];

/** Writes the made-up open list into the testing folder `folder`, and the made-up book and Wheres into the module's database `db`. */
export async function writeMadeUpPlaces(folder: string, db: DatabaseSync, now = Date.now()): Promise<void> {
  const file = overtureFile(folder);
  mkdirSync(dirname(file), { recursive: true });
  await writeOverture(file, { release: MADE_UP_RELEASE, boxes: [[10.3, 50.3, 10.7, 50.7]], at: now }, [MADE_UP_OVERTURE]);
  const book = new PlaceBook(db);
  const noodles = MADE_UP_OVERTURE[0]!;
  const bar = book.add(
    { name: noodles.name, area: noodles.locality, address: noodles.address, pin: noodles.pin, pinFrom: `Overture's open places list, release ${MADE_UP_RELEASE}`, kind: "venue", googlePlaceId: "ChIJmadeUpLanternNoodles", overtureId: noodles.id },
    "testing-data",
    now,
  );
  const cafe = MADE_UP_OVERTURE[1]!;
  const corner = book.add({ name: cafe.name, area: cafe.locality, address: cafe.address, pin: cafe.pin, pinFrom: `Overture's open places list, release ${MADE_UP_RELEASE}`, kind: "venue", googlePlaceId: null, overtureId: cafe.id }, "testing-data", now);
  const yesterday = addDays(calendarDayOf(now), -1);
  book.set({ module: "logbook", origin: "logbook", nativeId: "entry/6" }, yesterday, bar, { saidBy: "him", words: "dinner at the noodle bar on Sample Street" }, "testing-data", now);
  book.set({ module: "logbook", origin: "logbook", nativeId: "entry/5" }, yesterday, corner, { saidBy: "him", words: null }, "testing-data", now);
}
