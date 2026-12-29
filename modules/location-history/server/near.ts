// The LocationNear service the location history offers (../services.ts): when he was near a place over a span, read
// as the agents' location_history_range reads it (range.ts: both sources kept apart, each record the span overlaps
// whole, a rough fix no moment), and where a place he named is (range.ts's placeOf: home, work, or a place Google named a
// visit), and where he stayed over a span (his visits, with the name Google gave a place, and where his trips ended, each
// source's), and the days it gains something of as it comes (arrivals.ts). The plans module asks it whether a plan on his calendar happened where it said, and where he was through a
// plan whose place no name it knows says (modules/plans/).

import type { DatabaseSync } from "node:sqlite";
import { Clock, Effect, Layer } from "life-archive/sdk/server.ts";
import { LocationNear, type CoveredSpan, type NearAnswer, type NearSpot, type Stay } from "../services.ts";
import { arrivals } from "./arrivals.ts";
import { googleMoments, nearIn, placeOf, recorderMoments, spanOf, type Moment, type NearPlace, type Span } from "./range.ts";

/** When he was near `spot` over [from, to) at `now`. */
export function nearAnswer(db: DatabaseSync, spot: NearSpot, from: number, to: number, now: number): NearAnswer {
  const span = spanOf(db, from, to, now);
  const place: NearPlace = { label: "", place: [spot.lat, spot.lng], radiusM: spot.radiusM, from: "given" };
  const sources = { google: googleMoments(span), recorder: recorderMoments(span) };
  let closestM: number | null = null;
  const stretches = (["google", "recorder"] as const).flatMap((source) => {
    const found = nearIn(sources[source], place, spot.nearerThan ? [spot.nearerThan.lat, spot.nearerThan.lng] : undefined, spot.box);
    if (found.closest && (closestM === null || found.closest.metres < closestM)) closestM = Math.round(found.closest.metres);
    const at = (moment: Moment | null) => (moment === null ? null : moment.at);
    return found.stretches.map((stretch) => ({ source, first: stretch.first.at, last: stretch.last.at, before: at(stretch.before), after: at(stretch.after) }));
  });
  return { covered: coveredIn(db, span), stretches, closestM };
}

/**
 * When `span`'s records have him somewhere (NearAnswer's `covered`). What only fills a silence covers nothing but its
 * points: a recorder trip is the gap between two visits (recorderTrips.ts), so a phone that died in it looks the same;
 * a visit the phone sent no departure of is read as lasting to its next event (recorderDays.ts), whenever that came;
 * and one still open is an old phone's when another phone has sent something since.
 */
function coveredIn(db: DatabaseSync, span: Span): CoveredSpan[] {
  const othersSince = db.prepare("SELECT 1 FROM recorder_event n JOIN recorder_device d ON d.id = n.device_id WHERE d.name <> ? AND n.captured_at > ? LIMIT 1");
  const records: CoveredSpan[] = [
    ...span.google.visits.map((one) => ({ first: one.start, last: one.end })),
    ...span.google.trips.map((one) => ({ first: one.start, last: one.end })),
    ...span.google.points.map((one) => ({ first: one.at, last: one.at })),
    ...span.recorder.points.map((one) => ({ first: one.at, last: one.at })),
    ...span.recorder.visits.map((one) => {
      const whole = one.ends === "departure" || (one.ends === "now" && othersSince.get(span.recorder.devices.get(one.id) ?? "", one.capturedAt) === undefined);
      return { first: one.from, last: whole ? one.to : Math.max(one.from, Math.min(one.to, one.capturedAt)) };
    }),
  ].sort((a, b) => a.first - b.first);
  const covered: Array<{ first: number; last: number }> = [];
  for (const one of records) {
    const before = covered.at(-1);
    if (before !== undefined && one.first <= before.last) before.last = Math.max(before.last, one.last);
    else covered.push({ ...one });
  }
  return covered;
}

/**
 * Where he stayed over [from, to) at `now`: each source's visits the span overlaps (whole, from their start to their
 * end), and where each trip that ended in it ended (an open trip has no end yet), by when each began.
 */
export function staysIn(db: DatabaseSync, from: number, to: number, now: number): Stay[] {
  const span = spanOf(db, from, to, now);
  const stays: Stay[] = [
    ...span.google.visits.map((v): Stay => ({ source: "google", what: "visit", from: v.start, to: v.end, lat: v.place[0], lng: v.place[1], name: v.name })),
    ...span.google.trips.filter((t) => t.end >= from && t.end < to).map((t): Stay => ({ source: "google", what: "trip end", from: t.end, to: t.end, lat: t.to[0], lng: t.to[1], name: null })),
    ...span.recorder.visits.map((v): Stay => ({ source: "recorder", what: "visit", from: v.from, to: v.to, lat: v.place[0], lng: v.place[1], name: null })),
    ...span.recorder.trips.flatMap((t): Stay[] => (t.to === null || t.end < from || t.end >= to ? [] : [{ source: "recorder", what: "trip end", from: t.end, to: t.end, lat: t.to[0], lng: t.to[1], name: null }])),
  ];
  return stays.filter((stay) => stay.from < to && stay.to >= from).sort((a, b) => a.from - b.from || a.to - b.to);
}

/** The service over the module's database `db`. */
export const locationNearLayer = (db: DatabaseSync): Layer.Layer<LocationNear> =>
  Layer.succeed(LocationNear, {
    near: (spot, from, to) => Clock.currentTimeMillis.pipe(Effect.map((now) => nearAnswer(db, spot, from, to, now))),
    named: (name, before) =>
      Effect.sync(() => {
        const found = placeOf(db, { place: name }, before);
        if (typeof found === "string" || found.from === "given") return null;
        return { label: found.label, lat: found.place[0], lng: found.place[1], from: found.from };
      }),
    stays: (from, to) => Clock.currentTimeMillis.pipe(Effect.map((now) => staysIn(db, from, to, now))),
    changes: arrivals(db),
  });
