// Where a label that stands outside the Cloud goes (a month round the rings): out along its line from the middle of
// the arrangement (every arrangement is built about the origin), on the screen, until it is past every particle in its
// way, so a busy day's tall stack never stands across it, from whichever side the Cloud is looked at. Plain arithmetic,
// tested as numbers (outside.test.ts): the Cloud projects the points and moves the label (cloud.ts).

const TAU = Math.PI * 2;
/** The slices round the upright axis, and the bands out from it, that a layout's outline is read by. */
const SLICES = 180;
const BANDS = 16;
/** How far beside a label's line a particle still counts in full, how fast it stops counting past that, and the gap kept beyond one (CSS pixels). */
const BESIDE = 18;
const EASE = 1.2;
const GAP = 16;

/**
 * A few of a layout's particles that between them draw its outline from whichever side it is looked at: of each slice
 * round the upright axis and each band out from it, the highest and the lowest, and of each slice the outermost.
 * x, y, z of each: a few thousand at most, however many the photos.
 */
export function outline(positions: Float32Array): Float32Array {
  const count = Math.floor(positions.length / 3);
  let reach = 0;
  for (let i = 0; i < count; i++) reach = Math.max(reach, Math.hypot(positions[i * 3]!, positions[i * 3 + 2]!));
  const highest = new Int32Array(SLICES * BANDS).fill(-1), lowest = new Int32Array(SLICES * BANDS).fill(-1), outermost = new Int32Array(SLICES).fill(-1), furthest = new Float64Array(SLICES);
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3]!, y = positions[i * 3 + 1]!, z = positions[i * 3 + 2]!, r = Math.hypot(x, z);
    const slice = Math.min(SLICES - 1, Math.floor((((Math.atan2(x, -z) / TAU) % 1) + 1) % 1 * SLICES));
    const cell = slice * BANDS + Math.min(BANDS - 1, Math.floor((r / (reach || 1)) * BANDS));
    if (highest[cell]! < 0 || y > positions[highest[cell]! * 3 + 1]!) highest[cell] = i;
    if (lowest[cell]! < 0 || y < positions[lowest[cell]! * 3 + 1]!) lowest[cell] = i;
    if (outermost[slice]! < 0 || r > furthest[slice]!) { outermost[slice] = i; furthest[slice] = r; }
  }
  const kept = new Set<number>();
  for (const list of [highest, lowest, outermost]) for (const i of list) if (i >= 0) kept.add(i);
  const out = new Float32Array(kept.size * 3);
  let k = 0;
  for (const i of kept) { out[k++] = positions[i * 3]!; out[k++] = positions[i * 3 + 1]!; out[k++] = positions[i * 3 + 2]!; }
  return out;
}

/**
 * How far out from the middle (`cx`, `cy`) along a direction of length 1 (`dx`, `dy`) a label stands to be clear of
 * `points` (an x and a y each, on the screen): a gap past each one in its way, and less far past one that only stands
 * beside its line, so the label moves smoothly as the view turns rather than jumping. 0 when nothing is in its way.
 */
export function clearOf(points: ArrayLike<number>, cx: number, cy: number, dx: number, dy: number): number {
  let out = 0;
  for (let k = 0; k + 1 < points.length; k += 2) {
    const x = points[k]! - cx, y = points[k + 1]! - cy, along = x * dx + y * dy;
    if (along + GAP <= out) continue;
    out = Math.max(out, along + GAP - EASE * Math.max(0, Math.abs(x * dy - y * dx) - BESIDE));
  }
  return out;
}
