// The AI usage page's motion (UsageBoxes.tsx, UsageChart.tsx), T3 Code's Usage page's own (its
// apps/web/src/components/usage/usageMotion.ts), timings and curves as T3 has them, since the captain checks the two
// side by side (2 December 2026: "allow me to play with it live so i can check animation is the same"): a folded card's
// bar opening into its card, the chart's bars pouring over the old ones in a wave from the cards' side (or stretching
// into their new shape when the chart turns mirrored or back), a parent row's children unfolding under it as the left
// nav's crew tree unfolds, the bars cross-fading into the new split, a share bar cross-fading into new parts. Every one is a Web Animation on elements React does not restyle, ends by itself, and
// nothing runs at rest; none plays for a reader who asks for less motion, or in a browser without Web Animations.

/** Whether nothing moves: the reader asks for less motion, or the browser cannot animate an element. */
export const motionOff = (): boolean =>
  typeof window === "undefined" || typeof Element.prototype.animate !== "function" || (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/** How far behind the first bar the last one starts, however many bars the chart shows. */
const WAVE_SPREAD_MS = 60;

/** A bar's delay in a wave that crosses the chart in `WAVE_SPREAD_MS`, from its right end (the cards' side). */
const waveDelay = (index: number, count: number) => (count <= 1 ? 0 : ((count - 1 - index) / (count - 1)) * WAVE_SPREAD_MS);

/** The chart's bars at a card switch: each new bar pours in, then its old bar fades, on one curve. */
const BAR_SWITCH = { easing: "linear", pour: 200, fade: 90 };

/**
 * Pour: each new bar's colours pour up from its foot over its old bar, which fades once covered, in a quick wave from
 * the cards' side. Resolves when the last new bar is full.
 */
export function pourOver(outgoing: readonly HTMLElement[], incoming: readonly HTMLElement[]): Promise<unknown> {
  const count = Math.max(outgoing.length, incoming.length);
  outgoing.forEach((bar, index) => {
    bar.animate([{ opacity: 1 }, { opacity: 0 }], { duration: BAR_SWITCH.fade, easing: BAR_SWITCH.easing, delay: waveDelay(index, count) + BAR_SWITCH.pour, fill: "forwards" });
  });
  return Promise.all(
    incoming.map(
      (bar, index) =>
        bar.animate([{ clipPath: pourStart(bar) }, { clipPath: "inset(0 0 0 0)" }], { duration: BAR_SWITCH.pour, easing: BAR_SWITCH.easing, delay: waveDelay(index, count), fill: "backwards" }).finished,
    ),
  ).catch(() => undefined);
}

/** A bar stretching from its old shape to its new one, when the chart turns mirrored or back. */
const BAR_MORPH = { duration: 360, easing: "cubic-bezier(0.3, 0, 0.2, 1)" };

/** Where a bar pours from: its foot, or a mirrored bar's centre line (`data-pour-from`, percent down the bar). */
const pourStart = (bar: HTMLElement) => (bar.dataset.pourFrom === undefined ? "inset(100% 0 0 0)" : `inset(${bar.dataset.pourFrom}% 0 ${100 - Number(bar.dataset.pourFrom)}% 0)`);

/**
 * Morph, for a switch between a stacked and a mirrored chart: each new bar stretches from its old bar's extent to its
 * own as the colours cross over, in the same wave from the cards' side.
 */
export function morphBars(outgoing: readonly HTMLElement[], incoming: readonly HTMLElement[]): Promise<unknown> {
  const count = Math.max(outgoing.length, incoming.length);
  const plays = incoming.map((bar, index) => {
    const timing = { ...BAR_MORPH, delay: waveDelay(index, count) };
    const next = bar.getBoundingClientRect();
    const prior = outgoing[index]?.getBoundingClientRect();
    const toward = (from: DOMRect, to: DOMRect) => `translateY(${to.top - from.top}px) scaleY(${from.height === 0 ? 0 : to.height / from.height})`;
    if (prior !== undefined && prior.height > 0) {
      outgoing[index]!.animate(
        [
          { transform: "none", transformOrigin: "top", opacity: 1 },
          { transform: toward(prior, next), transformOrigin: "top", opacity: 0 },
        ],
        { ...timing, fill: "forwards" },
      );
    }
    if (next.height === 0) return Promise.resolve();
    return bar.animate(
      [
        { transform: prior === undefined ? "scaleY(0)" : toward(next, prior), transformOrigin: "top", opacity: 0 },
        { transform: "none", transformOrigin: "top", opacity: 1 },
      ],
      { ...timing, fill: "backwards" },
    ).finished;
  });
  return Promise.all(plays).catch(() => undefined);
}

/** A parent row opening or closing: each bar cross-fades into its new split, left to right. */
export function crossFade(outgoing: readonly HTMLElement[], incoming: readonly HTMLElement[]): Promise<unknown> {
  const count = Math.max(outgoing.length, incoming.length);
  const fromLeft = (index: number) => (count <= 1 ? 0 : (index / (count - 1)) * WAVE_SPREAD_MS);
  outgoing.forEach((bar, index) => {
    bar.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: fromLeft(index) + 160, easing: "ease-in", fill: "forwards" });
  });
  return Promise.all(incoming.map((bar, index) => bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: fromLeft(index), easing: "ease-out", fill: "backwards" }).finished)).catch(() => undefined);
}

/** A share bar's new parts fading in over its old ones, and the old ones out. */
export const SHARE_FADE = { duration: 320, easing: "ease-out" } as const;

/** Sparks in the bar's own colours burst from where it was pressed, inside `host`. */
export function burst(host: HTMLElement, x: number, y: number, colours: readonly string[]): void {
  if (colours.length === 0) return;
  for (let k = 0; k < 16; k++) {
    const spark = host.ownerDocument.createElement("i");
    Object.assign(spark.style, {
      position: "absolute",
      left: `${x - 3}px`,
      top: `${y - 3}px`,
      width: "6px",
      height: "6px",
      borderRadius: "2px",
      background: colours[k % colours.length]!,
      pointerEvents: "none",
      zIndex: "3",
    });
    host.append(spark);
    const angle = (k / 16) * Math.PI * 2 + Math.random() * 0.4;
    const distance = 22 + Math.random() * 34;
    spark
      .animate(
        [
          { transform: "translate(0, 0) scale(1) rotate(0deg)", opacity: 1 },
          { transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance - 8}px) scale(0.2) rotate(${180 + Math.random() * 180}deg)`, opacity: 0 },
        ],
        { duration: 520 + Math.random() * 220, easing: "cubic-bezier(0.15, 0.8, 0.3, 1)" },
      )
      .finished.then(
        () => spark.remove(),
        () => spark.remove(),
      );
  }
}

/** A card opening out of its bar, which holds still while the card grows around it. T3's curve, but stopping at its place
 *  where T3's goes a tenth past it: opening a card is everyday, and an everyday motion goes nothing past its place
 *  (skins.md's "Feel"). */
const CARD_REVEAL = { duration: 420, easing: "cubic-bezier(0.05, 0.35, 0.37, 1)" };
/** The column closing up, when the opening moved the bar: T3's curve, without its dip under the start. */
const CARD_SETTLE = { delay: 0, duration: 260, easing: "cubic-bezier(0.95, 0, 0.92, 0.32)" };

/** Where a folded bar stood, in viewport px. */
export interface BarPlace {
  readonly left: number;
  readonly width: number;
}

/** The card grows out of its bar's outline, and the bar eases from where the folded bar stood into its place in the card. */
export function reveal(card: HTMLElement, bar: HTMLElement, from: BarPlace): void {
  const c = card.getBoundingClientRect();
  const b = bar.getBoundingClientRect();
  const left = Math.max(0, from.left - c.left);
  const right = Math.max(0, c.right - from.left - from.width);
  card.animate(
    [{ clipPath: `inset(${b.top - c.top}px ${right}px ${c.bottom - b.bottom}px ${left}px round 2px)` }, { clipPath: `inset(0 round ${getComputedStyle(card).borderTopLeftRadius})` }],
    CARD_REVEAL,
  );
  regrow(bar, from);
}

/** A share bar easing from where it stood into its place: `from` its old left and width, `dy` how far it stood below its place in its own box. */
export function regrow(bar: HTMLElement, from: BarPlace, dy = 0): void {
  const b = bar.getBoundingClientRect();
  if (b.width === 0) return;
  bar.animate(
    [
      { transform: `translate(${from.left - b.left}px, ${dy}px) scaleX(${from.width / b.width})`, transformOrigin: "left" },
      { transform: "none", transformOrigin: "left" },
    ],
    CARD_REVEAL,
  );
}

/**
 * A card in the column while another opens: from `start` px off its place it moves to `held` px with the opening, and
 * settles into place. The two moves add, so the settle can start before the opening has finished.
 */
export function keepStation(element: HTMLElement, start: number, held: number): void {
  if (Math.abs(start - held) >= 0.5) element.animate([{ transform: `translateY(${start - held}px)` }, { transform: "none" }], CARD_REVEAL);
  if (Math.abs(held) >= 0.5) element.animate([{ transform: `translateY(${held}px)` }, { transform: "none" }], { ...CARD_SETTLE, fill: "backwards", composite: "add" });
}

/** How thick the bar is at a point `tau` ms into its ring, `reach` of the bar from the press. */
function rippleScale(tau: number, reach: number): number {
  if (tau <= 0 || tau >= 900) return 1;
  const amplitude = 1.5 * Math.exp(-1.6 * reach);
  return Math.max(0.55, 1 + amplitude * Math.exp(-tau / 230) * Math.sin((2 * Math.PI * tau) / 230));
}

/**
 * Ripple: the bar's thickness rings outwards from the press like a dropped stone; a point `d` px from it starts `d / 1.1`
 * ms later. The bar is redrawn for the moment as one solid shape a part, laid out like the bar, clipped every frame to
 * the wave's outline; `clickAt` is where across the bar, as a share of its width.
 */
export function ripple(bar: HTMLElement, clickAt: number): void {
  const segments = [...bar.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.dataset.segment !== undefined);
  if (segments.length === 0 || bar.offsetWidth === 0) return;
  const doc = bar.ownerDocument;
  const layer = doc.createElement("span");
  Object.assign(layer.style, { position: "absolute", inset: "0", display: "flex", pointerEvents: "none" });
  const shapes = segments.map((segment) => {
    const wrap = doc.createElement("span");
    Object.assign(wrap.style, { position: "relative", height: "100%", flex: segment.style.flex });
    const shape = doc.createElement("span");
    Object.assign(shape.style, { position: "absolute", left: "0", right: "0", top: "50%", height: "300%", translate: "0 -50%", background: getComputedStyle(segment).backgroundColor });
    wrap.append(shape);
    layer.append(wrap);
    return { wrap, shape };
  });
  // The bar clips its parts to its rounded ends; the wave reaches past them and draws its own.
  const corner = Number.parseFloat(getComputedStyle(bar).borderStartStartRadius) || 0;
  bar.append(layer);
  bar.style.overflow = "visible";
  for (const segment of segments) segment.style.visibility = "hidden";
  const total = 900 + 40 + bar.offsetWidth / 1.1;
  const start = performance.now();
  const frame = (now: number) => {
    const t = now - start;
    const width = bar.offsetWidth;
    const thickness = bar.offsetHeight;
    const clickPx = clickAt * width;
    const reads = shapes.map(({ wrap }) => ({ left: wrap.offsetLeft, width: wrap.offsetWidth }));
    shapes.forEach(({ shape }, index) => {
      const { left, width: own } = reads[index]!;
      const height = thickness * 3;
      const top: string[] = [];
      const bottom: string[] = [];
      const points = Math.max(2, Math.ceil(own / 2));
      for (let k = 0; k <= points; k++) {
        const local = (k / points) * own;
        const x = left + local;
        const distance = Math.abs(x - clickPx);
        let half = (thickness * rippleScale(t - 40 - distance / 1.1, distance / width)) / 2;
        // The bar's two outer ends keep its corner radius at the current thickness.
        const fromEdge = Math.min(index === 0 ? x : Infinity, index === shapes.length - 1 ? width - x : Infinity);
        const radius = Math.min(corner, half);
        if (fromEdge < radius) half -= radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - fromEdge) ** 2));
        const px = `${own === 0 ? 0 : ((local / own) * 100).toFixed(2)}%`;
        top.push(`${px} ${(((height / 2 - half) / height) * 100).toFixed(2)}%`);
        bottom.unshift(`${px} ${(((height / 2 + half) / height) * 100).toFixed(2)}%`);
      }
      shape.style.clipPath = `polygon(${[...top, ...bottom].join(",")})`;
    });
    if (t < total && layer.isConnected) requestAnimationFrame(frame);
    else {
      layer.remove();
      bar.style.overflow = "";
      for (const segment of segments) segment.style.visibility = "";
    }
  };
  requestAnimationFrame(frame);
}

// The left nav's Unfold (T3's crewMotion): the trunk grows, the branch draws down and round its corner, and the row
// fades and snaps in as the branch reaches it. Played at 0.45 of the nav's pace; closing at 0.7 of that.

type Bezier = readonly [number, number, number, number];
const cubicBezier = ([x1, y1, x2, y2]: Bezier) => `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;
const EASE_OPEN: Bezier = [0.32, 0.72, 0, 1];
const EASE_OUT: Bezier = [0.2, 0, 0, 1];
const EASE_TRAVEL: Bezier = [0.55, 0, 0.25, 1];
/** The share of the branch's time spent on its downward stroke; the rest goes across to the row. */
const BRANCH_DOWN = 0.55;

/** A damped spring from 0 to 1 as a CSS `linear()` easing, with the time it takes to settle. */
export function spring(stiffness: number, damping: number): { easing: string; duration: number } {
  const w0 = Math.sqrt(stiffness);
  const zeta = damping / (2 * w0);
  const wd = w0 * Math.sqrt(Math.max(1 - zeta * zeta, 1e-6));
  const at = (t: number) => (zeta < 1 ? 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t)) : 1 - Math.exp(-w0 * t) * (1 + w0 * t));
  let settle = 0;
  for (let t = 0; t < 3; t += 1 / 240) if (Math.abs(1 - at(t)) > 0.002) settle = t;
  const points = Array.from({ length: 48 }, (_, i) => +at((settle * i) / 47).toFixed(4));
  points[47] = 1;
  return { easing: `linear(${points.join(", ")})`, duration: Math.round(settle * 1000) };
}

const PACE = 0.45;
const CLOSE = 0.7;
const SNAP = spring(520 / PACE ** 2, 30 / PACE);
const paced = (start: number, duration: number) => ({ start: Math.round(start * PACE), duration: Math.round(duration * PACE) });
const UNFOLD = { open: paced(0, 320), branch: paced(60, 460), fade: paced(440, 260), snap: { start: Math.round(440 * PACE), duration: SNAP.duration } };
const UNFOLD_TOTAL = Math.max(...Object.values(UNFOLD).map((part) => part.start + part.duration));
const STAGGER_MS = Math.round(110 * PACE);
const BRANCH_STROKE: Keyframe[] = [
  { clipPath: "inset(0 calc(100% - 1px) 100% 0)", easing: cubicBezier(EASE_TRAVEL) },
  { clipPath: "inset(0 calc(100% - 8px) 0 0)", offset: BRANCH_DOWN, easing: cubicBezier(EASE_OUT) },
  { clipPath: "inset(0 0 0 0)" },
];
const TRUNK_GROW: Keyframe[] = [
  { transform: "scaleY(0)", transformOrigin: "top" },
  { transform: "scaleY(1)", transformOrigin: "top" },
];
const ROW_FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const ROW_SNAP: Keyframe[] = [
  { transform: "translateX(-10px) scale(0.965)", transformOrigin: "left center" },
  { transform: "none", transformOrigin: "left center" },
];

/** One child row as the tree animates it: its trunk, its elbow and its cells. */
export interface TreeRow {
  readonly trunk: HTMLElement | null;
  readonly elbow: HTMLElement | null;
  readonly cells: readonly HTMLElement[];
}

/** Children joining a parent, one after another down the tree. */
export function unfold(rows: readonly TreeRow[]): void {
  rows.forEach((row, index) => {
    const delay = index * STAGGER_MS;
    const play = (part: { start: number; duration: number }, easing: string) => ({ duration: part.duration, delay: delay + part.start, easing, fill: "backwards" }) as const;
    row.trunk?.animate(TRUNK_GROW, play(UNFOLD.open, cubicBezier(EASE_OPEN)));
    row.elbow?.animate(BRANCH_STROKE, play(UNFOLD.branch, "linear"));
    for (const cell of row.cells) {
      cell.animate(ROW_FADE, play(UNFOLD.fade, "linear"));
      cell.animate(ROW_SNAP, play(UNFOLD.snap, SNAP.easing));
    }
  });
}

/** Children leaving: the same timeline mirrored, faster. Resolves when they have gone. */
export function fold(rows: readonly TreeRow[]): Promise<unknown> {
  const rewind = (part: { start: number; duration: number }, easing: string) =>
    ({ duration: Math.round(part.duration * CLOSE), delay: Math.round((UNFOLD_TOTAL - part.start - part.duration) * CLOSE), easing, direction: "reverse", fill: "forwards" }) as const;
  const animations = rows.flatMap((row) => [
    ...(row.trunk === null ? [] : [row.trunk.animate(TRUNK_GROW, rewind(UNFOLD.open, cubicBezier(EASE_OPEN)))]),
    ...(row.elbow === null ? [] : [row.elbow.animate(BRANCH_STROKE, rewind(UNFOLD.branch, "linear"))]),
    ...row.cells.flatMap((cell) => [cell.animate(ROW_FADE, rewind(UNFOLD.fade, "linear")), cell.animate(ROW_SNAP, rewind(UNFOLD.snap, SNAP.easing))]),
  ]);
  return Promise.all(animations.map((animation) => animation.finished)).catch(() => undefined);
}

/** How long a fold runs before the rows below start gliding up into the space. */
export const SHUT_AFTER_MS = 70;
/** The nav's retract curve, for the rows below gliding into a closed parent's space. */
export const SHUT = { duration: 170, easing: "cubic-bezier(0.3, 0, 0.2, 1)" } as const;
/** The space for `rows` children opening, and the rows below gliding down, as the rows arrive. */
export const openSpace = (rows: number): KeyframeAnimationOptions => ({ duration: UNFOLD.fade.start + UNFOLD.fade.duration + STAGGER_MS * Math.max(0, rows - 1), easing: cubicBezier(EASE_TRAVEL) });

/** Rows glide from where they were (`delta`, px) to where layout now puts them. */
export function glide(moves: readonly { readonly cells: readonly HTMLElement[]; readonly delta: number }[], timing: KeyframeAnimationOptions): void {
  for (const { cells, delta } of moves) {
    if (Math.abs(delta) < 0.5) continue;
    for (const cell of cells) cell.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], timing);
  }
}

/**
 * A note's dot and line following the zero line when the chart turns mirrored or back (UsageChartNotes.tsx): the dot
 * slides from where it was (`fromY`, px down the page) to its new place and the line stretches with it, on the bars'
 * own curve and in their wave, so the note stays on its bar's foot.
 */
export function followZero(dot: HTMLElement, line: HTMLElement, fromY: number, index: number, count: number): void {
  for (const element of [dot, line]) for (const animation of element.getAnimations()) animation.cancel();
  const now = dot.getBoundingClientRect();
  const dy = fromY - (now.top + now.height / 2);
  if (Math.abs(dy) < 0.5) return;
  const timing = { ...BAR_MORPH, delay: waveDelay(index, count), fill: "backwards" as const };
  dot.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], timing);
  const length = line.offsetHeight;
  if (length > 0) {
    line.animate(
      [
        { transform: `scaleY(${Math.max(0, length - dy) / length})`, transformOrigin: "bottom" },
        { transform: "none", transformOrigin: "bottom" },
      ],
      timing,
    );
  }
}
