// The rule that finds a plan's venue by its words near where he was (venues.ts), on a made-up map of made-up places:
// the Lampworks case (an evening plan with no address, his phone's stay at the venue: found, the nearest of its name);
// a suburb's name never a venue, nor a venue merely named after it, though a venue named exactly as the suburb is; a
// venue too far from where he was; a spot's own name a check by itself, but never a suburb's; an address; and which
// places are areas.

import { describe, expect, it } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import { setClock } from "life-archive/sdk/testing.ts";
import { madeUpPlace } from "../fixtures/madeUpMap.ts";
import { metresToBox } from "./corroborate.ts";
import type { MapPlace } from "./lookup.ts";
import { isArea, LOOKUP_NEAR_M, spotWords, venueNear, type PlanSpot } from "./venues.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const DAY = "2026-12-05";
const MAP = "the made-up map";
const LAMPWORKS: [number, number] = [50.525, 10.48];
const PARK = { category: "leisure", type: "park", addressType: "park" };
const SUBURB = { category: "boundary", type: "administrative", addressType: "suburb" };
const THEATRE = { category: "amenity", type: "theatre", addressType: "amenity" };

/** His phone's visit at (lat, lng), 6:21–9:44 pm. */
const stay = ([lat, lng]: [number, number], name: string | null = null): PlanSpot => ({ source: "recorder", what: "visit", from: wallClock(DAY, "18:21"), to: wallClock(DAY, "21:44"), lat, lng, name });
/** His photographs at (lat, lng), as his library titles them. */
const photos = ([lat, lng]: [number, number], name: string | null): PlanSpot => ({ source: "photos", what: "3 photos", from: wallClock(DAY, "19:02"), to: wallClock(DAY, "20:15"), lat, lng, name });
/** `metres` north of (lat, lng). */
const north = ([lat, lng]: [number, number], metres: number): [number, number] => [lat + metres / 111_320, lng];

describe("a plan's venue found by its words near where he was", () => {
  it("finds the Lampworks: an evening plan with no address, his phone's stay at the venue, the nearest place of that name", () => {
    const answered: MapPlace[] = [
      madeUpPlace("way/1", "Sampletown Lampworks", PARK, LAMPWORKS, 240),
      madeUpPlace("node/2", "Sampletown Lampworks Theatre", THEATRE, north(LAMPWORKS, 90), 20),
      madeUpPlace("way/3", "Old Lampworks", { category: "landuse", type: "construction", addressType: "construction" }, north(LAMPWORKS, 6000), 200),
    ];
    const venue = venueNear("Lampworks", [stay(LAMPWORKS)], MAP, answered, []);
    expect(venue.found).toMatchObject({ label: "Sampletown Lampworks", lat: LAMPWORKS[0], lng: LAMPWORKS[1] });
    expect(venue.how).toBe('looked up "Lampworks" on the made-up map: Sampletown Lampworks (park), where he was (his phone\'s visit 6:21 pm–9:44 pm)');
    // Its radius holds the park and the stay's reach, so the stay that found it is near it.
    expect(venue.found!.radiusM).toBeGreaterThanOrEqual(LOOKUP_NEAR_M);
  });

  it("says so when the place's own name where he was agrees", () => {
    const venue = venueNear("Lampworks", [stay(LAMPWORKS), photos(LAMPWORKS, "Sampletown Lampworks")], MAP, [madeUpPlace("way/1", "Sampletown Lampworks", PARK, LAMPWORKS, 240)], []);
    expect(venue.how).toMatch(/; its own name there: Sampletown Lampworks \(3 photos 7:02 pm–8:15 pm\)$/);
  });

  it("never takes a suburb for the venue, nor a venue only named after it", () => {
    const answered: MapPlace[] = [
      madeUpPlace("relation/1", "Exampleton", SUBURB, LAMPWORKS, 3000),
      madeUpPlace("node/2", "Exampleton Cafe", { category: "amenity", type: "cafe", addressType: "amenity" }, LAMPWORKS, 20),
    ];
    const suburb = { found: null, how: '"Exampleton" names a suburb on the made-up map, not one venue' };
    expect(venueNear("Exampleton", [stay(LAMPWORKS)], MAP, answered, [])).toEqual(suburb);
    expect(venueNear("Exampleton", [stay(LAMPWORKS)], MAP, [answered[0]!], [])).toEqual(suburb);
  });

  it("takes a venue named exactly as a suburb is (a park of the suburb's name), never a hotel named after both", () => {
    const answered: MapPlace[] = [
      madeUpPlace("relation/1", "Riverside", SUBURB, LAMPWORKS, 3000),
      madeUpPlace("way/2", "Riverside", PARK, north(LAMPWORKS, 150), 400),
      madeUpPlace("node/3", "Riverside Hotel", { category: "tourism", type: "hotel", addressType: "tourism" }, LAMPWORKS, 20),
    ];
    expect(venueNear("Riverside", [stay(LAMPWORKS)], MAP, answered, []).found).toMatchObject({ label: "Riverside" });
  });

  it("finds no venue too far from where he was, saying how far the nearest is", () => {
    const venue = venueNear("Lampworks", [stay(LAMPWORKS)], MAP, [madeUpPlace("way/1", "Sampletown Lampworks", PARK, north(LAMPWORKS, 3300), 200)], []);
    expect(venue).toEqual({ found: null, how: 'the nearest venue "Lampworks" names on the made-up map, Sampletown Lampworks, is 3.2 km from where he was' });
    expect(venueNear("Lampworks", [stay(LAMPWORKS)], MAP, [], [])).toEqual({ found: null, how: 'the made-up map knows no venue "Lampworks" names near where he was' });
  });

  it("takes a spot's own name for a check by itself, the map knowing none of it there, but never a suburb's", () => {
    const venue = venueNear("Lampworks", [stay(north(LAMPWORKS, 400)), photos(LAMPWORKS, "Sampletown Lampworks")], MAP, [], []);
    expect(venue.found).toMatchObject({ label: "Sampletown Lampworks", lat: LAMPWORKS[0], lng: LAMPWORKS[1] });
    expect(venue.how).toBe('"Lampworks" is the place\'s own name where he was: Sampletown Lampworks (3 photos 7:02 pm–8:15 pm); the made-up map knows no venue of that name near there');
    // His library titles his photographs by their suburb as often as their venue: a suburb's name is no check.
    expect(venueNear("Exampleton", [photos(LAMPWORKS, "Exampleton")], MAP, [madeUpPlace("relation/1", "Exampleton", SUBURB, LAMPWORKS, 3000)], []).found).toBeNull();
  });

  it("finds an address by its house number and street", () => {
    const address: MapPlace = { ...madeUpPlace("way/9", "", { category: "building", type: "commercial", addressType: "building" }, LAMPWORKS, 30), houseNumber: "12", road: "Sample Street" };
    expect(venueNear("12 Sample Street", [stay(LAMPWORKS)], MAP, [address], []).found).toMatchObject({ label: "12 Sample Street" });
    expect(venueNear("14 Sample Street", [stay(LAMPWORKS)], MAP, [address], []).found).toBeNull();
  });
});

describe("what a place is", () => {
  it("takes a boundary, a settlement, a street and a kind of land for areas, and a venue, a building or a house for none", () => {
    const kind = (category: string, type: string, addressType: string) => isArea({ category, type, addressType });
    expect([kind("boundary", "administrative", "suburb"), kind("place", "suburb", "suburb"), kind("place", "town", "town"), kind("highway", "residential", "road"), kind("landuse", "retail", "retail")]).toEqual([true, true, true, true, true]);
    expect([kind("leisure", "park", "park"), kind("amenity", "theatre", "amenity"), kind("place", "house", "place"), kind("building", "commercial", "building")]).toEqual([false, false, false, false]);
  });

  it("measures from a spot to the nearest edge of a place's box, nothing inside it", () => {
    const box = madeUpPlace("way/1", "Sampletown Lampworks", PARK, LAMPWORKS, 200).box;
    expect(metresToBox({ lat: LAMPWORKS[0], lng: LAMPWORKS[1] }, box)).toBe(0);
    expect(Math.round(metresToBox({ lat: north(LAMPWORKS, 300)[0], lng: LAMPWORKS[1] }, box))).toBe(200);
    expect(spotWords(stay(LAMPWORKS))).toBe("his phone's visit 6:21 pm–9:44 pm");
  });
});
