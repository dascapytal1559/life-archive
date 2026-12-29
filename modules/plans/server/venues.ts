// Whether the words a plan's venue was named by (the archive's AI took them from its title, location or his words on
// it) find a real venue near where he was through it, from what the map answered for those words (lookup.ts) and his
// spots (spots.ts): plain rules, nothing asked.
//
// A venue is found, in order:
//   1. on the map: a place the words name (its name or another of its names holds them as whole words; an address, its
//      house number and street) that is one venue, never an area (isArea: a suburb, a town, any boundary, a street, a
//      kind of land), whose box lies within LOOKUP_NEAR_M of a spot of his; the nearest wins;
//   2. by a spot's own name: where a place Google named a visit, or his photographs' place as his library titles them,
//      holds the words as whole words: a check by itself (the captain: "if the photos metadata just records it as
//      [the venue] then that's already a check").
//
// Never a suburb (the 6 December 2026 review's finding 11: a suburb taught as one 250 m place marked plans elsewhere in
// it as missed): when the map knows the words as the name of an area ("Cremorne", a suburb), only a venue named exactly
// those words counts ("Riverside" the park, not "Riverside" the suburb, nor a hotel named after it), and a spot's
// own name does not, since a library titles photographs by their suburb as often as by their venue.
//
// A spot that was his time at home or at work finds nothing (homes.ts's homeTimeAt): within NAMED_RADIUS_M of either
// and no farther from it than from the venue, so the pub a street from home is not found by his evening in, while the
// friend's place a block from home where he was is.
//
// Only a plan that lasts days (days.ts: a trip away) may be an area, areaAround: the smallest area named exactly the words
// that a spot of his lies in, his time at home aside, never one that holds his home, nor any while his home is not
// known.
//
// What is found places that one plan alone, at the venue's middle, near within a radius that holds the box and the
// spot's reach (so the spot that found it is near it); nothing is taught. The evidence, how it was found or why none
// was, is kept with it in words, for the day review to show.

import { timeText } from "life-archive/sdk/server.ts";
import type { NamedSpot } from "../services.ts";
import { metresBetween, metresToBox } from "./corroborate.ts";
import { holdsHome, homeTimeAt } from "./homes.ts";
import type { MapPlace } from "./lookup.ts";
import { names, TAUGHT_RADIUS_M, type Box } from "./places.ts";

/** How near a spot of his a venue's box must lie for the venue to be his plan's, in metres: the rule's own reach for a place. */
export const LOOKUP_NEAR_M = 250;
/** The widest a venue found is taken to be, in metres: an airport, a showground. */
export const MOST_RADIUS_M = 5000;

/** Where he was through a plan (spots.ts): a stay of his location history's, where a workout ended, or where his photographs were taken. */
export interface PlanSpot {
  readonly source: "recorder" | "google" | "workout" | "photos";
  /** What it is, in a few words: "visit", "trip end", "ride end", "3 photos". */
  readonly what: string;
  readonly from: number;
  readonly to: number;
  readonly lat: number;
  readonly lng: number;
  /** Its own name for the place, where its source gave one (a place Google named a visit, his library's title for his photographs); null for none. */
  readonly name: string | null;
}

/** A venue found for a plan: where, how near counts, and how it was found, in a line. */
export interface VenueFound {
  readonly label: string;
  readonly lat: number;
  readonly lng: number;
  readonly radiusM: number;
  /** The box an area fills; none for a venue. */
  readonly box?: Box;
  readonly how: string;
}

/** What the words found near where he was: the venue, or none and why. */
export type Venue = { readonly found: VenueFound; readonly how: string } | { readonly found: null; readonly how: string };

/** The kinds a place's address names an area by. */
const AREA_TYPES = new Set([
  "continent", "country", "state", "state_district", "region", "province", "county", "municipality", "city", "town", "village", "hamlet",
  "city_district", "district", "borough", "suburb", "quarter", "neighbourhood", "city_block", "locality", "postcode", "island", "archipelago",
]);

/** Whether a place the map answered is an area, not one venue: any boundary, a settlement or part of one, a street or road, a kind of land. */
export const isArea = (place: Pick<MapPlace, "category" | "type" | "addressType">): boolean =>
  place.category === "boundary" ||
  (place.category === "place" && place.type !== "house" && place.type !== "building") ||
  place.category === "highway" ||
  place.category === "landuse" ||
  AREA_TYPES.has(place.addressType);

const same = (one: string, other: string): boolean => one.trim().replace(/\s+/g, " ").toLowerCase() === other.trim().replace(/\s+/g, " ").toLowerCase();
const allNames = (place: MapPlace): string[] => [place.name, ...place.names].filter((name) => name !== "");

/** Whether `place` is named exactly `words`, by any of its names. */
const namedExactly = (place: MapPlace, words: string): boolean => allNames(place).some((name) => same(name, words));

/** Whether `words` name `place`: one of its names holds them as whole words, or, for an address, they hold its house number and street. */
const namedBy = (place: MapPlace, words: string): boolean =>
  allNames(place).some((name) => names(name, words)) || (place.houseNumber !== null && place.road !== null && names(words, place.houseNumber) && names(words, place.road));

/** What a place is called in the evidence: its name, else its address. */
const labelOf = (place: MapPlace): string => place.name || [place.houseNumber, place.road].filter((part) => part !== null).join(" ") || place.id;

/** Half a box's diagonal, in metres: how far its middle is from its corners. */
const halfAcross = (box: MapPlace["box"]): number => metresBetween(box.south, box.west, box.north, box.east) / 2;

const metres = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
const when = (spot: PlanSpot): string => (spot.from === spot.to ? timeText(spot.from) : `${timeText(spot.from)}–${timeText(spot.to)}`);

/** A spot in words, for the evidence: "his phone's visit 6:21–9:44 pm", "3 photos 7:02–8:15 pm". */
export function spotWords(spot: PlanSpot): string {
  const whose = spot.source === "recorder" ? "his phone's " : spot.source === "google" ? "Google Timeline's " : spot.source === "workout" ? "a workout's " : "";
  return `${whose}${spot.what} ${when(spot)}`;
}

/**
 * What `words` find near where he was (`spots`), from what `map` (its name, as the evidence says it) answered for them
 * (`answered`), his home and work being `homes`: see the top.
 */
export function venueNear(words: string, spots: readonly PlanSpot[], map: string, answered: readonly MapPlace[], homes: readonly NamedSpot[]): Venue {
  const quoted = `"${words}"`;
  const area = answered.find((place) => isArea(place) && namedExactly(place, words));
  const venues = answered.filter((place) => !isArea(place) && (area ? namedExactly(place, words) : namedBy(place, words)));
  const pairs = venues.flatMap((place) => spots.map((spot) => ({ place, spot, metres: metresToBox(spot, place.box) })));
  const reach = pairs
    .filter(({ spot, metres }) => homeTimeAt(homes, spot.lat, spot.lng, metres) === null)
    .sort((a, b) => a.metres - b.metres || halfAcross(a.place.box) - halfAcross(b.place.box));
  const nearest = reach[0];
  const byHome = pairs.find(({ spot, metres }) => metres <= LOOKUP_NEAR_M && homeTimeAt(homes, spot.lat, spot.lng, metres) !== null);
  const agreeing = (label: string) => spots.find((spot) => spot.name !== null && (names(spot.name, words) || same(spot.name, label)));

  if (nearest !== undefined && nearest.metres <= LOOKUP_NEAR_M) {
    const { place, spot } = nearest;
    const label = labelOf(place);
    const kind = place.type && place.type !== "yes" ? ` (${place.type.replace(/_/g, " ")})` : "";
    const also = agreeing(label);
    const how = [
      `looked up ${quoted} on ${map}: ${label}${kind}, ${nearest.metres < 1 ? "where" : `${metres(nearest.metres)} from where`} he was (${spotWords(spot)})`,
      ...(also ? [`its own name there: ${also.name} (${spotWords(also)})`] : []),
    ].join("; ");
    const radiusM = Math.min(MOST_RADIUS_M, Math.max(TAUGHT_RADIUS_M, Math.round(halfAcross(place.box) + LOOKUP_NEAR_M)));
    return { found: { label, lat: place.lat, lng: place.lng, radiusM, how }, how };
  }

  const named = area ? undefined : spots.find((spot) => spot.name !== null && names(spot.name, words) && homeTimeAt(homes, spot.lat, spot.lng, 0) === null);
  if (named !== undefined) {
    const how = `${quoted} is the place's own name where he was: ${named.name} (${spotWords(named)})${nearest ? `; on ${map} the nearest of that name is ${metres(nearest.metres)} away` : `; ${map} knows no venue of that name near there`}`;
    return { found: { label: named.name!, lat: named.lat, lng: named.lng, radiusM: TAUGHT_RADIUS_M, how }, how };
  }

  if (byHome !== undefined && (nearest === undefined || nearest.metres > LOOKUP_NEAR_M)) {
    const home = homeTimeAt(homes, byHome.spot.lat, byHome.spot.lng, byHome.metres)!;
    return { found: null, how: `${quoted} names ${labelOf(byHome.place)} on ${map}, near where he was only while at ${home.from === "home" ? "home" : "work"} (${spotWords(byHome.spot)}), which never places a plan` };
  }
  if (area && nearest === undefined) return { found: null, how: `${quoted} names ${area.addressType ? `a ${area.addressType.replace(/_/g, " ")}` : "an area"} on ${map}, not one venue` };
  if (nearest !== undefined) return { found: null, how: `the nearest venue ${quoted} names on ${map}, ${labelOf(nearest.place)}, is ${metres(nearest.metres)} from where he was` };
  return { found: null, how: `${map} knows no venue ${quoted} names near where he was` };
}

/**
 * The area `words` name that he was in (`spots`), of what `map` answered for them, for a plan that lasts days (see the
 * top): the smallest whose name is exactly those words; null when the map names no such area, so a venue may be looked
 * for instead.
 */
export function areaAround(words: string, spots: readonly PlanSpot[], map: string, answered: readonly MapPlace[], homes: readonly NamedSpot[]): Venue | null {
  const quoted = `"${words}"`;
  const areas = answered.filter((place) => isArea(place) && place.category !== "highway" && namedExactly(place, words));
  if (areas.length === 0) return null;
  if (!homes.some((home) => home.from === "home")) return { found: null, how: `${quoted} names an area on ${map}, which places no plan while his home is not known` };
  const spotIn = (place: MapPlace) => spots.find((spot) => metresToBox(spot, place.box) === 0 && homeTimeAt(homes, spot.lat, spot.lng, Number.POSITIVE_INFINITY) === null);
  const around = areas.filter((place) => spotIn(place) !== undefined).sort((a, b) => halfAcross(a.box) - halfAcross(b.box));
  const away = around.find((place) => holdsHome({ lat: place.lat, lng: place.lng, radiusM: 0, box: place.box }, homes) === null);
  if (away !== undefined) {
    const label = labelOf(away);
    const how = `looked up ${quoted} on ${map}: ${label}${away.addressType ? ` (${away.addressType.replace(/_/g, " ")})` : ""}, which he was in (${spotWords(spotIn(away)!)})`;
    return { found: { label, lat: away.lat, lng: away.lng, radiusM: Math.round(halfAcross(away.box)), box: away.box, how }, how };
  }
  if (around.length > 0) return { found: null, how: `${quoted} names an area on ${map} that holds his home, which never places a plan` };
  return { found: null, how: `${quoted} names an area on ${map} he was not in` };
}
