// The iPhone recorder's trips: the movement between one of its visits and the next, which the recorder never sends (it
// keeps visits and points alone), worked out here, the one place its rule lives, as the location history is read, by
// the Location page's day (timeline.ts) and the agents' span (range.ts) alike.
//
// Derived on read, never stored. A trip's ends are its visits' spans (recorderDays.ts: a visit whose departure is not
// known yet lasts to the phone's next event that leaves its place, else to now), which change whenever a late batch, a visit sent again with
// its departure or a reinstall's first event arrives; and its mode reads the exercise module's workouts, which change
// as they are imported or logged. Kept in a table, each of those would have to be redone on every change of the other
// two; read, a trip is always what its visits, points and workouts say now. Its id needs no table to be stable: it
// names the visit it leaves (`trip-from-<visit id>`, the phone's own UUID for that visit), which no later event changes,
// so a time's time_source can name it ("location history: recorder trip trip-from-…") and find the same trip again.
//
// The rule. Each device's visits (by its name, as the visits' spans read a reinstall as the same phone), in the order
// they begin: where the next visit begins after every earlier one has ended, the gap between them is a trip, from the
// visit that ended last (its departure, or, where the phone never sent one, its next event away, a visit or a point
// outside its place, wire.ts's staysWithin: `begins`; so no trip begins while the phone stays) to the next visit's
// arrival (else when the phone first saw it: `ends`). After a device's last visit that has ended (departed, or with an
// event after it), a trip is still open: it began, and lasts to now. A visit still open (lasting to now) leaves none.
// Overlapping visits leave no trip between them. Its points are the recorder's in its span from the same device (rough
// fixes, which may sit kilometres off, left out, as everywhere: wire.ts's ROUGH_FIX_M), however many days it spans; its
// length is along them, those that jump away and back left out (fixes.ts).
//
// Its mode says from what it is known (wire.ts's TripModeFrom), each over what is known of the trip (its span; while
// open, its start to its last point): a workout of his covering at least half of it, by its family of sport, a ride's
// cycling; else a vehicle, when it was too fast to be a walk (its whole length too fast with what its two visits may be
// off by taken off, or ground.ts's fastSpans over at least half of it), whatever the phone called it; else the phone's
// motion activity, each change holding as motion.ts says, when the activities that move it named with medium or high
// confidence cover at least a quarter of it (wire.ts's ACTIVITY_MIN_SHARE: its `unknown`, iOS naming none, left out, not
// counted against it, and its `stationary`, which moves nothing, no part of the share), the activity that moves the
// longest; else walking, at a walk's speed; else unknown, with why. A mode its speed set says the speed it was set by:
// its whole length's with its visits' error taken off, or, a vehicle by its fast stretches, theirs. What the phone called
// it is kept beside it whatever set its mode (`phone`), and so is the workout over it (`workout`).

import type { DatabaseSync } from "node:sqlite";
import {
  ACTIVITY_MIN_SHARE,
  ACTIVITY_MODE,
  metresBetween,
  ROUGH_FIX_M,
  SPEED_MIN_M,
  WALKING_MAX_KMH,
  type LatLng,
  type MotionActivity,
  type MovingActivity,
  type RecorderTrip,
  type TripMode,
  type PhoneSaid,
  type TripModeFrom,
  type TripWorkoutRef,
} from "../wire.ts";
import type { ExerciseSession } from "../services.ts";
import { fixReader, metersAlong, wayOf } from "./fixes.ts";
import { fastOver } from "./ground.ts";
import { heldReader, type ActivitySpan } from "./motion.ts";
import { deviceVisits, type DeviceVisit } from "./recorderDays.ts";

/** A trip's id: the visit it leaves. */
export const tripId = (visitId: string): string => `trip-from-${visitId}`;

/** A trip's span and ends, before its points and mode are read: its device's name kept to read its points by. */
export interface TripSpan {
  id: string;
  device: string;
  fromVisit: DeviceVisit;
  toVisit: DeviceVisit | null;
  start: number;
  end: number;
}

/** The workouts a trip's mode may come from: the exercise module's sessions, as its service tells of them. */
export type TripWorkout = Pick<ExerciseSession, "key" | "family" | "start" | "end">;

/** A trip's speed says something only over at least this long: its visits' ends are known to a minute or so. */
const SPEED_MIN_MS = 2 * 60_000;
/** How far either side of a trip the fixes its speed is read by may lie: one taken just before he left, or just after he arrived. */
const EDGE_MS = 5 * 60_000;

/** Every trip at `now` whose span overlaps [start, end), by start: their spans alone. */
export function tripSpans(db: DatabaseSync, now: number, start: number, end: number): TripSpan[] {
  const byDevice = new Map<string, DeviceVisit[]>();
  for (const visit of deviceVisits(db, now)) {
    const list = byDevice.get(visit.device);
    if (list) list.push(visit);
    else byDevice.set(visit.device, [visit]);
  }
  const spans: TripSpan[] = [];
  for (const [device, visits] of byDevice) {
    visits.sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
    // The visit that has ended last so far: a trip leaves it when the next visit begins after it.
    let last: DeviceVisit | null = null;
    for (const visit of visits) {
      if (last && last.ends !== "now" && visit.from > last.to) spans.push({ id: tripId(last.id), device, fromVisit: last, toVisit: visit, start: last.to, end: visit.from });
      if (!last || visit.to >= last.to) last = visit;
    }
    if (last && last.ends !== "now" && now > last.to) spans.push({ id: tripId(last.id), device, fromVisit: last, toVisit: null, start: last.to, end: now });
  }
  return spans.filter((trip) => trip.start < end && trip.end > start).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}

/** Every trip at `now` whose span overlaps [start, end), by start: its points read, and its mode from `workouts` (those over its span, or more), else its speed and the device's motion activity. */
export function recorderTrips(db: DatabaseSync, now: number, start: number, end: number, workouts: readonly TripWorkout[] = []): RecorderTrip[] {
  const fixesIn = fixReader(db);
  const heldBy = heldReader(db);
  return tripSpans(db, now, start, end).map((span) => {
    const about = fixesIn(span.device, span.start - EDGE_MS, span.end + EDGE_MS);
    const points = about.filter((fix) => fix.at >= span.start && fix.at <= span.end);
    const from = span.fromVisit.place;
    const to = span.toVisit?.place ?? null;
    const lastPointAt = points.at(-1)?.at ?? null;
    const ends = span.toVisit === null ? "now" : span.toVisit.arrivedAt !== null ? "arrival" : "visit-first-seen";
    const meters = metersAlong([from, ...wayOf(points), ...(to ? [to] : [])]);
    // What is known of its span: all of it, or, while open, its start to its last point.
    const known = { from: span.start, to: ends === "now" ? Math.max(span.start, lastPointAt ?? span.start) : span.end };
    // What the phone's motion held over it, clipped to what is known of it.
    const activities = heldBy(span.device, known.from, known.to).map((held) => ({ ...held, from: Math.max(held.from, known.from), to: Math.min(held.to, known.to) })).filter((held) => held.to > held.from);
    const phone = phoneSaid(activities, known.to - known.from);
    const over = coveringWorkout(workouts, known.from, known.to);
    const offM = span.fromVisit.accuracyM + (span.toVisit?.accuracyM ?? points.at(-1)?.accuracyM ?? 0);
    const fast = fastOver(about, known.from, known.to);
    return {
      id: span.id,
      fromVisit: span.fromVisit.id,
      toVisit: span.toVisit?.id ?? null,
      start: span.start,
      end: span.end,
      begins: span.fromVisit.ends === "departure" ? "departure" : "next-event",
      ends,
      from,
      to,
      meters,
      points: points.length,
      lastPointAt,
      ...modeOf({ over, phone, meters, offM, ms: known.to - known.from, fastMs: fast.ms, fastKmh: fast.kmh }),
      phone,
      workout: over === null ? null : { ...over.key, family: over.family, start: over.start, end: over.end },
    };
  });
}

/** The mode each family of sport gives a trip it covers; "other" gives none. */
const FAMILY_MODE: Partial<Record<string, TripMode>> = { ride: "cycling", run: "running", walk: "walking", swim: "swimming" };

/** What the phone's motion activity said over a trip `length` ms long: how long it said each, and the one that moved it the longest, when the activities that move it named with medium or high confidence (not `stationary`, nor `unknown`, iOS naming none) cover at least ACTIVITY_MIN_SHARE of it; null when it said nothing. */
function phoneSaid(activities: readonly ActivitySpan[], length: number): PhoneSaid | null {
  const seconds: Partial<Record<MotionActivity, number>> = {};
  let moving = 0;
  for (const span of activities) {
    if (span.confidence === "low") continue;
    seconds[span.activity] = (seconds[span.activity] ?? 0) + (span.to - span.from) / 1000;
    if (span.activity in ACTIVITY_MODE) moving += span.to - span.from;
  }
  const said = Object.keys(seconds) as MotionActivity[];
  if (said.length === 0) return null;
  for (const key of said) seconds[key] = Math.round(seconds[key]!);
  let activity: MovingActivity | null = null;
  if (moving >= length * ACTIVITY_MIN_SHARE) for (const one of Object.keys(ACTIVITY_MODE) as MovingActivity[]) if ((seconds[one] ?? 0) > (activity === null ? 0 : seconds[activity]!)) activity = one;
  return { activity, seconds };
}

/** The workout over [from, to]: covering at least half of it (a trip known only at an instant, holding it), one of a sport that gives a mode first, of several the one covering most. */
export function coveringWorkout(workouts: readonly TripWorkout[], from: number, to: number): TripWorkout | null {
  const length = to - from;
  let best: { workout: TripWorkout; moded: boolean; overlap: number } | null = null;
  for (const workout of workouts) {
    const overlap = Math.min(workout.end, to) - Math.max(workout.start, from);
    const covers = length > 0 ? overlap * 2 >= length : workout.start <= from && workout.end >= from;
    if (!covers) continue;
    const moded = FAMILY_MODE[workout.family] !== undefined;
    if (!best || (moded && !best.moded) || (moded === best.moded && overlap > best.overlap)) best = { workout, moded, overlap };
  }
  return best?.workout ?? null;
}

/** What a trip's mode is read from: the workout over it, what the phone called it, how far it went along its fixes, what its two ends may be off by, how long it is, how much of that was too fast to be a walk and how fast that was. */
interface Known {
  over: TripWorkout | null;
  phone: PhoneSaid | null;
  meters: number;
  offM: number;
  ms: number;
  fastMs: number;
  fastKmh: number;
}

/** A trip's mode and how it is known (wire.ts's TripModeFrom). */
export function modeOf({ over, phone, meters, offM, ms, fastMs, fastKmh }: Known): { mode: TripMode; modeFrom: TripModeFrom } {
  const family = over === null ? undefined : FAMILY_MODE[over.family];
  if (family) return { mode: family, modeFrom: { by: "workout" } };
  const bySpeed = (kmh: number) => ({ by: "speed" as const, kmh: Math.round(kmh * 10) / 10 });
  const kmh = (Math.max(0, meters - offM) / Math.max(ms, 1)) * 3600;
  if (ms >= SPEED_MIN_MS && kmh > WALKING_MAX_KMH) return { mode: "in a vehicle", modeFrom: bySpeed(kmh) };
  if (ms > 0 && fastMs * 2 >= ms) return { mode: "in a vehicle", modeFrom: bySpeed(fastKmh) };
  if (phone?.activity) return { mode: ACTIVITY_MODE[phone.activity], modeFrom: { by: "activity" } };
  if (meters < SPEED_MIN_M || ms < SPEED_MIN_MS) return { mode: "unknown", modeFrom: { by: "none", why: `it is too short along the recorder's fixes (${meters} m) for its speed to tell, and neither the phone's motion activity nor a ride, run, walk or swim of his covers it` } };
  return { mode: "walking", modeFrom: bySpeed(kmh) };
}
