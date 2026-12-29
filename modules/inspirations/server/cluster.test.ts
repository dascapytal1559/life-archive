import { describe, expect, it } from "vitest";
import { blend, cluster, dot, kBounds, project, seeded, unit } from "./cluster.ts";

/** `count` unit vectors in `dims` dimensions near the axis `axis`, jittered from `random`. */
function near(axis: number, count: number, dims: number, random: () => number): Float32Array[] {
  return Array.from({ length: count }, () => unit(Float32Array.from({ length: dims }, (_, d) => (d === axis ? 1 : 0) + (random() - 0.5) * 0.3)));
}

describe("the map's arithmetic", () => {
  it("blends parts by their weights into a unit vector", () => {
    const v = blend([{ vector: [1, 0], weight: 0.75 }, { vector: [0, 1], weight: 0.25 }]);
    expect(Math.hypot(...v)).toBeCloseTo(1, 5);
    expect(v[0]! / v[1]!).toBeCloseTo(3, 5);
  });

  it("tries a quarter either side of √(n/2) clusters", () => {
    expect(kBounds(150)).toEqual({ low: 6, high: 11 });
    expect(kBounds(612)).toEqual({ low: 13, high: 22 });
    expect(kBounds(4)).toEqual({ low: 2, high: 2 });
  });

  it("finds groups that are there, numbered biggest first, the same for the same seed", () => {
    const random = seeded(7);
    const vectors = [...near(0, 30, 12, random), ...near(1, 20, 12, random), ...near(2, 10, 12, random)];
    const made = cluster(vectors, { seed: 3, k: 3 });
    expect(made.k).toBe(3);
    expect(made.assignment.slice(0, 30).every((c) => c === 0)).toBe(true);
    expect(made.assignment.slice(30, 50).every((c) => c === 1)).toBe(true);
    expect(made.assignment.slice(50).every((c) => c === 2)).toBe(true);
    expect(made.silhouette).toBeGreaterThan(0.3);
    for (const centre of made.centroids) expect(dot(centre, centre)).toBeCloseTo(1, 4);
    expect(cluster(vectors, { seed: 3, k: 3 })).toEqual(made);
    const auto = cluster(vectors, { seed: 3 });
    expect(auto.k).toBeGreaterThanOrEqual(kBounds(60).low);
    expect(auto.k).toBeLessThanOrEqual(kBounds(60).high);
  });

  it("makes one cluster of fewer than three items, and none of none", () => {
    expect(cluster([]).k).toBe(0);
    expect(cluster([unit([1, 0]), unit([0, 1])])).toMatchObject({ k: 1, assignment: [0, 0] });
  });

  it("places items on a flat picture inside 0.03 to 0.97, groups apart", () => {
    const random = seeded(11);
    const vectors = [...near(0, 15, 8, random), ...near(5, 15, 8, random)];
    const places = project(vectors, { seed: 2 });
    expect(places).toHaveLength(30);
    for (const [x, y] of places) for (const value of [x, y]) expect(value).toBeGreaterThanOrEqual(0.03 - 1e-9), expect(value).toBeLessThanOrEqual(0.97 + 1e-9);
    const centre = (from: number) => places.slice(from, from + 15).reduce(([sx, sy], [x, y]) => [sx + x / 15, sy + y / 15], [0, 0]);
    const [a, b] = [centre(0), centre(15)];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.3);
    expect(project(vectors.slice(0, 3))).toHaveLength(3);
  });
});
