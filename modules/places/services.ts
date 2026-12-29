// The service the places offer the other modules (docs/modules.md, "The seams"), a tag made by its key with the SDK's
// serviceKey. The location history asks for PlacesAround (its server/stopNames.ts) to name the stops of a walk, and the
// plans for PlacesByName (their server/spots.ts) to find the venue a plan's words name near where he was. A module that
// asks keeps its own copy of the shape, held to this one by the shipped set's tests
// (shipped/modules/location-history/services.test.ts, shipped/modules/plans/services.test.ts).

import { serviceKey, type Effect } from "life-archive/sdk/server.ts";

/** A place of the open places list near a point. */
export interface PlaceAround {
  readonly name: string;
  /** What it is, in the list's words ("bar", "recreational trail or path"); null when it says none. */
  readonly what: string | null;
  /** How far its pin is from the point, in metres. */
  readonly meters: number;
}

/**
 * What the open places list kept on this Mac has about a point (server/around.ts), no outside service asked. The list's
 * word and never his: a place it names fills no entry's Where, which is his to say.
 */
export class PlacesAround extends serviceKey<PlacesAround, {
  /**
   * The one place someone who stopped at a precise point (good to 20 m) was at: the only venue there, or the market or
   * mall whose stalls or shops are all about it; null where the list cannot tell, or none is kept.
   */
  readonly named: (lat: number, lng: number) => Effect.Effect<string | null>;
  /** The places about a point to choose from, at most a dozen: a market or mall it may be in first, then the nearest; none when no list is kept. */
  readonly around: (lat: number, lng: number) => Effect.Effect<readonly PlaceAround[]>;
}>()("life-archive/PlacesAround") {}

/** A place of the open places list that some words name. */
export interface ListedPlace {
  /** The list's own id for it. */
  readonly id: string;
  readonly name: string;
  /** What it is, in the list's words ("government office"); null when it says none. */
  readonly what: string | null;
  readonly lat: number;
  readonly lng: number;
  /** Whether the words are its whole name. */
  readonly exact: boolean;
}

/** What the open places list kept on this Mac calls by some words (server/byName.ts), no outside service asked. */
export class PlacesByName extends serviceKey<PlacesByName, {
  /**
   * The places within `withinM` metres of a point that `words` name, the nearest first, one closed for good since among
   * them. None when the words are the name of a suburb or town, or when no list is kept.
   */
  readonly near: (words: string, at: { readonly lat: number; readonly lng: number }, withinM: number) => Effect.Effect<readonly ListedPlace[]>;
}>()("life-archive/PlacesByName") {}
