// The map's arithmetic (plain, deterministic for a seed): clusters of unit vectors and a flat picture of them.
//
//   clusters   the vectors brought down to a few dimensions by UMAP (by cosine, keeping who neighbours whom), then
//              k-means there (k-means++ seeds from a seeded random, a few runs, the tightest kept), as topic models
//              such as BERTopic do: in 768 dimensions every item is about as far from every other, so clusters found
//              there are faint and their colours scatter across the picture. k grows with the number of items, about
//              √(n/2) (9 for 150, 17 for 600), the best silhouette within a quarter either side of that: the
//              silhouette alone barely changes with k on text like this, so it only fine-tunes. Each cluster's centre
//              is its members' mean in the full vectors, so a search or a member's nearness is measured as the
//              vectors measure it
//   picture    UMAP to two dimensions, by cosine, from the same seed, scaled into 0 to 1 each way: items that mean
//              alike sit together, and a cluster is mostly one patch of colour
//
// Plain code: no clock, no files, no randomness but the seed's.

import { UMAP } from "umap-js";

/** A random number from 0 to 1, from a seed (mulberry32): the same seed, the same map. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
};

const distance2 = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i]! - b[i]!) ** 2;
  return sum;
};

/** `v` scaled to length 1 (a zero vector stays zero). */
export function unit(v: ArrayLike<number>): Float32Array {
  const out = Float32Array.from(v);
  const length = Math.sqrt(dot(out, out));
  if (length > 0) for (let i = 0; i < out.length; i++) out[i] = out[i]! / length;
  return out;
}

/** The weighted sum of `parts`, scaled to length 1: an item's vector from the vectors of its words (mapText.ts's weights). */
export function blend(parts: ReadonlyArray<{ vector: ArrayLike<number>; weight: number }>): Float32Array {
  const out = new Float32Array(parts[0]?.vector.length ?? 0);
  for (const { vector, weight } of parts) for (let i = 0; i < out.length; i++) out[i] = out[i]! + vector[i]! * weight;
  return unit(out);
}

export interface Clusters {
  k: number;
  /** Each item's cluster, 0 to k - 1, numbered biggest first. */
  assignment: number[];
  /** Each cluster's centre in the full vectors, a unit vector. */
  centroids: Float32Array[];
  /** The mean silhouette of the clustering where it was found, -1 to 1. */
  silhouette: number;
}

/** One k-means of `points` (Euclidean) into `k`, from k-means++ seeds drawn with `random`: each point's cluster, and how spread they are. */
function kmeansOnce(points: readonly Float64Array[], k: number, random: () => number): { assignment: number[]; spread: number } {
  const n = points.length;
  const centres: Float64Array[] = [Float64Array.from(points[Math.floor(random() * n)]!)];
  const nearest = points.map((p) => distance2(p, centres[0]!));
  while (centres.length < k) {
    const total = nearest.reduce((sum, d) => sum + d, 0);
    let pick = random() * total;
    let chosen = n - 1;
    for (let i = 0; i < n; i++) {
      pick -= nearest[i]!;
      if (pick <= 0) {
        chosen = i;
        break;
      }
    }
    const centre = Float64Array.from(points[chosen]!);
    centres.push(centre);
    points.forEach((p, i) => (nearest[i] = Math.min(nearest[i]!, distance2(p, centre))));
  }
  let assignment = new Array<number>(n).fill(-1);
  for (let round = 0; round < 100; round++) {
    let moved = 0;
    assignment = points.map((p, i) => {
      let best = 0;
      let bestD = Infinity;
      centres.forEach((c, j) => {
        const d = distance2(p, c);
        if (d < bestD) [best, bestD] = [j, d];
      });
      if (best !== assignment[i]) moved++;
      return best;
    });
    for (let j = 0; j < k; j++) {
      const members = points.filter((_, i) => assignment[i] === j);
      if (members.length === 0) {
        // An emptied cluster takes the point farthest from its own centre.
        let far = 0;
        let farD = -1;
        points.forEach((p, i) => {
          const d = distance2(p, centres[assignment[i]!]!);
          if (d > farD) [far, farD] = [i, d];
        });
        assignment[far] = j;
        centres[j] = Float64Array.from(points[far]!);
        moved++;
        continue;
      }
      const mean = new Float64Array(points[0]!.length);
      for (const m of members) for (let d = 0; d < mean.length; d++) mean[d] = mean[d]! + m[d]! / members.length;
      centres[j] = mean;
    }
    if (moved === 0) break;
  }
  return { assignment, spread: points.reduce((sum, p, i) => sum + distance2(p, centres[assignment[i]!]!), 0) };
}

/** The mean silhouette of `assignment` over `points`, by Euclidean distance. */
export function silhouette(points: readonly ArrayLike<number>[], assignment: readonly number[], k: number): number {
  const n = assignment.length;
  if (k < 2 || n <= k) return 0;
  const sizes = new Array<number>(k).fill(0);
  for (const c of assignment) sizes[c]!++;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const sums = new Array<number>(k).fill(0);
    for (let j = 0; j < n; j++) if (j !== i) sums[assignment[j]!]! += Math.sqrt(distance2(points[i]!, points[j]!));
    const own = assignment[i]!;
    if (sizes[own]! <= 1) continue;
    const a = sums[own]! / (sizes[own]! - 1);
    let b = Infinity;
    for (let c = 0; c < k; c++) if (c !== own && sizes[c]! > 0) b = Math.min(b, sums[c]! / sizes[c]!);
    total += b === Infinity ? 0 : (b - a) / Math.max(a, b);
  }
  return total / n;
}

/** The fewest and most clusters tried for `n` items: a quarter either side of √(n/2), at least 2, at most 24 and a third of the items. */
export function kBounds(n: number): { low: number; high: number } {
  const target = Math.sqrt(n / 2);
  const cap = Math.max(2, Math.min(24, Math.floor(n / 3)));
  const high = Math.max(2, Math.min(cap, Math.round(target * 1.25)));
  const low = Math.max(2, Math.min(high, Math.round(target * 0.75)));
  return { low, high };
}

/** `vectors` brought down to `dims` dimensions by UMAP from `seed` (by cosine); fewer than 10 are kept as they are. */
function reduce(vectors: readonly Float32Array[], dims: number, seed: number): Float64Array[] {
  if (vectors.length < 10) return vectors.map((v) => Float64Array.from(v));
  const umap = new UMAP({ nComponents: dims, nNeighbors: Math.min(15, vectors.length - 1), minDist: 0, random: seeded(seed), distanceFn: (a, b) => 1 - dot(a, b) });
  return umap.fit(vectors.map((v) => Array.from(v))).map((p) => Float64Array.from(p));
}

/** Clusters of `vectors` (unit vectors), k between kBounds (or given), from `seed`. Fewer than 3 items: one cluster. */
export function cluster(vectors: readonly Float32Array[], { seed = 1, k: fixed, tries = 4 }: { seed?: number; k?: number; tries?: number } = {}): Clusters {
  const n = vectors.length;
  const centreOf = (members: readonly Float32Array[]) => blend(members.map((vector) => ({ vector, weight: 1 })));
  if (n < 3) return { k: n === 0 ? 0 : 1, assignment: vectors.map(() => 0), centroids: n === 0 ? [] : [centreOf(vectors)], silhouette: 0 };
  const points = reduce(vectors, 8, seed);
  const { low, high } = fixed ? { low: fixed, high: fixed } : kBounds(n);
  const random = seeded(seed);
  let best: { k: number; assignment: number[]; silhouette: number } | null = null;
  for (let k = low; k <= high; k++) {
    let tightest: ReturnType<typeof kmeansOnce> | null = null;
    for (let t = 0; t < tries; t++) {
      const run = kmeansOnce(points, k, random);
      if (!tightest || run.spread < tightest.spread) tightest = run;
    }
    const score = silhouette(points, tightest!.assignment, k);
    if (!best || score > best.silhouette) best = { k, assignment: tightest!.assignment, silhouette: score };
  }
  const { k, assignment, silhouette: score } = best!;
  // Numbered biggest first (ties by their first member), so a cluster's number reads the same way run to run.
  const order = Array.from({ length: k }, (_, j) => ({ j, size: assignment.filter((c) => c === j).length, first: assignment.indexOf(j) }))
    .sort((a, b) => b.size - a.size || a.first - b.first);
  const to = new Map(order.map(({ j }, n) => [j, n]));
  const renumbered = assignment.map((c) => to.get(c)!);
  return {
    k,
    assignment: renumbered,
    centroids: order.map((_, c) => centreOf(vectors.filter((_, i) => renumbered[i] === c))),
    silhouette: score,
  };
}

/** Each item's place on a flat picture, inside 0.03 to 0.97 each way: UMAP by cosine from `seed`; a few items are set on a circle. */
export function project(vectors: readonly Float32Array[], { seed = 1 }: { seed?: number } = {}): Array<[number, number]> {
  const n = vectors.length;
  if (n === 0) return [];
  let raw: number[][];
  if (n < 6) raw = vectors.map((_, i) => [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)]);
  else {
    const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(15, n - 1), minDist: 0.12, random: seeded(seed), distanceFn: (a, b) => 1 - dot(a, b) });
    raw = umap.fit(vectors.map((v) => Array.from(v)));
  }
  // The middle 90% of the items are laid evenly across 0.1 to 0.9, and the rest pressed into the margins (each margin
  // in proportion), so an island far off (items with almost no words, say) stays in view without squeezing everything
  // else into a corner; with none far off, the picture is as it was, a little inset.
  const scaler = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (f: number) => sorted[Math.round(f * (sorted.length - 1))]!;
    const [min, max] = [sorted[0]!, sorted.at(-1)!];
    const [lo, hi] = n >= 20 ? [at(0.05), at(0.95)] : [min, max];
    if (hi - lo < 1e-9) return () => 0.5;
    return (value: number) => {
      if (value < lo) return 0.1 - 0.07 * ((lo - value) / (lo - min || 1));
      if (value > hi) return 0.9 + 0.07 * ((value - hi) / (max - hi || 1));
      return 0.1 + (0.8 * (value - lo)) / (hi - lo);
    };
  };
  const [sx, sy] = [scaler(raw.map((p) => p[0]!)), scaler(raw.map((p) => p[1]!))];
  return raw.map((p) => [sx(p[0]!), sy(p[1]!)]);
}
