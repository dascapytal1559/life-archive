// The recorder's fixes (its points, rough ones left out) as a way gone and a distance covered, the one place that is
// worked out: the recorder's trips (recorderTrips.ts), the walks (ground.ts) and the intervals of the
// phone's motion (motionIntervals.ts) all measure by it.
//
// A fix may be wrong and say it is good: one said to be good to 85 m may sit a kilometre off, the next putting him back
// seconds later. Counted, it adds the way out and back, so a rest on one spot reads as two kilometres. Such a jump is
// told by two things together, and left out of every length: another fix within JUMP_MS could be reached from it only
// faster than JUMP_KMH, what their accuracies allow taken off; and the way is shorter without it by more than
// JUMP_SAVES_M, so it goes out and comes back. The second says which of the two is wrong, and keeps a flight, as fast
// but never back. It is looked for among the fixes either side of the span too, so one at its very edge is told as any
// other. It stays a point: only lengths and ends leave it out. A wrong fix nothing corrects within JUMP_MS is not told,
// nor the latest fix there is.

import type { DatabaseSync } from "node:sqlite";
import { metresBetween, ROUGH_FIX_M, type LatLng } from "../wire.ts";

/** A fix is a jump only beside another at most this long before or after it: a minute. */
const JUMP_MS = 60_000;
/** Faster than this between two fixes, one of them is wrong, or he flew. */
const JUMP_KMH = 180;
/** A jump left out makes the way shorter by more than this for each fix left out: a fix's accuracy. */
const JUMP_SAVES_M = ROUGH_FIX_M;
/** The most fixes one jump holds, and so how many are read either side of a span to tell one at its edge. */
const JUMP_FIXES = 5;

/** A fix of the recorder's, no rough one. */
export interface Fix {
  at: number;
  place: LatLng;
  accuracyM: number;
  /** Whether it is a jump: out and back faster than he could have gone, so wrong, and no part of the way. */
  jump: boolean;
}

/** `fixes` (by time), each told whether it is a jump: those the shortest way leaves out, each left out costing it JUMP_SAVES_M, only ones that cannot stand beside a fix within JUMP_MS. */
function withJumps(fixes: ReadonlyArray<Omit<Fix, "jump">>): Fix[] {
  const doubted = new Set<number>();
  fixes.forEach((fix, n) => {
    for (let m = n + 1; m < fixes.length && fixes[m].at - fix.at <= JUMP_MS; m++) {
      const meters = metresBetween(fix.place, fixes[m].place) - fix.accuracyM - fixes[m].accuracyM;
      if (meters > ((fixes[m].at - fix.at) / 3_600_000) * JUMP_KMH * 1000) doubted.add(n).add(m);
    }
  });
  if (doubted.size === 0) return fixes.map((fix) => ({ ...fix, jump: false }));
  // The shortest way to each fix from the first, and the fix it comes from.
  const ways: Array<{ meters: number; from: number }> = [{ meters: 0, from: -1 }];
  for (let n = 1; n < fixes.length; n++) {
    let best = { meters: Infinity, from: n - 1 };
    for (let from = n - 1; from >= 0 && n - from - 1 <= JUMP_FIXES; from--) {
      const meters = ways[from].meters + metresBetween(fixes[from].place, fixes[n].place) + (n - from - 1) * JUMP_SAVES_M;
      if (meters < best.meters) best = { meters, from };
      if (!doubted.has(from)) break;
    }
    ways.push(best);
  }
  const kept = new Set<number>();
  for (let n = fixes.length - 1; n >= 0; n = ways[n].from) kept.add(n);
  return fixes.map((fix, n) => ({ ...fix, jump: !kept.has(n) }));
}

/** Reads device `device`'s fixes over [from, to], by time, rough ones left out, each told whether it is a jump. */
export function fixReader(db: DatabaseSync): (device: string, from: number, to: number) => Fix[] {
  const sql = (where: string, order: "ASC" | "DESC", limit = "") =>
    db.prepare(
      `SELECT e.captured_at AS at, e.lat, e.lng, e.accuracy_m AS accuracyM FROM recorder_event e JOIN recorder_device d ON d.id = e.device_id
       WHERE e.kind = 'point' AND e.accuracy_m <= ${ROUGH_FIX_M} AND d.name = ? AND ${where}
       ORDER BY e.captured_at ${order}, e.event_id ${order} ${limit}`,
    );
  const before = sql("e.captured_at < ?", "DESC", `LIMIT ${JUMP_FIXES}`);
  const within = sql("e.captured_at >= ? AND e.captured_at <= ?", "ASC");
  const after = sql("e.captured_at > ?", "ASC", `LIMIT ${JUMP_FIXES}`);
  type Row = { at: number; lat: number; lng: number; accuracyM: number };
  return (device, from, to) => {
    const rows = [...(before.all(device, from) as Row[]).reverse(), ...(within.all(device, from, to) as Row[]), ...(after.all(device, to) as Row[])];
    return withJumps(rows.map(({ at, lat, lng, accuracyM }) => ({ at, place: [lat, lng], accuracyM }))).filter((fix) => fix.at >= from && fix.at <= to);
  };
}

/** The way through `fixes`: their places, its jumps left out. */
export const wayOf = (fixes: readonly Fix[]): LatLng[] => fixes.filter((fix) => !fix.jump).map((fix) => fix.place);

/** The length of a way through `places`, in metres: straight lines between them. */
export function metersAlong(places: readonly LatLng[]): number {
  let meters = 0;
  for (let n = 1; n < places.length; n++) meters += metresBetween(places[n - 1], places[n]);
  return Math.round(meters);
}

/** How far apart he was at `from` and at `to`, in metres: the straight line between the fixes of `fixes` nearest each, no jump; null when they are one fix or none. */
export function metersApart(fixes: readonly Fix[], from: number, to: number): number | null {
  const good = fixes.filter((fix) => !fix.jump);
  const nearest = (at: number) => good.reduce<Fix | null>((best, fix) => (best === null || Math.abs(fix.at - at) < Math.abs(best.at - at) ? fix : best), null);
  const [start, end] = [nearest(from), nearest(to)];
  return start === null || end === null || start === end ? null : Math.round(metresBetween(start.place, end.place));
}
