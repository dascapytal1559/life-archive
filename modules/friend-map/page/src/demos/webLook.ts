// The Spider web view's drawing (Orbits.tsx with the web look), on the canvas under
// the SVG (WebLayer.tsx) with the helpers in webDraw.ts, its boot timed by
// webChoreography.ts, in Amber, the Spider web's own (amber strands, teal
// rings), or a custom colour (webColour.ts), the teal kept for the spider's
// eyes and its beams in every colour. Only the palette differs.
//
// The look: a holographic wireframe on a deep ground with a fine grid and
// scanlines, a trace of chromatic split, and a web that runs out past the
// edges of the screen (webGeometry.ts), fading toward them, as strong as the
// Web strength slider says (webStrength.ts): an orb web with as many spokes
// and its cross threads sagging as deep as its sliders say (webStyle.ts), whose rings
// are the rank rings, drawn stronger than the thinner rings between them and
// never fainter than the guide rings they stand in for, each broken where its
// label sits. The spider sits at the hub
// (webSpider.ts, on the rig in webRig.ts), growing gently with the zoom
// (SPIDER_GROWTH) so its detail can be looked at: its head looks toward
// whoever is selected (their panel open), else whoever is hovered, almost at
// once, so while someone is held hovering others turns nothing; its chassis
// follows later and slower to face whoever is selected, and anyone else
// only from beyond the cone of 90° in front of it (CONE), its abdomen
// trails, its legs keep their footholds on the web and step when the body turns, and it holds where it last turned, the cursor
// itself meaning nothing; its eyes have a life of their own (webEyes.ts), at
// rest it grooms, plucks the web, looks round, settles and flexes of its
// own, never on a loop. All of that life is the web's liveliness (LIVELY): for
// a few seconds after the map last changed (a hover, a zoom, someone moving)
// the spider breathes, blinks and may begin something of its own, and the
// light runs down a line it holds; then it dies away, whatever is under way
// plays out, and everything holds still until the map changes again, so a map
// left alone is a still picture, and none of it is drawn again (drawWeb says
// when: WebLayer.tsx draws a frame only while something moves); but for a stir
// now and then (stirWeb, about once a minute on a map left alone: WebLayer.tsx),
// when it is lively for as long again and the spider does one thing of its own. The scanlines
// and the chromatic split never move once the web has booted.
// The Spider web boots when it opens, and again whenever
// you re-query: a flicker, then a scan line from the top of the
// stage to the bottom materialises the web as it passes and locks in everyone
// it names (its Show top names) with a bracket. Hovering someone, with nobody
// held, fires a beam at them from the spider's eyes: it runs out, locks with
// a flash, and holds, energised, until they are looked away from, when it
// breaks up. Selecting someone takes them up (webHold.ts): a line is laid
// out to them from the mouth with a little slack, draws taut and snaps with
// a flash and a twang, and holds them as an energised beam, with no reticle
// on them, a beam from the eyes on them giving way to it; deselected, it
// reels back into the mouth. While someone is held the hold is the only
// line: hovering someone else fires no beam. The square targeting reticle goes
// with the hover: it snaps onto whoever is hovered, someone held or not, and
// springs off as the pointer leaves them, but never marks whoever is held.
//
// Two canvases (WebLayer.tsx). Under the SVG, in this order: the ground, the
// web (as far as the scan has reached), halos under people, the spider, then
// a hole of the ground's colour under every marker (none under a name in its
// place), so the web ends at each
// icon's rim and never shows through it (Orbits
// draws the fainter tiers' icons translucent), and a fade under the header.
// What of that holds still is kept as pictures off the page (StillWeb), each
// painted again only when a value it is painted from changes: the ground with
// its grid and scanlines, for a new colour or size; and, once booted, the
// whole web on it (the haze, the split, the strands and their fade), for a
// zoom, a pan or a setting of the web's. A frame copies the web in and draws
// over it what a hover or a move can change: the halos, the spider, the holes.
// Over the SVG (drawWebOver): the beam to whoever is hovered and the reticle
// on them, and over those the hold on whoever is selected, above everything,
// other people's icons included, as you asked. The colours, the canvas's and those of Orbits' own SVG
// marks (the sun's gradient, the markers' rims, the trails, the names), are
// the colour's theme (webTheme.ts) in the skin's palette, which WebLayer.tsx
// hands drawWeb and drawWebOver (the Drawn, drawnColours.ts).

import { easeCubicOut } from "d3-ease";
import { mix } from "../../../identicon.ts";
import type { Drawn } from "./drawnColours.ts";
import type { Frame } from "./orbitsSky.ts";
import { glowLook, pulseAt, SWELL } from "./reachGlow.ts";
import { appearAt, BOOT_MS, easeOutBack, easeOutExpo, SCAN, travelEase, type WebMotion } from "./webChoreography.ts";
import type { WebColour } from "./webColour.ts";
import { webTheme, type Ink } from "./webTheme.ts";
import { rgba } from "./themeColour.ts";
import { bracketPath, clamp01, drawHalo, flicker, glowDot, glowStroke, lerp, ringsPath, spokesPath, strandPath, type Ctx, type XY } from "./webDraw.ts";
import { ringTop, strandSag, type WebShape } from "./webGeometry.ts";
import { eyesAt, newEyeState, type EyeState, type Eyes } from "./webEyes.ts";
import { BEAM_TIMING, holdPhase, HOLD_TIMING, lookedAt, MARK_TIMING, newHoldState, stepHold, type HoldState, type LetGo } from "./webHold.ts";
import { newRig, updateRig, wrapAngle, type Rig } from "./webRig.ts";
import { beamOrigin, drawSpider, type BeamFrom, type SpiderInk } from "./webSpider.ts";

export type { WebMotion };

/** Someone on the map, as the drawing needs them: their id and their identicon's main colour. */
export interface WebPerson {
  id: number;
  colour: string;
}

/** What the drawing works from, as of one render of Orbits: the stage, the zoom, where everyone is, and who is picked out. */
export interface WebScene {
  colour: WebColour;
  /** How strongly the web is drawn, 0 to 1 (webStrength.ts). */
  webStrength: number;
  /** How strongly everyone to reach out to glows, 0 (the usual) to 1 (reachGlow.ts). */
  reachGlow: number;
  /** Whether the spider casts its shadow on the web (webShadow.ts). */
  shadow: boolean;
  width: number;
  height: number;
  /** The header's height: the web fades under it. */
  top: number;
  /** Where the sun is on the stage, and the zoom. */
  sun: XY;
  k: number;
  inner: number;
  outer: number;
  shape: WebShape;
  frames: ReadonlyMap<number, Frame>;
  /** Everyone drawn, the most talked-to first. */
  people: readonly WebPerson[];
  /** How strongly each is drawn (Orbits' strength), and how far they have arrived where they are headed (1 once there). */
  strength: (id: number) => number;
  arrived: (id: number) => number;
  /** Who locks in with a bracket as the Spider web boots: whoever it surely names unzoomed (its Show top names, topNames.ts). */
  lockIn: (id: number) => boolean;
  focusId: number | null;
  linked: ReadonlySet<number>;
  /** Whose reach-out glow is drawn: everyone's, but while someone is held only theirs and their links', and nobody's under No name except… (glowsOf). */
  glows: (id: number) => boolean;
  /** Who is under the pointer, and who is selected (their panel open, and drawn): the spider holds and looks at the second, else looks at the first (webHold.ts). */
  hoverId: number | null;
  heldId: number | null;
  reduced: boolean;
  /**
   * Whoever is drawn as their name alone, in place of their icon (everyone named), with
   * their name's width and height as placed, centred on them: their marks fit round the name (markOf), and they
   * have no halo and no hole cut under them.
   */
  names?: ReadonlyMap<number, { wide: number; tall: number }>;
}

/** What the drawing keeps between frames: the spider's rig and eyes, its hold and beam, how lively the web is, and the pictures of what holds still. */
export interface LookState {
  /** Which way the spider faces when its rig is first made (radians, as the rig's headings: -π/2 up). */
  heading: number;
  rig: Rig | null;
  lastFrame: number;
  /**
   * The spider's own time, ms, which its rig and its eyes run on: it passes only as frames are drawn, so however long
   * the web has sat still, the spider takes up where it left off, with nothing fallen due meanwhile.
   */
  clock: number;
  eyes: EyeState;
  /** The scene last drawn, when the map last changed (a scene not yet drawn), and how lively the web is this frame, 0 to 1 (LIVELY). */
  seen: WebScene | null;
  stirred: number;
  lively: number;
  /** A stir asked for (stirWeb), taken up at the next frame drawn. */
  stirAsked: boolean;
  /** The hold on whoever is selected, and the beam to and reticle on whoever is hovered (webHold.ts); beams let go of, breaking up, holds let go of, reeling in, and reticles let go of, springing off. */
  hold: HoldState;
  leaving: Array<{ id: number; left: number; at: XY; from: XY }>;
  reeling: Array<{ id: number; left: number; at: XY }>;
  unmarking: Array<{ id: number; left: number; at: XY }>;
  /** Where the beams come from this frame, on the spider's head: the hold from the mouth, the hover's beam from the eyes. */
  origin: Record<BeamFrom, XY>;
  /** What of the web holds still, as pictures kept off the page. */
  still: StillWeb;
}

/**
 * How long the web stays lively once the map last changed, and how long that then takes to die away, ms: long enough
 * for a lock to be seen energised and the spider to be seen alive, short enough that a map left alone is soon still.
 */
export const LIVELY = { stay: 2400, ease: 800 };

/** The chromatic split once the web has booted, px to either side: a trace, and still. */
export const SPLIT = 0.6;

/** The spider facing up, as tests and a still capture draw it unless they ask for another way. */
export const UP = -Math.PI / 2;

/** A drawing's state from its first frame; `still` may be one kept from an earlier drawing, so a drawing begun afresh each change (reduced motion) paints no picture it already has. */
export function newLookState(heading = UP, still = newStillWeb()): LookState {
  return {
    heading, rig: null, lastFrame: 0, clock: 0, eyes: newEyeState(0), seen: null, stirred: -Infinity, lively: 0, stirAsked: false, hold: newHoldState(), leaving: [], reeling: [], unmarking: [],
    origin: { mouth: { x: 0, y: 0 }, eyes: { x: 0, y: 0 } }, still,
  };
}

/**
 * Has the web stir at the next frame drawn, as on a map left alone now and then (WebLayer.tsx): lively for as long as
 * after a change of the map (LIVELY), and the spider's next act of its own due at once rather than at its time, so it
 * does something (a shift of weight, a pluck, a look round...) while it is; whatever it is doing or looking at, it
 * goes on with. Then it all holds still again.
 */
export function stirWeb(state: LookState): void {
  state.stirAsked = true;
}

/** Where a person is now, in pixels relative to the sun at the scene's zoom; null if they are not on the map. */
function spot(scene: WebScene, id: number): XY | null {
  const f = scene.frames.get(id);
  if (!f || f.opacity <= 0.01) return null;
  return { x: Math.cos(f.angle) * f.r * scene.k, y: Math.sin(f.angle) * f.r * scene.k };
}

/** Moves `ctx` to draw relative to the sun, every line's ends and corners round: how everything on the web is drawn. */
function aboutSun(ctx: Ctx, scene: WebScene): void {
  ctx.translate(scene.sun.x, scene.sun.y);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

/** How far the square targeting reticle (the hover's) reaches past a marker's edge on each side, px: kept small so its corners stay off the names. */
const RETICLE_PAD = 3;

/** How long a boot lock-in bracket stays on someone once the scan reaches them, ms: snapping on, then fading, all within the boot (BOOT_MS). */
export const LOCK_FLASH_MS = 520;

/** The targeting reticle's width round a marker of radius `r`. */
function reticleSize(r: number): number {
  return r * 2 + RETICLE_PAD * 2;
}

/** A marker's radius as drawn: Orbits' drawnSize, for the halos and the brackets round people. */
function sized(scene: WebScene, f: Frame): number {
  return f.silent ? f.size : Math.max(f.size, Math.min(9, f.size * scene.k));
}

/**
 * What stands for a person on the map, as a box centred on them: their marker (a square as wide as it), or, with Name
 * only, their name in its place (`name`); `wide` and `tall` across, px.
 */
export function markOf(scene: Pick<WebScene, "frames" | "k" | "names">, id: number): { wide: number; tall: number; name: boolean } {
  const name = scene.names?.get(id);
  if (name) return { ...name, name: true };
  const f = scene.frames.get(id);
  const d = 2 * (f ? sized(scene as WebScene, f) : 6);
  return { wide: d, tall: d, name: false };
}

/**
 * Where a line from `from` to someone at `at` ends: at them, or, for a name in place of their icon, at
 * the edge of its box `pad` out, so no beam runs across the name.
 */
export function lineEnd(scene: Pick<WebScene, "frames" | "k" | "names">, id: number, at: XY, from: XY, pad = 2): XY {
  const mark = markOf(scene, id);
  if (!mark.name) return at;
  const [dx, dy] = [from.x - at.x, from.y - at.y];
  const s = Math.min(Math.abs(dx) > 1e-9 ? (mark.wide / 2 + pad) / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? (mark.tall / 2 + pad) / Math.abs(dy) : Infinity);
  return s >= 1 ? at : { x: at.x + dx * s, y: at.y + dy * s };
}

/** The fade under the header: the ground's colour over the top of the drawing, as Orbits' SVG mask fades its people there. */
function headerFade(ctx: Ctx, scene: WebScene, background: string): void {
  const from = Math.max(0, scene.top - 56);
  const to = Math.max(from + 1, scene.top - 12);
  const g = ctx.createLinearGradient(0, from, 0, to);
  g.addColorStop(0, rgba(background, 1));
  g.addColorStop(1, rgba(background, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, scene.width, to);
}

/** A repeating pattern of a tile `size` px square, as `paint` draws it. */
function tiled(ctx: Ctx, size: number, paint: (c: Ctx) => void): CanvasPattern | null {
  const tile = document.createElement("canvas");
  tile.width = tile.height = size;
  paint(tile.getContext("2d")!);
  return ctx.createPattern(tile, "repeat");
}

/** The address's parameter that sets which way the spider first faces, in degrees clockwise from up, for tests and captures. */
export const HEADING_PARAM = "spider";

/**
 * Which way the spider faces when the Spider web loads: the degrees clockwise from up
 * that the address asks for (?spider=90 faces right), else a direction at
 * random, so each load it starts looking somewhere new.
 */
export function startHeading(search: string, random: () => number): number {
  const raw = new URLSearchParams(search).get(HEADING_PARAM);
  const degrees = raw === null || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(degrees) ? wrapAngle(UP + (degrees * Math.PI) / 180) : wrapAngle(random() * Math.PI * 2);
}

/** How much the spider grows with the zoom: as its square root to this power, so at the zoom's limit of 12 it is about 3.5 times its size. */
export const SPIDER_GROWTH = 0.5;

/** How many times its unzoomed size the spider is drawn at zoom `k`. */
export function spiderGrowth(k: number): number {
  return Math.pow(Math.max(1, k), SPIDER_GROWTH);
}

/**
 * The spider this frame, at `at` on its own clock (LookState's): its rig moved on (webRig.ts) toward whoever is looked
 * at (`focus`, where they are: selected, as `held` says, else hovered); while the web is lively it has a life of its
 * own; and its eyes, which follow whoever is looked at and otherwise live their own life (eyesAt). `moving` says
 * whether any part of it is still on its way somewhere. Under reduced motion every part goes straight where it is
 * headed and the eyes are still.
 */
function spiderPose(scene: WebScene, now: number, state: LookState, size: number, focus: XY | null, held: boolean): { rig: Rig; eyes: Eyes; at: number; moving: boolean } {
  const dt = Math.min(64, state.lastFrame ? now - state.lastFrame : 16);
  state.lastFrame = now;
  state.clock += dt;
  const at = state.clock;
  state.rig ??= newRig(state.heading, at, size);
  // The head and the body face whoever is looked at; the cursor itself means nothing.
  const look = focus ? Math.atan2(focus.y, focus.x) : null;
  const turning = updateRig(state.rig, at, dt, size, { look, target: look, held, reduced: scene.reduced, lively: state.lively > 0, random: Math.random });
  // The eyes look where the head is looking, as the head sees it: aside while the neck is still turning.
  const d = look === null ? 0 : wrapAngle(look - state.rig.head);
  const eyes = eyesAt(state.eyes, at, Math.random, { reduced: scene.reduced, lively: state.lively, look: look === null ? null : { x: Math.sin(d), y: -0.2 } });
  return { rig: state.rig, eyes, at, moving: turning || state.eyes.act !== null };
}

/**
 * Sends off what stepHold let go of this frame (`gone`): a beam breaks up
 * from the eyes to where its person is, a hold reels in from where its
 * person is, and a reticle springs off them; and forgets what has finished,
 * or all of it under reduced motion.
 */
function letGo(scene: WebScene, state: LookState, now: number, gone: LetGo): void {
  const beamAt = gone.beam === null ? null : spot(scene, gone.beam);
  if (gone.beam !== null && beamAt) state.leaving.push({ id: gone.beam, left: now, at: beamAt, from: state.origin.eyes });
  const holdAt = gone.hold === null ? null : spot(scene, gone.hold);
  if (gone.hold !== null && holdAt) state.reeling.push({ id: gone.hold, left: now, at: holdAt });
  const markAt = gone.mark === null ? null : spot(scene, gone.mark);
  if (gone.mark !== null && markAt) state.unmarking.push({ id: gone.mark, left: now, at: markAt });
  if (state.leaving.length > 4) state.leaving.splice(0, state.leaving.length - 4);
  if (state.reeling.length > 3) state.reeling.splice(0, state.reeling.length - 3);
  if (state.unmarking.length > 4) state.unmarking.splice(0, state.unmarking.length - 4);
  state.leaving = state.leaving.filter((left) => !scene.reduced && now - left.left < BEAM_TIMING.release);
  state.reeling = state.reeling.filter((left) => !scene.reduced && now - left.left < HOLD_TIMING.reel);
  state.unmarking = state.unmarking.filter((left) => !scene.reduced && now - left.left < MARK_TIMING.off);
}

/**
 * A line held energised from `origin` to `to` along `path`: `flash` (1 to 0) as it locks, and, as far as the web is
 * `lively` (0 to 1), its glow pulsing and light running down it; a steady beam once it is not.
 */
function energised(ctx: Ctx, ink: Ink, now: number, lively: number, origin: XY, to: XY, path: Path2D, flash: number): void {
  const dx = to.x - origin.x;
  const dy = to.y - origin.y;
  const d = Math.hypot(dx, dy) || 1;
  const pulse = 0.5 + 0.5 * lively * Math.sin(now / 260);
  glowStroke(ctx, path, mix(ink.beam, ink.sheen, flash), lerp(1.6, 2.2, flash), 8 + 10 * flash + 2 * pulse, 0.85, 0.22 + 0.4 * flash + 0.08 * pulse);
  if (lively > 0) {
    for (let j = 0; j < 3; j++) {
      const along = (now / 420 + j / 3) % 1;
      glowDot(ctx, origin.x + dx * along, origin.y + dy * along, 1.8, ink.sheen, ink.shade, 5, 0.85 * lively * Math.min(1, along * d / 30));
    }
  }
}

/**
 * The beam to whoever is hovered (state.hold.beam), at `focus`: running out
 * and flickering as it locks, held energised while it stays, and breaking
 * up into drifting segments once let go of. It comes from
 * `origin`, the spider's eyes, and is drawn over everything, other people's
 * icons included. Its reticle is the hover's (hoverReticle). Under reduced
 * motion the beam is simply there. Says whether a beam is still running out, locking, flashing or breaking up.
 */
function hoverBeam(ctx: Ctx, scene: WebScene, ink: Ink, state: LookState, now: number, focus: XY | null, origin: XY, random: () => number): boolean {
  const T = BEAM_TIMING;
  // Beams let go of: breaking into drifting segments.
  for (const gone of state.leaving) {
    const p = (now - gone.left) / T.release;
    const dx = gone.at.x - gone.from.x;
    const dy = gone.at.y - gone.from.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d;
    const ny = dx / d;
    const fade = 1 - easeOutExpo(p);
    for (let i = 0; i < 4; i++) {
      const off = (i % 2 === 0 ? 1 : -1) * 10 * easeOutExpo(p) * (1 + i * 0.3);
      const a = { x: gone.from.x + dx * (i / 4) + nx * off, y: gone.from.y + dy * (i / 4) + ny * off };
      const b = { x: gone.from.x + dx * ((i + 0.8) / 4) + nx * off, y: gone.from.y + dy * ((i + 0.8) / 4) + ny * off };
      glowStroke(ctx, strandPath(a, b), ink.beam, 1.4, 6, 0.7 * fade, 0.2 * fade);
    }
  }
  const beam = state.hold.beam;
  if (!beam || !focus) return state.leaving.length > 0;
  const since = scene.reduced ? Infinity : now - beam.start;
  const dx = focus.x - origin.x;
  const dy = focus.y - origin.y;
  ctx.save();
  if (since < T.travel) {
    // Fired: the beam runs out to them with a bright head.
    const e = travelEase(since / T.travel);
    const tip = { x: origin.x + dx * e, y: origin.y + dy * e };
    glowStroke(ctx, strandPath(origin, tip), ink.beam, 1.2, 0, 0.85);
    glowDot(ctx, tip.x, tip.y, 2, ink.sheen, ink.shade, 6, 0.95);
  } else if (since < T.travel + T.reach) {
    // Locking: the beam flickers until it holds.
    glowStroke(ctx, strandPath(origin, focus), ink.beam, 1.2, 0, 0.7 + 0.3 * random());
  } else {
    // Held: energised, a flash as it locks, then a steady beam, light running down it while the web is lively.
    energised(ctx, ink, now, state.lively, origin, focus, strandPath(origin, focus), beamFlash(beam, now, scene.reduced));
  }
  ctx.restore();
  return state.leaving.length > 0 || since < T.travel + T.reach + T.snap;
}

/** How bright a hover beam's lock still flashes at `now`, 1 to 0: from when it has run out and locked, over its snap. */
function beamFlash(beam: { start: number }, now: number, reduced: boolean): number {
  const since = now - beam.start - BEAM_TIMING.travel - BEAM_TIMING.reach;
  return reduced || since < 0 ? 0 : Math.max(0, 1 - since / BEAM_TIMING.snap);
}

/**
 * The square targeting reticle on whoever is hovered (state.hold.mark), as
 * webHold.ts says whom: snapping on, spinning down from a little wider, then
 * breathing while the web is lively, and flashing white as the beam to them
 * (with nobody held) locks; and springing off, wider and turning, once let go
 * of. Both are short, so a sweep across many people stays readable. Under
 * reduced motion it is simply there, and gone. Says whether one is still
 * snapping on or springing off.
 */
function hoverReticle(ctx: Ctx, scene: WebScene, ink: Ink, state: LookState, now: number): boolean {
  // Round a marker, a square; round a name in its place, a box as wide as the name, as far past it.
  const size = (id: number) => {
    const mark = markOf(scene, id);
    return { wide: reticleSize(mark.wide / 2), tall: reticleSize(mark.tall / 2) };
  };
  const brackets = (at: XY, id: number, grow: number, spin: number) => {
    const { wide, tall } = size(id);
    return bracketPath(at, wide + grow, 6, spin, tall + grow);
  };
  for (const gone of state.unmarking) {
    const p = clamp01((now - gone.left) / MARK_TIMING.off);
    const at = spot(scene, gone.id) ?? gone.at;
    glowStroke(ctx, brackets(at, gone.id, 16 * easeCubicOut(p), p * Math.PI / 4), ink.accent, 1.2, 0, 0.95 * (1 - p));
  }
  const mark = state.hold.mark;
  const at = mark && spot(scene, mark.id);
  if (!mark || !at) return state.unmarking.length > 0;
  const p = clamp01((now - mark.start) / MARK_TIMING.on);
  const pulse = 0.5 + 0.5 * state.lively * Math.sin(now / 260);
  const beam = state.hold.beam;
  const flash = beam?.id === mark.id ? beamFlash(beam, now, scene.reduced) : 0;
  const grow = lerp(16, 2 * pulse, easeOutBack(p));
  glowStroke(ctx, brackets(at, mark.id, grow, (1 - p) * Math.PI / 4), flash > 0 ? mix(ink.accent, ink.sheen, flash) : ink.accent, 1.4, 6 * flash, 0.95 * Math.min(1, 0.4 + p), 0.5 * flash);
  return state.unmarking.length > 0 || p < 1;
}

/** How slack the hold's line is as it is laid out, a share of its length; its twang as it snaps taut, the most it shakes, px, how fast that dies away, ms, and how fast it shakes, Hz. */
const SLACK = 0.05;
const TWANG = 2.6;
const TWANG_TAU = 170;
const TWANG_HZ = 19;
/** How many pieces a twanging line is drawn in, so it can shake; and the shake, px, under which it is drawn straight, its twang over. */
const TWANG_PIECES = 28;
const TWANG_STILL = 0.01;

/** A taut line from `a` to `b`, shaking sideways by `amp` at its middle at `phase` of its swing; straight without. */
function twangPath(a: XY, b: XY, amp: number, phase: number): Path2D {
  if (amp < TWANG_STILL) return strandPath(a, b);
  const path = new Path2D();
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const swing = amp * Math.sin(phase);
  path.moveTo(a.x, a.y);
  for (let i = 1; i <= TWANG_PIECES; i++) {
    const u = i / TWANG_PIECES;
    const off = i === TWANG_PIECES ? 0 : Math.sin(Math.PI * u) * swing;
    path.lineTo(a.x + dx * u - (dy / d) * off, a.y + dy * u + (dx / d) * off);
  }
  return path;
}

/**
 * The hold on whoever is selected (state.hold.hold), from `origin`, the
 * spider's mouth, as webHold.ts times it: laid out with a bright head and a
 * little slack, in the beam's colour paled; drawing its slack in; a flash
 * as it snaps taut, the line twanging and dying away into the energised beam
 * that holds them. No reticle marks whoever is held, so nothing more covers
 * the names round them. A hold let go of reels in: its far end whips back to
 * the mouth in a slack curve, fading. Under reduced motion it is simply
 * there, still. Says whether one is still being laid out, drawn taut, twanging or reeled in.
 */
function holdLine(ctx: Ctx, scene: WebScene, ink: Ink, state: LookState, now: number, origin: XY, random: () => number): boolean {
  const T = HOLD_TIMING;
  const silk = mix(ink.beam, ink.sheen, 0.5);
  for (const gone of state.reeling) {
    const p = clamp01((now - gone.left) / T.reel);
    const e = p * p;
    const end = { x: lerp(gone.at.x, origin.x, e), y: lerp(gone.at.y, origin.y, e) };
    const d = Math.hypot(gone.at.x - origin.x, gone.at.y - origin.y);
    const slack = (gone.id % 2 === 0 ? 1 : -1) * Math.sin(Math.PI * Math.min(1, p * 1.6)) * 0.14 * d * (1 - e);
    glowStroke(ctx, strandPath(origin, end, slack), ink.beam, 1.1, 4, 0.85 * (1 - p), 0.2 * (1 - p));
  }
  const hold = state.hold.hold;
  const at = hold && spot(scene, hold.id);
  if (!hold || !at) return state.reeling.length > 0;
  const to = lineEnd(scene, hold.id, at, origin);
  let twanging = false;
  const { phase, p, since } = holdPhase(hold, now);
  const d = Math.hypot(to.x - origin.x, to.y - origin.y);
  const side = hold.id % 2 === 0 ? 1 : -1;
  ctx.save();
  if (phase === "lay") {
    // Laid out: the line runs out from the mouth with a bright head, a little slack.
    const e = travelEase(p);
    const tip = { x: origin.x + (to.x - origin.x) * e, y: origin.y + (to.y - origin.y) * e };
    glowStroke(ctx, strandPath(origin, tip, side * SLACK * d * e), silk, 0.9, 5, 0.9, 0.25);
    glowDot(ctx, tip.x, tip.y, 1.8, ink.sheen, ink.shade, 6, 0.95);
  } else if (phase === "reach") {
    // Reaching: the line draws its slack in, flickering.
    glowStroke(ctx, strandPath(origin, to, side * SLACK * d * (1 - easeCubicOut(p))), silk, 0.9, 5, 0.75 + 0.25 * random(), 0.25);
  } else {
    // Snapped taut with a flash, twanging and dying away; then held, energised.
    const snapped = since - T.lay - T.reach;
    const flash = phase === "snap" ? 1 - p : 0;
    const amp = scene.reduced ? 0 : TWANG * Math.exp(-snapped / TWANG_TAU);
    twanging = amp >= TWANG_STILL;
    energised(ctx, ink, now, state.lively, origin, to, twangPath(origin, to, amp, (2 * Math.PI * TWANG_HZ * snapped) / 1000), flash);
  }
  ctx.restore();
  return state.reeling.length > 0 || phase !== "held" || twanging;
}

/** How bright the web's rank rings are at the least, whatever the Web strength: as plain as the dashed guide rings they stand in for, so the bands keep their meaning with the web gone. */
export const RANK_FLOOR = 0.14;

/** How wide a rank ring's label is, px a character (orbits.css: 9.5px monospace, letter-spaced 0.2em), and how far its ring stays clear of it each side and above and below. */
const LABEL_CHAR = 9.5 * 0.8;
const LABEL_CLEAR = { x: 5, y: 6 };

/**
 * Where the web's rank rings' labels sit (Orbits draws them, on
 * the middle of the thread across each ring's top), as boxes the threads keep
 * clear of, relative to the sun: reaching up as far as a sagging thread rises
 * from its middle across the label's width, so it never runs into the label.
 */
export function labelBoxes(shape: WebShape, k: number): Array<{ x: number; y: number; width: number; height: number }> {
  const half = Math.sin(Math.PI / shape.spokes.length);
  return shape.rings.flatMap((ring) => {
    if (ring.label === null) return [];
    const width = ring.label.length * LABEL_CHAR + 2 * LABEL_CLEAR.x;
    // The thread is a parabola, rising from its middle by its sag times (x / half its span)², the whole sag at a spoke.
    const rise = strandSag(shape, ring.r) * k * Math.min(1, (width / 2 / (ring.r * half * k || 1)) ** 2);
    return [{ x: -width / 2, y: -ringTop(shape, ring.r) * k - LABEL_CLEAR.y - rise, width, height: 2 * LABEL_CLEAR.y + rise }];
  });
}

/** The web's strands as paths, relative to the sun: its spokes, its rank rings, its thinner rings within the people and beyond them, and the clip that breaks them where a rank ring's label sits. */
interface Strands {
  spokes: Path2D;
  ranks: Path2D;
  within: Path2D;
  beyond: Path2D;
  /** The stage less the labels' boxes, to clip to with "evenodd". */
  clip: Path2D;
}

function strandsOf(scene: WebScene): Strands {
  const { shape, k } = scene;
  const clip = new Path2D();
  clip.rect(-scene.sun.x, -scene.sun.y, scene.width, scene.height);
  for (const box of labelBoxes(shape, k)) clip.rect(box.x, box.y, box.width, box.height);
  return {
    spokes: spokesPath(shape, k),
    ranks: ringsPath(shape, k, (ring) => ring.label !== null),
    within: ringsPath(shape, k, (ring) => ring.label === null && ring.r < shape.belt),
    beyond: ringsPath(shape, k, (ring) => ring.label === null && ring.r >= shape.belt),
    clip,
  };
}

/**
 * The web's chromatic split, relative to the sun: its spokes, rank rings and thinner rings within the people again,
 * faintly, in the split's two colours, `split` px to either side; each broken where a rank ring's label sits, which
 * stays put as they shift. As strong as the Web strength says, under the strands themselves (mainStrands).
 */
function splitStrands(ctx: Ctx, strands: Strands, ink: Ink, strength: number, split: number): void {
  ctx.save();
  ctx.clip(strands.clip, "evenodd");
  for (const [dx, colour] of [[-split, ink.split[0]], [split, ink.split[1]]] as const) {
    ctx.save();
    ctx.translate(dx, 0);
    glowStroke(ctx, strands.spokes, colour, 0.8, 0, 0.12 * strength);
    glowStroke(ctx, strands.ranks, colour, 0.8, 0, 0.12 * strength);
    glowStroke(ctx, strands.within, colour, 0.5, 0, 0.06 * strength);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * The web's strands, relative to the sun, as strong as the Web strength says (1 is as strong as the web is drawn at
 * all): its spokes, its thinner rings (fainter past the people) and its rank rings, the strongest, never fainter than
 * RANK_FLOOR, every strand broken where a rank ring's label sits.
 */
function mainStrands(ctx: Ctx, strands: Strands, ink: Ink, strength: number): void {
  ctx.save();
  ctx.clip(strands.clip, "evenodd");
  glowStroke(ctx, strands.spokes, ink.strand, 0.8, 0, 0.46 * strength);
  glowStroke(ctx, strands.within, ink.rings, 0.5, 0, 0.26 * strength);
  glowStroke(ctx, strands.beyond, ink.rings, 0.5, 0, 0.2 * strength);
  glowStroke(ctx, strands.ranks, ink.rings, 1, 4, Math.max(RANK_FLOOR, 0.62 * strength), 0.08 * strength);
  ctx.restore();
}

/** The strands' fade toward the edges, relative to the sun, so the people's part of the web stays the clearest. */
function edgeFade(ctx: Ctx, scene: WebScene, ink: Ink): void {
  const { width, height, sun, k, shape } = scene;
  const fade = ctx.createRadialGradient(0, 0, shape.belt * k * 1.05, 0, 0, Math.max(width, height) * 1.1);
  fade.addColorStop(0, rgba(ink.background, 0));
  fade.addColorStop(1, rgba(ink.background, 0.42));
  ctx.fillStyle = fade;
  ctx.fillRect(-sun.x, -sun.y, width, height);
}

/** The web relative to the sun: its chromatic split, `split` px to either side, under its strands, and their fade toward the edges. */
function web(ctx: Ctx, scene: WebScene, ink: Ink, strands: Strands, split: number): void {
  splitStrands(ctx, strands, ink, scene.webStrength, split);
  mainStrands(ctx, strands, ink, scene.webStrength);
  edgeFade(ctx, scene, ink);
}

/**
 * Halos under everyone drawn strongly, relative to the sun, someone to reach out to's in their colour, as far and as
 * bright as the Reach-out glow says, swelling past its halfway; while the Spider web boots (`t` ms in), everyone it
 * names locks in with a bracket as the scan reaches them, gone again within LOCK_FLASH_MS, well before the boot ends.
 * No bracket stays on anyone: the only lasting one is the hover's (hoverReticle). Says whether any halo drawn swells:
 * the one thing here that moves for as long as it is shown.
 */
function halos(ctx: Ctx, scene: WebScene, ink: Ink, now: number, t: number): boolean {
  const { sun, height, shape } = scene;
  const booted = t >= BOOT_MS;
  const reach = glowLook(scene.reachGlow);
  const swells = !scene.reduced && reach.pulse > 0;
  const swell = swells ? 1 + SWELL.reach * reach.pulse * pulseAt(now) : 1;
  let swelling = false;
  for (const person of scene.people) {
    const f = scene.frames.get(person.id);
    if (!f || f.opacity <= 0.01 || f.silent) continue;
    const strength = scene.strength(person.id);
    const p = spot(scene, person.id)!;
    const r = sized(scene, f);
    const mark = markOf(scene, person.id);
    if (!booted && scene.lockIn(person.id)) {
      const appear = appearAt({ angle: f.angle, r: f.r }, { cy: sun.y, height }, shape.belt);
      const since = t - appear.delay;
      if (since >= 0 && since < LOCK_FLASH_MS) {
        const q = clamp01(since / 280);
        const e = easeOutBack(q);
        glowStroke(ctx, bracketPath(p, lerp(40, mark.wide + 8, e), 5, (1 - q) * Math.PI / 2, lerp(40, mark.tall + 8, e)), ink.accent, 1.2, 0, 1 - clamp01((since - 280) / 240));
      }
    }
    // A name in place of an icon has no halo: it would only cloud the name.
    if (mark.name) continue;
    // Their reach-out glow, but while someone is held only if the hold is about them (glowShown); else the plain halo everyone has.
    const shine = scene.glows(person.id) ? f.glow : 0;
    if (strength < 0.35 && shine < 0.05 && person.id !== scene.focusId) continue;
    swelling ||= swells && shine > 0.5;
    const a = f.opacity * scene.arrived(person.id);
    const glowing = shine * reach.reach * (shine > 0.5 ? swell : 1);
    drawHalo(ctx, p.x, p.y, r * 2.2 + 3 + 9 * glowing, shine > 0.5 ? person.colour : ink.beam, (0.22 + 0.3 * shine * reach.bright) * strength * a);
  }
  return swelling;
}

/**
 * The holes under every marker, relative to the sun, as one path: a disc of the ground's colour under each, so nothing
 * drawn under the SVG shows through an icon; none under a name in place of one, which the web runs behind, the name's
 * own dark outline keeping it readable (the user's ask: names have no card).
 */
function holesOf(scene: WebScene): Path2D {
  const path = new Path2D();
  for (const person of scene.people) {
    const f = scene.frames.get(person.id);
    if (!f || f.opacity <= 0.01) continue;
    if (scene.names?.has(person.id)) continue;
    const p = spot(scene, person.id)!;
    const r = sized(scene, f) + 0.6;
    path.moveTo(p.x + r, p.y);
    path.arc(p.x, p.y, r, 0, Math.PI * 2);
  }
  return path;
}

/**
 * A picture of the stage kept off the page between frames: its canvas, the values it was last painted from, and how
 * many times it has been painted (for the tests, which check it is painted again only when it must be).
 */
export interface Kept {
  canvas: HTMLCanvasElement | null;
  from: readonly unknown[];
  made: number;
}

/**
 * What of the drawing under the SVG holds still, kept between frames: the ground (its colour, grid and scanlines),
 * which nothing on the map changes; and, once the Spider web has booted, the whole web on that ground (the haze, the
 * split, the strands and their fade), which a hover leaves alone and only a zoom, a pan or one of the web's own
 * settings changes.
 */
export interface StillWeb {
  ground: Kept;
  web: Kept;
}

export function newStillWeb(): StillWeb {
  return { ground: { canvas: null, from: [], made: 0 }, web: { canvas: null, from: [], made: 0 } };
}

/**
 * `kept`'s picture of the stage at `dpr` device pixels a CSS pixel: as it is, or painted again (by `paint`, on a
 * cleared context in CSS pixels) when the stage's size, `dpr` or one of the values it is painted `from` is no longer
 * what it was last painted from. So whatever changes none of them, a hover among them, paints nothing.
 */
function picture(kept: Kept, scene: WebScene, dpr: number, from: readonly unknown[], paint: (ctx: Ctx) => void): HTMLCanvasElement {
  const key = [scene.width, scene.height, dpr, ...from];
  if (!kept.canvas || key.length !== kept.from.length || key.some((value, i) => !Object.is(value, kept.from[i]))) {
    const canvas = (kept.canvas ??= document.createElement("canvas"));
    const [w, h] = [Math.round(scene.width * dpr), Math.round(scene.height * dpr)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, scene.width, scene.height);
      ctx.save();
      paint(ctx);
      ctx.restore();
    }
    kept.from = key;
    kept.made++;
  }
  return kept.canvas;
}

/** Copies a kept picture onto the stage, pixel for pixel, whatever `ctx` is scaled or moved by (within any clip it has). */
function copy(ctx: Ctx, kept: HTMLCanvasElement): void {
  // (A canvas with no width or height, a stage not yet measured, cannot be drawn.)
  if (kept.width === 0 || kept.height === 0) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(kept, 0, 0);
  ctx.restore();
}

/** The ground: its colour over the whole stage, a fine grid, and scanlines. */
function ground(ctx: Ctx, scene: WebScene, ink: Ink): void {
  const { width, height } = scene;
  ctx.fillStyle = ink.background;
  ctx.fillRect(0, 0, width, height);
  const grid = tiled(ctx, 40, (c) => {
    c.strokeStyle = ink.grid;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0.5, 0);
    c.lineTo(0.5, 40);
    c.moveTo(0, 0.5);
    c.lineTo(40, 0.5);
    c.stroke();
  });
  if (grid) {
    ctx.fillStyle = grid;
    ctx.fillRect(0, 0, width, height);
  }
  const scanlines = tiled(ctx, 3, (c) => {
    c.fillStyle = rgba(ink.shade, 0.22);
    c.fillRect(0, 0, 3, 1);
  });
  if (scanlines) {
    ctx.fillStyle = scanlines;
    ctx.fillRect(0, 0, width, height);
  }
}

/** The haze over the ground: clear round the sun, darker toward the edges. */
function haze(ctx: Ctx, scene: WebScene, ink: Ink): void {
  const { width, height, sun } = scene;
  const fade = ctx.createRadialGradient(sun.x, sun.y, Math.min(width, height) * 0.25, sun.x, sun.y, Math.max(width, height) * 0.8);
  fade.addColorStop(0, ink.haze[0]);
  fade.addColorStop(1, ink.haze[1]);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
}

/**
 * The web as it boots, `t` ms in, on the ground (`floor`, its kept picture): a flicker, then a scan line from the top
 * of the stage to the bottom that the web materialises behind, its split wide and jumping, with static under the line.
 */
function bootingWeb(ctx: Ctx, scene: WebScene, ink: Ink, floor: HTMLCanvasElement, t: number, random: () => number): void {
  const { width, height, sun } = scene;
  copy(ctx, floor);
  haze(ctx, scene, ink);
  if (t < 220 && Math.floor(t / 40) % 2 === 0) {
    ctx.fillStyle = rgba(ink.beam, 0.06);
    ctx.fillRect(0, 0, width, height);
  }
  const scanShare = clamp01((t - SCAN.from) / SCAN.length);
  const scanY = -sun.y + height * scanShare;
  ctx.save();
  aboutSun(ctx, scene);
  // The web as far as the scan has reached.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-sun.x, -sun.y, width, Math.max(0, scanY + sun.y));
  ctx.clip();
  web(ctx, scene, ink, strandsOf(scene), 3 + 6 * random());
  ctx.restore();
  // The scan line, with static under it.
  if (scanShare > 0 && scanShare < 1) {
    glowStroke(ctx, strandPath({ x: -sun.x, y: scanY }, { x: width - sun.x, y: scanY }), ink.scan, 1.2, 10, 0.9, 0.35);
    for (let i = 0; i < 12; i++) {
      const y = scanY + 2 + random() * 24;
      const x = -sun.x + random() * width;
      glowStroke(ctx, strandPath({ x, y }, { x: x + 10 + random() * 60, y }), ink.scan, 1, 0, 0.5 * random());
    }
  }
  ctx.restore();
}

/**
 * The Spider web, drawn: see the file's head. `dpr` is how many device pixels the canvas has to a CSS pixel, which the
 * kept pictures are painted at. While the Spider web boots, the web is drawn afresh each frame on the ground's picture;
 * once it has booted, the whole web is one picture, copied in, and a frame draws over it only what a hover or a move
 * can change: the halos, the spider and, over it, the holes and the fade under the header.
 *
 * Says whether anything it drew is still moving, so another frame is wanted: the boot, the web's liveliness (LIVELY),
 * the spider on its way somewhere, a halo that swells. Never under reduced motion, where nothing moves and the web is
 * drawn whole at once, as booted, even when it is turned on while the web boots.
 */
export function drawWeb(ctx: Ctx, drawn: Drawn, scene: WebScene, motion: WebMotion, now: number, state: LookState, dpr = 1): boolean {
  const { sun, k } = scene;
  const ink = webTheme(drawn, scene.colour).ink;
  const t = motion.bootStart === null || scene.reduced ? Infinity : now - motion.bootStart;
  const booted = t >= BOOT_MS;
  // The map has changed if this scene has not been drawn before, or a stir was asked for: the web is lively from now, for a while.
  if (state.seen !== scene) {
    state.seen = scene;
    state.stirred = now;
  }
  if (state.stirAsked) {
    state.stirAsked = false;
    state.stirred = now;
    // Its next act due now, on its own clock (spiderPose): begun this frame if it is at rest.
    if (state.rig) state.rig.idleAt = Math.min(state.rig.idleAt, state.clock);
  }
  state.lively = scene.reduced ? 0 : clamp01((state.stirred + LIVELY.stay + LIVELY.ease - now) / LIVELY.ease);

  const floor = picture(state.still.ground, scene, dpr, [ink], (c) => ground(c, scene, ink));
  if (booted) {
    const split = scene.reduced ? 0 : SPLIT;
    copy(ctx, picture(state.still.web, scene, dpr, [ink, sun.x, sun.y, k, scene.shape, scene.webStrength, split], (c) => {
      copy(c, floor);
      haze(c, scene, ink);
      aboutSun(c, scene);
      web(c, scene, ink, strandsOf(scene), split);
    }));
  } else bootingWeb(ctx, scene, ink, floor, t, flicker(now, 50));

  ctx.save();
  aboutSun(ctx, scene);
  const swelling = halos(ctx, scene, ink, now, t);
  // The hold on whoever is selected, and the beam to and reticle on whoever is hovered, moved on (webHold.ts), and whoever is looked at:
  // selected, else hovered.
  const onMap = (id: number | null) => (id !== null && spot(scene, id) ? id : null);
  const looks = { hoverId: onMap(scene.hoverId), heldId: onMap(scene.heldId) };
  const gone = stepHold(state.hold, now, { ...looks, reduced: scene.reduced });
  const looked = lookedAt(looks);
  const focus = looked === null ? null : spot(scene, looked);
  // The spider at the hub, fading in as the Spider web boots: a small body on legs standing wide, a little past the closest orbit, unzoomed,
  // and growing with the zoom, slower than the people spread, so it can be looked at closely and never reaches them.
  const size = scene.inner * 0.7;
  const grow = spiderGrowth(k);
  const spider = spiderPose(scene, now, state, size, focus, looks.heldId !== null);
  const spiderInk: SpiderInk = { line: ink.strand, accent: ink.accent, beam: ink.beam, eye: ink.eye, dark: ink.dark, sheen: ink.sheen, shade: ink.shade };
  ctx.save();
  ctx.scale(grow, grow);
  ctx.globalAlpha = booted ? 1 : clamp01((t - 200) / 500);
  drawSpider(ctx, spider.rig, size, spider.eyes, spiderInk, spider.at, { lively: state.lively, px: grow, shadow: scene.shadow });
  ctx.restore();
  // The hold comes from the spider's mouth, the hover's beam from its eyes.
  const from = (on: BeamFrom) => {
    const at = beamOrigin(spider.rig, size, on);
    return { x: at.x * grow, y: at.y * grow };
  };
  state.origin = { mouth: from("mouth"), eyes: from("eyes") };
  letGo(scene, state, now, gone);
  // A hole of the ground's colour under every marker, over the spider too (holesOf).
  ctx.fillStyle = ink.background;
  ctx.fill(holesOf(scene));
  ctx.restore();
  headerFade(ctx, scene, ink.background);
  return !scene.reduced && (!booted || state.lively > 0 || spider.moving || swelling);
}

/**
 * What is drawn over the SVG, above everything (drawWeb must have drawn this
 * frame first): the beam to whoever is hovered, from the eyes, and the
 * reticle on them, then over them the hold on whoever is selected, from the
 * mouth; and beams breaking up, reticles springing off and holds reeling in
 * once let go of. Says whether any of them is still playing out, so another
 * frame is wanted (the light on a line held is the web's liveliness, which
 * drawWeb answers for).
 */
export function drawWebOver(ctx: Ctx, drawn: Drawn, scene: WebScene, now: number, state: LookState): boolean {
  ctx.clearRect(0, 0, scene.width, scene.height);
  const ink = webTheme(drawn, scene.colour).ink;
  const random = flicker(now, 50);
  const beam = state.hold.beam;
  ctx.save();
  aboutSun(ctx, scene);
  const beamAt = beam && spot(scene, beam.id);
  const firing = hoverBeam(ctx, scene, ink, state, now, beamAt && lineEnd(scene, beam.id, beamAt, state.origin.eyes), state.origin.eyes, random);
  const marking = hoverReticle(ctx, scene, ink, state, now);
  const holding = holdLine(ctx, scene, ink, state, now, state.origin.mouth, random);
  ctx.restore();
  return firing || marking || holding;
}
