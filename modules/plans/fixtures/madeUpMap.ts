// The made-up map a testing archive looks a plan's venue up on (../server/lookup.ts), in place of OpenStreetMap's, so a
// testing server never asks the real one: the made-up town of Sampletown (the location history's fixtures/timeline.ts)
// as a suburb, and its venues where the made-up days have him (its park, its market hall, the dentist across town).
// The module looks up on it over any testing folder (module.ts), known by the core's own mark that all in it is made up
// (TESTING_MARK), which `npm run testing-data` writes first into every folder it makes, an older one's too: a module is
// handed the archive's folder, so it reads that mark there, and needs no marker of its own a folder could lack.
//
// Made up, as everything in a fixture must be: never a real place.

import { lstatSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "life-archive/sdk/server.ts";
import type { MapPlace, PlaceMap } from "../server/lookup.ts";
import { names } from "../server/places.ts";

/**
 * The core's mark of a testing folder, at its top (server/dataHome.ts's TESTING_MARK, which the SDK does not hand on):
 * the same name, or a testing server would ask the real map, which shipped/modules/plans/fixtures/madeUpMap.test.ts holds.
 */
export const TESTING_MARK = "testing-data.json";

/** A made-up place on the made-up map, its box `across` metres each way about its middle. */
export function madeUpPlace(id: string, name: string, kind: { category: string; type: string; addressType: string }, [lat, lng]: [number, number], across = 100): MapPlace {
  const dLat = across / 2 / 111_320;
  const dLng = across / 2 / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { id, name, names: [], ...kind, lat, lng, box: { south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng }, houseNumber: null, road: null };
}

/** The made-up town's places, as a map would answer them. */
export const MADE_UP_PLACES: readonly MapPlace[] = [
  madeUpPlace("relation/1", "Sampletown", { category: "boundary", type: "administrative", addressType: "suburb" }, [50.51, 10.5], 6000),
  madeUpPlace("way/2", "Sampletown Park", { category: "leisure", type: "park", addressType: "park" }, [50.5321, 10.4712], 300),
  madeUpPlace("node/3", "Market hall", { category: "amenity", type: "marketplace", addressType: "amenity" }, [50.4876, 10.5193], 60),
  madeUpPlace("node/4", "Sample Street Dental", { category: "amenity", type: "dentist", addressType: "amenity" }, [50.5105, 10.5302], 30),
];

/** A map that answers from `places` alone: each one inside the area searched that holds the words as whole words in its name. */
export const madeUpMap = (places: readonly MapPlace[] = MADE_UP_PLACES): PlaceMap => ({
  name: "the made-up map",
  search: (words, area) =>
    Effect.succeed(places.filter((place) => names(place.name, words.trim()) && place.lat >= area.south && place.lat <= area.north && place.lng >= area.west && place.lng <= area.east)),
  anywhere: (words) => Effect.succeed(places.filter((place) => names(place.name, words.trim()))),
});

/** The made-up map, when the archive's folder `dataDir` is a testing one by the core's mark (TESTING_MARK); else null. */
export const madeUpMapIn = (dataDir: string): PlaceMap | null => (lstatSync(join(dataDir, TESTING_MARK), { throwIfNoEntry: false })?.isFile() === true ? madeUpMap() : null);
