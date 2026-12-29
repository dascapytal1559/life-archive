// The photos the page shows, held in the server's memory and nowhere else. Every picture, and every value worked out
// from one, is sensitive, and nothing reaches one but the archive's own doors (the page's routes, the day reconcile's
// PhotoPictures, and the agents' photos_pictures_content, which shows only the photos he approved and never a hidden one): a file of thumbnails in the archive's
// folder would be one any process of this Mac could open, so the archive keeps none. What a load brings
// (loader.ts: each photo's facts, its tile and its small picture) lives here until the server stops or the next load
// replaces it; the atlas pages and the colours are worked out from the tiles as they are asked for, and are let go
// with them. A restart leaves nothing, and the archive loads them again by itself (autoload.ts).
//
// A load that follows another takes over the pictures of every photo it still shows (`picture`), so it reads only the
// photos that are new or edited, and the memory never holds two copies of a library.
//
// Beside them it holds the last load's names (names.ts: every item the library shows by its original file's name, facts
// alone), which the module offers the other modules, and says to whoever watches each time a load changes them; and
// says to whoever watches the days a later load gained photos of his own on (the day reconcile runs such a day again).

import { createHash, randomBytes } from "node:crypto";
import { calendarDayOf } from "life-archive/sdk/server.ts";
import type { NamedLibraryItem, PlacedPhoto } from "../services.ts";
import { KINDS, THUMB_EDGE, type LeftOut, type Loading, type LoadStatus, type PhotoKind, type PhotosIndex } from "../wire.ts";
import { REFRESH_MS } from "./autoload.ts";
import { keptOut } from "./loader.ts";
import type { LibraryNames } from "./names.ts";
import { atlasJpeg, meanColour, pagesFor } from "./thumbs.ts";

/** One photo shown: its facts as the page reads them. */
export interface LoadedPhoto {
  readonly uuid: string;
  readonly taken: number;
  readonly zone: number | null;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly kind: PhotoKind;
  readonly width: number;
  readonly height: number;
  readonly favourite: boolean;
  readonly place: string | null;
  readonly camera: string | null;
  readonly from: string | null;
  /**
   * Whether it is in his Hidden album: loaded only when his settings show hidden photos (`photos.show.hidden`), and
   * then shown on his own pages. No agent's tool answers its picture, approved or not (server/agents.ts's photos_pictures_content).
   */
  readonly hidden: boolean;
  /** Whether it is one of his own photographs (rules.ts's ownPhoto): not hidden, a screenshot, nor saved by a chat or social app. */
  readonly own: boolean;
}

/** A photo's pictures as the server holds them: its tile (raw RGB, TILE pixels square) and its small picture (a JPEG). */
export interface Pictures {
  readonly tile: Buffer;
  readonly thumb: Buffer;
}

/** A library shown: where it came from, its photos oldest first (a photo's place here is its slot), and their pictures. */
export interface Library {
  readonly source: Exclude<PhotosIndex["source"], "none">;
  readonly loadedAt: number;
  readonly leftOut: LeftOut;
  readonly photos: readonly LoadedPhoto[];
  /** Each photo's key: what a later load knows it by (its id, and when it was last edited). */
  readonly keys: readonly string[];
  /** Each photo's tile. */
  readonly tiles: readonly Buffer[];
  /** Each photo's small picture; one not made yet is made by `paint` when asked (the made-up library's). */
  readonly thumbs: Array<Buffer | null>;
  /** For a made-up library: photo `slot` painted `edge` pixels on its longer side. */
  readonly paint?: (slot: number, edge: number) => Promise<Buffer>;
}

/** A library loaded and shown. */
export interface Loaded extends Library {
  readonly version: string;
  /** Each photo's mean colour, three bytes a photo, or null when colours are switched off. */
  readonly colours: Buffer | null;
  readonly atlas: Map<number, Promise<Buffer>>;
  /** What its facts come to, so a load that changes nothing keeps what is shown, version and all. */
  readonly digest: string;
  readonly slots: Map<string, number>;
}

/**
 * How long after the last load that ended well his library's pictures are still handed to a job or an agent (twice the
 * schedule's while, so one load that fails for a while only does not stop them): past it, what memory holds may show
 * photos he has since hidden or deleted, so none is handed on until a load ends well again (picturesWithheld).
 */
export const PICTURES_FRESH_MS = 2 * REFRESH_MS;

const EMPTY: LeftOut = { screenshots: 0, savedByChat: 0, savedBySocial: 0, hidden: 0, videos: 0, noThumbnail: 0 };

/** What a library's facts come to: every photo's key and facts, what was left out, and whether colours are worked out. */
const digestOf = (library: Library, colour: boolean): string =>
  createHash("sha256").update(JSON.stringify([library.source, library.keys, library.photos, library.leftOut, colour])).digest("hex");

/** Whether a library can ever be loaded on `platform`: a Mac, which has Photos to read, or anywhere once one is shown (the made-up library painted). */
export const libraryLoadable = (memory: PhotoMemory, platform: NodeJS.Platform): boolean => platform === "darwin" || memory.loaded() !== null;

export class PhotoMemory {
  private current: Loaded | null = null;
  /** Each library shown's slots by photo id, worked out the first time one is asked for (slotOf). */
  private readonly byUuid = new WeakMap<Loaded, Map<string, number>>();
  private progress: Loading | null = null;
  private status: LoadStatus = { state: "starting", error: null, endedAt: null, seconds: null, nextAt: null };
  /** When the last load that ended well ended (changed or not), ms; null before any has. */
  private goodAt: number | null = null;
  /** Why Photos keeps the archive out, as the last load that ended said (loader.ts's keptOut), until a load ends well; null when it does not. */
  private keptOutWhy: string | null = null;
  private names: LibraryNames | null = null;
  private places: readonly PlacedPhoto[] | null = null;
  private wantedPictures = false;
  private readonly pictureAskListeners = new Set<() => void>();
  private readonly nameWatchers = new Set<() => void>();
  private readonly dayWatchers = new Set<(days: readonly string[]) => void>();

  /** What is shown now, or null while nothing is loaded. */
  loaded(): Loaded | null {
    return this.current;
  }

  /** The pictures held of the photo known by `key`, for a load that still shows it; null when none is held. */
  picture(key: string): Pictures | null {
    const now = this.current, slot = now?.slots.get(key);
    if (!now || slot === undefined) return null;
    const thumb = now.thumbs[slot];
    return thumb ? { tile: now.tiles[slot]!, thumb } : null;
  }

  /**
   * Makes `library` what is shown (a load's end, or the made-up library), its colours worked out from its tiles when
   * asked for. Whether it changed what is shown: a library whose facts are those shown already is not shown again, so
   * the page keeps its photos and their version.
   */
  show(library: Library & { colour: boolean }): boolean {
    const digest = digestOf(library, library.colour);
    if (this.current?.digest === digest) return false;
    let colours: Buffer | null = null;
    if (library.colour) {
      colours = Buffer.alloc(library.photos.length * 3);
      for (const [i, tile] of library.tiles.entries()) colours.set(meanColour(tile), i * 3);
    }
    const { colour: _colour, ...shown } = library;
    const before = this.current;
    this.current = { ...shown, colours, digest, slots: new Map(library.keys.map((key, slot) => [key, slot])), version: randomBytes(6).toString("hex"), atlas: new Map() };
    // Said of each later load of the same library that changed it: the days it gained photos of his own on (a photo iCloud
    // brought late, one he unhid, or one he moved to another day, and then the day it was on too, so the day reconcile
    // takes it out of that day's events; never a screenshot or what an app saved, which the day reconcile does not read;
    // none for a load that only took some away). Nothing of the first load, which gains every day at once and is no news.
    if (before !== null && before.source === library.source) {
      const held = new Map(before.photos.filter((photo) => photo.own).map((photo) => [photo.uuid, calendarDayOf(photo.taken)]));
      const days = [...new Set(library.photos.filter((photo) => photo.own).flatMap((photo) => {
        const [was, day] = [held.get(photo.uuid), calendarDayOf(photo.taken)];
        return was === day ? [] : was === undefined ? [day] : [was, day];
      }))].sort();
      for (const watcher of [...this.dayWatchers]) watcher(days);
    }
    return true;
  }

  /** Has `onDays` called for each later load that changes what is shown, with the days (the archive's) it gained photos of his own on, until the answer is called. */
  watchDays(onDays: (days: readonly string[]) => void): () => void {
    this.dayWatchers.add(onDays);
    return () => { this.dayWatchers.delete(onDays); };
  }

  /** How far the load under way is with the small pictures it reads, or null when none is reading. */
  setLoading(loading: Loading | null): void {
    this.progress = loading;
  }

  /** Makes `names` the library's names (a load's, as soon as its facts are read), and says so to each watcher when they changed. */
  setNames(names: LibraryNames): boolean {
    if (this.names?.digest === names.digest) return false;
    this.names = names;
    for (const watcher of [...this.nameWatchers]) watcher();
    return true;
  }

  /** Keeps his own photographs' times and places (facts alone, from the last load's database read). */
  setPlaces(places: readonly PlacedPhoto[]): void {
    this.places = places;
  }

  /** His own photographs' times and places from the last load's database read, or null before any has run. */
  placed(): readonly PlacedPhoto[] | null {
    return this.places;
  }

  /** Whether anything has asked for the library's small pictures yet (the Photos page, an agent tool, or PhotoPictures). */
  picturesWanted(): boolean {
    return this.wantedPictures;
  }

  /** Notes that something needs the library's small pictures, waking a waiting schedule at once. */
  requestPictures(): void {
    if (this.wantedPictures) return;
    this.wantedPictures = true;
    if (this.current === null && (this.status.state === "idle" || this.status.state === "starting")) {
      this.status = { ...this.status, state: "loading", error: null, nextAt: null };
    }
    for (const listener of [...this.pictureAskListeners]) listener();
  }

  /** Calls `onAsk` when something first asks for the library's small pictures, until the returned stopper is called. */
  watchPictureRequests(onAsk: () => void): () => void {
    this.pictureAskListeners.add(onAsk);
    return () => { this.pictureAskListeners.delete(onAsk); };
  }

  /** Whether a load's names are held. */
  hasNames(): boolean {
    return this.names !== null;
  }

  /**
   * Whether the library of the last load shows the item `uuid` (its id in Photos), hidden or not; null while no load's
   * names are held (none read since the server started, or the made-up library).
   */
  inLibrary(uuid: string): boolean | null {
    return this.names?.has(uuid) ?? null;
  }

  /** How many items the library of the last load shows; null while no load's names are held. */
  librarySize(): number | null {
    return this.names?.size ?? null;
  }

  /** The items whose original file has `name` but for its extension, any case; null while no load's names are held. */
  named(name: string): readonly NamedLibraryItem[] | null {
    return this.names?.named(name) ?? null;
  }

  /** Has `onChange` called each time a load changes the names held, until the answer is called. */
  watchNames(onChange: () => void): () => void {
    this.nameWatchers.add(onChange);
    return () => { this.nameWatchers.delete(onChange); };
  }

  /** Changes what the index says of the automatic load. */
  setStatus(change: Partial<LoadStatus>): void {
    this.status = { ...this.status, ...change };
    if (change.state === "loaded") {
      this.keptOutWhy = null;
      if (change.endedAt != null) this.goodAt = change.endedAt;
    }
    if (change.state === "failed" && change.error != null && keptOut(change.error)) this.keptOutWhy = change.error;
  }

  /**
   * Why no picture of his library may be handed to a job or an agent now (pictures.ts's PhotoPictures, agents.ts's
   * photos_pictures_content), or null when they may. The page is not held to it: it shows him what memory holds, with
   * how the load is getting on. Withheld: while nothing is loaded; once Photos keeps the archive out (he took its access
   * away in System Settings: the last load failed for that, loader.ts's keptOut, held through the next load's try until
   * one ends well); and once the last load that ended well is older than PICTURES_FRESH_MS, since what memory holds may
   * then show photos he has hidden or deleted since. The made-up library of the testing data is never withheld once shown.
   */
  picturesWithheld(now = Date.now()): string | null {
    const shown = this.current;
    if (!shown) return "his Photos library is not loaded yet (the archive loads its small pictures when something first asks for them, which can take about a minute); ask again shortly";
    if (shown.source === "made-up") return null;
    if (this.keptOutWhy !== null) return `Photos keeps the archive out now (${this.keptOutWhy}), so none of what the archive loaded before is shown`;
    const confirmed = Math.max(this.goodAt ?? 0, shown.loadedAt);
    if (now - confirmed > PICTURES_FRESH_MS) return `his library was last loaded well ${Math.round((now - confirmed) / 60_000)} minutes ago, and what the archive holds may show photos he has hidden or deleted since; ask again once a load ends well`;
    return null;
  }

  /** What the index says of the automatic load now. */
  loadStatus(): LoadStatus {
    return this.status;
  }

  /** The page's index: the facts of every photo shown, a column each, and nothing made of a picture. */
  index(): PhotosIndex {
    const now = this.current;
    const places: string[] = [], cameras: string[] = [], sources: string[] = [];
    const named = (list: string[], seen: Map<string, number>) => (word: string | null): number => {
      if (word === null) return -1;
      let at = seen.get(word);
      if (at === undefined) { at = list.push(word) - 1; seen.set(word, at); }
      return at;
    };
    const place = named(places, new Map()), camera = named(cameras, new Map()), from = named(sources, new Map());
    const photos = now?.photos ?? [];
    return {
      source: now?.source ?? "none",
      loadedAt: now?.loadedAt ?? null,
      loading: this.progress,
      load: this.status,
      version: now?.version ?? "",
      colour: now?.colours != null,
      leftOut: now?.leftOut ?? EMPTY,
      taken: photos.map((p) => p.taken),
      zone: photos.map((p) => p.zone),
      lat: photos.map((p) => p.lat),
      lon: photos.map((p) => p.lon),
      kind: photos.map((p) => KINDS.indexOf(p.kind)),
      width: photos.map((p) => p.width),
      height: photos.map((p) => p.height),
      favourite: photos.map((p) => (p.favourite ? 1 : 0)),
      hidden: photos.map((p) => (p.hidden ? 1 : 0)),
      place: photos.map((p) => place(p.place)),
      camera: photos.map((p) => camera(p.camera)),
      from: photos.map((p) => from(p.from)),
      places, cameras, sources,
    };
  }

  /** Atlas page `page` of what is shown, made the first time it is asked for; null when there is no such page. */
  atlasPage(page: number): Promise<Buffer> | null {
    const now = this.current;
    if (!now || !Number.isInteger(page) || page < 0 || page >= pagesFor(now.photos.length)) return null;
    let made = now.atlas.get(page);
    if (!made) { made = atlasJpeg(now.tiles, page); now.atlas.set(page, made); }
    return made;
  }

  /** Photo `slot`'s small picture in the library `now` (the one its slot was found in); null when there is no such photo. */
  async thumb(slot: number, now: Loaded): Promise<Buffer | null> {
    if (!Number.isInteger(slot) || slot < 0 || slot >= now.photos.length) return null;
    const kept = now.thumbs[slot];
    if (kept) return kept;
    if (!now.paint) return null;
    const painted = await now.paint(slot, THUMB_EDGE);
    now.thumbs[slot] = painted;
    return painted;
  }

  /** The slot of the photo `uuid` (its id in Photos) in the library `now`, or null when it is not in it. */
  slotOf(uuid: string, now: Loaded): number | null {
    let slots = this.byUuid.get(now);
    if (!slots) {
      slots = new Map(now.photos.map((photo, slot) => [photo.uuid, slot]));
      this.byUuid.set(now, slots);
    }
    return slots.get(uuid) ?? null;
  }

  /** Photo `slot` of the library `now`, or null. */
  photo(slot: number, now: Loaded): LoadedPhoto | null {
    return Number.isInteger(slot) && slot >= 0 && slot < now.photos.length ? now.photos[slot]! : null;
  }
}
