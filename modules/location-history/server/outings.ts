// The walks he took, worked out from the phone's motion, the one place their rule lives (the captain, 13 December 2026:
// "Yeah, it seems pretty good, actually... go and build it, build the calendar part", of one walk for each time he went
// out, timed by the phone's motion and never cut where iOS reports a visit). Which of them become a workout of his, and
// which he is asked of, is walksAndRides.ts's.
//
// Derived on read, never stored, as the recorder's trips are: a walk is always what the phone's motion and fixes say
// now. Its id names the motion change that began it (`walk-from-<activity id>`, the phone's own UUID for that change),
// which no later event changes, so a time's time_source can name it and his word on it is kept by it. One that begins
// part way through a change (a workout ended while the phone still said walking) names the second it begins at too.
//
// The rule. Each device's stretches of walking, read as every reading of the phone's motion is (motion.ts: how long a
// change holds, what names an activity, its flickers joined). Walking either side of a stop is one walk: a stop is up to
// STOP_MAX_MS long (an evening at a bar on the way, the longest his own watch kept within one walk), or up to
// NAMED_STOP_MAX_MS at home or at work, where a longer one is the outing over. What ends a walk whatever the phone said:
//   - another way of moving it named for more than a minute (motion.ts's OTHER_MOVING_MAX_MS);
//   - a stretch too fast to be a walk by his fixes (ground.ts's fastSpans): the phone calls a slow ride walking;
//   - a workout of his over it: one a device or Rituals logged, or a ride (or walk) of a trip by his word. So nothing
//     logged is kept twice, and what is left of a walk his watch took most of (the minutes before he started it, after
//     he stopped it) is that walk, not another.
// A walk begins and ends with a stretch of at least WALK_EDGE_MIN_MS of walking (a few steps inside before he set out are
// not its start), holds WALK_MIN_MS of walking in all, and outside its stops walking is at least WALK_MIN_SHARE of it.
// Its stops are the rests in it of STOP_MIN_MS or more, two with less than a flicker of walking between them one, each
// named Home or Work where he stopped there, else with no name. It is over once the device's record reaches
// SETTLED_MS past its end, something after it ended it (a ride home), or STOP_MAX_MS has gone by (a phone that lies
// still sends nothing, so the last walk of an evening would wait for the morning); until then it is still under way
// (`open`). Whether it took him anywhere is its `ground` (ground.ts).

import type { DatabaseSync } from "node:sqlite";
import { namedNear, type LatLng, type NamedPlace } from "../wire.ts";
import { fixReader, type Fix } from "./fixes.ts";
import { fastSpans, groundOf, type Ground, type Span } from "./ground.ts";
import { deviceNames, FLICKER_MS, grouped, heldReader, joined, stretchesOf, type Held, type Stretch } from "./motion.ts";
import { deviceVisits, type DeviceVisit } from "./recorderDays.ts";

/** A rest up to this long is a stop on the walk: an hour. */
export const STOP_MAX_MS = 60 * 60_000;
/** ... and up to this long at home or at work: a quarter of an hour, to fetch something. */
export const NAMED_STOP_MAX_MS = 15 * 60_000;
/** A rest at least this long is told as a stop: four minutes, longer than a light or a shop window. */
export const STOP_MIN_MS = 4 * 60_000;
/** A walk begins and ends with at least this much walking in a stretch: three minutes. */
export const WALK_EDGE_MIN_MS = 3 * 60_000;
/** A walk holds at least this much walking: ten minutes. A walk to the corner and back is not exercise. */
export const WALK_MIN_MS = 10 * 60_000;
/** Outside its stops, walking is at least this share of a walk: half. */
export const WALK_MIN_SHARE = 0.5;
/** A walk is over once the phone's record reaches this far past its end: a quarter of an hour. One he goes on with after a longer stop grows then. */
export const SETTLED_MS = 15 * 60_000;

/** The most a read reaches either side of the span asked, to find where the walks overlapping it begin and end: a day. */
export const REACH_MS = 24 * 60 * 60_000;

/** A walk's id: the motion change that began it, and, for one that began part way through it, the second it did. */
const WALK_ID = /^walk-from-([0-9a-f-]+?)(?:-at-(\d+))?$/;

/** Whether `id` is a walk's. */
export const isWalkId = (id: string): boolean => WALK_ID.test(id);

/** A workout over his walking, which ends it: from when to when, and whether it is a walk itself. */
export interface Taken extends Span {
  walk: boolean;
}

/** A fix at least this good says which place a stop was at: 20 metres. */
const PRECISE_FIX_M = 20;

/** Where a stop was: by its best fix, precise when that is good to PRECISE_FIX_M, else by the phone's visit over it. */
export interface Spot {
  place: LatLng;
  precise: boolean;
}

/** A stop on a walk, where it was when the phone kept that, and whether that is home or work. */
export interface WalkStop extends Span {
  spot: Spot | null;
  named: NamedPlace["label"] | null;
}

/** A walk the phone's motion shows. */
export interface Outing {
  /** `walk-from-` and the id of the motion change that began it. */
  id: string;
  /** From its first walking to its last, ms. */
  start: number;
  end: number;
  open: boolean;
  /** How long the phone said walking in it, ms. */
  walkingMs: number;
  /** Its stops of STOP_MIN_MS or more, by time. */
  stops: WalkStop[];
  /** What its ground says of it, how far it went (metres, a lower bound, null when not known), and where it began and ended; null with no word of where. */
  ground: Ground;
  meters: number | null;
  from: LatLng | null;
  to: LatLng | null;
  /** The recorder's fixes in it, rough ones left out. */
  points: number;
}

/** `helds` (by time) with what each of `cuts` (by start) covers said to be a vehicle's, whatever the phone said: so the walking either side is never one walk. */
function withCuts(helds: readonly Held[], cuts: readonly Span[]): Held[] {
  return helds.flatMap((held) => {
    const pieces: Held[] = [];
    const piece = (from: number, to: number): Held => (from === held.from ? { ...held, to } : { ...held, id: `${held.id}-at-${Math.round(from / 1000)}`, from, to });
    let at = held.from;
    for (const cut of cuts) {
      if (cut.to <= at || cut.from >= held.to) continue;
      if (cut.from > at) pieces.push(piece(at, cut.from));
      const to = Math.min(cut.to, held.to);
      pieces.push({ ...piece(Math.max(at, cut.from), to), activity: "automotive", confidence: "high" });
      at = to;
    }
    if (at < held.to || pieces.length === 0) pieces.push(piece(at, held.to));
    return pieces;
  });
}

/** The rests between `walking` (its stretches, by time), those with less than a flicker of walking between them one. */
function restsOf(walking: readonly Stretch[]): Span[] {
  const rests: Span[] = [];
  for (let n = 1; n < walking.length; n++) {
    const rest = { from: walking[n - 1].last.to, to: walking[n].first.from };
    const last = rests.at(-1);
    if (last && rest.from - last.to < FLICKER_MS) last.to = rest.to;
    else rests.push(rest);
  }
  return rests;
}

const length = ({ from, to }: Span): number => to - from;

/** Whether what is left of an outing, `left`, is only the beginning or the end of a walk already taken: touching it, and shorter. */
const partOf = (taken: readonly Taken[], left: Span): boolean =>
  taken.some((one) => one.walk && length(one) > length(left) && (Math.abs(left.from - one.to) < FLICKER_MS || Math.abs(one.from - left.to) < FLICKER_MS));

/** What one device recorded about the span read: what its motion held, its fixes and its visits, and how far its record reaches. */
interface Recorded {
  helds: readonly Held[];
  fixes: readonly Fix[];
  visits: readonly DeviceVisit[];
  reaches: number;
}

/** The walks at `now` in what one device recorded, `taken` (by start) over its walking, its stops named by `named`. */
function outingsOf({ helds, fixes, visits, reaches }: Recorded, now: number, taken: readonly Taken[], named: readonly NamedPlace[]): Outing[] {
  // A shorter fast stretch is a fix or two gone wrong, not a vehicle.
  const cuts = [...fastSpans(fixes).filter((span) => length(span) >= FLICKER_MS), ...taken].sort((a, b) => a.from - b.from);
  const said = withCuts(helds, cuts);
  /** Where he was over `span`: its best fix, else the visit through its middle. */
  const spotOf = (span: Span): Spot | null => {
    const fix = fixes.filter((one) => !one.jump && one.at >= span.from && one.at <= span.to).sort((a, b) => a.accuracyM - b.accuracyM)[0];
    if (fix) return { place: fix.place, precise: fix.accuracyM <= PRECISE_FIX_M };
    const middle = (span.from + span.to) / 2;
    const visit = visits.find((one) => one.from <= middle && one.to >= middle);
    return visit ? { place: visit.place, precise: false } : null;
  };
  /** Home or Work, when `spot` is there. */
  const nameOf = (spot: Spot | null): NamedPlace["label"] | null => (spot === null ? null : namedNear(spot.place, named));
  const outings: Stretch[][] = [];
  for (const chain of grouped(said, "walking", stretchesOf(said, "walking"), STOP_MAX_MS + 1)) {
    let outing: Stretch[] = [];
    for (const stretch of chain) {
      const last = outing.at(-1);
      const rest = last && { from: last.last.to, to: stretch.first.from };
      if (rest && length(rest) > NAMED_STOP_MAX_MS && nameOf(spotOf(rest)) !== null) {
        outings.push(outing);
        outing = [];
      }
      outing.push(stretch);
    }
    outings.push(outing);
  }
  return outings.flatMap((outing) => {
    const first = outing.findIndex((stretch) => stretch.said >= WALK_EDGE_MIN_MS);
    if (first < 0) return [];
    const walking = outing.slice(first, outing.findLastIndex((stretch) => stretch.said >= WALK_EDGE_MIN_MS) + 1);
    const walk = joined(walking);
    const span = { from: walk.first.from, to: walk.last.to };
    const stops = restsOf(walking).filter((rest) => length(rest) >= STOP_MIN_MS);
    const moving = length(span) - stops.reduce((sum, stop) => sum + length(stop), 0);
    if (walk.said < WALK_MIN_MS || walk.said < moving * WALK_MIN_SHARE || partOf(taken, span)) return [];
    const { ground, meters, ends } = groundOf(span, fixes, visits);
    const over = reaches >= span.to + SETTLED_MS || now >= span.to + STOP_MAX_MS || cuts.some((cut) => cut.from >= span.to);
    return [{
      id: `walk-from-${walk.first.id}`, start: span.from, end: span.to, open: !over, walkingMs: walk.said,
      stops: stops.map((stop) => {
        const spot = spotOf(stop);
        return { ...stop, spot, named: nameOf(spot) };
      }),
      ground, meters, from: ends?.[0] ?? null, to: ends?.[1] ?? null,
      points: fixes.filter((fix) => fix.at >= span.from && fix.at <= span.to).length,
    }];
  });
}

/** Every walk at `now` that began in [start, end), by start, given the workouts over his walking from REACH_MS before to REACH_MS after (`taken`), and home and work (`named`). */
export function outingsIn(db: DatabaseSync, now: number, start: number, end: number, taken: readonly Taken[], named: readonly NamedPlace[]): Outing[] {
  const from = Math.max(start, REACH_MS) - REACH_MS;
  const to = Math.min(end, Number.MAX_SAFE_INTEGER - REACH_MS) + REACH_MS;
  const heldBy = heldReader(db);
  const fixesIn = fixReader(db);
  const visits = deviceVisits(db, now);
  const reachOf = db.prepare(
    `SELECT max(at) AS at FROM (
       SELECT max(a.captured_at) AS at FROM recorder_activity a JOIN recorder_device d ON d.id = a.device_id WHERE d.name = ?
       UNION ALL SELECT max(e.captured_at) FROM recorder_event e JOIN recorder_device d ON d.id = e.device_id WHERE d.name = ?)`,
  );
  return deviceNames(db)
    .flatMap((device) => {
      const helds = heldBy(device, from, to);
      if (!helds.some((held) => held.activity === "walking")) return [];
      const reaches = (reachOf.get(device, device) as { at: number | null }).at ?? 0;
      return outingsOf({ helds, fixes: fixesIn(device, from, to), visits: visits.filter((visit) => visit.device === device), reaches }, now, taken, named);
    })
    .filter((walk) => walk.start >= start && walk.start < end)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}

/** When the walk `id` began, ms, by the change its id names (to the second, for one that began part way through it): where to look for it; null for no such change. */
export function walkBegan(db: DatabaseSync, id: string): number | null {
  const [, change, second] = WALK_ID.exec(id) ?? [];
  if (change === undefined) return null;
  const row = db.prepare("SELECT captured_at AS at FROM recorder_activity WHERE event_id = ?").get(change) as { at: number } | undefined;
  return row === undefined ? null : second === undefined ? row.at : Number(second) * 1000;
}
