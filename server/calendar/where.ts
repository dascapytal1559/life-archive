// The calendar's copy of where each entry happened (db.ts's event_where): its place as the module that keeps places
// writes it (sdk/server.ts's ModuleCalendar `setWhere` and `replaceWhere`; the places module, modules/places/), so every
// reader of the calendar reads an entry's Where the same way (calendar_day's rows, and the tables and map to come), as
// rowsAt reads a row, without asking that module. It is keyed by the entry's key in the calendar (its module, origin
// and the source's own id), not by the event's id, so a rebuild of the events changes nothing here; it holds no event
// of its own, and a key with no event is read by nothing until the event is there again.
//
// One provider of places at a time: each place copied says which module copied it (`by`), the last to set an entry's
// place has it, and a reader reads only those of a module that is on, so a provider switched off takes its places out
// of sight with it. A row forgotten for good (ModuleCalendar's forget, server/archive/index.ts) takes its place with
// it.

import { transaction } from "../archive/db.ts";
import type { CalendarDb } from "./db.ts";
import { keyOf, type RowKey } from "./rows.ts";

/** An entry's place, as its provider copies it into the calendar: what a reader of the calendar says of where it happened. */
export interface EntryWhere {
  /** The place's name, as the owner knows it ("Lantern Noodle Bar", "Home"). */
  name: string;
  /** Its suburb or town, when known ("Sampletown"). */
  area: string | null;
  /** Its pin, [latitude, longitude]; null when the calendar keeps none (a place at someone else's home keeps its pin with its provider alone). */
  pin: readonly [number, number] | null;
  /** The web address that opens it in Google Maps. */
  maps: string;
}

/** An entry's key and its place. */
export interface PlacedEntry {
  key: RowKey;
  where: EntryWhere;
}

interface StoredWhere {
  module: string;
  origin: string;
  native_id: string;
  name: string;
  area: string | null;
  lat: number | null;
  lon: number | null;
  maps: string;
}

const whereOf = (stored: StoredWhere): EntryWhere => ({
  name: stored.name,
  area: stored.area,
  pin: stored.lat === null || stored.lon === null ? null : [stored.lat, stored.lon],
  maps: stored.maps,
});

/** The copy in the calendar `db`. */
export class WhereCopy {
  private readonly db: CalendarDb;

  constructor(db: CalendarDb) {
    this.db = db;
  }

  /** Sets each entry's place to `where` as `by`'s, or takes it off (null), in one transaction. */
  set(by: string, places: ReadonlyArray<{ key: RowKey; where: EntryWhere | null }>): void {
    if (places.length === 0) return;
    const put = this.db.prepare(
      `INSERT INTO event_where (module, origin, native_id, by, name, area, lat, lon, maps) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (module, origin, native_id) DO UPDATE SET by = excluded.by, name = excluded.name, area = excluded.area, lat = excluded.lat, lon = excluded.lon, maps = excluded.maps`,
    );
    // Taking a place off takes off only the provider's own: another's, set since, stays.
    const off = this.db.prepare("DELETE FROM event_where WHERE module = ? AND origin = ? AND native_id = ? AND by = ?");
    transaction(this.db, () => {
      for (const { key, where } of places) {
        if (where === null) off.run(key.module, key.origin, key.nativeId, by);
        else put.run(key.module, key.origin, key.nativeId, by, where.name, where.area, where.pin?.[0] ?? null, where.pin?.[1] ?? null, where.maps);
      }
    });
  }

  /** Makes `by`'s places these and no others, in one transaction. */
  replace(by: string, places: readonly PlacedEntry[]): void {
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM event_where WHERE by = ?").run(by);
      this.set(by, places);
    });
  }

  /** The places of the entries under `keys` that a module of `providers` copied, by the key's text (rows.ts's keyOf). */
  at(keys: readonly RowKey[], providers: ReadonlySet<string>): Map<string, EntryWhere> {
    const one = this.db.prepare("SELECT module, origin, native_id, by, name, area, lat, lon, maps FROM event_where WHERE module = ? AND origin = ? AND native_id = ?");
    const found = new Map<string, EntryWhere>();
    for (const key of keys) {
      const stored = one.get(key.module, key.origin, key.nativeId) as (StoredWhere & { by: string }) | undefined;
      if (stored && providers.has(stored.by)) found.set(keyOf(key), whereOf(stored));
    }
    return found;
  }

  /** Takes off the places of `module`'s rows under `keys`, whoever copied them: rows forgotten for good. */
  forget(module: string, keys: readonly Pick<RowKey, "origin" | "nativeId">[]): void {
    const remove = this.db.prepare("DELETE FROM event_where WHERE module = ? AND origin = ? AND native_id = ?");
    for (const key of keys) remove.run(module, key.origin, key.nativeId);
  }

  /** How many places `by` copied, or every provider's when none is named. */
  count(by?: string): number {
    const n = by === undefined ? this.db.prepare("SELECT count(*) AS n FROM event_where").get() : this.db.prepare("SELECT count(*) AS n FROM event_where WHERE by = ?").get(by);
    return (n as { n: number }).n;
  }
}
