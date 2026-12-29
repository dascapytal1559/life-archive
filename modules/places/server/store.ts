// The places' store, in the module's database: his place book, one row a place (its name, suburb, street address, pin,
// what it is, Google's id for it and Overture's, and where its pin came from), and where each entry of the calendar
// happened, one row an entry, by its key there (its module, origin and the source's own id, which stay the row's
// however the calendar is built again, as the attached photos and links are kept): which place, who said so (he did,
// or the entry's own record), his words, when and by whom it was set.
//
// It starts empty and is filled only by his word or a record's own: nothing here is guessed from where he was. A
// place's name and address are never read off Google (its terms forbid keeping them); its Google id alone is kept,
// which opens the exact place in Google Maps for good.

import type { DatabaseSync } from "node:sqlite";
import { overwriting, transaction, type EntryWhere, type ModuleDatabase } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { mapsUrl, PLACES, type PlaceFacts, type PlaceKind, type SaidBy, type WhereFacts } from "../wire.ts";
import { plain } from "./names.ts";

/** Its database, in modules/places/ of the archive's folder: each migration one step, run once, in order; add one at the end, never change one. */
export const PLACES_DATABASE: ModuleDatabase = {
  file: `${PLACES}.sqlite`,
  migrations: [
    `CREATE TABLE place (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),             -- as he knows it
      area TEXT CHECK (area IS NULL OR length(area) BETWEEN 1 AND 200),      -- its suburb or town
      address TEXT CHECK (address IS NULL OR length(address) BETWEEN 1 AND 500),  -- its street address
      lat REAL CHECK (lat BETWEEN -90 AND 90),                               -- its pin: his words or records, or Overture's; never Google's
      lon REAL CHECK (lon BETWEEN -180 AND 180),
      pin_from TEXT CHECK (pin_from IS NULL OR length(pin_from) BETWEEN 1 AND 500),  -- where the pin came from, in words
      kind TEXT NOT NULL CHECK (kind IN ('venue', 'his_home', 'someones_home', 'other')),
      google_place_id TEXT UNIQUE CHECK (google_place_id IS NULL OR google_place_id GLOB '[A-Za-z0-9_-]*' AND length(google_place_id) BETWEEN 10 AND 300),
      overture_id TEXT UNIQUE,
      added_at INTEGER NOT NULL,                                             -- ms since the epoch
      added_by TEXT NOT NULL,                                                -- the agent whose key added it, or "page"
      CHECK ((lat IS NULL) = (lon IS NULL) AND (lat IS NULL) = (pin_from IS NULL))
    )`,
    `CREATE TABLE entry_place (
      entry_module TEXT NOT NULL,                -- the entry's key in the calendar
      entry_origin TEXT NOT NULL,
      entry_native_id TEXT NOT NULL,
      place_id INTEGER NOT NULL REFERENCES place(id),
      said_by TEXT NOT NULL CHECK (said_by IN ('him', 'record')),
      words TEXT CHECK (words IS NULL OR length(words) BETWEEN 1 AND 2000),  -- his words for it, or the record's, as given
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- the entry's calendar day as it was set
      set_at INTEGER NOT NULL,
      set_by TEXT NOT NULL,
      PRIMARY KEY (entry_module, entry_origin, entry_native_id)
    )`,
    `CREATE INDEX entry_place_place ON entry_place (place_id)`,
  ],
};

interface StoredPlace {
  id: number;
  name: string;
  area: string | null;
  address: string | null;
  lat: number | null;
  lon: number | null;
  pin_from: string | null;
  kind: PlaceKind;
  google_place_id: string | null;
  overture_id: string | null;
}

interface StoredWhere {
  entry_module: string;
  entry_origin: string;
  entry_native_id: string;
  place_id: number;
  said_by: SaidBy;
  words: string | null;
  set_at: number;
  set_by: string;
}

const PLACE_COLUMNS = "id, name, area, address, lat, lon, pin_from, kind, google_place_id, overture_id";
const WHERE_COLUMNS = "entry_module, entry_origin, entry_native_id, place_id, said_by, words, set_at, set_by";

const placeOf = (stored: StoredPlace): PlaceFacts => ({
  id: stored.id,
  name: stored.name,
  area: stored.area,
  address: stored.address,
  pin: stored.lat === null || stored.lon === null ? null : [stored.lat, stored.lon],
  pinFrom: stored.pin_from,
  kind: stored.kind,
  googlePlaceId: stored.google_place_id,
  overtureId: stored.overture_id,
  maps: mapsUrl({ name: stored.name, area: stored.area, googlePlaceId: stored.google_place_id }),
});

/** A new place, as it is added to the book. */
export interface NewPlace {
  name: string;
  area: string | null;
  address: string | null;
  pin: readonly [number, number] | null;
  pinFrom: string | null;
  kind: PlaceKind;
  googlePlaceId: string | null;
  overtureId: string | null;
}

/**
 * An entry's place as the calendar's copy keeps it (sdk/server.ts's ModuleCalendar setWhere): its name, area, pin and
 * link; a place at someone else's home keeps its pin here alone, as that is personal.
 */
export const copyOf = (place: PlaceFacts): EntryWhere => ({ name: place.name, area: place.area, pin: place.kind === "someones_home" ? null : place.pin, maps: place.maps });

const keyOf = (stored: Pick<StoredWhere, "entry_module" | "entry_origin" | "entry_native_id">): EntryKey => ({ module: stored.entry_module, origin: stored.entry_origin, nativeId: stored.entry_native_id });

/** The store over the module's database `db`. */
export class PlaceBook {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Runs `work` in one transaction of the book. */
  within<T>(work: () => T): T {
    return transaction(this.db, work);
  }

  /** The place numbered `id`, or null. */
  place(id: number): PlaceFacts | null {
    const stored = this.db.prepare(`SELECT ${PLACE_COLUMNS} FROM place WHERE id = ?`).get(id) as StoredPlace | undefined;
    return stored ? placeOf(stored) : null;
  }

  /** Every place of the book, by name. */
  places(): PlaceFacts[] {
    return (this.db.prepare(`SELECT ${PLACE_COLUMNS} FROM place ORDER BY name COLLATE NOCASE, id`).all() as unknown as StoredPlace[]).map(placeOf);
  }

  /** The book's places named `name` (plain: names.ts), and those whose names hold it besides, apart. */
  matching(name: string): { named: PlaceFacts[]; holding: PlaceFacts[] } {
    const all = this.places().map((place) => ({ place, plain: plain(place.name) }));
    const words = name.split(" ");
    return {
      named: all.filter((one) => one.plain === name).map((one) => one.place),
      holding: all.filter((one) => one.plain !== name && words.every((word) => ` ${one.plain} `.includes(` ${word}`))).map((one) => one.place),
    };
  }

  /** The book's place that came from Overture's place `overtureId`, or null. */
  byOverture(overtureId: string): PlaceFacts | null {
    const stored = this.db.prepare(`SELECT ${PLACE_COLUMNS} FROM place WHERE overture_id = ?`).get(overtureId) as StoredPlace | undefined;
    return stored ? placeOf(stored) : null;
  }

  /** The book's place Google's id `googlePlaceId` names, or null. */
  byGoogle(googlePlaceId: string): PlaceFacts | null {
    const stored = this.db.prepare(`SELECT ${PLACE_COLUMNS} FROM place WHERE google_place_id = ?`).get(googlePlaceId) as StoredPlace | undefined;
    return stored ? placeOf(stored) : null;
  }

  /** Adds `place` to the book, as `by` at `at`; its number. */
  add(place: NewPlace, by: string, at: number): number {
    const { lastInsertRowid } = this.db
      .prepare(`INSERT INTO place (name, area, address, lat, lon, pin_from, kind, google_place_id, overture_id, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(place.name, place.area, place.address, place.pin?.[0] ?? null, place.pin?.[1] ?? null, place.pin === null ? null : place.pinFrom, place.kind, place.googlePlaceId, place.overtureId, at, by);
    return Number(lastInsertRowid);
  }

  /** Gives the place numbered `id` Google's id for it, which opens it in Google Maps. */
  linkGoogle(id: number, googlePlaceId: string): void {
    this.db.prepare("UPDATE place SET google_place_id = ? WHERE id = ?").run(googlePlaceId, id);
  }

  /** Where the entries stored happened, as they are told. */
  private facts(stored: readonly StoredWhere[]): WhereFacts[] {
    return stored.flatMap((where) => {
      const place = this.place(where.place_id);
      return place ? [{ entry: keyOf(where), place, saidBy: where.said_by, words: where.words, setAt: where.set_at, setBy: where.set_by }] : [];
    });
  }

  /** Where the entry `key` happened, or null when nobody has said. */
  whereOf(key: EntryKey): WhereFacts | null {
    const stored = this.db.prepare(`SELECT ${WHERE_COLUMNS} FROM entry_place WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ?`).get(key.module, key.origin, key.nativeId) as StoredWhere | undefined;
    return stored ? (this.facts([stored])[0] ?? null) : null;
  }

  /** Where each entry of `keys` happened that anybody has said, in the keys' order. */
  whereAt(keys: readonly EntryKey[]): WhereFacts[] {
    return keys.flatMap((key) => {
      const where = this.whereOf(key);
      return where ? [where] : [];
    });
  }

  /** Every entry's place, by when it was set. */
  everyWhere(): WhereFacts[] {
    return this.facts(this.db.prepare(`SELECT ${WHERE_COLUMNS} FROM entry_place ORDER BY set_at, entry_module, entry_origin, entry_native_id`).all() as unknown as StoredWhere[]);
  }

  /** Every entry set at the place numbered `id`. */
  entriesAt(id: number): WhereFacts[] {
    return this.facts(this.db.prepare(`SELECT ${WHERE_COLUMNS} FROM entry_place WHERE place_id = ? ORDER BY set_at`).all(id) as unknown as StoredWhere[]);
  }

  /** Sets where the entry `key` (on `day`) happened to the place numbered `placeId`: who said so and their words, as `by` at `at`. What it is now. */
  set(key: EntryKey, day: string, placeId: number, said: { saidBy: SaidBy; words: string | null }, by: string, at: number): WhereFacts {
    this.db
      .prepare(
        `INSERT INTO entry_place (entry_module, entry_origin, entry_native_id, place_id, said_by, words, day, set_at, set_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (entry_module, entry_origin, entry_native_id) DO UPDATE SET place_id = excluded.place_id, said_by = excluded.said_by, words = excluded.words,
           day = excluded.day, set_at = excluded.set_at, set_by = excluded.set_by`,
      )
      .run(key.module, key.origin, key.nativeId, placeId, said.saidBy, said.words, day, at, by);
    return this.whereOf(key)!;
  }

  /** Takes where the entry `key` happened off; what it was, or null when nobody had said. Its place stays in the book. */
  clear(key: EntryKey): WhereFacts | null {
    return transaction(this.db, () => {
      const was = this.whereOf(key);
      this.db.prepare("DELETE FROM entry_place WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ?").run(key.module, key.origin, key.nativeId);
      return was;
    });
  }

  /**
   * Takes the places of the entries `keys` out for good, as their entries were erased (sdk/server.ts's `rowsErased`): their
   * rows overwritten and the WAL checkpointed, his words among them, so nothing of where an erased entry happened stays,
   * and a later entry given one of those keys has no place until one is set. The places stay in the book. How many went.
   */
  forget(keys: readonly EntryKey[]): number {
    // Most erases are of entries with no place: those leave the file as it is, with no checkpoint.
    if (!keys.some((key) => this.whereOf(key) !== null)) return 0;
    const remove = this.db.prepare("DELETE FROM entry_place WHERE entry_module = ? AND entry_origin = ? AND entry_native_id = ?");
    return overwriting(this.db, () => transaction(this.db, () => keys.reduce((n, key) => n + Number(remove.run(key.module, key.origin, key.nativeId).changes), 0)));
  }

  /** How many places the book holds, and how many entries have a place. */
  count(): { places: number; entries: number } {
    const places = (this.db.prepare("SELECT count(*) AS n FROM place").get() as { n: number }).n;
    const entries = (this.db.prepare("SELECT count(*) AS n FROM entry_place").get() as { n: number }).n;
    return { places, entries };
  }
}
