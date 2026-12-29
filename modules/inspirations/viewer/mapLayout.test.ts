// The Map tab's geometry (mapLayout.ts): every item in a cell of its own near its place, a cluster kept a patch in its
// place; the camera's zoom about a point, its limits and its fit; the smooth flight; and the clusters' names placed
// clear of each other. Points are made up here (seeded), never anyone's map.

import { describe, expect, it } from "vitest";
import {
  boxAround,
  cellKey,
  clampCamera,
  fitBox,
  flight,
  itemNear,
  MAX_TILE_PX,
  packPatches,
  placeLabels,
  spreadOnGrid,
  TILE,
  toScreen,
  toWorld,
  visibleBox,
  zoomAt,
  zoomLimits,
  type MapPlace,
} from "./mapLayout.ts";

/** A seeded random number in [0, 1). */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** `per` points about each of the middles given, `wide` across, as a UMAP picture's crowded clusters are. */
function clusters(middles: Array<[number, number]>, per: number, wide: number, seed = 7): MapPlace[] {
  const random = seeded(seed);
  return middles.flatMap(([mx, my], cluster) =>
    Array.from({ length: per }, (_, i) => ({ item: cluster * per + i + 1, cluster, x: mx + (random() - 0.5) * wide, y: my + (random() - 0.5) * wide })),
  );
}

describe("the grid", () => {
  it("gives every item a cell of its own, the same every time", () => {
    const points = clusters([[0.2, 0.2], [0.8, 0.3], [0.5, 0.8]], 120, 0.08);
    const layout = spreadOnGrid(points);
    expect(layout.cells.size).toBe(points.length);
    expect(new Set([...layout.cells.values()].map((c) => cellKey(c.x, c.y))).size).toBe(points.length);
    for (const [item, c] of layout.cells) expect(layout.at.get(cellKey(c.x, c.y))).toBe(item);
    expect(spreadOnGrid([...points].reverse()).cells).toEqual(layout.cells);
  });

  it("keeps each crowded cluster a patch of its own in its place, apart from the others", () => {
    const middles: Array<[number, number]> = [[0.15, 0.2], [0.85, 0.25], [0.5, 0.85]];
    const points = clusters(middles, 150, 0.06);
    const layout = spreadOnGrid(points);
    const placed = [0, 1, 2].map((n) => layout.clusters.get(n)!);
    // No two clusters' boxes meet.
    for (const a of placed) for (const b of placed) if (a !== b) expect(a.box.x1 < b.box.x0 || b.box.x1 < a.box.x0 || a.box.y1 < b.box.y0 || b.box.y1 < a.box.y0).toBe(true);
    // Each sits where it was, relative to the whole.
    const b = layout.bounds;
    for (const [n, [mx, my]] of middles.entries()) {
      expect(Math.abs((placed[n]!.x - b.x0) / (b.x1 - b.x0) - mx)).toBeLessThan(0.12);
      expect(Math.abs((placed[n]!.y - b.y0) / (b.y1 - b.y0) - my)).toBeLessThan(0.12);
    }
    // A crowded cluster opens out into a compact patch, not a line: about as wide as it is tall.
    const { box } = placed[0]!;
    const ratio = (box.x1 - box.x0) / (box.y1 - box.y0);
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(1.6);
  });

  it("leaves a sparse picture as it was, each item in the cell its place falls in", () => {
    const points: MapPlace[] = Array.from({ length: 25 }, (_, i) => ({ item: i + 1, cluster: i % 3, x: 0.1 + 0.2 * (i % 5), y: 0.1 + 0.2 * Math.floor(i / 5) }));
    const layout = spreadOnGrid(points);
    const side = Math.ceil(Math.sqrt(points.length) * 2.2);
    for (const p of points) {
      const cell = layout.cells.get(p.item)!;
      expect(Math.abs(cell.x - p.x * side)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(cell.y - p.y * side)).toBeLessThanOrEqual(0.5);
    }
  });

  it("keeps an item's neighbours its neighbours", () => {
    const random = seeded(3);
    const points: MapPlace[] = Array.from({ length: 600 }, (_, i) => ({ item: i + 1, cluster: i % 6, x: random(), y: random() ** 2 }));
    const layout = spreadOnGrid(points);
    const near = (item: number, where: (p: MapPlace) => [number, number]) => {
      const [x, y] = where(points[item - 1]!);
      return points.filter((p) => p.item !== item).map((p) => ({ item: p.item, d: Math.hypot(where(p)[0] - x, where(p)[1] - y) })).sort((a, b) => a.d - b.d).slice(0, 8).map((p) => p.item);
    };
    let kept = 0;
    for (const p of points.slice(0, 100)) {
      const before = near(p.item, (q) => [q.x, q.y]);
      const after = new Set(near(p.item, (q) => [layout.cells.get(q.item)!.x, layout.cells.get(q.item)!.y]));
      kept += before.filter((item) => after.has(item)).length;
    }
    // Most of an item's eight nearest stay among its eight nearest.
    expect(kept / 800).toBeGreaterThan(0.6);
  });

  it("finds the item under a point, or the nearest within reach", () => {
    const layout = spreadOnGrid([{ item: 1, cluster: 0, x: 0.5, y: 0.5 }]);
    const { x, y } = layout.cells.get(1)!;
    expect(itemNear(layout, x + TILE / 2 - 0.01, y)).toBe(1);
    expect(itemNear(layout, x + TILE / 2 + 0.05, y)).toBeNull();
    expect(itemNear(layout, x + 2, y, 2.5)).toBe(1);
    expect(itemNear(layout, x + 2, y, 1)).toBeNull();
  });

  it("is empty for no points, around the origin", () => {
    const layout = spreadOnGrid([]);
    expect(layout.cells.size).toBe(0);
    expect(boxAround([])).toEqual({ x0: -0.5, y0: -0.5, x1: 0.5, y1: 0.5 });
  });
});

describe("the patches", () => {
  // Ten clusters crowding the middle, as a UMAP picture's do, and three apart around them.
  const crowded = (seed: number) => {
    const random = seeded(seed);
    const middles: Array<[number, number]> = Array.from({ length: 10 }, () => [0.4 + random() * 0.2, 0.4 + random() * 0.2]);
    return clusters([...middles, [0.1, 0.1], [0.9, 0.2], [0.5, 0.95]], 60, 0.12, seed);
  };

  it("gives every item a cell of its own, the same every time", () => {
    const points = crowded(11);
    const layout = packPatches(points);
    expect(layout.cells.size).toBe(points.length);
    expect(layout.at.size).toBe(points.length);
    for (const [item, c] of layout.cells) expect(layout.at.get(cellKey(c.x, c.y))).toBe(item);
    expect(packPatches([...points].reverse())).toEqual(layout);
    expect(packPatches(points)).toEqual(layout);
  });

  it("keeps at least one empty cell between any two clusters", () => {
    for (const seed of [1, 2, 3, 11, 29]) {
      const points = crowded(seed);
      const layout = packPatches(points);
      const clusterOf = new Map(points.map((p) => [p.item, p.cluster]));
      for (const [item, c] of layout.cells) {
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const next = layout.at.get(cellKey(c.x + dx, c.y + dy));
            if (next !== undefined) expect(clusterOf.get(next)).toBe(clusterOf.get(item));
          }
        }
      }
    }
  });

  it("keeps the map's shape: each cluster on the same side of the others as it was", () => {
    const points = crowded(5);
    const layout = packPatches(points);
    const [left, right, low] = [10, 11, 12].map((n) => layout.clusters.get(n)!);
    const middle = layout.clusters.get(0)!;
    expect(left!.x).toBeLessThan(middle.x);
    expect(left!.y).toBeLessThan(middle.y);
    expect(right!.x).toBeGreaterThan(middle.x);
    expect(low!.y).toBeGreaterThan(middle.y);
  });

  it("packs each cluster tight, a stray brought back to its edge", () => {
    const points = clusters([[0.5, 0.5]], 100, 0.05);
    points.push({ item: 999, cluster: 0, x: 0.98, y: 0.98 });
    const { box, size } = packPatches(points).clusters.get(0)!;
    expect(size).toBe(101);
    // About as many cells as items, not a box stretched to the stray.
    expect((box.x1 - box.x0) * (box.y1 - box.y0)).toBeLessThan(101 * 1.8);
  });

  it("is empty for no points", () => {
    expect(packPatches([]).cells.size).toBe(0);
  });
});

describe("the camera", () => {
  const view = { width: 800, height: 600 };

  it("turns world points to the screen and back", () => {
    const cam = { x: 10, y: 20, k: 4 };
    expect(toScreen(cam, view, 10, 20)).toEqual([400, 300]);
    expect(toWorld(cam, view, ...toScreen(cam, view, 13, 17))).toEqual([13, 17]);
    expect(visibleBox(cam, view)).toEqual({ x0: -90, y0: -55, x1: 110, y1: 95 });
  });

  it("zooms about a point, which stays over the same place, within its limits", () => {
    const cam = { x: 0, y: 0, k: 10 };
    const limits = { min: 1, max: 100 };
    const zoomed = zoomAt(cam, view, 600, 100, 2, limits);
    expect(zoomed.k).toBe(20);
    const before = toWorld(cam, view, 600, 100);
    const after = toWorld(zoomed, view, 600, 100);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
    expect(zoomAt(cam, view, 0, 0, 1000, limits).k).toBe(100);
    expect(zoomAt(cam, view, 0, 0, 0.001, limits).k).toBe(1);
  });

  it("fits a box, and reaches from a little past the whole map to a tile MAX_TILE_PX across", () => {
    const bounds = { x0: 0, y0: 0, x1: 40, y1: 20 };
    expect(fitBox(bounds, view, { pad: 0 })).toEqual({ x: 20, y: 10, k: 20 });
    expect(fitBox(bounds, view, { pad: 0, maxK: 5 }).k).toBe(5);
    const limits = zoomLimits(bounds, view);
    expect(limits.min).toBeCloseTo(fitBox(bounds, view).k * 0.5);
    expect(limits.max * TILE).toBeCloseTo(MAX_TILE_PX);
    expect(clampCamera({ x: -50, y: 99, k: 1e6 }, bounds, limits)).toEqual({ x: 0, y: 20, k: limits.max });
  });

  it("flies from one view to another, ending exactly there, out and back in on a long way", () => {
    const from = { x: 0, y: 0, k: 20 };
    const to = { x: 100, y: 40, k: 30 };
    const path = flight(from, to, view);
    expect(path.at(0)).toEqual(from);
    expect(path.at(1)).toEqual(to);
    const middle = path.at(0.5);
    expect(middle.k).toBeLessThan(Math.min(from.k, to.k));
    expect(path.ms).toBeGreaterThanOrEqual(350);
    expect(path.ms).toBeLessThanOrEqual(1600);
    // In place, it zooms alone.
    const inPlace = flight(from, { x: 0, y: 0, k: 80 }, view);
    expect(inPlace.at(0.5).x).toBe(0);
    expect(inPlace.at(0.5).k).toBeCloseTo(40);
  });

  it("goes straight there, never through a camera of no numbers, on a view not measured yet", () => {
    const from = { x: 0, y: 0, k: 20 };
    const to = { x: 100, y: 40, k: 30 };
    const path = flight(from, to, { width: 0, height: 0 });
    expect(Number.isFinite(path.ms)).toBe(true);
    for (const t of [0, 0.25, 0.5, 1]) for (const n of Object.values(path.at(t))) expect(Number.isFinite(n)).toBe(true);
    expect(path.at(1)).toEqual(to);
  });
});

describe("the clusters' names", () => {
  const screen = { x0: 0, y0: 0, x1: 800, y1: 600 };

  it("go at their clusters' middles, the bigger cluster's first, a crowded one moved a line", () => {
    const placed = placeLabels([
      { n: 1, x: 400, y: 300, w: 120, h: 20, within: screen, weight: 10 },
      { n: 2, x: 410, y: 305, w: 120, h: 20, within: screen, weight: 50 },
      { n: 3, x: 100, y: 100, w: 80, h: 20, within: screen, weight: 5 },
    ]);
    expect(placed.map((p) => p.n)).toEqual([2, 1, 3]);
    expect(placed[0]).toEqual({ n: 2, x: 410, y: 305, room: true });
    expect(placed[1]).toMatchObject({ n: 1, x: 400, room: true });
    expect(Math.abs(placed[1]!.y - 305)).toBeGreaterThanOrEqual(20);
    expect(placed[2]).toEqual({ n: 3, x: 100, y: 100, room: true });
  });

  it("stay over their cluster's part of the view when its middle is off it, and go when none of it is on it", () => {
    const placed = placeLabels([
      { n: 1, x: -300, y: 200, w: 100, h: 20, within: { x0: 0, y0: 150, x1: 300, y1: 250 }, weight: 1 },
      { n: 2, x: 900, y: 200, w: 100, h: 20, within: { x0: 1, y0: 0, x1: 0, y1: 10 }, weight: 1 },
    ]);
    expect(placed).toEqual([{ n: 1, x: 50, y: 200, room: true }]);
  });

  it("keep clear of what else is drawn over the map", () => {
    const [placed] = placeLabels([{ n: 1, x: 60, y: 560, w: 100, h: 20, within: screen, weight: 1 }], [{ x0: 0, y0: 540, x1: 140, y1: 600 }]);
    expect(placed).toMatchObject({ x: 60, room: true });
    expect(placed!.y + 10).toBeLessThanOrEqual(540);
  });

  it("say so when no line nearby is free", () => {
    const asks = Array.from({ length: 9 }, (_, i) => ({ n: i, x: 400, y: 300, w: 200, h: 20, within: screen, weight: 9 - i }));
    const placed = placeLabels(asks);
    expect(placed.filter((p) => p.room)).toHaveLength(7);
    expect(placed.at(-1)).toEqual({ n: 8, x: 400, y: 300, room: false });
  });
});
