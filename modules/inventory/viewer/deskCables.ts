// A setup's cables on its desk (desk.ts lays the cards; Desk.tsx draws both): each cable lies on the desk, under the
// things, a curve in the desk's own terms seen through the same eye as the things, cut where it meets the cards it
// joins, with a plug on each card's edge. Every cable at a thing has its own port there, spread across its width in the
// order of where the cables go, from behind into its back, from beside and in front into its foot. A pair's one cable
// runs from its host to a split beyond the pair and branches there, a knot at the split. A wireless link (its words say
// Bluetooth, Wi-Fi, wireless, 2.4 GHz or AirPlay) is a finer, sparser arc through the air, from card to card, with no
// plugs. On a desk-sized screen each cable says its words on it, where they cover no card and no other cable's words.

import { along, dotsAt, inside, project, type Box, type Card, type DeskLayout, type Dot, type Look, type Point } from "./desk.ts";

/** A thing's link, as the cables read it: what it plugs into, and by what. */
export interface Link {
  item: number;
  into: number;
  via: string | null;
}

/** A cable's words on the desk: where they stand (their middle), the box they take, and whose cable they name. */
export interface CableWords extends Box {
  text: string;
  item: number;
  wireless: boolean;
}

/** One thing's cable: its dots, its plugs (none for a wireless link) and a pair's knot, and its words. */
export interface Cable {
  item: number;
  into: number;
  wireless: boolean;
  dots: Dot[];
  plugs: Dot[];
  words: CableWords | null;
}

const WIRELESS = /bluetooth|wi-?fi|wireless|2\.4 ?ghz|airplay/i;

/** Whether a link's words say it is wireless. */
export const isWireless = (via: string | null): boolean => via !== null && WIRELESS.test(via);

/** A place on the desk, in its own terms. */
interface DeskPoint {
  across: number;
  back: number;
}

/** How far a cable sags toward the front between its ends, in shares of the desk's depth. */
const SAG = 0.04;

/** A cable's dots: a dot every 7 px, a wireless link's every 10, the sizes taking turns. */
const STEP = { wired: 7, wireless: 10 };
const DOT = { wired: [1.25, 1.9] as const, wireless: [1.2, 1.75] as const };

/** A curve on the desk from `a` to `b`, leaving and arriving straight on, seen from the chair: 120 points. */
function surface(layout: DeskLayout, a: DeskPoint, b: DeskPoint, sag = SAG): Point[] {
  const dd = b.back - a.back;
  const c1 = { across: a.across, back: a.back + dd * 0.55 + sag };
  const c2 = { across: b.across, back: b.back - dd * 0.55 + sag };
  const points: Point[] = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120, m = 1 - t;
    const across = m * m * m * a.across + 3 * m * m * t * c1.across + 3 * m * t * t * c2.across + t * t * t * b.across;
    const back = m * m * m * a.back + 3 * m * m * t * c1.back + 3 * m * t * t * c2.back + t * t * t * b.back;
    points.push(project(layout.frame, across, back));
  }
  return points;
}

/** The part of `points` outside the card it leaves (`from`) and the card it reaches (`to`). */
function cut(points: readonly Point[], from: Box | null, to: Box | null): Point[] {
  let i = 0, j = points.length - 1;
  while (i < j && from !== null && inside(points[i]!, from)) i++;
  while (j > i && to !== null && inside(points[j]!, to)) j--;
  return points.slice(i, j + 1);
}

/** Where a thing stands, for ordering its ports: the middle of its places, and its nearest to the back. */
const whereOf = (cards: readonly Card[]): DeskPoint => ({ across: cards.reduce((sum, card) => sum + card.across, 0) / cards.length, back: Math.min(...cards.map((card) => card.back)) });

/**
 * The port on `card` for a cable whose other end is at `other`, the `index`th of `count` there in the order of where
 * they go: spread across the card's width, behind its foot for a cable from behind, at its foot for one from beside or
 * in front.
 */
function portOf(card: Card, other: DeskPoint, index: number, count: number): DeskPoint {
  const offset = count === 1 ? 0 : ((index + 0.5) / count - 0.5) * card.wide * 0.8;
  return { across: card.across + offset, back: other.back < card.back - 0.04 ? card.back - 0.03 : card.back };
}

/** Where along a cable its words are tried, middle out. */
const ALONG = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];

/** The gap between a cable and words set beside it, px. */
const BESIDE = 6;

/** How much of `a` `b` covers, px². */
const covered = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * The words of a cable along `points`, where they cover no card and no words already laid: on the cable, middle out,
 * else beside it (off it square to its run, either side); when nowhere is clear, where they cover least.
 */
function wordsAlong(points: readonly Point[], text: string, item: number, wireless: boolean, blocked: readonly Box[], width: number): CableWords | null {
  if (points.length === 0) return null;
  const w = Math.round(text.length * 6.4 + 12), h = 20;
  const last = points.length - 1;
  const at = (t: number, side: -1 | 0 | 1): CableWords => {
    const i = Math.round(last * t);
    const point = points[i]!;
    const before = points[Math.max(0, i - 2)]!, after = points[Math.min(last, i + 2)]!;
    const run = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    // Square to the cable's run here, far enough that the words' box clears it.
    const normal = { x: -(after.y - before.y) / run, y: (after.x - before.x) / run };
    const off = side === 0 ? 0 : side * (Math.abs(normal.x) * (w / 2) + Math.abs(normal.y) * (h / 2) + BESIDE);
    return { x: Math.round(point.x + normal.x * off), y: Math.round(point.y + normal.y * off), w, h, text, item, wireless };
  };
  const box = (words: CableWords): Box => ({ x: words.x - w / 2 - 3, y: words.y - h / 2 - 3, w: w + 6, h: h + 6 });
  let best: CableWords | null = null;
  let least = Infinity;
  for (const side of [0, -1, 1] as const) {
    for (const t of ALONG) {
      const words = at(t, side);
      const taken = box(words);
      if (taken.x < 0 || taken.x + taken.w > width) continue;
      const cover = blocked.reduce((sum, other) => sum + covered(taken, other), 0);
      if (cover === 0) return words;
      if (cover < least) [best, least] = [words, cover];
    }
  }
  return best ?? at(0.5, 0);
}

/**
 * The cables of `links` on the laid desk `layout`: one for each link whose two things are both drawn, a pair's
 * branching for each of its places; a link to a thing not drawn (gone, wanted, in another setup) has none.
 */
export function cablesOf(layout: DeskLayout, links: readonly Link[], look: Look): Cable[] {
  const cardsOf = new Map<number, Card[]>();
  for (const card of layout.cards) cardsOf.set(card.item, [...(cardsOf.get(card.item) ?? []), card]);
  const drawn = links.filter((link) => link.into !== link.item && cardsOf.has(link.item) && cardsOf.has(link.into));
  const wired = drawn.filter((link) => !isWireless(link.via));
  // Each thing's ports: every wired cable at its first card (a pair's own cable branches to each of its cards instead),
  // in the order of where its other end is, left to right.
  const ports = new Map<string, DeskPoint>();
  const ends = new Map<number, Array<{ link: Link; other: DeskPoint }>>();
  for (const link of wired) {
    ends.set(link.into, [...(ends.get(link.into) ?? []), { link, other: whereOf(cardsOf.get(link.item)!) }]);
    if (cardsOf.get(link.item)!.length === 1) ends.set(link.item, [...(ends.get(link.item) ?? []), { link, other: whereOf(cardsOf.get(link.into)!) }]);
  }
  for (const [item, at] of ends) {
    const card = cardsOf.get(item)![0]!;
    at.sort((a, b) => a.other.across - b.other.across || a.link.item - b.link.item);
    at.forEach(({ link, other }, i) => ports.set(`${item}:${link.item}`, portOf(card, other, i, at.length)));
  }
  const blocked: Box[] = layout.cards.map((card) => ({ x: card.x - 4, y: card.y - 4, w: card.w + 8, h: card.h + 8 }));
  const plug = (point: Point): Dot => ({ ...point, r: look.plug });
  const cables: Cable[] = [];
  const said = (points: readonly Point[], link: Link, wireless: boolean): CableWords | null => {
    if (!look.labels || link.via === null) return null;
    const words = wordsAlong(points, link.via, link.item, wireless, blocked, layout.width);
    if (words !== null) blocked.push({ x: words.x - words.w / 2 - 3, y: words.y - words.h / 2 - 3, w: words.w + 6, h: words.h + 6 });
    return words;
  };
  for (const link of wired) {
    const host = cardsOf.get(link.into)![0]!;
    const things = cardsOf.get(link.item)!;
    const hostPort = ports.get(`${link.into}:${link.item}`)!;
    if (things.length === 1) {
      const thing = things[0]!;
      const seen = cut(surface(layout, ports.get(`${link.item}:${link.item}`)!, hostPort), thing, host);
      if (seen.length < 2) continue;
      cables.push({ item: link.item, into: link.into, wireless: false, dots: dotsAt(along(seen, STEP.wired).slice(1, -1), DOT.wired), plugs: [plug(seen[0]!), plug(seen[seen.length - 1]!)], words: said(seen, link, false) });
      continue;
    }
    // A pair: one cable from its host to a split beyond the pair, then a branch to each of its places.
    const pair = whereOf(things);
    const behind = pair.back < host.back;
    const split: DeskPoint = { across: hostPort.across, back: behind ? Math.max(0.02, pair.back - 0.065) : Math.min(1.1, Math.max(...things.map((card) => card.back)) + 0.065) };
    const trunk = cut(surface(layout, hostPort, split, 0), host, null);
    const branches = things.map((card) => cut(surface(layout, split, { across: card.across + (card.across < split.across ? 0.02 : -0.02), back: split.back < card.back - 0.04 ? card.back - 0.04 : card.back }, 0), null, card));
    const knot = project(layout.frame, split.across, split.back);
    cables.push({
      item: link.item,
      into: link.into,
      wireless: false,
      dots: [trunk, ...branches].flatMap((part) => dotsAt(along(part, STEP.wired).slice(1, -1), DOT.wired)),
      plugs: [...(trunk.length > 0 ? [plug(trunk[0]!)] : []), ...branches.filter((part) => part.length > 0).map((part) => plug(part[part.length - 1]!)), { ...knot, r: look.knot }],
      words: said(trunk, link, false),
    });
  }
  for (const link of drawn.filter((one) => isWireless(one.via))) {
    const from = cardsOf.get(link.item)![0]!;
    const to = cardsOf.get(link.into)![0]!;
    const arc = arcBetween(from, to, look.arc);
    cables.push({ item: link.item, into: link.into, wireless: true, dots: dotsAt(along(arc, STEP.wireless), DOT.wireless), plugs: [], words: said(arc, link, true) });
  }
  return cables;
}

/** A wireless link's arc through the air: from the side of `from` that faces `to`, rising to the edge of `to` that faces it. */
function arcBetween(from: Box, to: Box, rise: number): Point[] {
  const side = to.x + to.w / 2 >= from.x + from.w / 2 ? 1 : -1;
  const p0 = { x: side > 0 ? from.x + from.w : from.x, y: from.y + from.h * 0.3 };
  const above = to.y + to.h <= p0.y;
  const p1 = above ? { x: to.x + to.w * (side > 0 ? 0.3 : 0.7), y: to.y + to.h } : { x: side > 0 ? to.x : to.x + to.w, y: to.y + to.h * 0.5 };
  const c1 = { x: p0.x + side * rise * 0.8, y: p0.y };
  const c2 = above ? { x: p1.x, y: p1.y + rise * 0.6 } : { x: p1.x - side * rise * 0.6, y: p1.y };
  const points: Point[] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60, m = 1 - t;
    points.push({
      x: m * m * m * p0.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t * t * t * p1.x,
      y: m * m * m * p0.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t * t * t * p1.y,
    });
  }
  return points;
}
