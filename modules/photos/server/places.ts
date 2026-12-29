// The PhotoPlaces service the photos module offers (../services.ts): when and where each of his own photographs was
// taken, and the library's own words for where (its moment's title), from the last load held in memory, facts alone and
// never a picture. His own (rules.ts's ownPhoto: not a screenshot, nor saved by a chat or social app, nor hidden), which
// have a place. The plans module reads it to say whether a plan on his calendar happened where it said, and to find the
// place a plan names by its words near where he was (modules/plans/).

import { Effect, Layer } from "effect";
import { PhotoPlaces, type PlacedPhoto } from "../services.ts";
import { libraryLoadable, type PhotoMemory } from "./memory.ts";

/** His own photographs taken in [from, to) with a place, oldest first, of what `memory` holds; null while nothing is loaded. */
export function placedBetween(memory: PhotoMemory, from: number, to: number): PlacedPhoto[] | null {
  const loaded = memory.loaded();
  if (loaded) {
    return loaded.photos.flatMap((photo) => (photo.own && photo.lat !== null && photo.lon !== null && photo.taken >= from && photo.taken < to ? [{ taken: photo.taken, lat: photo.lat, lng: photo.lon, place: photo.place }] : []));
  }
  const placed = memory.placed();
  if (!placed) return null;
  return placed.filter((photo) => photo.taken >= from && photo.taken < to);
}

/** The service over `memory`, on `platform` (this server's unless a test's). */
export const photoPlacesLayer = (memory: PhotoMemory, platform: NodeJS.Platform = process.platform): Layer.Layer<PhotoPlaces> =>
  Layer.succeed(PhotoPlaces, {
    canLoad: Effect.sync(() => libraryLoadable(memory, platform)),
    between: (from, to) => Effect.sync(() => placedBetween(memory, from, to)),
  });
