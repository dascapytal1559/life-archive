// The clusters' names in the Map tab's Patches view (mapScene.ts paints them; the first view keeps its pills), as the
// names of countries sit on an atlas: no pill, inside the cluster's own patch, tinted its colour, on two lines when that
// fits the patch better, and bigger for the bigger clusters. A name goes inside its patch where it is clear of the
// neighbours' dots; failing that, beside it on clear ground nearer its own dots than any other's; failing that, it
// waits for a closer zoom (the lit cluster's shows as a tag instead). The lit cluster's name (while nothing is lit, the
// one the pointer is on) is drawn in the text's own colour, its count beside it, the rest dimmed; the counts are
// otherwise on the chips.
//
// Close in, where the items are pictures, a small solid tag on the top edge of each cluster's part of the view names it
// instead (under the view's top while the cluster runs above it). The one gives way to the other over a short stretch of
// the zoom, never both at full strength.

import type { MapCluster, MapPoint } from "../mapWire.ts";
import { balanceLines, clusterOf, drawTag, haloText, labelFont, measureTag, tintOf, type Theme } from "./mapDraw.ts";
import { median, overlaps, TILE, toScreen, type Box, type Camera, type Layout, type Viewport } from "./mapLayout.ts";

/** What is on the view this frame: the scene's items at their screen places. */
export interface Shown {
  p: MapPoint;
  x: number;
  y: number;
}

export interface PatchNames {
  ctx: CanvasRenderingContext2D;
  theme: Theme;
  view: Viewport;
  cam: Camera;
  layout: Layout;
  clusters: readonly MapCluster[];
  shown: readonly Shown[];
  /** What is lit: a search's hits, or a chosen cluster. */
  hits: ReadonlyMap<number, number> | null;
  chosen: number | null;
  /** The cluster the pointer is on (the pointer link), named as the lit one while nothing is lit. */
  pointed: number | null;
  /** What else is drawn over the map (its buttons, its overview): no name goes there. */
  avoid: readonly Box[];
}

/** A cluster on the view: its middle on the screen, its items there, the box around them, its top edge and its main body. */
interface OnView extends MapCluster {
  colour: string;
  cx: number;
  cy: number;
  pts: Array<{ x: number; y: number }>;
  vis: Box;
  head: { x: number; y: number };
  body: Box;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The dots on the view in buckets of the screen, so a box's dots are found without looking at every dot. */
class Buckets {
  private static readonly SIDE = 32;
  private readonly cells = new Map<number, Array<{ x: number; y: number; n: number }>>();

  constructor(shown: readonly Shown[]) {
    for (const { p, x, y } of shown) {
      const key = this.key(Math.floor(x / Buckets.SIDE), Math.floor(y / Buckets.SIDE));
      const list = this.cells.get(key);
      if (list) list.push({ x, y, n: p.cluster });
      else this.cells.set(key, [{ x, y, n: p.cluster }]);
    }
  }

  private key(bx: number, by: number): number {
    return (bx + 4096) * 8192 + (by + 4096);
  }

  /** Every dot within `reach` of the box. */
  *near(box: Box, reach = 0): Iterable<{ x: number; y: number; n: number }> {
    const side = Buckets.SIDE;
    for (let bx = Math.floor((box.x0 - reach) / side); bx <= Math.floor((box.x1 + reach) / side); bx++) {
      for (let by = Math.floor((box.y0 - reach) / side); by <= Math.floor((box.y1 + reach) / side); by++) yield* this.cells.get(this.key(bx, by)) ?? [];
    }
  }
}

/** The clusters on the view: where each sits on the screen, and the share of the zoom given to the names (far) and the tags (near). */
function frame(s: PatchNames) {
  const { view, cam, layout, clusters, shown } = s;
  const t = cam.k * TILE;
  const reach = t * 0.5;
  const own = new Map<number, Array<{ x: number; y: number }>>();
  let count = 0;
  for (const { p, x, y } of shown) {
    if (x < -reach || y < -reach || x > view.width + reach || y > view.height + reach) continue;
    count++;
    const list = own.get(p.cluster);
    if (list) list.push({ x, y });
    else own.set(p.cluster, [{ x, y }]);
  }
  const on: OnView[] = [];
  for (const c of clusters) {
    const placed = layout.clusters.get(c.n);
    const pts = own.get(c.n);
    if (!placed || !pts) continue;
    const [cx, cy] = toScreen(cam, view, placed.x, placed.y);
    const xs = pts.map((p) => p.x).sort((a, b) => a - b);
    const ys = pts.map((p) => p.y).sort((a, b) => a - b);
    const at = (list: number[], share: number) => list[Math.min(list.length - 1, Math.floor(list.length * share))]!;
    // Its top edge: over the middle of its upper part, a few strays above it aside. Its main body: without its outermost few.
    const upper = pts.filter((p) => p.y <= at(ys, 0.3)).map((p) => p.x);
    on.push({
      ...c,
      colour: clusterOf(s.theme, c.n),
      cx,
      cy,
      pts,
      vis: { x0: xs[0]! - t / 2, x1: xs.at(-1)! + t / 2, y0: ys[0]! - t / 2, y1: ys.at(-1)! + t / 2 },
      head: { x: median(upper), y: at(ys, 0.06) - t / 2 },
      body: { x0: at(xs, 0.05) - t / 2, x1: at(xs, 0.95) + t / 2, y0: at(ys, 0.05) - t / 2, y1: at(ys, 0.95) + t / 2 },
    });
  }
  // Far, the items are dots and the names sit in their patches; near, they are pictures and the names are tags.
  const far = clamp(1 - (t - 18) / 4, 0, 1);
  const near = clamp((t - 21) / 5, 0, 1);
  return { far, near, count, on };
}

export function paintPatchNames(s: PatchNames): void {
  const { far, near, count, on } = frame(s);
  const hitsIn = new Set<number>();
  if (s.hits) for (const { p } of s.shown) if (s.hits.has(p.item)) hitsIn.add(p.cluster);
  const focus = s.chosen ?? s.pointed;
  const strong = (c: OnView) => c.n === focus;
  const quiet = (c: OnView) => (focus !== null && c.n !== focus) || (s.hits !== null && !hitsIn.has(c.n));
  const placed: Box[] = [...s.avoid];
  if (far > 0) names(s, on, count, placed, far, strong, quiet);
  if (near > 0) tags(s, on, count, placed, near, strong, quiet);
}

/** Far: each cluster's name in (or beside) its patch, the lit one first, then the biggest. */
function names(s: PatchNames, on: OnView[], count: number, placed: Box[], far: number, strong: (c: OnView) => boolean, quiet: (c: OnView) => boolean): void {
  const { ctx, theme, view } = s;
  const phone = view.width < 560;
  const buckets = new Buckets(s.shown);
  const tier = new Map([...s.clusters].sort((a, b) => b.size - a.size || a.n - b.n).map((c, i) => [c.n, i < 5 ? 0 : i < 11 ? 1 : 2]));
  const order = [...on].sort((a, b) => Number(strong(b)) - Number(strong(a)) || b.size - a.size || a.n - b.n);
  const inView = (x: number, y: number) => x >= 8 && y >= 8 && x <= view.width - 8 && y <= view.height - 8;
  for (const c of order) {
    let [x, y] = [c.cx, c.cy];
    if (!inView(x, y)) {
      // Its middle off the view: named over its part of the view, when that is a good share of it.
      if (c.pts.length < Math.max(3, count * 0.25)) continue;
      [x, y] = [median(c.pts.map((p) => p.x)), median(c.pts.map((p) => p.y))];
    }
    const px = [13.5, 12.5, 11.5][tier.get(c.n) ?? 2]! - (phone ? 1 : 0);
    const lh = px * 1.16;
    const found = place(s, buckets, c, px, lh, x, y, placed);
    if (!found) {
      // No room: it waits for a closer zoom, unless it is the one lit.
      if (!strong(c)) continue;
      const m = measureTag(ctx, theme, c.name, String(c.size), 12);
      placed.push(drawTag(ctx, theme, clamp(x, 8 + m.w / 2, view.width - 8 - m.w / 2), y, c.name, String(c.size), c.colour, m, { alpha: far, strong: true }));
      continue;
    }
    placed.push(found.box);
    const alpha = far * (quiet(c) ? 0.4 : 1);
    if (found.inside) {
      // The dots under the name fall back a little, so the letters carry.
      ctx.save();
      const fog = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      fog.addColorStop(0, theme.surface);
      fog.addColorStop(0.55, theme.surface);
      fog.addColorStop(1, theme.fogEdge);
      ctx.globalAlpha = alpha * 0.62;
      ctx.translate(found.x, found.y);
      ctx.scale(found.w / 2 + 16, found.h / 2 + 9);
      ctx.fillStyle = fog;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = labelFont(theme, px);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const fill = strong(c) ? theme.text : tintOf(theme, c.n);
    found.lines.forEach((line, i) => haloText(ctx, theme, line, found.x, found.y - found.h / 2 + lh * (i + 0.5) + 0.5, fill, 3.5));
    if (strong(c)) {
      // Its count joins it while it is the one lit, where that is clear of the other names.
      const lastW = ctx.measureText(found.lines.at(-1)!).width;
      ctx.font = `500 ${px - 2.5}px ${theme.mono}`;
      const countW = ctx.measureText(String(c.size)).width;
      const cy = found.y + found.h / 2 - lh / 2;
      const box = { x0: found.x + lastW / 2 + 4, x1: found.x + lastW / 2 + 8 + countW, y0: cy - lh / 2, y1: cy + lh / 2 };
      if (!placed.some((other) => other !== found.box && overlaps(other, box))) {
        ctx.textAlign = "left";
        haloText(ctx, theme, String(c.size), found.x + lastW / 2 + 6, cy + 0.5, theme.muted, 3);
        placed.push(box);
      }
    }
    ctx.restore();
  }
}

/**
 * Where a cluster's name goes: inside its own patch (at its middle, else at the nearest of its own dots where the name
 * is clear of the neighbours' dots), else beside its main body on clear ground; null when neither has room.
 */
function place(s: PatchNames, buckets: Buckets, c: OnView, px: number, lh: number, x: number, y: number, placed: readonly Box[]) {
  const { ctx, theme, view } = s;
  ctx.font = labelFont(theme, px);
  const two = balanceLines(ctx, c.name);
  const forms = [[c.name], ...(two ? [two] : [])].map((lines) => ({ lines, w: Math.max(...lines.map((line) => ctx.measureText(line).width)), h: lines.length * lh }));
  const room = c.vis.x1 - c.vis.x0;
  const boxAt = (form: { w: number; h: number }, cx: number, cy: number): Box => ({ x0: cx - form.w / 2 - 5, x1: cx + form.w / 2 + 5, y0: cy - form.h / 2 - 3, y1: cy + form.h / 2 + 3 });
  const free = (box: Box, inside: boolean) => {
    if (box.x0 < 4 || box.y0 < 4 || box.x1 > view.width - 4 || box.y1 > view.height - 4) return false;
    if (placed.some((other) => overlaps(other, box))) return false;
    let [mine, foreign] = [0, 0];
    for (const one of buckets.near(box)) {
      if (one.x <= box.x0 || one.x >= box.x1 || one.y <= box.y0 || one.y >= box.y1) continue;
      if (one.n === c.n) mine++;
      else foreign++;
    }
    // Inside, one stray of a neighbour's is let be; beside, the ground is clear.
    return inside ? foreign <= 1 && mine > 0 : mine + foreign === 0;
  };
  const spots = [{ x, y }, ...[...c.pts].sort((a, b) => (a.x - x) ** 2 + (a.y - y) ** 2 - (b.x - x) ** 2 - (b.y - y) ** 2).slice(0, 36)];
  // One line first while it fits the patch's width easily, else two lines first.
  for (const form of forms[0]!.w <= room * 0.9 ? forms : [...forms].reverse()) {
    if (form.w > room + 8) continue;
    for (const spot of spots) {
      const box = boxAt(form, spot.x, spot.y);
      if (free(box, true)) return { ...form, x: spot.x, y: spot.y, box, inside: true };
    }
  }
  // Beside its main body, and nearer its own dots than anyone else's, so it is never read as a neighbour's.
  const gap = (box: Box, one: { x: number; y: number }) => Math.hypot(Math.max(box.x0 - one.x, 0, one.x - box.x1), Math.max(box.y0 - one.y, 0, one.y - box.y1));
  const ownSide = (box: Box) => {
    let [mine, foreign] = [Infinity, Infinity];
    for (const one of buckets.near(box, 24)) {
      const d = gap(box, one);
      if (one.n === c.n) mine = Math.min(mine, d);
      else foreign = Math.min(foreign, d);
    }
    return mine <= 16 && foreign >= mine + 6;
  };
  const b = c.body;
  const midX = (b.x0 + b.x1) / 2;
  const midY = clamp(y, b.y0, b.y1);
  for (const form of forms) {
    for (const spot of [{ x: b.x1 + 7 + form.w / 2, y: midY }, { x: b.x0 - 7 - form.w / 2, y: midY }, { x: midX, y: b.y1 + 6 + form.h / 2 }, { x: midX, y: b.y0 - 6 - form.h / 2 }]) {
      const box = boxAt(form, spot.x, spot.y);
      if (free(box, false) && ownSide(box)) return { ...form, x: spot.x, y: spot.y, box, inside: false };
    }
  }
  return null;
}

/** Near: a tag on the top edge of each cluster's part of the view that fills enough of it, the lit one first. */
function tags(s: PatchNames, on: OnView[], count: number, placed: Box[], near: number, strong: (c: OnView) => boolean, quiet: (c: OnView) => boolean): void {
  const { ctx, theme, view } = s;
  const least = Math.max(3, count * 0.06);
  const order = on.filter((c) => c.pts.length >= least || strong(c)).sort((a, b) => Number(strong(b)) - Number(strong(a)) || b.pts.length - a.pts.length || a.n - b.n);
  for (const c of order) {
    const m = measureTag(ctx, theme, c.name, String(c.size), view.width < 560 ? 11.5 : 12);
    const x = clamp(c.head.x, 8 + m.w / 2, view.width - 8 - m.w / 2);
    const y0 = Math.max(c.head.y + m.h / 2 + 5, 8 + m.h / 2);
    let at: { y: number; box: Box } | null = null;
    for (const shift of [0, 1, 2, 3]) {
      const y = y0 + shift * (m.h + 4);
      const box = { x0: x - m.w / 2, y0: y - m.h / 2, x1: x + m.w / 2, y1: y + m.h / 2 };
      if (!placed.some((other) => overlaps(other, box))) {
        at = { y, box };
        break;
      }
    }
    if (!at && !strong(c)) continue;
    const y = at?.y ?? y0;
    placed.push(at?.box ?? { x0: x - m.w / 2, y0: y - m.h / 2, x1: x + m.w / 2, y1: y + m.h / 2 });
    drawTag(ctx, theme, x, y, c.name, String(c.size), c.colour, m, { alpha: near * (quiet(c) ? 0.5 : 1), strong: strong(c) });
  }
}
