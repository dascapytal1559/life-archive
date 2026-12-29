// The map a plan's venue is looked up on by its words (spots.ts, venues.ts): the captain (6 December 2026), of a lanterns
// plan with no address that the archive could not match to his phone's stay at the venue, "it can take my wording or it
// can take the calendar's wording and do a ... Google Maps search, and tries to see if there is a [venue] within a
// certain radius of the photo location ... We're not teaching places, we're more setting up a system that can
// dynamically check places."
//
// The map is OpenStreetMap's, through Nominatim's search (https://nominatim.org/release-docs/latest/api/Search/): no
// account and no key, by default the OpenStreetMap Foundation's own server, used within its policy
// (https://operations.osmfoundation.org/policies/nominatim/): one request a second at most (GAP_MS, across the whole
// server), an application's own User-Agent, and every answer kept here (place_search in plans.sqlite, KEPT_MS), so the
// same words over the same area are asked once. settings.json's `plans.placeLookup` names another Nominatim (one of his
// own), or switches the lookup off.
//
// A plan that lasts days may name an area anywhere (a trip to a town), so its words are first asked about with no area at
// all (`anywhere`), which says nothing of where he was.
//
// What leaves the machine: the venue's words alone (as the archive's AI took them from a plan's title, location or his
// words on it: "Lampworks"), and a coarse box around where he was (areaOf: the 0.1-degree cell it is in, widened by a
// cell each side, about 30 km across). Never a plan's title, his words, a time, a spot of his, or anything else of his
// history; which of the answers lies near where he was is worked out here (venues.ts).

import type { DatabaseSync } from "node:sqlite";
import { Clock, Data, Duration, Effect, Semaphore } from "effect";

/** OpenStreetMap's own Nominatim, the default map. */
export const NOMINATIM = "https://nominatim.openstreetmap.org";
/** The application's own User-Agent, as Nominatim's policy asks: what it is, never whose. */
export const USER_AGENT = "life-archive place lookup (self-hosted personal archive)";
/** The least time between two requests to the map: a little over Nominatim's one a second. */
export const GAP_MS = 1100;
/** How long a request may take. */
const TIMEOUT_MS = 20_000;
/** The most places one search answers (Nominatim's own most). */
const MOST = 40;
/** How long an answer is kept and given again for the same words over the same area. */
export const KEPT_MS = 30 * 86_400_000;
/** The size of the grid the area searched is cut to, in degrees: so a search says where he was only to that. */
export const CELL_DEG = 0.1;

/** A place the map answered: its id there, its names, what kind of place it is, where its middle is and the box it fills. */
export interface MapPlace {
  /** Its id on the map ("way/123"). */
  readonly id: string;
  /** Its name ("" for an address with none). */
  readonly name: string;
  /** Its other names (in other languages, its official or old ones, its brand). */
  readonly names: readonly string[];
  /** What kind of place: the map's class and type ("leisure", "park"), and the kind its address names it as ("park", "suburb"). */
  readonly category: string;
  readonly type: string;
  readonly addressType: string;
  readonly lat: number;
  readonly lng: number;
  readonly box: { readonly south: number; readonly north: number; readonly west: number; readonly east: number };
  /** Its house number and street, when it is an address. */
  readonly houseNumber: string | null;
  readonly road: string | null;
}

/** The coarse area a search is bounded to: its grid cell's key ("-37.9,144.9") and the box asked about. */
export interface SearchArea {
  readonly key: string;
  readonly south: number;
  readonly north: number;
  readonly west: number;
  readonly east: number;
}

/** The map could not be asked now, or its answer could not be read: asked again later. Never says what was asked. */
export class LookupFailed extends Data.TaggedError("LookupFailed")<{ readonly message: string }> {}

/** A map to look places up on: its name, as the evidence says it ("OpenStreetMap"), and its search. */
export interface PlaceMap {
  readonly name: string;
  /** The places named by `words` in `area`. */
  readonly search: (words: string, area: SearchArea) => Effect.Effect<readonly MapPlace[], LookupFailed>;
  /** The places named by `words` wherever they are, the best known first. */
  readonly anywhere: (words: string) => Effect.Effect<readonly MapPlace[], LookupFailed>;
}

const cell = (degrees: number): number => Math.floor(degrees / CELL_DEG + 1e-9) * CELL_DEG;

/** The coarse area around (lat, lng): its CELL_DEG cell, widened by a cell each side, so a place near the cell's edge is in it too. */
export function areaOf(lat: number, lng: number): SearchArea {
  const south = cell(lat);
  const west = cell(lng);
  const round = (degrees: number) => Math.round(degrees * 10) / 10;
  return { key: `${south.toFixed(1)},${west.toFixed(1)}`, south: round(south - CELL_DEG), north: round(south + 2 * CELL_DEG), west: round(west - CELL_DEG), east: round(west + 2 * CELL_DEG) };
}

/** The area a search of nowhere in particular is kept by. */
const ANYWHERE = "anywhere";

/** Normalised words, as a search is kept by: trimmed, one space between, lower case. */
export const searchKey = (words: string): string => words.trim().replace(/\s+/g, " ").toLowerCase();

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const number = (value: unknown): number => (typeof value === "string" || typeof value === "number" ? Number(value) : Number.NaN);

/** Nominatim's answer (format jsonv2, with namedetails and addressdetails) as places; what cannot be read is left out. */
export function mapPlacesOf(answer: unknown): MapPlace[] {
  if (!Array.isArray(answer)) throw new Error("the map's answer is not a list");
  return answer.flatMap((one: Record<string, unknown>): MapPlace[] => {
    const lat = number(one?.lat);
    const lng = number(one?.lon);
    const box = Array.isArray(one?.boundingbox) ? (one.boundingbox as unknown[]).map(number) : [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || box.length !== 4 || box.some((edge) => !Number.isFinite(edge))) return [];
    const [south, north, west, east] = box as [number, number, number, number];
    const details = one.namedetails && typeof one.namedetails === "object" ? Object.values(one.namedetails as Record<string, unknown>).map(text) : [];
    const address = one.address && typeof one.address === "object" ? (one.address as Record<string, unknown>) : {};
    const name = text(one.name);
    return [{
      id: `${text(one.osm_type)}/${String(one.osm_id ?? "")}`,
      name,
      names: [...new Set(details.filter((other) => other !== "" && other !== name))],
      category: text(one.category),
      type: text(one.type),
      addressType: text(one.addresstype),
      lat, lng,
      box: { south: Math.min(south, north), north: Math.max(south, north), west: Math.min(west, east), east: Math.max(west, east) },
      houseNumber: text(address.house_number) || null,
      road: text(address.road) || null,
    }];
  });
}

/** Nominatim at `base` (NOMINATIM by default), its requests spaced by GAP_MS across every search made through it. */
export function nominatim(base: string = NOMINATIM): PlaceMap {
  const one = Semaphore.makeUnsafe(1);
  let last = Number.NEGATIVE_INFINITY;
  const asked = (url: string): Effect.Effect<MapPlace[], LookupFailed> =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (now - last < GAP_MS) yield* Effect.sleep(Duration.millis(GAP_MS - (now - last)));
      last = yield* Clock.currentTimeMillis;
      const res = yield* Effect.tryPromise({
        try: (signal) => fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) }),
        catch: () => new LookupFailed({ message: "could not reach the map" }),
      });
      if (!res.ok) {
        yield* Effect.promise(() => res.body?.cancel() ?? Promise.resolve());
        return yield* new LookupFailed({ message: `the map answered ${res.status}` });
      }
      const answer = yield* Effect.tryPromise({ try: () => res.json() as Promise<unknown>, catch: () => new LookupFailed({ message: "the map's answer is not JSON" }) });
      return yield* Effect.try({ try: () => mapPlacesOf(answer), catch: (error) => new LookupFailed({ message: error instanceof Error ? error.message : String(error) }) });
    });
  const about = (words: string, within: Record<string, string>) =>
    one.withPermits(1)(asked(`${base.replace(/\/+$/, "")}/search?${new URLSearchParams({ q: words.trim(), format: "jsonv2", namedetails: "1", addressdetails: "1", limit: String(MOST), ...within })}`));
  return {
    name: base === NOMINATIM ? "OpenStreetMap" : "OpenStreetMap (Nominatim at its own address)",
    search: (words, area) => about(words, { bounded: "1", viewbox: [area.west, area.north, area.east, area.south].join(",") }),
    anywhere: (words) => about(words, {}),
  };
}

/**
 * `map` with its answers kept in `db` (place_search), each given again for the same words over the same area while it
 * is under KEPT_MS old, so each is asked once, as Nominatim's policy asks. A search that failed is not kept.
 */
export function keptSearches(db: DatabaseSync, map: PlaceMap): PlaceMap {
  const once = (words: string, area: string, ask: Effect.Effect<readonly MapPlace[], LookupFailed>) =>
    Effect.gen(function* () {
      const key = searchKey(words);
      const now = yield* Clock.currentTimeMillis;
      const kept = db.prepare("SELECT found, searched_at AS at FROM place_search WHERE words = ? AND area = ?").get(key, area) as { found: string; at: number } | undefined;
      if (kept !== undefined && now - kept.at < KEPT_MS) return JSON.parse(kept.found) as MapPlace[];
      const found = yield* ask;
      db.prepare(
        `INSERT INTO place_search (words, area, found, searched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (words, area) DO UPDATE SET found = excluded.found, searched_at = excluded.searched_at`,
      ).run(key, area, JSON.stringify(found), now);
      return found;
    });
  return {
    name: map.name,
    search: (words, area) => once(words, area.key, map.search(words, area)),
    anywhere: (words) => once(words, ANYWHERE, map.anywhere(words)),
  };
}
