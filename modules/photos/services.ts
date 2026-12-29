// The services the photos module offers and asks for (docs/modules.md, "The seams"), each a tag made by its key with the
// SDK's serviceKey, so it is the same service as the other side's tag of that key.
//
// It offers three, and asks for none:
//
//   PhotoLibraryNames  the library's items by their original files' names (server/names.ts): when each was taken, its
//                      clock and its original's size, facts alone, never a picture. What the attached photos module
//                      (modules/entry-photos/) times a photo by when the file the owner sent lost its EXIF on the way (a
//                      chat app's upload) but kept its name; that module keeps its own copy of the shape, held to this
//                      one by the shipped set's tests (shipped/modules/entry-photos/services.test.ts).
//   PhotoPlaces        when and where each of his own photographs was taken (server/places.ts): facts alone, never a
//                      picture, of his own (not a screenshot, nor saved by a chat or social app, nor hidden) that have a
//                      place. What the plans module reads to say whether a plan on his calendar happened where it said
//                      (modules/plans/), its own copy held to this one by the shipped set's tests
//                      (shipped/modules/plans/services.test.ts).
//   PhotoPictures      the photos of a span with their facts, their small pictures from memory (each read kept in the
//                      trail as the asker's), which the library no longer holds, and the days a later load gained photos
//                      on (server/pictures.ts); never one of his Hidden album. What the day reconcile looks at
//                      (modules/reconcile/), its own copy held to this one (shipped/modules/reconcile/services.test.ts).

import type { Stream } from "effect";
import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/** An item of the library as PhotoLibraryNames tells of it: facts alone. */
export interface NamedLibraryItem {
  /** When it was taken, ms since 1970. */
  readonly taken: number;
  /** Its own clock, minutes east of UTC, when the library kept one. */
  readonly zone: number | null;
  /** Its original file's size in bytes, when the library kept one. */
  readonly bytes: number | null;
}

/** The library's items by their original files' names, for another module. */
export class PhotoLibraryNames extends serviceKey<PhotoLibraryNames, {
  /**
   * The items whose original file has `name` but for its extension, in any case ("IMG_0412.jpg" finds IMG_0412.HEIC
   * and IMG_0412.MOV), oldest first; null while no library is loaded (none read yet since the server started, or a
   * made-up one).
   */
  readonly named: (name: string) => Effect.Effect<readonly NamedLibraryItem[] | null>;
  /** Once as it is run while a library is loaded, then once each time a load changes the names held: when to look again. */
  readonly changes: Stream.Stream<void>;
}>()("life-archive/PhotoLibraryNames") {}

/** One of his own photographs as another module reads it: when it was taken and where, never a picture. */
export interface PlacedPhoto {
  readonly taken: number;
  readonly lat: number;
  readonly lng: number;
  /** The library's own words for where it was taken (its moment's title), or null. */
  readonly place: string | null;
}

/** When and where his own photographs were taken, for another module. */
export class PhotoPlaces extends serviceKey<PhotoPlaces, {
  /**
   * Whether a library can ever be loaded on this machine: false off a Mac, which has no Photos to read, unless the
   * made-up library is painted; so an asker need not wait for a load that never comes.
   */
  readonly canLoad: Effect.Effect<boolean>;
  /** His own photographs taken in [from, to) that have a place, oldest first; null while no library is loaded. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly PlacedPhoto[] | null>;
}>()("life-archive/PhotoPlaces") {}

/**
 * A small picture held in memory: its bytes and their type, as the day reconcile's look hands it to the models on the
 * archive's own machine (modules/reconcile/server/look.ts), so no file of one is ever written.
 */
export interface Picture {
  readonly data: Uint8Array;
  readonly type: "image/jpeg" | "image/png" | "image/webp";
}

/** A photo of a span as PhotoPictures tells of it: its facts, and where the archive's own pages fetch its small picture. */
export interface DayPhoto {
  /** Its id in Photos. */
  readonly id: string;
  /** When it was taken, ms since 1970. */
  readonly taken: number;
  /** Its own clock, minutes east of UTC, when it kept one. */
  readonly zone: number | null;
  readonly lat: number | null;
  readonly lng: number | null;
  /** The library's own name for where it was taken, or null. */
  readonly place: string | null;
  readonly kind: "photo" | "video" | "live";
  /** Whether it is one of his own photographs: not a screenshot, nor saved by a chat or social app (its place is where he was). */
  readonly own: boolean;
  /** The app that saved it when it was not the camera (AirDrop, an app's name), or null. */
  readonly savedBy: string | null;
  /** Where the archive's own pages fetch its small picture while this load is shown (the photos module's route, which keeps each look in the trail). */
  readonly thumb: string;
}

/** His camera roll's photos and their small pictures, for another module: never one of his Hidden album. */
export class PhotoPictures extends serviceKey<PhotoPictures, {
  /**
   * Whether a library can ever be loaded on this machine: false off a Mac, which has no Photos to read, unless the
   * made-up library is painted; so an asker need not wait for a load that never comes.
   */
  readonly canLoad: Effect.Effect<boolean>;
  /** The photos taken in [from, to) the server holds, oldest first, none hidden; null while no library is loaded. */
  readonly between: (from: number, to: number) => Effect.Effect<readonly DayPhoto[] | null>;
  /** The small pictures (JPEGs, at most 288 px) of the photos `ids` the server holds, none hidden, by id, none at all while the photos module withholds them (Photos keeps it out, or its last good load is old); their read kept in the trail as `reader`'s. */
  readonly pictures: (ids: readonly string[], reader: string) => Effect.Effect<ReadonlyMap<string, Picture>>;
  /**
   * Which of `ids` the library of the last load no longer holds (deleted, or in Recently Deleted), and how many items it
   * holds; null while no load of a library is held (none since the server started, or the made-up library).
   */
  readonly missing: (ids: readonly string[]) => Effect.Effect<{ readonly held: number; readonly missing: readonly string[] } | null>;
  /**
   * Each later load that changes the library, from now on: the days (the archive's, 06:00 to 06:00) it gained photos of
   * his own on (a photo iCloud brought late, or one he unhid; never a screenshot or what an app saved; none for a load
   * that only took some away), and both days of each photo of his own whose date he changed.
   */
  readonly changes: Stream.Stream<readonly string[]>;
}>()("life-archive/PhotoPictures") {}
