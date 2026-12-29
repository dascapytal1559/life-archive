// What the recorder's fixes say of his going on foot, beside what the phone's motion says: the second signal a walk is
// written by (outings.ts), and what tells a vehicle from a walk whatever the phone called it (recorderTrips.ts). The one
// place these signals live: the recorder's steps and measured speeds (its contract's version 3; recorderSignals.ts's
// stepsOver), which nothing judges a walk by yet, join here, as another way to say a span was too fast for a walk, or
// took him somewhere on foot.
//
// Too fast (fastSpans). Between a fix and the next at least FAST_OVER_MS after it, he went faster than WALKING_MAX_KMH,
// what both fixes may be off by taken off the distance first: a walk never reads so, and a ride, a tram and a car all do
// (the captain, 13 December 2026: "Like, just detect that it's not a walk and, you know, it's a little too fast to be a
// walk. And then so assume it's like in some sort of a vehicle"). The phone calls a slow ride or a tram's crawl walking
// for minutes on end, which is why its word alone is not taken.
//
// Over ground (groundOf). Whether a walk took him anywhere: where he was through it, and just before and after it, by
// his fixes and the places of his visits. It went somewhere when the way through them is GROUND_MIN_M or more and took
// him GROUND_REACH_M from where he began, what each is off by taken off. Pacing indoors is walking to the phone and goes
// nowhere; fixes can say either only where there are some, so a walk with too few of them is untold.

import { metresBetween, WALKING_MAX_KMH, type LatLng } from "../wire.ts";
import { metersAlong, wayOf, type Fix } from "./fixes.ts";

/** A span of time, ms. */
export interface Span {
  from: number;
  to: number;
}

/** A speed is read between fixes at least this far apart in time: a minute, over which what they are off by matters less. */
export const FAST_OVER_MS = 60_000;
/** A walk is of at least this much ground: half a kilometre. */
export const GROUND_MIN_M = 500;
/** ... and takes him at least this far from where he began: a hundred metres. */
export const GROUND_REACH_M = 100;
/** ... by at least this many fixes taken in it: two visits a way apart alone do not say he walked between them. */
const GROUND_MIN_FIXES = 2;
/** Longer than this with no word of where he was, his fixes cannot say he stayed: ten minutes. */
const BLIND_MS = 10 * 60_000;
/** A fix this long before or after a walk still says where it began or ended: half an hour of rest, or of the phone asleep. */
const AROUND_MS = 30 * 60_000;

/** The spans of `fixes` (by time, jumps left out) over which he went too fast to be walking, those that touch joined. */
export function fastSpans(fixes: readonly Fix[]): Span[] {
  const good = fixes.filter((fix) => !fix.jump);
  const spans: Span[] = [];
  let m = 0;
  for (const fix of good) {
    while (m < good.length && good[m].at - fix.at < FAST_OVER_MS) m++;
    const next = good[m];
    if (next === undefined) break;
    const meters = metresBetween(fix.place, next.place) - fix.accuracyM - next.accuracyM;
    if ((meters / (next.at - fix.at)) * 3600 <= WALKING_MAX_KMH) continue;
    const last = spans.at(-1);
    if (last && fix.at <= last.to) last.to = Math.max(last.to, next.at);
    else spans.push({ from: fix.at, to: next.at });
  }
  return spans;
}

/** How much of [from, to] `spans` (none overlapping another) cover, ms. */
export const covered = (spans: readonly Span[], from: number, to: number): number => spans.reduce((sum, span) => sum + Math.max(0, Math.min(span.to, to) - Math.max(span.from, from)), 0);

/** How much of [from, to] was too fast to be a walk by `fixes` (by time), ms, and how fast he went over the stretches that were, along them, km/h (0 with none). */
export function fastOver(fixes: readonly Fix[], from: number, to: number): { ms: number; kmh: number } {
  const spans = fastSpans(fixes).filter((span) => span.to > from && span.from < to);
  const meters = spans.reduce((sum, span) => sum + metersAlong(wayOf(fixes.filter((fix) => fix.at >= span.from && fix.at <= span.to))), 0);
  const ms = spans.reduce((sum, span) => sum + span.to - span.from, 0);
  return { ms: covered(spans, from, to), kmh: ms === 0 ? 0 : (meters / ms) * 3600 };
}

/** A place he was at over a span (a fix's, an instant), and how far off it may be. */
export interface Whereabouts extends Span {
  place: LatLng;
  accuracyM: number;
}

/** What the ground says of a walk: it went somewhere, he stayed where he was, or there is too little to say. */
export type Ground = "went" | "stayed" | "untold";

/** What the ground says of a walk over [from, to], with how far it went (metres, a lower bound; null where fewer than two places are known) and its two ends. */
export interface GroundRead {
  ground: Ground;
  meters: number | null;
  ends: [LatLng, LatLng] | null;
}

/** What the ground says of a walk over `span`, given his fixes about it (by time) and the visits he made (recorderDays.ts). */
export function groundOf(span: Span, fixes: readonly Fix[], visits: readonly Whereabouts[]): GroundRead {
  const { from, to } = span;
  const about = fixes.filter((fix) => !fix.jump && fix.at >= from - AROUND_MS && fix.at <= to + AROUND_MS).map((fix): Whereabouts => ({ from: fix.at, to: fix.at, place: fix.place, accuracyM: fix.accuracyM }));
  const known = [...about, ...visits.filter((visit) => visit.from <= to && visit.to >= from)].sort((a, b) => a.from - b.from || a.to - b.to);
  const within = known.filter((one) => one.to >= from && one.from <= to);
  const before = known.filter((one) => one.to < from).at(-1);
  const after = known.find((one) => one.from > to);
  // Where he was as it began and ended, when nothing within says.
  const way = [...(before && !within.some((one) => one.from <= from) ? [before] : []), ...within, ...(after && !within.some((one) => one.to >= to) ? [after] : [])];
  const places = way.map((one) => one.place);
  const meters = places.length < 2 ? null : metersAlong(places);
  const ends: GroundRead["ends"] = places.length === 0 ? null : [places[0], places.at(-1)!];
  const reach = way.length === 0 ? 0 : Math.max(...way.map((one) => metresBetween(way[0].place, one.place) - way[0].accuracyM - one.accuracyM));
  const taken = about.filter((fix) => fix.from >= from && fix.from <= to).length;
  if (meters !== null && meters >= GROUND_MIN_M && reach >= GROUND_REACH_M) return { ground: taken >= GROUND_MIN_FIXES ? "went" : "untold", meters, ends };
  let seen = from;
  let blind = 0;
  for (const one of way) {
    blind = Math.max(blind, Math.min(one.from, to) - seen);
    seen = Math.max(seen, one.to);
  }
  blind = Math.max(blind, to - seen);
  return { ground: blind < BLIND_MS ? "stayed" : "untold", meters, ends };
}
