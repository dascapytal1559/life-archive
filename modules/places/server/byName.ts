// The places about a point that some words name, read from the open places list kept on his Mac (overture.ts): what the
// plans ask to find a plan's venue near where he was (../services.ts's PlacesByName). The list holds every shop and
// service of a street, so words that name a kind of place or a part of town would name something wherever he was. So
// words name a place only when:
//
//   - they are its whole name; or
//   - its name holds them in order ("Rileys Mill" in "Riley's Mill Bar"), and they are no street ("Sample Street"
//     is not "Sample Street Dental") and no word for what it is ("dentist" is not "Sampletown Dentist"); a word by
//     itself only when the name begins with it ("Lampworks" is "Lampworks Studio", not "The Old Lampworks").
//
// The name of a suburb or town names no place here, not even a business called just that.

import { Effect, Layer } from "life-archive/sdk/server.ts";
import { PlacesByName, type ListedPlace } from "../services.ts";
import { plain } from "./names.ts";
import type { OvertureCopy } from "./overture.ts";

/** The words a street's name ends in, and their short forms. */
const STREETS = new Set([
  "street", "st", "road", "rd", "lane", "ln", "avenue", "ave", "drive", "dr", "parade", "pde", "highway", "hwy", "boulevard", "blvd", "place", "pl", "court", "ct",
  "crescent", "cres", "terrace", "tce", "way", "close", "grove", "gr", "esplanade", "quay",
]);

const METRES_PER_DEGREE = 111_320;

/** How far apart two points a few hundred metres from each other are, in metres. */
const metresApart = (lat1: number, lng1: number, lat2: number, lng2: number): number =>
  Math.hypot((lat2 - lat1) * METRES_PER_DEGREE, (lng2 - lng1) * METRES_PER_DEGREE * Math.cos((lat1 * Math.PI) / 180));

/** The places of `copy` within `withinM` metres of `at` that `words` name (see the top), the nearest first. */
export function calledNear(copy: OvertureCopy, words: string, at: { lat: number; lng: number }, withinM: number): ListedPlace[] {
  const said = plain(words);
  if (said === "" || copy.isLocality(said)) return [];
  const dLat = withinM / METRES_PER_DEGREE;
  const dLng = dLat / Math.max(0.01, Math.cos((at.lat * Math.PI) / 180));
  const one = !said.includes(" ");
  const street = STREETS.has(said.split(" ").at(-1)!);
  return copy
    .phraseIn(said, [at.lng - dLng, at.lat - dLat, at.lng + dLng, at.lat + dLat])
    .map((place) => ({ place, name: plain(place.name), metres: metresApart(at.lat, at.lng, place.pin[0], place.pin[1]) }))
    .filter(({ place, name, metres }) => {
      if (metres > withinM) return false;
      if (name === said) return true;
      if (street || (one && !name.startsWith(`${said} `))) return false;
      return place.category === null || !` ${plain(place.category)} `.includes(` ${said} `);
    })
    .sort((a, b) => a.metres - b.metres)
    .map(({ place, name }) => ({ id: place.id, name: place.name, what: place.category?.replace(/_/g, " ") ?? null, lat: place.pin[0], lng: place.pin[1], exact: name === said }));
}

/** The service over the list kept on this Mac. */
export const placesByNameLayer = (copy: OvertureCopy): Layer.Layer<PlacesByName> =>
  Layer.succeed(PlacesByName, { near: (words, at, withinM) => Effect.sync(() => calledNear(copy, words, at, withinM)) });
