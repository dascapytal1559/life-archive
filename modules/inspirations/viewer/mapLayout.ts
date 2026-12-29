// The Map tab's geometry, apart from any drawing (mapScene.ts draws with it): where each item sits on the canvas, how
// the view moves over it, and where the clusters' names go.
//
// Placing. The map's points come from the server between 0 and 1 each way (cluster.ts's UMAP picture), where many
// sit almost on top of each other. Here each takes a cell of a square grid, as near its own place as a free cell is:
// the grid is about SPREAD × √n cells across, the items nearest their cluster's middle choose first, and each takes
// the free cell nearest its place. A sparse part of the picture keeps its shape cell for cell; a crowded part opens
// out from its middle, so a cluster stays a patch in the same place, beside the same neighbours, and close up no two
// thumbnails overlap. A cell is one unit of the canvas's world; a tile is TILE of it, the rest a gap.
//
// Patches, the Map tab's second view, places them another way (packPatches): each cluster is packed tight on its own
// about its middle (an item far from it brought back to its edge), and the clusters are then moved apart, in whole
// cells, only until an empty cell parts each from the next. The map keeps its shape, and no two clusters touch.
//
// Moving. The view is a camera: the world's point at the view's middle and its scale (screen pixels to a unit). It
// zooms about a point that stays where it is under the pointer or the pinch, keeps within reach of the map, and flies
// from one view to another along van Wijk and Nuij's smooth path (out, across, in, as d3's interpolateZoom does).
//
// Naming. Each cluster's name goes at the middle of its cells (their median), or where the scene says when that is
// off the view (mapScene.ts: over its part of the view, when it fills enough of it); names that would overlap move up
// or down a line, biggest cluster first, clear of whatever else is drawn over the map.

/** A tile's side, in cells: the rest of a cell is the gap between thumbnails. */
export const TILE = 0.84;

/** The grid's side, in cells, for each √n items: enough room that a crowded cluster opens out without losing its place. */
export const SPREAD = 2.2;

/** The most a tile is drawn across, in screen pixels: the deepest zoom. */
export const MAX_TILE_PX = 260;

/** An item on the map as the server places it: between 0 and 1 each way, and its cluster. */
export interface MapPlace {
  item: number;
  x: number;
  y: number;
  cluster: number;
}

/** A box in the world (or on the screen): its least and greatest corners. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A cluster on the canvas: the middle of its cells (where its name goes), the box around them, and how many. */
export interface PlacedCluster {
  n: number;
  x: number;
  y: number;
  box: Box;
  size: number;
}

/** The items on the canvas: each one's cell (its middle, in world units), who sits in each cell, the clusters, and the box around everything. */
export interface Layout {
  cells: Map<number, { x: number; y: number }>;
  at: Map<number, number>;
  clusters: Map<number, PlacedCluster>;
  bounds: Box;
}

/** A cell's key in Layout.at. */
export const cellKey = (x: number, y: number): number => (x + 32768) * 65536 + (y + 32768);

/** The middle of `values` (the upper of the two middle ones of an even count), 0 for none; `values` is left as it is. */
export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
};

/**
 * The free cell nearest (tx, ty) (a tie to the upper, then the left): the rings of cells around it searched outwards,
 * each walked along its edge alone, until none nearer can be left.
 */
function nearestFree(taken: (x: number, y: number) => boolean, tx: number, ty: number): [number, number] {
  const cx = Math.round(tx);
  const cy = Math.round(ty);
  let best: [number, number] | null = null;
  let bestD = Infinity;
  const consider = (x: number, y: number) => {
    if (taken(x, y)) return;
    const d = (x - tx) ** 2 + (y - ty) ** 2;
    if (d < bestD || (d === bestD && best && (y < best[1] || (y === best[1] && x < best[0])))) [best, bestD] = [[x, y], d];
  };
  for (let r = 0; ; r++) {
    if (r === 0) consider(cx, cy);
    for (let d = -r; d <= r; d++) {
      consider(cx + d, cy - r);
      consider(cx + d, cy + r);
      if (Math.abs(d) === r) continue;
      consider(cx - r, cy + d);
      consider(cx + r, cy + d);
    }
    // Every cell of the next ring is at least r + 0.5 from the place (it is within half a cell of the ring's middle).
    if (best && Math.sqrt(bestD) <= r + 0.5) return best;
  }
}

/** Every item in a cell of its own, near its place (see the top of the file). */
export function spreadOnGrid(points: readonly MapPlace[], spread = SPREAD): Layout {
  const side = Math.max(4, Math.ceil(Math.sqrt(points.length) * spread));
  const place = (p: MapPlace) => [p.x * side, p.y * side] as const;
  const middles = new Map<number, [number, number]>();
  for (const n of new Set(points.map((p) => p.cluster))) {
    const own = points.filter((p) => p.cluster === n).map(place);
    middles.set(n, [median(own.map((p) => p[0])), median(own.map((p) => p[1]))]);
  }
  const fromMiddle = (p: MapPlace) => {
    const [x, y] = place(p);
    const [mx, my] = middles.get(p.cluster)!;
    return (x - mx) ** 2 + (y - my) ** 2;
  };
  const order = [...points].sort((a, b) => fromMiddle(a) - fromMiddle(b) || a.item - b.item);
  const cells = new Map<number, { x: number; y: number }>();
  const at = new Map<number, number>();
  for (const p of order) {
    const [tx, ty] = place(p);
    const [x, y] = nearestFree((cx, cy) => at.has(cellKey(cx, cy)), tx, ty);
    at.set(cellKey(x, y), p.item);
    cells.set(p.item, { x, y });
  }
  return finish(points, cells, at);
}

/** The layout of items already in their cells: each cluster's middle (the median of its cells), its box, the box around all. */
function finish(points: readonly MapPlace[], cells: Map<number, { x: number; y: number }>, at: Map<number, number>): Layout {
  const own = new Map<number, Array<{ x: number; y: number }>>();
  for (const p of points) {
    const list = own.get(p.cluster);
    if (list) list.push(cells.get(p.item)!);
    else own.set(p.cluster, [cells.get(p.item)!]);
  }
  const clusters = new Map<number, PlacedCluster>();
  for (const [n, list] of own) clusters.set(n, { n, x: median(list.map((c) => c.x)), y: median(list.map((c) => c.y)), box: boxAround(list, 0.5), size: list.length });
  return { cells, at, clusters, bounds: boxAround([...cells.values()], 0.5) };
}

/** A cluster packed on its own for packPatches: its items' cells about its own origin, and where that origin goes. */
interface Patch {
  n: number;
  local: Array<{ item: number; x: number; y: number }>;
  x: number;
  y: number;
}

/**
 * The Patches view's layout (see the top of the file): every cluster packed tight on its own, then the clusters moved
 * apart only until `gap` empty cells part each from the next, so the map keeps its shape and no two clusters touch.
 */
export function packPatches(points: readonly MapPlace[], { gap = 1, spread = SPREAD }: { gap?: number; spread?: number } = {}): Layout {
  const side = Math.max(4, Math.ceil(Math.sqrt(points.length) * spread));
  const groups = new Map<number, Array<{ item: number; x: number; y: number }>>();
  for (const p of points) {
    const own = groups.get(p.cluster);
    const at = { item: p.item, x: p.x * side, y: p.y * side };
    if (own) own.push(at);
    else groups.set(p.cluster, [at]);
  }
  const patches: Patch[] = [...groups].sort(([a], [b]) => a - b).map(([n, own]) => {
    const mx = median(own.map((o) => o.x));
    const my = median(own.map((o) => o.y));
    // An item far from its cluster's middle is brought back to its edge, so a stray never stretches the patch.
    const edge = 1.15 * Math.sqrt(own.length / Math.PI) + 1.2;
    const wants = own.map((o) => {
      const d = Math.hypot(o.x - mx, o.y - my);
      const pull = d > edge ? edge / d : 1;
      return { item: o.item, dx: (o.x - mx) * pull, dy: (o.y - my) * pull, d: d * pull };
    });
    wants.sort((a, b) => a.d - b.d || a.item - b.item);
    // Packed tight: each takes the free cell nearest its place, drawn a little in, the middle's items first.
    const taken = new Set<number>();
    const local = wants.map((w) => {
      const [x, y] = nearestFree((cx, cy) => taken.has(cellKey(cx, cy)), w.dx * 0.8, w.dy * 0.8);
      taken.add(cellKey(x, y));
      return { item: w.item, x, y };
    });
    return { n, local, x: Math.round(mx), y: Math.round(my) };
  });
  moveApart(patches, gap);
  const cells = new Map<number, { x: number; y: number }>();
  const at = new Map<number, number>();
  for (const patch of patches) {
    for (const c of patch.local) {
      const [x, y] = [patch.x + c.x, patch.y + c.y];
      cells.set(c.item, { x, y });
      at.set(cellKey(x, y), c.item);
    }
  }
  return finish(points, cells, at);
}

/**
 * Moves the patches apart, in whole cells, until `gap` empty cells part every cell of one from every other's: the
 * patches nearest the map's middle keep their places, and each of the rest, outwards, moves to the nearest place where
 * it is clear of those already placed. So a patch moves only as far as it must, and always finds room.
 */
function moveApart(patches: Patch[], gap: number): void {
  const middle = { x: median(patches.map((p) => p.x)), y: median(patches.map((p) => p.y)) };
  const order = [...patches].sort((a, b) => Math.hypot(a.x - middle.x, a.y - middle.y) - Math.hypot(b.x - middle.x, b.y - middle.y) || a.n - b.n);
  // Every cell a placed patch takes, and every cell within `gap` of one.
  const near = new Set<number>();
  for (const patch of order) {
    const clear = (x: number, y: number) => patch.local.every((c) => !near.has(cellKey(x + c.x, y + c.y)));
    [patch.x, patch.y] = nearestFree((x, y) => !clear(x, y), patch.x, patch.y);
    for (const c of patch.local) {
      for (let dx = -gap; dx <= gap; dx++) for (let dy = -gap; dy <= gap; dy++) near.add(cellKey(patch.x + c.x + dx, patch.y + c.y + dy));
    }
  }
}

/** The box around `points`, `pad` wider each way; a unit box at the origin when there are none. */
export function boxAround(points: Iterable<{ x: number; y: number }>, pad = 0): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) {
    box.x0 = Math.min(box.x0, p.x);
    box.y0 = Math.min(box.y0, p.y);
    box.x1 = Math.max(box.x1, p.x);
    box.y1 = Math.max(box.y1, p.y);
  }
  if (box.x0 === Infinity) return { x0: -0.5, y0: -0.5, x1: 0.5, y1: 0.5 };
  return { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad };
}

/** The item whose tile is under the world point (wx, wy), or failing that the nearest within `reach` world units; null when none. */
export function itemNear(layout: Layout, wx: number, wy: number, reach = 0): number | null {
  const cx = Math.round(wx);
  const cy = Math.round(wy);
  const own = layout.at.get(cellKey(cx, cy));
  if (own !== undefined && Math.abs(wx - cx) <= TILE / 2 && Math.abs(wy - cy) <= TILE / 2) return own;
  let best: number | null = null;
  let bestD = reach * reach;
  const r = Math.ceil(reach);
  for (let x = cx - r; x <= cx + r; x++) {
    for (let y = cy - r; y <= cy + r; y++) {
      const item = layout.at.get(cellKey(x, y));
      if (item === undefined) continue;
      const d = (x - wx) ** 2 + (y - wy) ** 2;
      if (d <= bestD) [best, bestD] = [item, d];
    }
  }
  return best;
}

/** What the view looks at: the world's point at its middle, and its scale (screen pixels to a world unit). */
export interface Camera {
  x: number;
  y: number;
  k: number;
}

/** The view's size, in screen (CSS) pixels. */
export interface Viewport {
  width: number;
  height: number;
}

export const toScreen = (cam: Camera, view: Viewport, wx: number, wy: number): [number, number] => [(wx - cam.x) * cam.k + view.width / 2, (wy - cam.y) * cam.k + view.height / 2];
export const toWorld = (cam: Camera, view: Viewport, sx: number, sy: number): [number, number] => [(sx - view.width / 2) / cam.k + cam.x, (sy - view.height / 2) / cam.k + cam.y];

/** The world's box the view shows. */
export function visibleBox(cam: Camera, view: Viewport): Box {
  const [x0, y0] = toWorld(cam, view, 0, 0);
  const [x1, y1] = toWorld(cam, view, view.width, view.height);
  return { x0, y0, x1, y1 };
}

/** The view showing `box` whole, `pad` screen pixels in from each edge, never closer than `maxK`. */
export function fitBox(box: Box, view: Viewport, { pad = 24, maxK = Infinity }: { pad?: number; maxK?: number } = {}): Camera {
  const w = Math.max(box.x1 - box.x0, 1e-6);
  const h = Math.max(box.y1 - box.y0, 1e-6);
  const k = Math.min(Math.max(view.width - 2 * pad, 1) / w, Math.max(view.height - 2 * pad, 1) / h, maxK);
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, k };
}

/** How far the view may zoom: out to a little past the whole map, in until a tile is MAX_TILE_PX across. */
export function zoomLimits(bounds: Box, view: Viewport): { min: number; max: number } {
  const whole = fitBox(bounds, view).k;
  const max = Math.max(MAX_TILE_PX / TILE, whole);
  return { min: Math.min(whole * 0.5, max), max };
}

/** The camera kept within its zoom and its middle over the map. */
export function clampCamera(cam: Camera, bounds: Box, limits: { min: number; max: number }): Camera {
  const k = Math.min(limits.max, Math.max(limits.min, cam.k));
  return { x: Math.min(bounds.x1, Math.max(bounds.x0, cam.x)), y: Math.min(bounds.y1, Math.max(bounds.y0, cam.y)), k };
}

/** The camera zoomed by `factor` about the screen point (sx, sy), which stays over the same world point (unless a limit stops it). */
export function zoomAt(cam: Camera, view: Viewport, sx: number, sy: number, factor: number, limits: { min: number; max: number }): Camera {
  const k = Math.min(limits.max, Math.max(limits.min, cam.k * factor));
  const [wx, wy] = toWorld(cam, view, sx, sy);
  return { x: wx - (sx - view.width / 2) / k, y: wy - (sy - view.height / 2) / k, k };
}

/** The smooth flight's curvature (van Wijk and Nuij's ρ; √2 as d3's). */
const RHO = Math.SQRT2;

/**
 * The flight from one view to another, out, across and in (van Wijk and Nuij, "Smooth and efficient zooming and
 * panning", as d3's interpolateZoom): `at(t)` for t from 0 to 1, and how long it should take, in milliseconds.
 */
export function flight(from: Camera, to: Camera, view: Viewport): { at: (t: number) => Camera; ms: number } {
  const size = Math.min(view.width, view.height);
  // A view with no size yet (before its canvas is measured) has no path to fly: straight there.
  if (!(size > 0)) return { at: (t) => (t <= 0 ? from : to), ms: 1 };
  const [ux0, uy0, w0] = [from.x, from.y, size / from.k];
  const [ux1, uy1, w1] = [to.x, to.y, size / to.k];
  const dx = ux1 - ux0;
  const dy = uy1 - uy0;
  const d2 = dx * dx + dy * dy;
  let S: number;
  let at: (t: number) => Camera;
  if (d2 < 1e-12) {
    S = Math.log(w1 / w0) / RHO;
    at = (t) => ({ x: ux0 + t * dx, y: uy0 + t * dy, k: size / (w0 * Math.exp(RHO * t * S)) });
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + RHO ** 4 * d2) / (2 * w0 * RHO ** 2 * d1);
    const b1 = (w1 * w1 - w0 * w0 - RHO ** 4 * d2) / (2 * w1 * RHO ** 2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / RHO;
    at = (t) => {
      const s = t * S;
      const u = (w0 / (RHO ** 2 * d1)) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0));
      return { x: ux0 + u * dx, y: uy0 + u * dy, k: size / ((w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0)) };
    };
  }
  const ms = Math.min(1600, Math.max(350, Math.abs(S) * 700));
  // The ends exactly where asked.
  return { at: (t) => (t <= 0 ? from : t >= 1 ? to : at(t)), ms };
}

/** Eased time for a flight: slow out, slow in. */
export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** A cluster's name to place on the screen: its middle there, its size (width and height), the screen box it may move within, and how much it counts. */
export interface LabelAsk {
  n: number;
  x: number;
  y: number;
  w: number;
  h: number;
  within: Box;
  weight: number;
}

/** Where each name goes (its middle), and whether it found room (the scene leaves out a name with none). */
export interface LabelPlace {
  n: number;
  x: number;
  y: number;
  room: boolean;
}

export const overlaps = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * The clusters' names on the screen (see the top of the file): each kept within its box (the cluster's part of the
 * view; a box with nothing in it, no name), moved a line up or down to keep clear of a bigger cluster's and of `avoid`
 * (what else is drawn over the map: its buttons, its overview).
 */
export function placeLabels(asks: readonly LabelAsk[], avoid: readonly Box[] = []): LabelPlace[] {
  const placed: Box[] = [...avoid];
  const out: LabelPlace[] = [];
  for (const ask of [...asks].sort((a, b) => b.weight - a.weight || a.n - b.n)) {
    const { within: w } = ask;
    if (w.x1 < w.x0 || w.y1 < w.y0) continue;
    const clampX = (x: number) => Math.min(w.x1 - ask.w / 2, Math.max(w.x0 + ask.w / 2, x));
    const clampY = (y: number) => Math.min(w.y1 - ask.h / 2, Math.max(w.y0 + ask.h / 2, y));
    // When the box is narrower than the name, the name sits at the box's middle.
    const x0 = w.x1 - w.x0 < ask.w ? (w.x0 + w.x1) / 2 : clampX(ask.x);
    const y0 = w.y1 - w.y0 < ask.h ? (w.y0 + w.y1) / 2 : clampY(ask.y);
    let chosen: LabelPlace = { n: ask.n, x: x0, y: y0, room: false };
    for (const shift of [0, -1, 1, -2, 2, -3, 3]) {
      const y = y0 + shift * ask.h * 1.15;
      const box = { x0: x0 - ask.w / 2, y0: y - ask.h / 2, x1: x0 + ask.w / 2, y1: y + ask.h / 2 };
      if (!placed.some((other) => overlaps(other, box))) {
        chosen = { n: ask.n, x: x0, y, room: true };
        placed.push(box);
        break;
      }
    }
    out.push(chosen);
  }
  return out;
}
