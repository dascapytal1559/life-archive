// The legs of a ride he tells of by the place he rode to: the trip there and the trip back (the captain, 13 December
// 2026: "I guess just the idea of like, I rode the bike to [the market] today, is enough for you to conclude,
// the trip to [the market], and then back home are both bikes"). One sentence, so one call
// (walksTools.ts's location_history_rode); his word on each leg is then kept as any other's is (walksAndRides.ts's `say`).
//
// The place is found among the recorder's visits of the day: those within its radius, what each visit may be off by
// allowed. Visits one after another there are one stay (iOS splits one now and then). The leg there is the trip that
// reached the stay and the leg back the trip that left it, its record known by the visit it will leave even before he
// has left, so his word can be kept while he is still there.

import type { DatabaseSync } from "node:sqlite";
import { metresBetween, type LatLng } from "../wire.ts";
import { deviceVisits, type DeviceVisit } from "./recorderDays.ts";
import { tripId, tripSpans, type TripSpan } from "./recorderTrips.ts";

/** Which legs he rode. */
export const LEGS = ["both", "there", "back"] as const;
export type Legs = (typeof LEGS)[number];

/** A leg: its trip's record, and its span, its end null until he arrives (its start too, until he leaves). */
export interface Leg {
  leg: "there" | "back";
  record: string;
  start: number | null;
  end: number | null;
}

/** A leg of `trip`, its end known only once it has ended. */
const legOf = (leg: Leg["leg"], trip: TripSpan): Leg => ({ leg, record: trip.id, start: trip.start, end: trip.toVisit === null ? null : trip.end });

/** The legs to and from each stay at `place` on [from, to) at `now`, a stay after another: one stay is one ride there and back. */
export function staysAt(db: DatabaseSync, now: number, from: number, to: number, place: LatLng, radiusM: number): Leg[][] {
  const near = (visit: DeviceVisit) => metresBetween(visit.place, place) <= radiusM + visit.accuracyM;
  const visits = deviceVisits(db, now).sort((a, b) => a.device.localeCompare(b.device) || a.from - b.from || a.to - b.to);
  const trips = tripSpans(db, now, 0, Number.MAX_SAFE_INTEGER);
  const stays: DeviceVisit[][] = [];
  visits.forEach((visit, n) => {
    if (!near(visit)) return;
    const before = visits[n - 1];
    if (before && before.device === visit.device && near(before)) stays.at(-1)!.push(visit);
    else stays.push([visit]);
  });
  return stays
    .filter((stay) => stay[0].from < to && Math.max(...stay.map((visit) => visit.to)) >= from)
    .map((stay) => {
      const ids = new Set(stay.map((visit) => visit.id));
      const there = trips.find((trip) => trip.toVisit !== null && ids.has(trip.toVisit.id) && !ids.has(trip.fromVisit.id));
      const back = trips.find((trip) => ids.has(trip.fromVisit.id) && (trip.toVisit === null || !ids.has(trip.toVisit.id)));
      const last = stay.reduce((a, b) => (b.to >= a.to ? b : a));
      return [
        ...(there ? [legOf("there", there)] : []),
        ...(back ? [legOf("back", back)] : last.ends === "now" ? [{ leg: "back" as const, record: tripId(last.id), start: null, end: null }] : []),
      ];
    });
}
