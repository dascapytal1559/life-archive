// His home and his work never confirm a plan (the captain, 7 December 2026, of a drinks plan at a pub a street from his
// home, confirmed by his evening at home: "home and work stays never confirm a plan"). Where he stays at home or work
// is where he is most of his days, so a venue near either would be confirmed by any evening in, or found by it.
//
// His time at home or at work is a moment within NAMED_RADIUS_M of either (as the location history finds them) that is
// no farther from it than from the plan's place: so a friend's place a block from home, where he was, still confirms a
// plan there (the captain, 8 December 2026: "ur call", on the review's finding that every moment within 250 m of home
// was cut, so a plan a block from home could never be confirmed). So:
//
//   - a spot of his at home or at work, as near it as the venue found near that spot, finds no venue (venues.ts's
//     venueNear, homeTimeAt);
//   - the moments he was at home or at work are no location evidence for a plan (checks.ts's checkedPlans): they are cut
//     from his stretches near its place before the rule reads them (corroborate.ts), and a plan whose stretches near its
//     place were his time at home or work stays a plan, saying so, never his phone elsewhere;
//   - nor is a photograph he took at home or at work (within NAMED_RADIUS_M of either and no farther from it than from
//     the plan's place): it is cut before the rule reads his photographs.
//
// A plan that lasts days may be placed in an area (a town, a region), which has no middle to be nearer to: there all his
// time within NAMED_RADIUS_M of home or work is cut. And a place that holds his home never places such a plan at all
// (holdsHome): he would be in it on those days whatever his calendar said.

import { Effect } from "life-archive/sdk/server.ts";
import type { LocationNear, NamedSpot, NearAnswer, NearStretch } from "../services.ts";
import { isAt, metresBetween } from "./corroborate.ts";
import { NAMED_RADIUS_M, type FoundPlace } from "./places.ts";

/** His home and his work as the location history finds them before `before` (its latest visits Google marked so); none known, or the location history off, none. */
export const homeAndWork = (location: LocationNear["Service"] | null, before: number): Effect.Effect<NamedSpot[]> =>
  location === null
    ? Effect.succeed([])
    : Effect.map(Effect.all([location.named("home", before), location.named("work", before)]), (found) => found.filter((one): one is NamedSpot => one !== null && (one.from === "home" || one.from === "work")));

/**
 * The one of `homes` whose time the point (`lat`, `lng`) is, with a plan's place `metresToPlace` from it: within
 * NAMED_RADIUS_M of that home and no farther from it than from the place (see the top); null when none.
 */
export const homeTimeAt = (homes: readonly NamedSpot[], lat: number, lng: number, metresToPlace: number): NamedSpot | null =>
  homes.find((home) => {
    const metres = metresBetween(home.lat, home.lng, lat, lng);
    return metres <= NAMED_RADIUS_M && metres <= metresToPlace;
  }) ?? null;

/** His home, when `place` holds it and is more than a spot: an area's box, or a radius wider than his home's own reach; null when it does not. */
export const holdsHome = (place: Pick<FoundPlace, "lat" | "lng" | "radiusM" | "box">, homes: readonly NamedSpot[]): NamedSpot | null =>
  place.box !== undefined || place.radiusM > NAMED_RADIUS_M ? (homes.find((home) => home.from === "home" && isAt(place, home)) ?? null) : null;

/** `stretches` with each moment of `cut` (of the same source) taken out of them: what is left of each, in pieces. */
export function awayFrom(stretches: readonly NearStretch[], cut: readonly NearStretch[]): NearStretch[] {
  return stretches.flatMap((stretch) => {
    let pieces: NearStretch[] = [stretch];
    for (const out of cut.filter((one) => one.source === stretch.source)) {
      pieces = pieces.flatMap((piece) => {
        if (out.last < piece.first || out.first > piece.last) return [piece];
        return [
          ...(out.first > piece.first ? [{ ...piece, last: out.first, after: out.first }] : []),
          ...(out.last < piece.last ? [{ ...piece, first: out.last, before: out.last }] : []),
        ];
      });
    }
    return pieces;
  });
}

/** How long `stretches` last in all. */
const lasting = (stretches: readonly NearStretch[]): number => stretches.reduce((sum, stretch) => sum + stretch.last - stretch.first, 0);

/**
 * What `location` says of him near `spot` over [from, to) with his time at `homes` taken out (awayFrom: each moment
 * within NAMED_RADIUS_M of one and, where `spot` fills no box, no farther from it than from `spot`), and the home or work whose time was taken from
 * it (the first that took any), or null when none took any.
 */
export const nearAwayFromHomes = (location: LocationNear["Service"], homes: readonly NamedSpot[], spot: Pick<FoundPlace, "lat" | "lng" | "radiusM" | "box">, from: number, to: number): Effect.Effect<{ near: NearAnswer; cut: NamedSpot | null }> =>
  Effect.gen(function* () {
    const near = yield* location.near(spot.box ? { lat: spot.lat, lng: spot.lng, radiusM: 0, box: spot.box } : { lat: spot.lat, lng: spot.lng, radiusM: spot.radiusM }, from, to);
    let stretches: readonly NearStretch[] = near.stretches;
    let cut: NamedSpot | null = null;
    for (const home of homes) {
      const there = yield* location.near({ lat: home.lat, lng: home.lng, radiusM: NAMED_RADIUS_M, ...(spot.box ? {} : { nearerThan: { lat: spot.lat, lng: spot.lng } }) }, from, to);
      const left = awayFrom(stretches, there.stretches);
      if (lasting(left) >= lasting(stretches)) continue;
      cut ??= home;
      stretches = left;
    }
    return { near: cut === null ? near : { ...near, stretches }, cut };
  });
