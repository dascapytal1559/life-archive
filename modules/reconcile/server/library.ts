// His photos as a run asks for them: the photos module's PhotoPictures, none while that module is off or no library can
// ever be loaded on this machine (off a Mac: the service's canLoad). With none, a run neither waits for a load nor keeps
// the day as run without pictures, so the 06:00 backstop does not run the day again each morning for a load that never
// comes: the day runs as with the photos module off.

import { Effect, Option } from "effect";
import { PhotoPictures, PhotoPlaces } from "../services.ts";

/** The photos module's PhotoPictures while a library can be loaded on this machine; none otherwise. */
export const photoLibrary: Effect.Effect<Option.Option<PhotoPictures["Service"]>> = Effect.gen(function* () {
  const photos = yield* Effect.serviceOption(PhotoPictures);
  return Option.isSome(photos) && !(yield* photos.value.canLoad) ? Option.none() : photos;
});

/** The photos module's PhotoPlaces while a library can be loaded on this machine; none otherwise. */
export const photoPlacesLibrary: Effect.Effect<Option.Option<PhotoPlaces["Service"]>> = Effect.gen(function* () {
  const places = yield* Effect.serviceOption(PhotoPlaces);
  return Option.isSome(places) && !(yield* places.value.canLoad) ? Option.none() : places;
});
