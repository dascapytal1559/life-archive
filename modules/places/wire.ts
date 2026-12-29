// What both of the places' halves share: the module's id and name, its routes, the shapes they answer, and the
// address that opens a place in Google Maps. Neither half imports the other's files: the server half's are no page's to
// load.
//
//   GET  PLACES_API/entry?module=&origin=&native_id=   -> WhereAnswer: where one entry of the calendar happened, or none
//   GET  PLACES_API/find?q=                            -> FindAnswer: the places his words could name, his own first
//   POST PLACES_API/entry  { entry, place }            -> WhereAnswer: sets where the entry happened, by his hand
//   POST PLACES_API/entry/clear  { entry }             -> WhereAnswer: takes it off
//
// Every route answers the archive's own pages alone; agents set and read places at the archive's MCP door.

import { moduleApi, type EntryKey } from "life-archive/sdk/wire.ts";

/** Its id: its folder's name under modules/, and the first word of every name of it another module could meet. */
export const PLACES = "places";

/** Its name as a person says it. */
export const PLACES_NAME = "Places";

export const PLACES_API = moduleApi(PLACES);

/** What a place is: a venue (a restaurant, a park, a shop), his own home, someone else's home, or anything else. */
export const PLACE_KINDS = ["venue", "his_home", "someones_home", "other"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** Who said where an entry happened: he did (on the page, or to an agent), or the entry's own record states it (a calendar event's location). */
export const SAID_BY = ["him", "record"] as const;
export type SaidBy = (typeof SAID_BY)[number];

/** A place of his place book, as the page and the agents are told of it. */
export interface PlaceFacts {
  /** Its number in the place book. */
  id: number;
  /** Its name, as he knows it ("Lantern Noodle Bar", "Home"). */
  name: string;
  /** Its suburb or town. */
  area: string | null;
  /** Its street address, as the open places list gave it or he said it. */
  address: string | null;
  /** Its pin, [latitude, longitude]: from his own words or records, or the open places list kept on his Mac; never Google's. */
  pin: [number, number] | null;
  /** Where its pin came from, in words ("Overture's places, release 2026-11-18.0"); null with no pin. */
  pinFrom: string | null;
  kind: PlaceKind;
  /** Google's own id for it (from his Timeline or a Google Maps link), which opens the exact place in Google Maps; null when none is known. */
  googlePlaceId: string | null;
  /** Its id in Overture's open places list, when it came from there. */
  overtureId: string | null;
  /** The address that opens it in Google Maps. */
  maps: string;
}

/** Where an entry happened: its place, who said so and his words. */
export interface WhereFacts {
  entry: EntryKey;
  place: PlaceFacts;
  saidBy: SaidBy;
  /** His words for it, or the record's ("we ate at Lantern Noodle Bar"), as given; null when none were. */
  words: string | null;
  /** When it was set, ms, and by whom (the agent whose key set it, or "page" for his hand on the archive's page). */
  setAt: number;
  setBy: string;
}

export interface WhereAnswer {
  where: WhereFacts | null;
}

/** A place his words could name: one of his place book, or one of the open places list he has not used yet. */
export type Candidate =
  | { from: "book"; place: PlaceFacts }
  | { from: "overture"; overture: OverturePlace };

/** A place of Overture's open list, as kept on his Mac. */
export interface OverturePlace {
  id: string;
  name: string;
  /** Its kind in Overture's words ("restaurant", "park"); null when it gives none. */
  category: string | null;
  /** Its town as Overture gives it, its street address and postcode. */
  locality: string | null;
  address: string | null;
  postcode: string | null;
  pin: [number, number];
  /** Whether Overture says it has closed for good. */
  closed: boolean;
}

/**
 * What a place's name in his words finds (server/find.ts): exactly one place (`one`), several with that name that the
 * words cannot tell apart (`several`: never picked between, he says which), or none (`none`), with places whose names
 * hold the words (`like`) to ask him about.
 */
export interface FindAnswer {
  outcome: "one" | "several" | "none";
  /** The places named exactly so, his own first; one when `outcome` is one. */
  named: Candidate[];
  /** Places whose names hold his words, to ask him about; never set by themselves. */
  like: Candidate[];
  /** The open places list kept on this Mac: its release and how many places it holds; null when none is kept yet. */
  overture: { release: string; places: number } | null;
}

/** What the page sends to set where an entry happened: a place of his book, one of the open list, or a new one by its name and area (saidPlace). */
export type PlacePick = { book: number } | { overture: string } | { name: string; area?: string | null };

/** His words for a place, taken apart as he wrote them: its name, before the first comma, and what follows, where it is ("Corner, Otherville" is "Corner" in "Otherville"); null when nothing does. */
export function saidPlace(words: string): { name: string; area: string | null } {
  const [name = "", ...rest] = words.split(",").map((part) => part.trim());
  return { name, area: rest.filter((part) => part !== "").join(", ") || null };
}

/** The address that opens `place` in Google Maps: the exact place by Google's id when it is known, else a search for its name and area. */
export function mapsUrl(place: { name: string; area: string | null; googlePlaceId: string | null }): string {
  const query = new URLSearchParams({ api: "1", query: place.area === null ? place.name : `${place.name}, ${place.area}` });
  if (place.googlePlaceId !== null) query.set("query_place_id", place.googlePlaceId);
  return `https://www.google.com/maps/search/?${query.toString()}`;
}

export const entryUrl = (entry: EntryKey): string =>
  `${PLACES_API}/entry?${new URLSearchParams({ module: entry.module, origin: entry.origin, native_id: entry.nativeId }).toString()}`;
export const findUrl = (words: string): string => `${PLACES_API}/find?${new URLSearchParams({ q: words }).toString()}`;
