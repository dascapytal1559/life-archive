// Finding a plan's place from where he was: the captain (5 December 2026), of an expo on his calendar at a venue the
// archive could not place though his ride ended there, "if you did [fetch locations from events], it would match that
// I did ride to Cremorne and the event is at Cremorne"; and (6 December 2026), of an evening plan with no address, "it can
// take my wording or it can take the calendar's wording and do a ... Google Maps search, and tries to see if there is a
// [venue] within a certain radius of the photo location ... We're not teaching places, we're more setting up a system
// that can dynamically check places." So a plan whose place no name it knows says (places.ts) is placed by its words,
// checked against a map near where he actually was through it:
//
//   - its spots: where he stayed in its window (the location history's visits, with the name Google gave a place, and
//     where its trips ended: LocationNear's stays), where a workout of his ended (WorkoutEnds: he rode there), and where
//     his photographs were taken (PhotoPlaces, each run of them within PHOTO_SPOT_M of its first one spot, with the
//     place his library titles them by); one that was his time at home or at work finds no venue (homes.ts, venues.ts:
//     a venue near either would be found by any evening in);
//   - another module (the day reconcile) asks the archive's AI which words of its title, its location or his words on
//     it name its venue, and hands them back (lookUp): never a spot, which stays here;
//   - the words are looked up in the open places list kept on the Mac (the places module's PlacesByName), within
//     LOOKUP_NEAR_M of each spot, with nothing asked of anyone; and, where it knows no such venue, on the map
//     (lookup.ts) over a coarse area around each spot, and a venue found where the
//     rules say (venues.ts: a real venue of that name within reach of a spot, or a spot whose own name holds them;
//     never a suburb or any other area, but for a plan that lasts days: days.ts) places that plan alone, kept with how it was found (db.ts's place_look), and
//     the plan is checked again at once (checks.ts). Nothing is taught: a place he names himself is taught by
//     plans_place_teach, as ever.
//
// Every plan looked for is kept so, found or not, so it is asked once while its title and location read the same, and,
// when no venue was found, while his words on it, the rules and where he was are the same (checks.ts's lookStands, and
// spotsStamp: words his journal or an agent keeps later are looked up, and so is it all by a place a late source has him at); one the map could not be asked for now is left to be asked again. A plan is looked for only once it has ended, when it
// was not declined, and says something (a title, or a location that is not a
// link to a call), and only with a spot: one with none is left for when a source imported later has him somewhere
// through it.

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, Option, transaction, type ModuleCalendar } from "life-archive/sdk/server.ts";
import { LocationNear, PhotoPlaces, PlacesByName, WorkoutEnds, type NamedSpot, type UnplacedPlan, type VenueWords, type VenuesLooked } from "../services.ts";
import { checkedPlans, keep, LOOK_RULES, lookStands, placeOf } from "./checks.ts";
import { metresBetween, windowOf } from "./corroborate.ts";
import { lastsDays } from "./days.ts";
import { areaOf, LookupFailed, type MapPlace, type PlaceMap } from "./lookup.ts";
import { names } from "./places.ts";
import { planNumbered, plansOn, type Plan, type PlanRows } from "./plans.ts";
import { homeAndWork } from "./homes.ts";
import { areaAround, LOOKUP_NEAR_M, venueNear, type PlanSpot, type Venue } from "./venues.ts";
import { hisWordsOn, wordsStamp } from "./words.ts";

/** Photographs within this of the first of a run of them are one spot, in metres. */
export const PHOTO_SPOT_M = 150;
/** A location that is a call, not a place. */
const CALL = /(https?:\/\/|zoom\.us|meet\.google|teams\.microsoft|webex)/i;

/** Whether `plan` is one to look for by where he was (see the top), its place aside. */
export const lookable = (plan: Plan, now: number): boolean =>
  plan.end <= now && plan.answer !== "declined" && (plan.title.trim() !== "" || plan.location.trim() !== "") && !CALL.test(plan.location);

/** The looks of `plans` that still stand (checks.ts's lookStands), given his words on each (`words`), by plan: whether a venue was found, and the stamp of where he was then. */
const lookedFor = (db: DatabaseSync, plans: readonly Plan[], words: ReadonlyMap<number, string[]>): Map<number, { found: boolean; spots: string }> => {
  const rows = db.prepare("SELECT plan_id AS id, title, location, label, said, rules, spots FROM place_look WHERE plan_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(plans.map((plan) => plan.id))) as Array<{ id: number; title: string; location: string; label: string | null; said: string; rules: number; spots: string }>;
  const looked = new Map(rows.map((row) => [row.id, row]));
  return new Map(plans.flatMap((plan) => {
    const look = looked.get(plan.id);
    return look !== undefined && lookStands(look, plan, wordsStamp(words.get(plan.id) ?? [])) ? [[plan.id, { found: look.label !== null, spots: look.spots }] as const] : [];
  }));
};

/** Where he was through a plan as one stamp, whatever says so and when: each spot to some 100 m. */
export const spotsStamp = (spots: readonly PlanSpot[]): string =>
  createHash("sha256").update(JSON.stringify([...new Set(spots.map((spot) => `${spot.lat.toFixed(3)},${spot.lng.toFixed(3)}`))].sort())).digest("hex");

/** His photographs in a window as spots: each run within PHOTO_SPOT_M of its first, at their middle, named as his library first titles one of them. */
export function photoSpots(photos: ReadonlyArray<{ taken: number; lat: number; lng: number; place: string | null }>): PlanSpot[] {
  const runs: Array<Array<{ taken: number; lat: number; lng: number; place: string | null }>> = [];
  for (const photo of photos) {
    const run = runs.at(-1);
    if (run && metresBetween(run[0]!.lat, run[0]!.lng, photo.lat, photo.lng) <= PHOTO_SPOT_M) run.push(photo);
    else runs.push([photo]);
  }
  return runs.map((run) => ({
    source: "photos", what: `${run.length} photo${run.length === 1 ? "" : "s"}`, from: run[0]!.taken, to: run.at(-1)!.taken,
    lat: run.reduce((sum, one) => sum + one.lat, 0) / run.length, lng: run.reduce((sum, one) => sum + one.lng, 0) / run.length,
    name: run.find((one) => one.place !== null)?.place ?? null,
  }));
}

/** Where he was through `plan`'s window, from each source that is on, the earliest first. */
export const spotsOf = (plan: Pick<Plan, "start" | "end" | "allDay">): Effect.Effect<PlanSpot[]> =>
  Effect.gen(function* () {
    const { from, to } = windowOf(plan);
    const location = Option.getOrNull(yield* Effect.serviceOption(LocationNear));
    const workouts = Option.getOrNull(yield* Effect.serviceOption(WorkoutEnds));
    const photos = Option.getOrNull(yield* Effect.serviceOption(PhotoPlaces));
    const spots: PlanSpot[] = [
      ...(location ? yield* location.stays(from, to) : []).map((stay): PlanSpot => ({ source: stay.source, what: stay.what, from: stay.from, to: stay.to, lat: stay.lat, lng: stay.lng, name: stay.name })),
      ...(workouts ? yield* workouts.between(from, to) : []).map((end): PlanSpot => ({ source: "workout", what: `${end.family} end`, from: end.end, to: end.end, lat: end.lat, lng: end.lng, name: null })),
      ...photoSpots((photos ? yield* photos.between(from, to) : null) ?? []),
    ];
    return spots.sort((a, b) => a.from - b.from || a.to - b.to);
  });

/** The plans on the archive days [from, to) reaches to look for by where he was (see the top), with his words on each; those with no spot left out. */
export const unplacedBetween = (db: DatabaseSync, from: number, to: number): Effect.Effect<UnplacedPlan[]> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const plans = plansOn(db, from, to).filter((plan) => lookable(plan, now));
    const words = hisWordsOn(db, plans.map((plan) => plan.id));
    const looked = lookedFor(db, plans, words);
    const unplaced: UnplacedPlan[] = [];
    for (const plan of plans) {
      const look = looked.get(plan.id);
      if (look?.found || (yield* placeOf(db, plan)) !== null) continue;
      const spots = yield* spotsOf(plan);
      if (spots.length > 0 && look?.spots !== spotsStamp(spots)) unplaced.push({ id: plan.id, title: plan.title, location: plan.location, start: plan.start, end: plan.end, lastsDays: lastsDays(plan), words: words.get(plan.id) ?? [] });
    }
    return unplaced;
  });

/** The venue's words as asked about: trimmed, one space between, when its plan says them as whole words (its title, location or his words on it) and they say something. */
const venueIn = (said: readonly string[], venue: string): string | null => {
  const words = venue.trim().replace(/\s+/g, " ");
  return words.length >= 3 && said.some((one) => names(one, words)) ? words : null;
};

/** The open places list's name, as the evidence says it. */
const LIST = "the open places list";

/**
 * What the open places list on this Mac calls `words` near each of `spots`, as a map's answers: only a place wholly so
 * named when `exact` (a trip to a region is no shop whose name begins with it). The list says which places the words
 * name, however each writes them (apostrophes, accents), so they are among each one's names here.
 */
const listedNear = (list: PlacesByName["Service"] | null, words: string, spots: readonly PlanSpot[], exact: boolean): Effect.Effect<MapPlace[]> =>
  Effect.gen(function* () {
    const found = new Map<string, MapPlace>();
    for (const spot of list === null ? [] : spots) {
      for (const { id, name, what, lat, lng, exact: whole } of yield* list!.near(words, { lat: spot.lat, lng: spot.lng }, LOOKUP_NEAR_M)) {
        if (whole || !exact) found.set(id, { id, name, names: [words], category: "", type: what ?? "", addressType: "", lat, lng, box: { south: lat, north: lat, west: lng, east: lng }, houseNumber: null, road: null });
      }
    }
    return [...found.values()];
  });

/**
 * The venue `words` name near where he was: in the open places list kept on the Mac, then, for a plan that lasts days
 * (`wide`), the area they name on `map` that he was in, then on `map` over the coarse area around each spot.
 */
const venueOf = (words: string, spots: readonly PlanSpot[], homes: readonly NamedSpot[], wide: boolean, list: PlacesByName["Service"] | null, map: PlaceMap): Effect.Effect<Venue, LookupFailed> =>
  Effect.gen(function* () {
    // A spot's own name finds a venue only once the map has said whether the words are an area's (venues.ts), so the list is asked by place alone.
    const nameless = spots.map((spot) => ({ ...spot, name: null }));
    const listed = venueNear(words, nameless, LIST, yield* listedNear(list, words, spots, wide), homes);
    if (listed.found !== null) return listed;
    if (wide) {
      const area = areaAround(words, spots, map.name, yield* map.anywhere(words), homes);
      if (area?.found) return area;
      const near = yield* answersNear(map, words, spots);
      return areaAround(words, spots, map.name, near, homes) ?? area ?? venueNear(words, spots, map.name, near, homes);
    }
    return venueNear(words, spots, map.name, yield* answersNear(map, words, spots), homes);
  });

/** What `map` answers for `words` over the coarse area around each of `spots`, each area asked once. */
const answersNear = (map: PlaceMap, words: string, spots: readonly PlanSpot[]): Effect.Effect<MapPlace[], LookupFailed> =>
  Effect.gen(function* () {
    const areas = new Map(spots.map((spot) => areaOf(spot.lat, spot.lng)).map((area) => [area.key, area]));
    const found = new Map<string, MapPlace>();
    for (const area of areas.values()) for (const place of yield* map.search(words, area)) found.set(place.id, place);
    return [...found.values()];
  });

/**
 * Looks up the venue each of `named` names, near where he was through its plan, on `map` (null: the lookup is off, so
 * nothing is looked up and nothing kept); see the top and DayPlans' lookUp.
 */
export const lookUpVenues = (rows: PlanRows, calendar: Pick<ModuleCalendar, "push">, map: PlaceMap | null, named: readonly VenueWords[], keptBy: string): Effect.Effect<VenuesLooked, Error> =>
  Effect.gen(function* () {
    const plans = new Map<number, Plan>();
    for (const one of named) {
      const plan = planNumbered(rows.db, one.planId);
      if (plan === null) return yield* Effect.fail(new Error(`there is no plan ${one.planId}`));
      if (!plan.gone) plans.set(plan.id, plan);
    }
    if (map === null) return { placed: [], unreached: 0 };
    const location = Option.getOrNull(yield* Effect.serviceOption(LocationNear));
    const list = Option.getOrNull(yield* Effect.serviceOption(PlacesByName));
    const current = hisWordsOn(rows.db, [...plans.keys()]);
    const looks: Array<{ plan: Plan; spots: readonly PlanSpot[]; said: readonly string[]; words: string; venue: Venue }> = [];
    let unreached = 0;
    for (const one of named) {
      const plan = plans.get(one.planId);
      if (plan === undefined || looks.some((look) => look.plan.id === plan.id) || (yield* placeOf(rows.db, plan)) !== null) continue;
      const spots = yield* spotsOf(plan);
      if (spots.length === 0) continue;
      const said = (current.get(plan.id) ?? []).filter((word) => one.words.includes(word));
      const venue = venueIn([plan.title, plan.location, ...said], one.venue);
      if (venue === null) {
        const how = one.venue.trim() === "" ? `no venue named in its words${one.why ? `: ${one.why}` : ""}` : `"${one.venue.trim()}" is not in its title, its location or his words as whole words`;
        looks.push({ plan, spots, said, words: "", venue: { found: null, how } });
        continue;
      }
      // A spot that was his time at home or at work finds no venue (homes.ts).
      const found = yield* venueOf(venue, spots, yield* homeAndWork(location, plan.end), lastsDays(plan), list, map).pipe(Effect.catchTag("LookupFailed", () => Effect.succeed(null)));
      if (found === null) unreached++;
      else looks.push({ plan, spots, said, words: venue, venue: found });
    }
    const now = yield* Clock.currentTimeMillis;
    transaction(rows.db, () => {
      const look = rows.db.prepare(
        `INSERT INTO place_look (plan_id, title, location, said, words, label, lat, lng, radius_m, south, north, west, east, how, rules, spots, looked_by, looked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (plan_id) DO UPDATE SET title = excluded.title, location = excluded.location, said = excluded.said, words = excluded.words, label = excluded.label, lat = excluded.lat,
           lng = excluded.lng, radius_m = excluded.radius_m, south = excluded.south, north = excluded.north, west = excluded.west, east = excluded.east, how = excluded.how, rules = excluded.rules, spots = excluded.spots, looked_by = excluded.looked_by, looked_at = excluded.looked_at`,
      );
      for (const { plan, spots, said, words, venue } of looks) {
        const found = venue.found;
        look.run(plan.id, plan.title, plan.location, wordsStamp(said), words, found?.label ?? null, found?.lat ?? null, found?.lng ?? null, found?.radiusM ?? null, found?.box?.south ?? null, found?.box?.north ?? null, found?.box?.west ?? null, found?.box?.east ?? null, venue.how, LOOK_RULES, spotsStamp(spots), keptBy, now);
      }
    });
    const placed = looks.flatMap(({ plan, venue }) => (venue.found === null ? [] : [{ planId: plan.id, label: venue.found.label, how: venue.how }]));
    if (placed.length > 0) keep(rows, calendar, yield* checkedPlans(rows.db, placed.map((one) => plans.get(one.planId)!), now), now);
    return { placed, unreached };
  });
