// A place as the location history's tools answer it (agents.ts's location_history_range, walksTools.ts's
// location_history_walks): its coordinates to six decimals, as Google's exports write them, and Home or Work
// beside them when it lies within NAMED_RADIUS_M of one the newest export marks.

import { namedNear, type LatLng, type NamedPlace } from "../wire.ts";

/** Degrees to six decimals, as the export writes them. */
const degrees = (n: number): number => Number(n.toFixed(6));

/** Coordinates as answered. */
export const latLng = ([lat, lng]: LatLng) => ({ lat: degrees(lat), lng: degrees(lng) });

/** A place as answered, Home or Work named; null where it is not known (a recorder trip still under way has no end yet). */
export const placeAnswered = (place: LatLng | null, named: readonly NamedPlace[]) => (place === null ? null : { ...latLng(place), named: namedNear(place, named) });
