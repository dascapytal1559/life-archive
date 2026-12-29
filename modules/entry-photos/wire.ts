// What both of the attached photos' halves share: the module's id and name, its routes and the shapes they answer.
// Neither half imports the other's files: the server half's are no page's to load.
//
//   GET  ENTRY_PHOTOS_API/day?day=YYYY-MM-DD                         -> PhotosAnswer: the photos of a day: those attached to
//                                                                       the day itself, and to each entry on it now (facts)
//   GET  ENTRY_PHOTOS_API/entry?module=&origin=&native_id=           -> PhotosAnswer: the photos attached to one entry (facts)
//   GET  ENTRY_PHOTOS_API/small/:photo                               -> a smaller version of the picture, JPEG (sensitive, logged)
//   GET  ENTRY_PHOTOS_API/full/:photo                                -> the original, byte for byte (sensitive, logged)
//
// Every route answers the archive's own pages alone; the pictures are never kept by a browser (no-store).

import { moduleApi, type EntryKey } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/, and the first word of every name of it another module could meet. */
export const ENTRY_PHOTOS = "entry-photos";

/** Its name as a person says it. */
export const ENTRY_PHOTOS_NAME = "Attached photos";

export const ENTRY_PHOTOS_API = moduleApi(ENTRY_PHOTOS);

/** What a photo is attached to: a day of his (its journal's day, 06:00 to 06:00), or an entry of the calendar by its key. */
export type PhotoTarget = { readonly day: string } | { readonly entry: EntryKey };

/** The entry a photo is attached to, as the calendar holds it now: its kind and when; null when it is no longer there. */
export interface EntryNow {
  kind: string;
  /** When it began, ms; for one with no time, its day's start. */
  at: number;
  /** Whether it has a time of its own (one with none is kept at its date's midnight). */
  timed: boolean;
  /** Its calendar day now (06:00 to 06:00). */
  day: string;
}

/** Where a photo's time came from: its file's EXIF, or Photos' record of the photo of its name (server/libraryTime.ts). */
export type TakenFrom = "exif" | "photos";

/** A photo as the page and the agents are told of it: never a pixel of it. */
export interface PhotoFacts {
  /** Its number. */
  id: number;
  /** The file's own name, as it came (or as he named it when he sent it). */
  name: string;
  /** His words for it ("breakfast"), as he gave them; null when he gave none. */
  caption: string | null;
  /** Its media type, read from its bytes ("image/jpeg"). */
  type: string;
  bytes: number;
  /**
   * When it was taken: as the file says (its EXIF), with its offset when it gives one; for a file that says nothing (a
   * chat app's upload strips it), as Photos' record of the photo of its name says, at that photo's own clock; null when
   * neither says.
   */
  takenAt: string | null;
  /** Where takenAt came from: the file's own EXIF, or Photos' record of it; null with no time. */
  takenFrom: TakenFrom | null;
  /** When it was attached, ms, and by whom (the agent whose key attached it). */
  attachedAt: number;
  attachedBy: string;
  /** The day it is attached to, or the entry with how the calendar holds it now (null when the entry has gone). */
  to: { day: string } | { entry: EntryKey; now: EntryNow | null };
}

/** The photos of a day or of an entry, in the order they were attached. */
export interface PhotosAnswer {
  photos: PhotoFacts[];
}

/** Where a photo's smaller version and its original are answered. */
export const smallUrl = (id: number): string => `${ENTRY_PHOTOS_API}/small/${id}`;
export const fullUrl = (id: number): string => `${ENTRY_PHOTOS_API}/full/${id}`;
export const dayUrl = (day: string): string => `${ENTRY_PHOTOS_API}/day?day=${encodeURIComponent(day)}`;
export const entryUrl = (entry: EntryKey): string =>
  `${ENTRY_PHOTOS_API}/entry?${new URLSearchParams({ module: entry.module, origin: entry.origin, native_id: entry.nativeId }).toString()}`;
