// The Map tab's canvas (InspirationsMap.tsx holds one): every item of the map on an endless plane, panned and zoomed
// with a mouse, a trackpad or fingers, drawn by level of detail so it stays smooth with thousands of items:
//
//   far       each item a dot of its cluster's colour, as the map always was (particles, as the whole site)
//   middle    each item a tile: its picture from an atlas page (mapPictures.ts), or its placeholder (its cluster's
//             colour and a glyph for what it is, mapDraw.ts); each cluster's cells tinted its colour beneath
//   close     each pictured item's own close-up thumbnail, asked for while it is on the view; names under the tiles
//
// Only what is on the view is drawn, and only when something changed (a move, a picture arriving, a flight's frame).
// The clusters' names are drawn on the screen, not the plane, so they read the same at every zoom (mapLayout.ts's
// placeLabels). It has two views (MapView): the map as it always was, and Patches, its clusters packed apart and named
// inside themselves (mapLayout.ts's packPatches, mapPatchNames.ts). A feeling search's hits are lit and numbered, the
// rest dimmed; a chosen cluster likewise. While nothing is lit, the cluster the mouse is on (on the map or its chip)
// glows, the rest behind a veil, and the page outlines its chip (the pointer link). Tapping a tile (or near a dot) says
// which item; tapping the small overview (shown while zoomed in) flies there.
//
// Input: one pointer drags the plane (and glides on when let go fast); two pinch; a trackpad's two fingers pan and
// its pinch (a wheel with ctrl) zooms; a mouse's wheel zooms; a double click zooms in; on the canvas, + and - zoom,
// the arrows pan and 0 shows the whole map. A phone's fingers do the same.

import type { MapAtlas, MapCluster, MapPoint, MapSet } from "../mapWire.ts";
import { clusterOf, drawLabel, fitText, glyphOf, measureLabel, placeholder, roundRect, wrapText, type Theme } from "./mapDraw.ts";
import {
  boxAround,
  clampCamera,
  easeInOut,
  fitBox,
  flight,
  itemNear,
  median,
  packPatches,
  placeLabels,
  spreadOnGrid,
  TILE,
  toScreen,
  toWorld,
  visibleBox,
  zoomAt,
  zoomLimits,
  type Box,
  type Camera,
  type LabelAsk,
  type Layout,
} from "./mapLayout.ts";
import { paintPatchNames } from "./mapPatchNames.ts";
import { MapPictures } from "./mapPictures.ts";

/**
 * The map's two views: `map`, every item as near its place as a free cell is, the names on pills (spreadOnGrid,
 * placeLabels); `patches`, each cluster packed tight and an empty cell between neighbours, the names inside them
 * (packPatches, mapPatchNames.ts).
 */
export type MapView = "map" | "patches";

/** Tiles smaller than this (screen pixels) are dots, the clusters' colours plain; from TILES_FROM they are tiles; between, one fades into the other. */
const DOTS_UNTIL = 18;
const TILES_FROM = 30;
/** From this tile size in device pixels a pictured item's close-up is asked for (an atlas tile is 96 across). */
const CLOSE_FROM = 112;
/** From this tile size (screen pixels) each item's name is written with it. */
const NAMES_FROM = 92;
/** How a light that is off shows an item. */
const DIM = 0.13;
/** The overview's longest side, in screen pixels. */
const OVERVIEW = 124;

export interface SceneData {
  set: MapSet;
  points: MapPoint[];
  clusters: MapCluster[];
  atlas: MapAtlas | null;
}

/** What is lit: a search's hits (with their ranks) or a chosen cluster, and the item open. */
export interface SceneLight {
  hits: Map<number, number> | null;
  cluster: number | null;
  open: number | null;
}

/** What the scene tells its page: an item tapped, its pictures gone stale, and the cluster pointed at (or none) for its chip. */
export interface SceneEvents {
  tap: (item: number | null) => void;
  stale: () => void;
  preview?: (cluster: number | null) => void;
}

type Motion ={ kind: "fly"; at: (t: number) => Camera; start: number; ms: number } | { kind: "glide"; vx: number; vy: number; last: number };

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** A dot's radius for tiles `t` screen pixels across: growing with the zoom, a particle far out, a bead close in. */
const dotRadius = (t: number) => Math.min(9, Math.max(1.6, t * 0.36));
const now = () => performance.now();

export class MapScene {
  private readonly ctx: CanvasRenderingContext2D;
  private view = { width: 0, height: 0 };
  private dpr = 1;
  private cam: Camera = { x: 0, y: 0, k: 1 };
  private data: SceneData | null = null;
  private layout: Layout | null = null;
  private pictures: MapPictures | null = null;
  private light: SceneLight = { hits: null, cluster: null, open: null };
  /** The skin's colours and faces (setTheme): nothing is drawn until the page gives them. */
  private theme: Theme | null = null;
  private frame = 0;
  private motion: Motion | null = null;
  private intro: number | null = null;
  private kind: MapView = "map";
  /** While the view changes, the layout the items drift from, and since when. */
  private morph: { from: Layout; start: number } | null = null;
  private fitted = false;
  /** Where to go once the canvas has a size: a flight asked for before it had one. */
  private waiting: (() => Camera) | null = null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private gesture: { x: number; y: number; at: number; moved: boolean; pinch: { dist: number; mx: number; my: number } | null } | null = null;
  private trail: Array<{ t: number; x: number; y: number }> = [];
  private hover: number | null = null;
  /** The pointer link: the cluster pointed at on its chip, and the one pointed at on the map (the hovered item's). */
  private chipPreview: number | null = null;
  private mapPreview: number | null = null;
  private overview: { canvas: HTMLCanvasElement; scale: number; box: Box } | null = null;
  private overviewAt: Box | null = null;
  private readonly resize: ResizeObserver;
  private readonly off: Array<() => void> = [];

  private readonly canvas: HTMLCanvasElement;
  private readonly on: SceneEvents;

  constructor(canvas: HTMLCanvasElement, on: SceneEvents) {
    this.canvas = canvas;
    this.on = on;
    this.ctx = canvas.getContext("2d")!;
    this.resize = new ResizeObserver(([entry]) => this.sized(entry!.contentRect.width, entry!.contentRect.height));
    this.resize.observe(canvas);
    const listen = <K extends keyof HTMLElementEventMap>(type: K, fn: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      canvas.addEventListener(type, fn, options);
      this.off.push(() => canvas.removeEventListener(type, fn, options));
    };
    listen("pointerdown", (e) => this.down(e));
    listen("pointermove", (e) => this.move(e));
    listen("pointerup", (e) => this.up(e, true));
    listen("pointercancel", (e) => this.up(e, false));
    listen("pointerleave", () => this.hovering(null));
    listen("wheel", (e) => this.wheel(e), { passive: false });
    listen("dblclick", (e) => {
      const [x, y] = this.at(e);
      this.flyTo(() => zoomAt(this.cam, this.view, x, y, 2.5, this.limits()));
    });
    listen("keydown", (e) => this.key(e));
  }

  /** The map to draw. A new set's map is shown whole, its items drifting into place; the same set's again keeps the view. */
  setData(data: SceneData): void {
    const before = this.data;
    const sameSet = before?.set === data.set;
    const samePlaces = sameSet && before.points.length === data.points.length && before.points.every((p, i) => p.item === data.points[i]!.item && p.x === data.points[i]!.x && p.y === data.points[i]!.y);
    this.data = data;
    if (!samePlaces) {
      this.layout = this.layoutOf(data.points);
      this.morph = null;
      this.overview = null;
    }
    if (!sameSet || JSON.stringify(before.atlas) !== JSON.stringify(data.atlas)) {
      this.pictures?.dispose();
      this.pictures = new MapPictures(data.set, data.atlas, () => this.draw(), () => this.on.stale());
    }
    if (!sameSet) {
      this.fitted = false;
      this.waiting = null;
      this.intro = now();
      this.fitNow();
    }
    this.draw();
  }

  /** Which view to show. A change shows the whole map, the items drifting from their old places to their new. */
  setView(kind: MapView): void {
    if (kind === this.kind) return;
    this.kind = kind;
    if (!this.data || !this.layout) return;
    const from = this.layout;
    this.layout = this.layoutOf(this.data.points);
    this.overview = null;
    this.morph = { from, start: now() };
    if (this.view.width > 0) this.flyTo(() => fitBox(this.layout!.bounds, this.view));
    else {
      this.fitted = false;
      this.waiting = null;
    }
    this.draw();
  }

  private layoutOf(points: readonly MapPoint[]): Layout {
    return this.kind === "patches" ? packPatches(points) : spreadOnGrid(points);
  }

  setLight(light: SceneLight): void {
    this.light = light;
    this.draw();
  }

  /**
   * The skin's colours and faces to draw with (the page reads them, and again when the look or the skin changes): the
   * map is drawn again at once, and what was drawn in the old ones (the overview; the placeholders, by theme) forgotten.
   */
  setTheme(theme: Theme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.overview = null;
    this.draw();
  }

  /** Flies to show the whole map. */
  fit(): void {
    if (this.layout) this.flyTo(() => fitBox(this.layout!.bounds, this.view));
  }

  /** Flies to show `items` together, no closer than tiles `maxTile` pixels across. */
  flyToItems(items: number[], maxTile = 120): void {
    const cells = items.map((item) => this.layout?.cells.get(item)).filter((c) => c !== undefined);
    if (cells.length > 0) this.flyTo(() => fitBox(boxAround(cells, 0.6), this.view, { pad: 56, maxK: maxTile / TILE }));
  }

  /** Flies to show cluster `n` whole. */
  flyToCluster(n: number): void {
    const cluster = this.layout?.clusters.get(n);
    if (cluster) this.flyTo(() => fitBox(cluster.box, this.view, { pad: 48, maxK: 120 / TILE }));
  }

  /** Zooms by `factor` about the view's middle. */
  zoomBy(factor: number): void {
    this.flyTo(() => zoomAt(this.cam, this.view, this.view.width / 2, this.view.height / 2, factor, this.limits()));
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    for (const off of this.off) off();
    this.pictures?.dispose();
  }

  private limits() {
    return zoomLimits(this.layout?.bounds ?? boxAround([]), this.view);
  }

  private setCam(cam: Camera): void {
    this.cam = clampCamera(cam, this.layout?.bounds ?? boxAround([]), this.limits());
    this.draw();
  }

  /** Flies to the camera `target` gives for the view as it is; before the canvas has a size, goes there once it has one. */
  private flyTo(target: () => Camera): void {
    if (this.view.width === 0) {
      this.waiting = target;
      return;
    }
    this.waiting = null;
    const to = clampCamera(target(), this.layout?.bounds ?? boxAround([]), this.limits());
    const path = flight(this.cam, to, this.view);
    this.motion = { kind: "fly", at: path.at, start: now(), ms: matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : path.ms };
    this.draw();
  }

  private fitNow(): void {
    if (!this.layout || this.view.width === 0) return;
    this.cam = fitBox(this.layout.bounds, this.view);
    this.fitted = true;
  }

  private sized(width: number, height: number): void {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.view = { width, height };
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    if (this.waiting && width > 0) {
      this.cam = clampCamera(this.waiting(), this.layout?.bounds ?? boxAround([]), this.limits());
      this.waiting = null;
      this.fitted = true;
    } else if (!this.fitted) this.fitNow();
    else this.cam = clampCamera(this.cam, this.layout?.bounds ?? boxAround([]), this.limits());
    this.paint();
  }

  /** Asks for a frame (one at a time). */
  private draw(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private at(e: { clientX: number; clientY: number }): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    // Held so a drag goes on outside the canvas; a pointer the browser no longer knows (gone already) cannot be held.
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Followed without holding it.
    }
    const [x, y] = this.at(e);
    this.pointers.set(e.pointerId, { x, y });
    this.motion = null;
    if (this.pointers.size === 1) {
      this.gesture = { x, y, at: now(), moved: false, pinch: null };
      this.trail = [{ t: now(), x, y }];
    } else if (this.pointers.size === 2 && this.gesture) {
      const [a, b] = [...this.pointers.values()];
      this.gesture.moved = true;
      this.gesture.pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), mx: (a!.x + b!.x) / 2, my: (a!.y + b!.y) / 2 };
    }
  }

  private move(e: PointerEvent): void {
    const [x, y] = this.at(e);
    const before = this.pointers.get(e.pointerId);
    if (!before) {
      if (e.pointerType === "mouse") this.hovering(this.itemAt(x, y));
      return;
    }
    this.pointers.set(e.pointerId, { x, y });
    const gesture = this.gesture;
    if (!gesture) return;
    if (this.pointers.size === 1) {
      if (!gesture.moved && Math.hypot(x - gesture.x, y - gesture.y) > 5) gesture.moved = true;
      if (!gesture.moved) return;
      this.setCam({ ...this.cam, x: this.cam.x - (x - before.x) / this.cam.k, y: this.cam.y - (y - before.y) / this.cam.k });
      this.trail.push({ t: now(), x, y });
      if (this.trail.length > 8) this.trail.shift();
    } else if (this.pointers.size === 2 && gesture.pinch) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const mx = (a!.x + b!.x) / 2;
      const my = (a!.y + b!.y) / 2;
      const zoomed = zoomAt(this.cam, this.view, gesture.pinch.mx, gesture.pinch.my, dist / Math.max(1, gesture.pinch.dist), this.limits());
      this.setCam({ ...zoomed, x: zoomed.x - (mx - gesture.pinch.mx) / zoomed.k, y: zoomed.y - (my - gesture.pinch.my) / zoomed.k });
      gesture.pinch = { dist, mx, my };
    }
  }

  private up(e: PointerEvent, ended: boolean): void {
    if (!this.pointers.has(e.pointerId)) return;
    const [x, y] = this.at(e);
    const count = this.pointers.size;
    this.pointers.delete(e.pointerId);
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    const gesture = this.gesture;
    if (count === 2) {
      // The finger left on carries on dragging, never a tap.
      const [left] = [...this.pointers.values()];
      if (left && gesture) this.gesture = { x: left.x, y: left.y, at: now(), moved: true, pinch: null };
      this.trail = [];
      return;
    }
    this.gesture = null;
    if (!ended || !gesture) return;
    if (!gesture.moved && now() - gesture.at < 700) return this.tap(x, y);
    // Let go while moving: it glides on, slowing.
    const recent = this.trail.filter((p) => now() - p.t < 100);
    if (recent.length >= 2) {
      const [first, last] = [recent[0]!, recent.at(-1)!];
      const ms = Math.max(1, last.t - first.t);
      const [vx, vy] = [(last.x - first.x) / ms, (last.y - first.y) / ms];
      if (Math.hypot(vx, vy) > 0.25) {
        this.motion = { kind: "glide", vx, vy, last: now() };
        this.draw();
      }
    }
  }

  private tap(x: number, y: number): void {
    const box = this.overviewAt;
    if (box && this.overview && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) {
      const { scale, box: world } = this.overview;
      const pad = 8;
      return this.flyTo(() => ({ ...this.cam, x: world.x0 + (x - box.x0 - pad) / scale, y: world.y0 + (y - box.y0 - pad) / scale }));
    }
    this.on.tap(this.itemAt(x, y));
  }

  /** The item under the screen point (x, y): its tile, or the nearest dot within a few pixels. */
  private itemAt(x: number, y: number): number | null {
    if (!this.layout) return null;
    const [wx, wy] = toWorld(this.cam, this.view, x, y);
    return itemNear(this.layout, wx, wy, this.cam.k * TILE < TILES_FROM ? 10 / this.cam.k : 0);
  }

  private hovering(item: number | null): void {
    if (item === this.hover) return;
    this.hover = item;
    this.canvas.style.cursor = item === null ? "" : "pointer";
    const cluster = item === null ? null : (this.data?.points.find((p) => p.item === item)?.cluster ?? null);
    if (cluster !== this.mapPreview) {
      this.mapPreview = cluster;
      this.on.preview?.(this.preview);
    }
    this.draw();
  }

  /** The cluster the pointer is on, on its chip or on the map: it glows while the rest dims. */
  private get preview(): number | null {
    return this.chipPreview ?? this.mapPreview;
  }

  /** The pointer on cluster `n`'s chip (null: off it). */
  setChipPreview(n: number | null): void {
    if (n === this.chipPreview) return;
    this.chipPreview = n;
    this.draw();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    this.motion = null;
    const [x, y] = this.at(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.view.height : 1;
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
    // A mouse's wheel turns in whole notches, up and down alone; a trackpad's two fingers slide (a pinch comes with ctrl).
    const notched = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
    if (e.ctrlKey || e.metaKey || notched) this.setCam(zoomAt(this.cam, this.view, x, y, Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0025)), this.limits()));
    else this.setCam({ ...this.cam, x: this.cam.x + dx / this.cam.k, y: this.cam.y + dy / this.cam.k });
  }

  private key(e: KeyboardEvent): void {
    const step = 90 / this.cam.k;
    const moves: Record<string, () => void> = {
      "+": () => this.zoomBy(1.6),
      "=": () => this.zoomBy(1.6),
      "-": () => this.zoomBy(1 / 1.6),
      "0": () => this.fit(),
      ArrowLeft: () => this.setCam({ ...this.cam, x: this.cam.x - step }),
      ArrowRight: () => this.setCam({ ...this.cam, x: this.cam.x + step }),
      ArrowUp: () => this.setCam({ ...this.cam, y: this.cam.y - step }),
      ArrowDown: () => this.setCam({ ...this.cam, y: this.cam.y + step }),
    };
    const move = moves[e.key];
    if (!move || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    move();
  }

  /** Moves on whatever is moving; true while something still is. */
  private step(): boolean {
    const t = now();
    let moving = false;
    const motion = this.motion;
    if (motion?.kind === "fly") {
      const done = Math.min(1, (t - motion.start) / motion.ms);
      this.cam = motion.at(easeInOut(done));
      if (done < 1) moving = true;
      else this.motion = null;
    } else if (motion?.kind === "glide") {
      const ms = Math.min(48, t - motion.last);
      motion.last = t;
      this.cam = clampCamera({ ...this.cam, x: this.cam.x - (motion.vx * ms) / this.cam.k, y: this.cam.y - (motion.vy * ms) / this.cam.k }, this.layout?.bounds ?? boxAround([]), this.limits());
      const slow = Math.pow(0.93, ms / 16);
      motion.vx *= slow;
      motion.vy *= slow;
      if (Math.hypot(motion.vx, motion.vy) > 0.02) moving = true;
      else this.motion = null;
    }
    if (this.intro !== null) {
      if (t - this.intro < 900) moving = true;
      else this.intro = null;
    }
    if (this.morph !== null) {
      if (t - this.morph.start < 900) moving = true;
      else this.morph = null;
    }
    return moving;
  }

  private paint(): void {
    if (this.step()) this.draw();
    const { ctx, view, dpr, cam, theme } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    const { layout, data } = this;
    if (!layout || !data || !theme || view.width === 0) return;
    const t = cam.k * TILE;
    const spread = this.intro === null ? 1 : easeOut(Math.min(1, (now() - this.intro) / 900));
    const morph = this.morph;
    const blend = morph === null ? 1 : easeOut(Math.min(1, (now() - morph.start) / 900));
    const place = (p: MapPoint): [number, number] => {
      let cell = layout.cells.get(p.item)!;
      if (blend < 1) {
        const from = morph!.from.cells.get(p.item) ?? cell;
        cell = { x: from.x + (cell.x - from.x) * blend, y: from.y + (cell.y - from.y) * blend };
      }
      if (spread === 1) return toScreen(cam, view, cell.x, cell.y);
      const middle = layout.clusters.get(p.cluster)!;
      return toScreen(cam, view, middle.x + (cell.x - middle.x) * spread, middle.y + (cell.y - middle.y) * spread);
    };
    const margin = t;
    const shown: Array<{ p: MapPoint; x: number; y: number }> = [];
    for (const p of data.points) {
      const [x, y] = place(p);
      if (x > -margin && y > -margin && x < view.width + margin && y < view.height + margin) shown.push({ p, x, y });
    }
    const { hits, cluster: chosen } = this.light;
    const lit = (p: MapPoint) => (hits ? hits.has(p.item) : chosen === null || chosen === p.cluster);
    // The lit drawn last, over the rest, the best hit on top.
    shown.sort((a, b) => Number(lit(a.p)) - Number(lit(b.p)) || (hits?.get(b.p.item) ?? 1e9) - (hits?.get(a.p.item) ?? 1e9));
    const tiles = Math.min(1, Math.max(0, (t - DOTS_UNTIL) / (TILES_FROM - DOTS_UNTIL)));

    if (tiles > 0 && spread === 1 && blend === 1) this.paintGround(theme, shown, tiles);
    if (tiles > 0) this.paintTiles(theme, shown, t, tiles, lit);
    if (tiles < 1) this.paintDots(theme, shown, t, 1 - tiles, lit);
    this.paintSpotlight(theme, shown, t);
    // The names keep clear of the zoom buttons (the stage's top right, InspirationsMap.tsx) and the overview.
    const buttons = { x0: view.width - 54, y0: 0, x1: view.width, y1: 120 };
    const overview = this.placeOverview();
    this.paintNames(theme, shown, overview ? [buttons, overview] : [buttons]);
    this.paintMarks(theme, shown, t, tiles === 1);
    this.paintOverview(theme);
  }

  /** Each cluster's cells, tinted its colour, beneath its tiles: the clusters read as patches at any zoom. */
  private paintGround(theme: Theme, shown: Array<{ p: MapPoint }>, tiles: number): void {
    const { ctx, cam, view, dpr, layout } = this;
    const { hits, cluster: chosen } = this.light;
    ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * (view.width / 2 - cam.x * cam.k), dpr * (view.height / 2 - cam.y * cam.k));
    const byCluster = new Map<number, Path2D>();
    for (const { p } of shown) {
      const cell = layout!.cells.get(p.item)!;
      let path = byCluster.get(p.cluster);
      if (!path) byCluster.set(p.cluster, (path = new Path2D()));
      path.rect(cell.x - 0.5, cell.y - 0.5, 1, 1);
    }
    for (const [n, path] of byCluster) {
      // Strong while the tiles are small, faint close up, where the patches are whole cells around big pictures.
      const fade = Math.min(1, Math.max(0.35, 1.2 - this.cam.k * TILE / 150));
      ctx.globalAlpha = 0.2 * tiles * fade * (hits || (chosen !== null && chosen !== n) ? 0.4 : 1);
      ctx.fillStyle = clusterOf(theme, n);
      ctx.fill(path);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private paintTiles(theme: Theme, shown: Array<{ p: MapPoint; x: number; y: number }>, s: number, tiles: number, lit: (p: MapPoint) => boolean): void {
    const { ctx, data, view } = this;
    const atlas = data!.atlas;
    const device = s * this.dpr;
    const close = device >= CLOSE_FROM;
    const wanted: Array<{ item: number; version: string; d: number }> = [];
    const names = s >= NAMES_FROM;
    if (names) ctx.font = `500 ${Math.min(13, Math.max(11, s * 0.075))}px ${theme.font}`;
    for (const { p, x, y } of shown) {
      const left = x - s / 2;
      const top = y - s / 2;
      ctx.globalAlpha = tiles * (lit(p) ? 1 : DIM);
      let drawn = false;
      if (p.tile !== null && atlas) {
        if (close) {
          const own = this.pictures!.closeUp(p.item);
          if (own) {
            ctx.drawImage(own, left, top, s, s);
            drawn = true;
          } else if (p.thumb && x > -s && y > -s && x < view.width + s && y < view.height + s) {
            wanted.push({ item: p.item, version: p.thumb, d: Math.hypot(x - view.width / 2, y - view.height / 2) });
          }
        }
        if (!drawn) {
          const page = this.pictures!.page(Math.floor(p.tile / atlas.perPage));
          if (page) {
            const cell = p.tile % atlas.perPage;
            ctx.drawImage(page, (cell % atlas.columns) * atlas.cell, Math.floor(cell / atlas.columns) * atlas.cell, atlas.cell, atlas.cell, left, top, s, s);
            drawn = true;
          }
        }
      }
      if (!drawn) {
        ctx.drawImage(placeholder(clusterOf(theme, p.cluster), glyphOf(p.form), device, theme), left, top, s, s);
        if (names && p.thumb === null) {
          // A placeholder's name is written in it, under its glyph.
          ctx.fillStyle = theme.text;
          ctx.textAlign = "center";
          ctx.textBaseline = "alphabetic";
          const size = Math.min(13, Math.max(11, s * 0.075));
          wrapText(ctx, p.name, s * 0.84, 3).forEach((line, i) => ctx.fillText(line, x, top + s * 0.66 + i * size * 1.25));
          continue;
        }
      }
      if (names) {
        ctx.fillStyle = theme.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(fitText(ctx, p.name, s + s * (1 - TILE) * 0.8), x, top + s + 3);
      }
    }
    ctx.globalAlpha = 1;
    this.pictures!.want(wanted.sort((a, b) => a.d - b.d));
  }

  private paintDots(theme: Theme, shown: Array<{ p: MapPoint; x: number; y: number }>, t: number, dots: number, lit: (p: MapPoint) => boolean): void {
    const { ctx } = this;
    const r = dotRadius(t);
    const groups = new Map<string, Path2D>();
    for (const { p, x, y } of shown) {
      const key = `${p.cluster}|${lit(p) ? 1 : 0}`;
      let path = groups.get(key);
      if (!path) groups.set(key, (path = new Path2D()));
      const radius = p.captioned ? r * 1.35 : r;
      path.moveTo(x + radius, y);
      path.arc(x, y, radius, 0, Math.PI * 2);
    }
    for (const [key, path] of groups) {
      const [n, on] = key.split("|");
      ctx.globalAlpha = dots * (on === "1" ? 1 : DIM);
      ctx.fillStyle = clusterOf(theme, Number(n));
      ctx.fill(path);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * The pointer link, while nothing is lit and the items are dots: the cluster pointed at (on the map or its chip) comes
   * forward, the rest of the map behind a veil, its dots drawn again, glowing.
   */
  private paintSpotlight(theme: Theme, shown: Array<{ p: MapPoint; x: number; y: number }>, t: number): void {
    const n = this.preview;
    if (n === null || this.light.cluster !== null || this.light.hits || t > 20) return;
    const own = shown.filter((one) => one.p.cluster === n);
    if (own.length === 0) return;
    const { ctx, view } = this;
    ctx.save();
    ctx.globalAlpha = 0.52;
    ctx.fillStyle = theme.surface;
    ctx.fillRect(0, 0, view.width, view.height);
    ctx.globalAlpha = 1;
    ctx.fillStyle = clusterOf(theme, n);
    ctx.shadowColor = clusterOf(theme, n);
    ctx.shadowBlur = 7;
    const r = dotRadius(t);
    ctx.beginPath();
    for (const { p, x, y } of own) {
      const radius = p.captioned ? r * 1.35 : r;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  /** A search's ranks, the open item's ring and the item under the mouse, with its name. */
  private paintMarks(theme: Theme, shown: Array<{ p: MapPoint; x: number; y: number }>, t: number, asTiles: boolean): void {
    const { ctx } = this;
    const { hits, open } = this.light;
    const half = asTiles ? t / 2 : dotRadius(t);
    const ring = (x: number, y: number, width: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.strokeStyle = theme.text;
      if (asTiles) roundRect(ctx, x - half - 3, y - half - 3, 2 * half + 6, 2 * half + 6, half * 0.24 + 3);
      else {
        ctx.beginPath();
        ctx.arc(x, y, half + 3, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    for (const { p, x, y } of shown) {
      if (p.item === open) ring(x, y, 2.5, 1);
      else if (p.item === this.hover) ring(x, y, 1.5, 0.75);
      const rank = hits?.get(p.item);
      if (rank === undefined || rank >= 10) continue;
      const r = 9;
      const [bx, by] = asTiles && half > 14 ? [x - half + r + 2, y - half + r + 2] : [x, y - half - r - 1];
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = theme.text;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.surface;
      ctx.stroke();
      ctx.fillStyle = theme.surface;
      ctx.font = `700 10px ${theme.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(rank + 1), bx, by + 0.5);
    }
    // The name of the item under the mouse, while names are not written already.
    const hovered = this.hover !== null && t < NAMES_FROM ? shown.find((one) => one.p.item === this.hover) : undefined;
    if (hovered) {
      ctx.font = `500 12px ${theme.font}`;
      const text = fitText(ctx, hovered.p.name, 260);
      const w = ctx.measureText(text).width + 16;
      const x = Math.min(this.view.width - w / 2 - 4, Math.max(w / 2 + 4, hovered.x));
      const y = hovered.y - half - 18 < 12 ? hovered.y + half + 18 : hovered.y - half - 18;
      roundRect(ctx, x - w / 2, y - 12, w, 24, 12);
      ctx.fillStyle = theme.surface;
      ctx.globalAlpha = 0.94;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = theme.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y + 0.5);
    }
  }

  /**
   * The clusters' names, on the screen (see mapLayout.ts's placeLabels): each at its cluster's middle while that is on
   * the view; when it is not, a cluster that still fills a good part of the view is named over its items there. The
   * Patches view names them its own way (mapPatchNames.ts).
   */
  private paintNames(theme: Theme, shown: Array<{ p: MapPoint; x: number; y: number }>, avoid: Box[]): void {
    const { ctx, view, cam, layout, data } = this;
    const { hits, cluster: chosen } = this.light;
    // The cluster pointed at, while nothing is lit, is named as the lit one; the rest stand back (the pointer link).
    const pointed = chosen === null && !hits && cam.k * TILE <= 20 ? this.preview : null;
    if (this.kind === "patches") return paintPatchNames({ ctx, theme, view, cam, layout: layout!, clusters: data!.clusters, shown, hits, chosen, pointed, avoid });
    const px = view.width < 560 ? 12 : 13;
    const inset = 8;
    const screen = { x0: inset, y0: inset, x1: view.width - inset, y1: view.height - inset };
    const inside = (x: number, y: number) => x >= screen.x0 && x <= screen.x1 && y >= screen.y0 && y <= screen.y1;
    const hitsIn = new Map<number, number>();
    const onView = new Map<number, Array<{ x: number; y: number }>>();
    let count = 0;
    for (const { p, x, y } of shown) {
      if (hits?.has(p.item)) hitsIn.set(p.cluster, (hitsIn.get(p.cluster) ?? 0) + 1);
      const reach = this.cam.k * TILE * 0.5;
      if (x < -reach || y < -reach || x > view.width + reach || y > view.height + reach) continue;
      count++;
      const own = onView.get(p.cluster);
      if (own) own.push({ x, y });
      else onView.set(p.cluster, [{ x, y }]);
    }
    const least = Math.max(2, data!.points.length * 0.012);
    const sizes = new Map<number, ReturnType<typeof measureLabel>>();
    const asks: LabelAsk[] = [];
    for (const c of data!.clusters) {
      const placed = layout!.clusters.get(c.n);
      if (!placed || c.size < least) continue;
      let [x, y] = toScreen(cam, view, placed.x, placed.y);
      if (!inside(x, y)) {
        const own = onView.get(c.n) ?? [];
        if (own.length < Math.max(3, count * 0.25)) continue;
        [x, y] = [median(own.map((one) => one.x)), median(own.map((one) => one.y))];
      }
      const size = measureLabel(ctx, theme, px, c.name, String(c.size));
      sizes.set(c.n, size);
      asks.push({ n: c.n, x, y, w: size.w, h: size.h, within: screen, weight: (hitsIn.get(c.n) ?? 0) * 1e6 + (chosen === c.n ? 1e9 : 0) + c.size });
    }
    const names = new Map(data!.clusters.map((c) => [c.n, c]));
    for (const label of placeLabels(asks, avoid)) {
      const c = names.get(label.n)!;
      const quiet = (hits && !hitsIn.has(c.n)) || (chosen !== null && chosen !== c.n) || (pointed !== null && pointed !== c.n);
      // A name with no room is left out (closer in, it has room), unless it is the chosen cluster's.
      if (!label.room && chosen !== c.n) continue;
      ctx.globalAlpha = quiet ? 0.5 : 1;
      drawLabel(ctx, theme, px, label.x, label.y, c.name, String(c.size), clusterOf(theme, c.n), sizes.get(c.n)!);
    }
    ctx.globalAlpha = 1;
  }

  /** Where the overview goes on the screen now (this.overviewAt), or null while it is not shown. */
  private placeOverview(): Box | null {
    const { view, cam, layout } = this;
    const whole = fitBox(layout!.bounds, view).k;
    if (cam.k < whole * 2.2 || view.width < 360) return (this.overviewAt = null);
    const bounds = layout!.bounds;
    const scale = OVERVIEW / Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0);
    const w = (bounds.x1 - bounds.x0) * scale + 16;
    const h = (bounds.y1 - bounds.y0) * scale + 16;
    return (this.overviewAt = { x0: 10, y0: view.height - h - 10, x1: 10 + w, y1: view.height - 10 });
  }

  /** While zoomed in, the whole map small in a corner and where the view is on it; tapping it flies there. */
  private paintOverview(theme: Theme): void {
    const { ctx, view, cam, layout, data } = this;
    const at = this.overviewAt;
    if (!at) return;
    const bounds = layout!.bounds;
    const scale = OVERVIEW / Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0);
    const pad = 8;
    if (!this.overview || this.overview.scale !== scale) {
      const canvas = document.createElement("canvas");
      const [w, h] = [(bounds.x1 - bounds.x0) * scale, (bounds.y1 - bounds.y0) * scale];
      canvas.width = Math.ceil(w * this.dpr);
      canvas.height = Math.ceil(h * this.dpr);
      const small = canvas.getContext("2d")!;
      small.scale(this.dpr * scale, this.dpr * scale);
      for (const p of data!.points) {
        const cell = layout!.cells.get(p.item)!;
        small.fillStyle = clusterOf(theme, p.cluster);
        small.fillRect(cell.x - bounds.x0 - 0.45, cell.y - bounds.y0 - 0.45, 0.9, 0.9);
      }
      this.overview = { canvas, scale, box: bounds };
    }
    const [w, h] = [at.x1 - at.x0, at.y1 - at.y0];
    roundRect(ctx, at.x0, at.y0, w, h, 10);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.muted;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this.overview.canvas, at.x0 + pad, at.y0 + pad, w - 2 * pad, h - 2 * pad);
    ctx.globalAlpha = 1;
    const seen = visibleBox(cam, view);
    const sx = (x: number) => at.x0 + pad + (x - bounds.x0) * scale;
    const sy = (y: number) => at.y0 + pad + (y - bounds.y0) * scale;
    const [x0, y0, x1, y1] = [Math.max(at.x0 + 2, sx(seen.x0)), Math.max(at.y0 + 2, sy(seen.y0)), Math.min(at.x1 - 2, sx(seen.x1)), Math.min(at.y1 - 2, sy(seen.y1))];
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.text;
    ctx.strokeRect(x0, y0, Math.max(3, x1 - x0), Math.max(3, y1 - y0));
  }
}
