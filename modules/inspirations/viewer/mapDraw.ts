// The Map tab's drawing pieces (mapScene.ts puts them together): the skin's colours and faces as the canvas draws with
// them (the console's tokens and the map's own, inspirations.tokens.css, read through sdk/viewer.ts's reader, which
// resolves whatever a skin writes them in to plain sRGB), each cluster's colour, the placeholder for an item with no
// picture (its cluster's colour and a glyph for what it is), drawn once per look, colour, glyph and size and reused, a
// cluster's name on its little pill, and for the Patches view's names (mapPatchNames.ts) text haloed in the surface's
// colour, a name on two even lines, and a cluster's small solid tag.

import { css, mix, type Palette, type Values } from "life-archive/sdk/viewer.ts";

/** How many colours the clusters take in turn (inspirations.tokens.css): a 21st cluster takes the first again. */
const CLUSTER_COLOURS = 20;

/** The token of cluster `n`'s colour. */
export const clusterToken = (n: number): `--insp-cluster-${number}` => `--insp-cluster-${(n % CLUSTER_COLOURS) + 1}`;

/**
 * Cluster `n`'s colour for the page beside the canvas (a chip, a hit's dot): its token, so the page follows the skin by
 * itself and agrees with the canvas, which draws the same token (clusterOf); an item not on the map yet, the faintest mark's.
 */
export const clusterColour = (n: number | null): string => `var(${n === null ? "--c-faint" : clusterToken(n)})`;

/** The colours the canvas draws with: the console's surface, text and muted text, the fog's clear edge and the clusters'. */
export const MAP_COLOURS = [
  "--c-surface",
  "--c-text",
  "--c-muted",
  "--insp-name-fog-edge",
  ...Array.from({ length: CLUSTER_COLOURS }, (_, i) => clusterToken(i)),
] as const;
export type MapColour = (typeof MAP_COLOURS)[number];

/** The faces the canvas writes in: the console's own and its monospace (the canvas's font-family is the first, map.css). */
export const MAP_FACES = ["--c-sans", "--c-mono"] as const;
export type MapFace = (typeof MAP_FACES)[number];

/** The skin's colours, as the canvas takes them, and its faces. A new one for each change of look or skin. */
export interface Theme {
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  /** Where a cluster's name's fog (the Patches view) fades to. */
  readonly fogEdge: string;
  /** Each cluster's colour in turn (clusterOf). */
  readonly clusters: readonly string[];
  /** Each cluster's name's tint in the Patches view: the text with 0.3 of the cluster's colour (tintOf). */
  readonly tints: readonly string[];
  readonly font: string;
  readonly mono: string;
}

/** The theme of a palette and faces read through the reader (useColours, useValues). */
export function themeOf(colours: Palette<MapColour>, faces: Values<MapFace>): Theme {
  const clusters = Array.from({ length: CLUSTER_COLOURS }, (_, i) => colours[clusterToken(i)]);
  return {
    surface: css(colours["--c-surface"]),
    text: css(colours["--c-text"]),
    muted: css(colours["--c-muted"]),
    fogEdge: css(colours["--insp-name-fog-edge"]),
    clusters: clusters.map(css),
    tints: clusters.map((colour) => css(mix(colours["--c-text"], colour, 0.3))),
    font: faces["--c-sans"],
    mono: faces["--c-mono"],
  };
}

/** Cluster `n`'s colour on the canvas. */
export const clusterOf = (theme: Theme, n: number): string => theme.clusters[n % theme.clusters.length]!;
/** Cluster `n`'s name's tint on the canvas. */
export const tintOf = (theme: Theme, n: number): string => theme.tints[n % theme.tints.length]!;

/** What an item's placeholder shows of what it is. */
export type Glyph = "play" | "text" | "page" | "picture";

/** The glyph for an item's form: a reel, video or short plays; a tweet is words; an article a page; anything else a picture. */
export function glyphOf(form: string): Glyph {
  if (/^(reel|video|short|clip)$/i.test(form)) return "play";
  if (/^(tweet|text|thread|note)$/i.test(form)) return "text";
  if (/^(article|page|link|web)$/i.test(form)) return "page";
  return "picture";
}

/** A rounded rectangle's path. */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

/** Draws `glyph` in a box of side `s` at (x, y), in the current stroke and fill. */
function drawGlyph(ctx: CanvasRenderingContext2D, glyph: Glyph, x: number, y: number, s: number): void {
  const u = s / 24;
  ctx.lineWidth = 2 * u;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (glyph === "play") {
    ctx.moveTo(x + 8 * u, y + 5 * u);
    ctx.lineTo(x + 19 * u, y + 12 * u);
    ctx.lineTo(x + 8 * u, y + 19 * u);
    ctx.closePath();
    ctx.fill();
  } else if (glyph === "text") {
    for (const [from, to, at] of [[4, 20, 7], [4, 20, 12], [4, 14, 17]] as const) {
      ctx.moveTo(x + from * u, y + at * u);
      ctx.lineTo(x + to * u, y + at * u);
    }
    ctx.stroke();
  } else if (glyph === "page") {
    ctx.moveTo(x + 6 * u, y + 3 * u);
    ctx.lineTo(x + 14 * u, y + 3 * u);
    ctx.lineTo(x + 19 * u, y + 8 * u);
    ctx.lineTo(x + 19 * u, y + 21 * u);
    ctx.lineTo(x + 6 * u, y + 21 * u);
    ctx.closePath();
    ctx.moveTo(x + 14 * u, y + 3 * u);
    ctx.lineTo(x + 14 * u, y + 8 * u);
    ctx.lineTo(x + 19 * u, y + 8 * u);
    ctx.moveTo(x + 9 * u, y + 13 * u);
    ctx.lineTo(x + 16 * u, y + 13 * u);
    ctx.moveTo(x + 9 * u, y + 17 * u);
    ctx.lineTo(x + 14 * u, y + 17 * u);
    ctx.stroke();
  } else {
    ctx.roundRect(x + 3 * u, y + 5 * u, 18 * u, 14 * u, 2 * u);
    ctx.moveTo(x + 5 * u, y + 17 * u);
    ctx.lineTo(x + 10 * u, y + 11 * u);
    ctx.lineTo(x + 13 * u, y + 14 * u);
    ctx.lineTo(x + 15 * u, y + 12 * u);
    ctx.lineTo(x + 19 * u, y + 17 * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 15.5 * u, y + 8.5 * u, 1.6 * u, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The sizes a placeholder is drawn at, in device pixels: the one just above what is needed is used. */
const PLACEHOLDER_SIZES = [32, 96, 256, 560];

/** The placeholders drawn in each look: forgotten with the look (a new theme starts empty, the old one's goes with it). */
const placeholders = new WeakMap<Theme, Map<string, HTMLCanvasElement>>();

/**
 * The placeholder tile of an item with no picture, at least `px` device pixels across: its cluster's colour, soft, with
 * the glyph for what it is in the colour itself, a little above the middle (a close-up writes its name below).
 */
export function placeholder(colour: string, glyph: Glyph, px: number, theme: Theme): HTMLCanvasElement {
  const size = PLACEHOLDER_SIZES.find((s) => s >= px) ?? PLACEHOLDER_SIZES.at(-1)!;
  const key = `${colour}|${glyph}|${size}`;
  let drawn = placeholders.get(theme);
  if (!drawn) placeholders.set(theme, (drawn = new Map()));
  const had = drawn.get(key);
  if (had) return had;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const r = size * 0.12;
  roundRect(ctx, 0, 0, size, size, r);
  ctx.fillStyle = theme.surface;
  ctx.fill();
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(1, size * 0.014);
  ctx.strokeStyle = colour;
  roundRect(ctx, ctx.lineWidth / 2, ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth, r);
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  const s = size * 0.4;
  drawGlyph(ctx, glyph, (size - s) / 2, size * 0.36 - s / 2, s);
  drawn.set(key, canvas);
  return canvas;
}

/** The type of a cluster's name. */
export const labelFont = (theme: Theme, px: number) => `600 ${px}px ${theme.font}`;
export const countFont = (theme: Theme, px: number) => `500 ${px - 2}px ${theme.font}`;

/** A cluster's name's size on its pill: the name, a gap, its count. */
export function measureLabel(ctx: CanvasRenderingContext2D, theme: Theme, px: number, name: string, count: string): { w: number; h: number; name: number } {
  ctx.font = labelFont(theme, px);
  const nameW = ctx.measureText(name).width;
  ctx.font = countFont(theme, px);
  const countW = ctx.measureText(count).width;
  return { w: nameW + countW + px * 2.2, h: px * 1.9, name: nameW };
}

/** A cluster's name on its pill at (x, y) (its middle): a dot of its colour, its name, its count. */
export function drawLabel(ctx: CanvasRenderingContext2D, theme: Theme, px: number, x: number, y: number, name: string, count: string, colour: string, size: { w: number; h: number; name: number }): void {
  const left = x - size.w / 2;
  roundRect(ctx, left, y - size.h / 2, size.w, size.h, size.h / 2);
  ctx.save();
  ctx.globalAlpha *= 0.86;
  ctx.fillStyle = theme.surface;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(left + px * 0.75, y, px * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = labelFont(theme, px);
  ctx.fillStyle = theme.text;
  ctx.fillText(name, left + px * 1.3, y + 0.5);
  ctx.font = countFont(theme, px);
  ctx.fillStyle = theme.muted;
  ctx.fillText(count, left + px * 1.3 + size.name + px * 0.45, y + 0.5);
}

/** Text with the surface's colour around it, so it reads over dots without a pill. */
export function haloText(ctx: CanvasRenderingContext2D, theme: Theme, text: string, x: number, y: number, fill: string, width = 4): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = theme.surface;
  ctx.globalAlpha *= 0.92;
  ctx.strokeText(text, x, y);
  ctx.restore();
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/** A cluster's tag's size: a bar of its colour, its name, its count. */
export interface TagSize {
  w: number;
  h: number;
  name: number;
  px: number;
}

export function measureTag(ctx: CanvasRenderingContext2D, theme: Theme, name: string, count: string, px = 12): TagSize {
  ctx.font = labelFont(theme, px);
  const nameW = ctx.measureText(name).width;
  ctx.font = `500 ${px - 1.5}px ${theme.mono}`;
  const countW = ctx.measureText(count).width;
  return { w: 13 + nameW + 7 + countW + 9, h: px + 11, name: nameW, px };
}

/**
 * A cluster's small solid tag at (x, y) (its middle), for a name that must sit over pictures: a bar of its colour, its
 * name and its count on the surface, outlined in its colour when it is the one lit. Returns the box it took.
 */
export function drawTag(ctx: CanvasRenderingContext2D, theme: Theme, x: number, y: number, name: string, count: string, colour: string, m: TagSize, { alpha = 1, strong = false } = {}): { x0: number; y0: number; x1: number; y1: number } {
  const left = x - m.w / 2;
  const top = y - m.h / 2;
  ctx.save();
  ctx.globalAlpha = alpha * 0.95;
  roundRect(ctx, left, top, m.w, m.h, 6);
  ctx.fillStyle = theme.surface;
  ctx.fill();
  ctx.globalAlpha = alpha * (strong ? 0.9 : 0.28);
  ctx.lineWidth = 1;
  ctx.strokeStyle = strong ? colour : theme.muted;
  roundRect(ctx, left + 0.5, top + 0.5, m.w - 1, m.h - 1, 5.5);
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  roundRect(ctx, left + 5, top + 5.5, 2.5, m.h - 11, 1.25);
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = labelFont(theme, m.px);
  ctx.fillStyle = theme.text;
  ctx.fillText(name, left + 13, y + 0.5);
  ctx.font = `500 ${m.px - 1.5}px ${theme.mono}`;
  ctx.fillStyle = theme.muted;
  ctx.fillText(count, left + 13 + m.name + 7, y + 0.5);
  ctx.restore();
  return { x0: left, y0: top, x1: left + m.w, y1: top + m.h };
}

/** `text` on two lines, as even as its words allow, in the context's current font; null when it is one word. */
export function balanceLines(ctx: CanvasRenderingContext2D, text: string): [string, string] | null {
  const words = text.split(" ");
  let best: { lines: [string, string]; width: number } | null = null;
  for (let i = 1; i < words.length; i++) {
    const lines: [string, string] = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const width = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (!best || width < best.width) best = { lines, width };
  }
  return best?.lines ?? null;
}

/** `text` cut to fit `width` with an ellipsis, in the context's current font. */
export function fitText(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "" : `${text.slice(0, lo).trimEnd()}…`;
}

/** `text` in at most `lines` lines of `width`, the last cut with an ellipsis. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number, lines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]!;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      out.push(line);
      line = words[i]!;
      if (out.length === lines - 1) {
        out.push(fitText(ctx, [line, ...words.slice(i + 1)].join(" "), width));
        return out;
      }
    }
  }
  if (line) out.push(fitText(ctx, line, width));
  return out;
}
