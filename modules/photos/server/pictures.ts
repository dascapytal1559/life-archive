// The PhotoPictures service the photos module offers (../services.ts): the day reconcile's way to his camera roll
// (modules/reconcile/). The photos of a span as the server holds them (facts, and where the archive's own pages fetch
// each one's small picture), their small pictures themselves from memory, which photos the library no longer holds,
// and the days a later load gained photos of his own on. Never one of his Hidden album (sensitive): the facts leave it out, and no
// picture of it is answered. Every picture answered is kept in the trail of content reads as the asker's, before it is
// answered; nothing is written to a file.

import { Effect, Layer, Queue, Stream } from "effect";
import type { ModuleLive } from "life-archive/sdk/server.ts";
import { PhotoPictures, type DayPhoto, type Picture } from "../services.ts";
import { thumbPath } from "../wire.ts";
import { libraryLoadable, type PhotoMemory } from "./memory.ts";

/** What the trail of content reads calls a job's look at his small pictures, as the page's are (http.ts). */
export const SMALL_READ = "photos-small";

/** The photos of [from, to) that `memory` shows, oldest first, never a hidden one; null while nothing is loaded. */
export function photosBetween(memory: PhotoMemory, from: number, to: number): DayPhoto[] | null {
  const loaded = memory.loaded();
  if (!loaded) {
    memory.requestPictures();
    return null;
  }
  return loaded.photos.flatMap((photo, slot) =>
    photo.hidden || photo.taken < from || photo.taken >= to
      ? []
      : [{ id: photo.uuid, taken: photo.taken, zone: photo.zone, lat: photo.lat, lng: photo.lon, place: photo.place, kind: photo.kind, own: photo.own, savedBy: photo.from, thumb: thumbPath(slot, loaded.version) }],
  ).sort((a, b) => a.taken - b.taken || a.id.localeCompare(b.id));
}

/**
 * The small pictures of `ids` that `memory` holds, none of a hidden photo, each kept in `trail` as `reader`'s first;
 * none at all while memory withholds them (memory.ts's picturesWithheld: Photos keeps the archive out, or its last good
 * load is old).
 */
export async function picturesOf(memory: PhotoMemory, trail: ModuleLive["contentLog"], ids: readonly string[], reader: string): Promise<Map<string, Picture>> {
  const found = new Map<string, Picture>();
  const loaded = memory.loaded();
  if (!loaded) {
    memory.requestPictures();
    return found;
  }
  if (memory.picturesWithheld() !== null) return found;
  const slots = [...new Set(ids)].flatMap((id) => {
    const slot = memory.slotOf(id, loaded);
    return slot === null || loaded.photos[slot]!.hidden ? [] : [{ id, slot }];
  });
  if (slots.length === 0) return found;
  trail.record({ surface: "job", reader, what: SMALL_READ, scope: { pictures: slots.length } });
  for (const { id, slot } of slots) {
    // A load that replaced the library meanwhile: its slots name other photos, so nothing more is answered.
    if (memory.loaded() !== loaded) break;
    const picture = await memory.thumb(slot, loaded);
    if (picture) found.set(id, { data: picture, type: "image/jpeg" });
  }
  return found;
}

/** The service over `memory`, its reads kept in `trail`, on `platform` (this server's unless a test's). */
export const photoPicturesLayer = (memory: PhotoMemory, trail: ModuleLive["contentLog"], platform: NodeJS.Platform = process.platform): Layer.Layer<PhotoPictures> =>
  Layer.succeed(PhotoPictures, {
    canLoad: Effect.sync(() => libraryLoadable(memory, platform)),
    between: (from, to) => Effect.sync(() => photosBetween(memory, from, to)),
    pictures: (ids, reader) => Effect.promise(() => picturesOf(memory, trail, ids, reader)),
    missing: (ids) =>
      Effect.sync(() => {
        const held = memory.librarySize();
        return held === null ? null : { held, missing: ids.filter((id) => memory.inLibrary(id) === false) };
      }),
    changes: Stream.callback<readonly string[]>(
      (queue) =>
        Effect.acquireRelease(
          Effect.sync(() => memory.watchDays((days) => { Queue.offerUnsafe(queue, days); })),
          (stop) => Effect.sync(stop),
        ),
    ),
  });
