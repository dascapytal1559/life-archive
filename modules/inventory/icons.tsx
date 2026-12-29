// The inventory's own mark: a box seen from a corner, drawn in particles (the captain's artistic direction for the
// archive's pages): a dot at each of its seven corners and two along each of its nine edges between, the corners'
// larger; the Inventory aspect's icon in the rail and the Inventory table's in Events' Tables (viewer.tsx).

import type { IconDrawing } from "life-archive/sdk/viewer.ts";

type Point = readonly [number, number];

// The box's corners, seen from a corner: its lid's four, and the three below.
const TOP: Point = [12, 2.6];
const RIGHT: Point = [20.4, 7.4];
const NEAR: Point = [12, 12.2];
const LEFT: Point = [3.6, 7.4];
const LEFT_FOOT: Point = [3.6, 16.6];
const FOOT: Point = [12, 21.4];
const RIGHT_FOOT: Point = [20.4, 16.6];

/** The box's nine edges. */
const EDGES: ReadonlyArray<readonly [Point, Point]> = [
  [TOP, RIGHT], [RIGHT, NEAR], [NEAR, LEFT], [LEFT, TOP],
  [LEFT, LEFT_FOOT], [NEAR, FOOT], [RIGHT, RIGHT_FOOT],
  [LEFT_FOOT, FOOT], [FOOT, RIGHT_FOOT],
];

/** Every dot once: the corners, then two along each edge, a third and two thirds of the way. */
const DOTS: Array<{ x: number; y: number; r: number }> = [
  ...[TOP, RIGHT, NEAR, LEFT, LEFT_FOOT, FOOT, RIGHT_FOOT].map(([x, y]) => ({ x, y, r: 1.2 })),
  ...EDGES.flatMap(([a, b]) => [1 / 3, 2 / 3].map((t) => ({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, r: 0.8 }))),
];

export const INVENTORY_ICON: IconDrawing = {
  viewBox: "0 0 24 24",
  body: (
    <g fill="currentColor" stroke="none">
      {DOTS.map((dot) => (
        <circle key={`${dot.x.toFixed(2)},${dot.y.toFixed(2)}`} cx={dot.x.toFixed(2)} cy={dot.y.toFixed(2)} r={dot.r} />
      ))}
    </g>
  ),
};
