// A setup's desk as seen from his chair, as geometry alone (Desk.tsx draws it; deskCables.ts lays its cables): the desk
// a trapezoid, its back edge at the top and narrower, its front edge lower and wider, so a nearer thing stands lower and
// larger. A thing's place (../wire.ts's Place) sets where its card's foot stands, `across` from the left edge and `back`
// from the back edge, and the card's width, `wide`, a little smaller further back; a raised thing stands `up` on a stand
// of dots. A card is its picture's shape (its height over its width, once the picture has loaded), else the shape its
// place says (`tall`), else 4:3. Things are drawn back to front, so a nearer one stands in front of a farther one;
// things with no place yet wait in a row in front of the desk. A setup's surface is drawn as only the part of a desk
// its placed things need (Fit), each drawn about the size the whole desk draws it. Pure, so a test reads every box without a browser.

import type { Place } from "../wire.ts";

export interface Point {
  x: number;
  y: number;
}

export interface Dot extends Point {
  r: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How the desk is drawn: on a desk-sized screen, with each card's name under it and each cable's words on it, or on a phone, smaller, with neither. */
export interface Look {
  /** The desk's widest, px, and its depth as a share of its width. */
  most: number;
  depthShare: number;
  /** The narrowest a card is drawn, so its name fits (a small thing's card is drawn wider than true). */
  minCard: number;
  /** The height of a card's name strip under its stage, px, for one line of its name and for two; 0 for none. */
  strip: number;
  stripTwo: number;
  /** The space kept round the drawing, px. */
  pad: number;
  /** The desk's edges: a dot every `edgeStep` px, sized by turns. */
  edgeStep: number;
  fieldDot: number;
  /** A raised thing's stand: a dot every `standStep` px, of `standDot`. */
  standStep: number;
  standDot: number;
  /** A cable's plug, a split's knot, and how far a wireless link's arc rises. */
  plug: number;
  knot: number;
  arc: number;
  /** Whether a cable says its words on it. */
  labels: boolean;
}

export const WIDE_LOOK: Look = { most: 1060, depthShare: 0.36, minCard: 88, strip: 30, stripTwo: 46, pad: 12, edgeStep: 9, fieldDot: 0.75, standStep: 5, standDot: 1.4, plug: 3.4, knot: 2.6, arc: 70, labels: true };
export const NARROW_LOOK: Look = { most: 358, depthShare: 0.53, minCard: 30, strip: 0, stripTwo: 0, pad: 8, edgeStep: 7, fieldDot: 0.55, standStep: 3.5, standDot: 0.9, plug: 2.4, knot: 1.9, arc: 30, labels: false };

/** A card's shape when neither its picture nor its place says one: 4:3, the Things tile's. */
export const DEFAULT_TALL = 0.75;

/** How wide a thing waiting for a place is drawn, as a share of the desk. */
export const WAITING_WIDE = 0.09;

/** The back edge's width as a share of the front edge's: how far the desk recedes. */
const BACK_SHARE = 0.74;

/** Where the desk is drawn: its front edge's width and its depth, px, and where its back-left corner's frame starts. */
export interface Frame {
  width: number;
  depth: number;
  left: number;
  top: number;
}

/** How much of the front edge's width a place `back` from the back edge is drawn at. */
export const scaleAt = (back: number): number => BACK_SHARE + (1 - BACK_SHARE) * back;

/** Where a place on the desk is drawn. */
export const project = (frame: Frame, across: number, back: number): Point => ({
  x: frame.left + frame.width / 2 + (across - 0.5) * frame.width * scaleAt(back),
  y: frame.top + frame.depth * back,
});

/** The place on the desk drawn at `point`, beyond its edges as it is (a test of where it falls, before it is held to them). */
export function unproject(frame: Frame, point: Point): { across: number; back: number } {
  const back = (point.y - frame.top) / frame.depth;
  return { back, across: 0.5 + (point.x - frame.left - frame.width / 2) / (frame.width * scaleAt(back)) };
}

/** A thing on the desk, as the desk reads it: its number, its short name, its places (null for none yet), and its picture's shape once loaded. */
export interface DeskThing {
  id: number;
  name: string;
  at: readonly Place[] | null;
  /** Its picture's height over its width, once loaded; null before, or with none. */
  aspect: number | null;
}

/** One card on the desk: a place of a thing (a pair has two cards), its box, its stage's height, and where its foot stands. */
export interface Card extends Box {
  item: number;
  /** Which of its thing's places it is, and how many its thing has. */
  place: number;
  of: number;
  /** Its stage's height, px (the card's height is its stage's, its name strip's and its line's). */
  stage: number;
  /** How many lines of its name its strip holds: two when one would not hold it, none on a phone. */
  lines: 0 | 1 | 2;
  /** Where its foot stands on the desk, under it, or under its stand. */
  foot: Point;
  /** How high its stand lifts it, px. */
  lift: number;
  /** Its place: where it stands, and its width as a share of the desk. */
  across: number;
  back: number;
  wide: number;
  /** A thing with no place yet, in the row in front of the desk. */
  waiting: boolean;
}

/**
 * The part of a desk a setup's surface is drawn as: from the left of its leftmost placed thing to the right of its
 * rightmost, and from its farthest thing to its nearest, each with a little room round it, as shares of a whole desk.
 */
export interface Fit {
  across: readonly [number, number];
  back: readonly [number, number];
}

/**
 * The room kept round the things a fitted surface holds, as shares of a whole desk: either side, and behind the
 * farthest thing's foot and in front of the nearest's; and the least of a desk's width or depth it is drawn as, so one
 * thing still stands on a surface.
 */
const FIT_ROOM = { across: 0.05, behind: 0.15, before: 0.12 };
const FIT_LEAST = 0.25;

/** The span from `lo` less `under` to `hi` plus `over`, within a desk and at least FIT_LEAST, grown about its middle. */
function spanOf(lo: number, hi: number, under: number, over: number): readonly [number, number] {
  let a = Math.max(0, lo - under);
  let b = Math.min(1, hi + over);
  if (b - a < FIT_LEAST) {
    const middle = Math.min(1 - FIT_LEAST / 2, Math.max(FIT_LEAST / 2, (a + b) / 2));
    a = middle - FIT_LEAST / 2;
    b = middle + FIT_LEAST / 2;
  }
  return [a, b];
}

/** The part of a desk `things` need (Fit), or null when none is placed, so the whole desk is drawn. */
export function fitOf(things: readonly DeskThing[]): Fit | null {
  const places = things.flatMap((thing) => thing.at ?? []);
  if (places.length === 0) return null;
  return {
    across: spanOf(Math.min(...places.map((p) => p.across - p.wide / 2)), Math.max(...places.map((p) => p.across + p.wide / 2)), FIT_ROOM.across, FIT_ROOM.across),
    back: spanOf(Math.min(...places.map((p) => p.back)), Math.max(...places.map((p) => p.back)), FIT_ROOM.behind, FIT_ROOM.before),
  };
}

/** `things` with their places read on the part of the desk `fit` names, so each keeps its size and where it stands among the others. */
export function fitted(things: readonly DeskThing[], fit: Fit): DeskThing[] {
  const wide = fit.across[1] - fit.across[0];
  const deep = fit.back[1] - fit.back[0];
  return things.map((thing) => ({
    ...thing,
    at:
      thing.at?.map((place) => ({
        ...place,
        across: (place.across - fit.across[0]) / wide,
        back: (place.back - fit.back[0]) / deep,
        wide: place.wide / wide,
        ...(place.up === undefined ? {} : { up: place.up / deep }),
      })) ?? null,
  }));
}

/** `look` for the part of the desk `fit` names: as much narrower and shallower as that part is, so a fitted surface's things are drawn about the size the whole desk draws them (it recedes as a whole desk does). */
export const fittedLook = (look: Look, fit: Fit): Look => {
  const wide = fit.across[1] - fit.across[0];
  return { ...look, most: look.most * wide, depthShare: (look.depthShare * (fit.back[1] - fit.back[0])) / wide };
};

/** A card's line, above and below (the console's card has a 1 px line all round). */
const LINE = 2;

/**
 * How wide a letter of a name is taken to be in a card's strip, px, and a space: the strip's 12 px face draws its letters 5.4 to 6.9 px wide on
 * average, so a little more holds nearly every name. The strip's inset either side of its name, px, and the most a card is widened to hold a word.
 */
const LETTER = 7.2;
const SPACE = 3.6;
const INSET = 9;
const WIDEST = 132;

/** The room a card `w` wide has for its name, px. */
const roomOf = (w: number): number => w - 2 * INSET - LINE;

/** How wide a card `w` wide is drawn to hold `name`'s longest word on one line, up to WIDEST (a longer word breaks); a phone's cards have no name. */
const wideFor = (look: Look, name: string, w: number): number => {
  if (look.strip === 0) return w;
  const longest = Math.max(0, ...name.split(/\s+/).map((word) => word.length));
  return Math.max(w, Math.min(WIDEST, Math.ceil(longest * LETTER) + 2 * INSET + LINE));
};

/** How many lines `name` takes in a card `w` wide, wrapped at its spaces: one when it holds it, else two (and a name longer still is cut at the second). */
const linesOf = (look: Look, name: string, w: number): 0 | 1 | 2 => {
  if (look.strip === 0) return 0;
  let line = 0;
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const wide = word.length * LETTER;
    if (line > 0 && line + SPACE + wide > roomOf(w)) return 2;
    line += (line > 0 ? SPACE : 0) + wide;
  }
  return 1;
};

/** A card's strip under its stage, px, for its name's lines. */
const stripOf = (look: Look, lines: 0 | 1 | 2): number => (lines === 0 ? 0 : lines === 1 ? look.strip : look.stripTwo);

/** A card for place `place` of `thing` on `frame`. */
function cardAt(frame: Frame, look: Look, thing: DeskThing, place: Place, index: number): Card {
  const w = wideFor(look, thing.name, Math.max(look.minCard, Math.round(place.wide * frame.width * scaleAt(place.back))));
  const stage = Math.round(w * (thing.aspect ?? place.tall ?? DEFAULT_TALL));
  const lines = linesOf(look, thing.name, w);
  const h = stage + stripOf(look, lines) + LINE;
  const foot = project(frame, place.across, place.back);
  const lift = Math.round((place.up ?? 0) * frame.depth);
  return {
    item: thing.id,
    place: index,
    of: thing.at?.length ?? 1,
    x: Math.round(foot.x - w / 2),
    y: Math.round(foot.y - h - lift),
    w,
    h,
    stage,
    lines,
    foot,
    lift,
    across: place.across,
    back: place.back,
    wide: place.wide,
    waiting: false,
  };
}

/** The room kept under the front edge for the words over the waiting row, px. */
const WAITING_GAP = { words: 34, none: 16 };

/** The cards of `things` on `frame`: those placed back to front, then those waiting in rows in front of the desk. */
function cardsOn(frame: Frame, look: Look, things: readonly DeskThing[]): Card[] {
  const placed = things
    .flatMap((thing) => (thing.at ?? []).map((place, i) => cardAt(frame, look, thing, place, i)))
    .sort((a, b) => a.back - b.back || a.across - b.across || a.item - b.item || a.place - b.place);
  const front = project(frame, 0, 1);
  const gap = 12;
  let x = front.x;
  let y = front.y + (look.labels ? WAITING_GAP.words : WAITING_GAP.none);
  let row = 0;
  const waiting: Card[] = [];
  for (const thing of things.filter((one) => one.at === null)) {
    const w = wideFor(look, thing.name, Math.max(look.minCard, Math.round(WAITING_WIDE * frame.width)));
    const stage = Math.round(w * (thing.aspect ?? DEFAULT_TALL));
    const lines = linesOf(look, thing.name, w);
    const h = stage + stripOf(look, lines) + LINE;
    if (x + w > frame.left + frame.width && x > front.x) {
      x = front.x;
      y += row + gap;
      row = 0;
    }
    const foot = { x: x + w / 2, y: y + h };
    const { across, back } = unproject(frame, foot);
    waiting.push({ item: thing.id, place: 0, of: 1, x: Math.round(x), y: Math.round(y), w, h, stage, lines, foot, lift: 0, across, back, wide: WAITING_WIDE, waiting: true });
    x += w + gap;
    row = Math.max(row, h);
  }
  return [...placed, ...waiting];
}

/** The desk laid out: its frame, how big the drawing is, its cards back to front, and where the waiting row's words go. */
export interface DeskLayout {
  frame: Frame;
  width: number;
  height: number;
  cards: Card[];
  /** Where the words over the waiting row stand (null when nothing waits, or on a phone). */
  waitingWords: Point | null;
}

/**
 * The desk of `things` in `available` px, as `look` draws it: the widest desk the look allows whose cards all fit
 * across (a card at an edge may stand past the desk's own), each card's top inside the drawing. Given `frame`, the desk
 * is drawn there as it is (while he drags a thing, so nothing else moves), only its height growing to what it holds.
 */
export function layDesk(things: readonly DeskThing[], available: number, look: Look, frame?: Frame): DeskLayout {
  let held = frame;
  if (held === undefined) {
    let width = Math.max(120, Math.min(available, look.most));
    let bounds = { left: 0, right: width, top: 0 };
    for (let tries = 0; tries < 4; tries++) {
      const trial = cardsOn({ width, depth: Math.round(width * look.depthShare), left: 0, top: 0 }, look, things);
      bounds = { left: Math.min(0, ...trial.map((card) => card.x)), right: Math.max(width, ...trial.map((card) => card.x + card.w)), top: Math.min(0, ...trial.map((card) => card.y)) };
      const span = bounds.right - bounds.left;
      if (span <= available + 0.5 || width <= 120) break;
      width = Math.max(120, Math.floor(width * (available / span)));
    }
    held = { width, depth: Math.round(width * look.depthShare), left: -bounds.left, top: look.pad - bounds.top };
  }
  const cards = cardsOn(held, look, things);
  const front = project(held, 0, 1);
  const width = Math.max(held.left + held.width, ...cards.map((card) => card.x + card.w));
  const height = Math.max(front.y, ...cards.map((card) => card.y + card.h)) + look.pad;
  const waitingWords = look.labels && cards.some((card) => card.waiting) ? { x: front.x, y: front.y + 10 } : null;
  return { frame: held, width: Math.ceil(width), height: Math.ceil(height), cards, waitingWords };
}

/** The points along `points` (a line through them) every `step` px or so, its two ends among them. */
export function along(points: readonly Point[], step: number): Point[] {
  if (points.length < 2) return [...points];
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
  const total = lengths[lengths.length - 1]!;
  const n = Math.max(1, Math.round(total / step));
  const out: Point[] = [];
  let j = 1;
  for (let i = 0; i <= n; i++) {
    const at = (i / n) * total;
    while (j < points.length - 1 && lengths[j]! < at) j++;
    const a = points[j - 1]!, b = points[j]!;
    const span = lengths[j]! - lengths[j - 1]!;
    const t = span === 0 ? 0 : (at - lengths[j - 1]!) / span;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Dots at `points`, their sizes taking turns, as the empty stage's ring of dots does. */
export const dotsAt = (points: readonly Point[], [small, large]: readonly [number, number]): Dot[] => points.map((point, i) => ({ ...point, r: i % 2 === 0 ? large : small }));

/** The desk itself in dots: its four edges, a faint field on its surface, and a raised card's stand down to its foot. */
export function groundOf(layout: DeskLayout, look: Look): { edges: Dot[]; field: Dot[] } {
  const { frame } = layout;
  const corner = (across: number, back: number) => project(frame, across, back);
  const edge = (a: Point, b: Point) => dotsAt(along([a, b], look.edgeStep), [0.8, 1.25]);
  const edges = [
    ...edge(corner(0, 0), corner(1, 0)),
    ...edge(corner(0, 1), corner(1, 1)),
    ...edge(corner(0, 0), corner(0, 1)),
    ...edge(corner(1, 0), corner(1, 1)),
    ...layout.cards
      .filter((card) => card.lift > 0)
      .flatMap((card) => [
        ...along([{ x: card.foot.x, y: card.y + card.h }, card.foot], look.standStep),
        ...along([{ x: card.foot.x - card.w * 0.12, y: card.foot.y }, { x: card.foot.x + card.w * 0.12, y: card.foot.y }], look.standStep),
      ])
      .map((point) => ({ ...point, r: look.standDot })),
  ];
  const field: Dot[] = [];
  for (let i = 1; i < 12; i++) for (let j = 1; j < 5; j++) field.push({ ...corner(i / 12, j / 5), r: look.fieldDot });
  return { edges, field };
}

/** Whether `point` is inside `box`. */
export const inside = (point: Point, box: Box): boolean => point.x > box.x && point.x < box.x + box.w && point.y > box.y && point.y < box.y + box.h;

/** Whether two boxes overlap. */
export const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
