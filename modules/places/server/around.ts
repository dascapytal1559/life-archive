// What the open places list has about a point: the one place someone who stopped there was at, when the list can tell,
// and the places to choose from when it cannot. What the PlacesAround service answers (../services.ts).
//
// The rule (the captain's plan for his location, approved 13 December 2026): a stop is named only when one venue sits
// within NEAR_M of it, so a crowd of shops names none; a path, a park or a monument is never what it is named for, as
// the list often has a park's pin in the wrong place; and a stop at a market or a mall gets the building's name, not a
// stall's. Measured on the list of greater Melbourne (270,000 places), four stops in five made up at its cafes, bars,
// restaurants and shops are in a crowd, so named nothing.
//
// The list has no outlines, so a building is known by its neighbours: at least SAY_SO other places about it write its
// name in their address, as a mall's shops do (which tells it from a shop the list calls a mall), and more than half of
// the places at the stop are in it, by their address: its name, or its street number.

import { Effect, Layer } from "life-archive/sdk/server.ts";
import { PlacesAround, type PlaceAround } from "../services.ts";
import type { OverturePlace } from "../wire.ts";
import { plain } from "./names.ts";
import type { OvertureCopy } from "./overture.ts";

/** A place at most this far from a stop may be where he was, in metres. */
const NEAR_M = 25;
/** A market's or a mall's pin is at most this far from its stalls and shops, in metres. */
const BUILDING_M = 150;
/** The places to choose from are at most this far, in metres: wider than NEAR_M, as a fix may be rough and a big place's pin far off. */
const CHOICE_M = 100;
/** ... and at most this many. */
const CHOICES = 12;
/** How many neighbours write a building's name in their address before it is one. */
const SAY_SO = 3;

const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** Overture's categories of the buildings whose name stands for everything in them. */
const BUILDINGS = words("shopping_mall farmers_market market");

/** Its categories of venue: somewhere people stop and stay, whose name a stop may take. */
const VENUES = words(`
  ${[...BUILDINGS].join(" ")}
  restaurant cafe casual_eatery bar coffee_shop fast_food_restaurant smoothie_juice_bar non_alcoholic_beverage_venue alcoholic_beverage_venue food_and_drink food_court food_truck_stand
  brewery winery distillery lounge nightlife_venue dance_club comedy_club casino
  shopping department_store superstore warehouse_club_store discount_store convenience_store specialty_store second_hand_store food_and_beverage_store fashion_and_apparel_store
  hardware_home_and_garden_store flowers_and_gifts_store sporting_goods_store pharmacy_and_drug_store electronics_store arts_crafts_and_hobby_store books_music_and_video_store
  personal_care_and_beauty_store animal_and_pet_store toys_and_games_store office_supply_store musical_instrument_and_pro_audio_store
  library museum art_gallery aquarium zoo cultural_center music_venue theatre_venue performing_arts_venue movie_theater event_venue gaming_venue arcade amusement_park stadium_arena
  gym fitness_studio sport_or_fitness_facility swimming_pool skating_rink
`);

/** Its categories of open ground and landmarks: something to choose, never what a stop is named for, nor a rival to a venue. */
const GROUNDS = words(`
  park dog_park national_park nature_reserve playground garden beach river lake mountain forest waterfall island canal hot_springs land_feature geographic_entities
  recreational_trail_or_path bridge pier public_plaza public_fountain monument memorial_site historic_site sculpture_statue street_art lighthouse cemetery
`);

/** Its categories that are nowhere he would stop: who comes to him, a machine in a wall, a team. Passed over altogether. */
const NOWHERE = words("home_service atm parking public_restroom ev_charging_station sport_league sport_team taxi_or_ride_share_service");

interface Measured {
  place: OverturePlace;
  meters: number;
}

/** A street's name cut short, as addresses write it. */
const STREETS: Readonly<Record<string, string>> = {
  st: "street", rd: "road", ave: "avenue", av: "avenue", hwy: "highway", pde: "parade", ln: "lane", dr: "drive", pl: "place", bvd: "boulevard", blvd: "boulevard", cct: "circuit", ct: "court", tce: "terrace", cres: "crescent", sq: "square",
};
const STREET_ENDS = [...new Set([...Object.keys(STREETS), ...Object.values(STREETS), "way", "esplanade"])].join("|");
/** "12/163-165 Sample St": a unit of it, its first number, its last, and the street. */
const NUMBERED = new RegExp(String.raw`(?:\d+[a-z]?\s*/\s*)?(\d+)[a-z]?(?:\s*[-–]\s*(\d+)[a-z]?)?\s+((?:[a-z]+\s+){1,3}?)(${STREET_ENDS})\b`, "g");

interface Numbered {
  from: number;
  to: number;
  street: string;
}

/** Each numbered street an address writes. */
function numberedStreets(address: string): Numbered[] {
  const text = address.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9/–-]+/g, " ");
  return [...text.matchAll(NUMBERED)].map(([, first, last, street, end]) => ({ from: Number(first), to: Number(last ?? first), street: `${street!.trim()} ${STREETS[end!] ?? end}` }));
}

/** Whether `place`'s address writes the name of `building`. */
const saysSo = (place: OverturePlace, building: OverturePlace): boolean => place.address !== null && ` ${plain(place.address)} `.includes(` ${plain(building.name)} `);

/** Whether `place` is in `building`: it is the building, or its address has the building's name or street number. */
function inside(place: OverturePlace, building: OverturePlace): boolean {
  if (plain(place.name) === plain(building.name) || saysSo(place, building)) return true;
  if (place.address === null || building.address === null) return false;
  const doors = numberedStreets(building.address);
  return numberedStreets(place.address).some((at) => doors.some((door) => at.street === door.street && at.from <= door.to && door.from <= at.to));
}

/** The places of the list about a point, nearest first, and what is told of them. */
class About {
  private readonly all: readonly Measured[];

  constructor(list: OvertureCopy, lat: number, lng: number) {
    this.all = list.within(lat, lng, BUILDING_M).filter(({ place }) => !NOWHERE.has(place.category ?? ""));
  }

  /** Those within `meters`, one for each name. */
  private upTo(meters: number): Measured[] {
    const seen = new Set<string>();
    return this.all.filter((one) => {
      const name = plain(one.place.name);
      return one.meters <= meters && !seen.has(name) && Boolean(seen.add(name));
    });
  }

  /** The places he may have been in. */
  private rivals(): OverturePlace[] {
    return this.upTo(NEAR_M).flatMap(({ place }) => (GROUNDS.has(place.category ?? "") ? [] : [place]));
  }

  /** The market or mall most of the places at the point are in, the one that holds the most of them; null for none. */
  building(): Measured | null {
    const rivals = this.rivals();
    let most: { building: Measured; holds: number } | null = null;
    for (const one of this.all) {
      if (!BUILDINGS.has(one.place.category ?? "")) continue;
      const holds = rivals.filter((place) => inside(place, one.place)).length;
      if (holds * 2 <= rivals.length || (most !== null && holds <= most.holds)) continue;
      const name = plain(one.place.name);
      if (new Set(this.all.filter(({ place }) => plain(place.name) !== name && saysSo(place, one.place)).map(({ place }) => plain(place.name))).size >= SAY_SO) most = { building: one, holds };
    }
    return most?.building ?? null;
  }

  named(): string | null {
    const building = this.building();
    if (building) return building.place.name;
    const [only, ...others] = this.rivals();
    return only && others.length === 0 && VENUES.has(only.category ?? "") ? only.name : null;
  }

  choices(): PlaceAround[] {
    const building = this.building();
    const nearest = this.upTo(CHOICE_M).filter(({ place }) => building === null || plain(place.name) !== plain(building.place.name));
    return [...(building ? [building] : []), ...nearest].slice(0, CHOICES).map(({ place, meters }) => ({ name: place.name, what: place.category?.replace(/_/g, " ") ?? null, meters: Math.round(meters) }));
  }
}

/** The service over the open places list `list`. */
export const placesAround = (list: OvertureCopy): PlacesAround["Service"] => ({
  named: (lat, lng) => Effect.sync(() => new About(list, lat, lng).named()),
  around: (lat, lng) => Effect.sync(() => new About(list, lat, lng).choices()),
});

/** The service's layer over the open places list `list`. */
export const placesAroundLayer = (list: OvertureCopy): Layer.Layer<PlacesAround> => Layer.succeed(PlacesAround, placesAround(list));
