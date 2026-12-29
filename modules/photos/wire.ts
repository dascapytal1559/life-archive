// What the Photos page and the photos module's server half say to each other (server/http.ts), all under the module's
// own address. Two kinds of answer, kept apart:
//
// - the index is facts (when, where, what kind, which camera), open in the privacy policy, with how the archive's
//   automatic load is getting on;
// - everything made of a picture's pixels is sensitive, by the captain's word of 7 December 2026: the atlas pages, a
//   photo's small picture, a photo at full size, and the colours worked out from them. They are answered to the archive's own pages, each picture answered kept in the trail of
//   content reads first.
//
//   GET  PHOTOS_API/index           -> PhotosIndex: every photo shown, a column each (facts), and the load's state
//   GET  PHOTOS_API/colours         -> each photo's mean colour, three bytes a photo in the index's order (photos-small)
//   GET  PHOTOS_API/atlas/:page     -> a page of the tiles in one JPEG (photos-small)
//   GET  PHOTOS_API/thumb/:slot     -> a photo's small picture (photos-small)
//   GET  PHOTOS_API/full/:slot      -> the photo at full size, fetched live from Photos (logged: photos-full)
//
// Each picture is asked for with `?v=` the index's version, and is answered 409 when another load is shown (or none):
// a slot means a photo only in the load whose index it came from, so the page asks for the index again.
//
// And what the module's Mac app says to the server, from this Mac alone and on a ticket of the server's own
// (server/helper.ts, server/tickets.ts): POST deliver/:ticket/claim (its order), deliver/:ticket (a photo at full size, or
// why there is none), and for a load deliver/:ticket/asking (macOS is asking its owner about Photos) and
// deliver/:ticket/next (the small pictures the server asked for last; the server answers which to read next, or that
// the load is done); and POST helper/test, the command's try of the app (`npm run module -- photos helper test`).

import { moduleApi } from "life-archive/sdk/wire.ts";

/** The module's id, its folder's name. */
export const PHOTOS = "photos";

/** The photos module's routes. */
export const PHOTOS_API = moduleApi(PHOTOS);

/** A tile's edge in an atlas page, in pixels: what a photo is drawn from between a dot and its small picture. */
export const TILE = 32;
export const TILE_BYTES = TILE * TILE * 3;
/** The tiles across an atlas page, and in one: a page is ATLAS_COLUMNS * TILE pixels square. */
export const ATLAS_COLUMNS = 64;
export const ATLAS_PER_PAGE = ATLAS_COLUMNS * ATLAS_COLUMNS;
/** A small picture's longer edge, in pixels, as the server keeps it in memory. */
export const THUMB_EDGE = 288;
/** A photo fetched at full size is no bigger than this on its longer edge. */
export const FULL_EDGE = 2560;

/** What kind of thing an item is, as its column says it: a photo, a video (its poster frame is its picture), a Live Photo. */
export const KINDS = ["photo", "video", "live"] as const;
export type PhotoKind = (typeof KINDS)[number];

/** What was left out, by why (server/rules.ts). */
export interface LeftOut {
  screenshots: number;
  savedByChat: number;
  savedBySocial: number;
  hidden: number;
  videos: number;
  /** Shown by the rules, but the library keeps no small picture of it on this Mac. */
  noThumbnail: number;
}

/** A load under way: how many of the small pictures it reads it has, of how many (those it already held are not counted). */
export interface Loading {
  done: number;
  total: number;
}

/** How the archive's automatic load is getting on: it loads when the server starts, and every 15 minutes after, small pictures from when something first asks (server/autoload.ts). */
export interface LoadStatus {
  /**
   * "starting" before its first load begins; "idle" when names are loaded and small pictures wait until something asks;
   * "asking" while macOS asks the owner whether Life Archive Photos may read Photos; "loading"; "loaded" when the last
   * load ended well; "failed" when it did not (`error` says why); "off" where there is nothing to load (the made-up
   * library of the testing data).
   */
  state: "starting" | "idle" | "asking" | "loading" | "loaded" | "failed" | "off";
  /** Why the last load failed, in plain words and with what to do about it; null unless it failed. */
  error: string | null;
  /** When the last load ended, well or not, ms; null before any has. */
  endedAt: number | null;
  /** How long the last load that ended well took, in seconds. */
  seconds: number | null;
  /** When the next load begins, ms; null while one is under way, or when none will. */
  nextAt: number | null;
}

/**
 * Every photo the page shows, a column each, all of one length and in one order (oldest first). A photo's place in
 * that order is its `slot`: its tile's place in the atlas (page `slot / ATLAS_PER_PAGE`) and its name in the routes.
 * Facts only: nothing here is made of a picture.
 */
export interface PhotosIndex {
  /** Where the photos are from: the Mac's Photos library, the made-up library of the testing data, or nothing loaded yet. */
  source: "photos-library" | "made-up" | "none";
  /** When they were loaded, ms; null while nothing is. */
  loadedAt: number | null;
  /** A load under way that is reading small pictures (the first, or one adding to what is shown), else null. */
  loading: Loading | null;
  /** The automatic load's state. */
  load: LoadStatus;
  /** This load's name, in the pictures' addresses so a browser never shows another load's. */
  version: string;
  /** Whether each photo's colour was worked out (the settings' photos.colour). */
  colour: boolean;
  leftOut: LeftOut;
  /** When each was taken, ms since 1970. */
  taken: number[];
  /** Each one's own clock, minutes east of UTC, as the camera kept it; null when it kept none. */
  zone: (number | null)[];
  /** Where each was taken (degrees, as exact as the photo records it), null for none. */
  lat: (number | null)[];
  lon: (number | null)[];
  /** An index into KINDS. */
  kind: number[];
  width: number[];
  height: number[];
  favourite: number[];
  /** 1 for a photo of his Hidden album (sensitive: shown on his own pages), which a load brings only when his settings show hidden photos. */
  hidden: number[];
  /** Indexes into `places`, `cameras` and `sources`; -1 for none. */
  place: number[];
  camera: number[];
  from: number[];
  /** The library's own words for where a photo was taken. */
  places: string[];
  cameras: string[];
  /** What put a photo in the library when it was not the camera: "AirDrop", an app's name. */
  sources: string[];
}

export const indexPath = (options?: { readonly peek?: boolean }): string => `${PHOTOS_API}/index${options?.peek ? "?peek=1" : ""}`;
/** Where the module's Mac app claims its order and delivers, as the server built it to (helper.ts): the ticket follows. */
export const deliverPath = (): string => `${PHOTOS_API}/deliver`;
export const coloursPath = (version: string): string => `${PHOTOS_API}/colours?v=${encodeURIComponent(version)}`;
export const atlasPath = (page: number, version: string): string => `${PHOTOS_API}/atlas/${page}?v=${encodeURIComponent(version)}`;
export const thumbPath = (slot: number, version: string): string => `${PHOTOS_API}/thumb/${slot}?v=${encodeURIComponent(version)}`;
export const fullPath = (slot: number, version: string): string => `${PHOTOS_API}/full/${slot}?v=${encodeURIComponent(version)}`;

