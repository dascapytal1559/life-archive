// The keyboard's way through the photos (PhotosSection.tsx's Cloud keys): the photos in the order they were taken,
// worked out once a load, and where each key goes from a photo. Whatever the arrangement, the keys step in time: it is
// the one order every photo has, and the card says when a photo was taken.

/** The photos in the order they were taken, worked out once a load: the slot at each place, each slot's place, and the times in that order. */
export interface TimeOrder {
  readonly slots: Int32Array;
  readonly place: Int32Array;
  readonly times: Float64Array;
}

/** The photos by when they were taken, the oldest first (two taken at one moment, by slot). */
export function timeOrder(taken: readonly number[]): TimeOrder {
  const n = taken.length, slots = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => taken[a]! - taken[b]! || a - b);
  const place = new Int32Array(n), times = new Float64Array(n);
  slots.forEach((slot, at) => { place[slot] = at; times[at] = taken[slot]!; });
  return { slots, place, times };
}

/** The keys that move the keyboard through the photos. */
export const STEP_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"] as const;
export type StepKey = (typeof STEP_KEYS)[number];
export const isStepKey = (key: string): key is StepKey => (STEP_KEYS as readonly string[]).includes(key);

/**
 * The place in [lo, hi) of the time nearest `target`, or -1 when the range is empty. Of two times equally near, the
 * earlier; of several photos taken at the nearest moment, the one whose place lies nearest `target`'s.
 */
function nearestTime(times: Float64Array, target: number, lo: number, hi: number): number {
  if (lo >= hi) return -1;
  let a = lo, b = hi;
  while (a < b) { const m = (a + b) >> 1; if (times[m]! < target) a = m + 1; else b = m; }
  if (a >= hi) return hi - 1;
  if (a === lo) return lo;
  return target - times[a - 1]! <= times[a]! - target ? a - 1 : a;
}

/**
 * The photo `key` moves the keyboard to from photo `from`: ← and → the one before and after in time, ↑ and ↓ the one
 * nearest the same moment a year earlier and later (by the photo's own clock's calendar, among those before or after
 * it), Home and End the first and the last; `from` itself when it goes nowhere (an end reached).
 */
export function stepped(order: TimeOrder, zone: readonly (number | null)[], from: number, key: StepKey): number {
  const n = order.slots.length, at = order.place[from]!;
  if (n === 0) return from;
  if (key === "Home") return order.slots[0]!;
  if (key === "End") return order.slots[n - 1]!;
  if (key === "ArrowLeft") return order.slots[Math.max(0, at - 1)]!;
  if (key === "ArrowRight") return order.slots[Math.min(n - 1, at + 1)]!;
  const offset = (zone[from] ?? 0) * 60_000, own = new Date(order.times[at]! + offset);
  own.setUTCFullYear(own.getUTCFullYear() + (key === "ArrowUp" ? -1 : 1));
  const target = own.getTime() - offset, found = key === "ArrowUp" ? nearestTime(order.times, target, 0, at) : nearestTime(order.times, target, at + 1, n);
  return found < 0 ? from : order.slots[found]!;
}
