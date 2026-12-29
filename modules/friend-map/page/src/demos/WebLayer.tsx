// The canvases round Orbits' SVG on the Spider web view: one under it, with the
// ground, the web, the halos, the spider and its threads, and one over it,
// with the beam and reticle of whoever is looked at, hovered or selected,
// above everything (webLook.ts draws both, from the latest scene Orbits gave
// it and from what is in motion: the throws and the boot,
// webChoreography.ts; what of the web holds still it keeps as pictures off the
// page, and copies in). The SVG goes between them, as
// this component's child. Canvas 2D, not SVG, so a thousand strands and a few
// dozen moving threads cost one path stroke each, with nothing in the
// DOM to re-lay-out: the SVG keeps the people, their identicons, names and
// everything the pointer touches, exactly as Orbits draws them.
//
// They are drawn on change, never in a standing loop (framesOnDemand.ts): a
// frame is asked for whenever Orbits gives a new scene or the skin changes,
// when the page shows again, and when the screen's pixel ratio changes; and
// the drawing says, each frame, whether anything is still moving (the boot,
// a beam, the spider, the web's liveliness), which gets it the next frame. So
// the web animates only while something moves, and a map nothing is happening
// to is a still picture that costs nothing; but for a stir now and then (the
// captain, 8 December 2026, of the spider at rest: "Yeah, if it's cheap, do
// it"): about a minute after the map last changed, and about every minute
// after, while it is shown, the web wakes as a change wakes it (webLook.ts's
// stirWeb), for a few seconds, and the spider does one thing of its own
// (stirsNowAndThen, STIR). Under reduced motion nothing
// moves at all, and nothing stirs: each change is drawn once, afresh. The spider
// faces a way chosen once when the Spider web loads (startHeading: at random, unless
// the address says), so it starts there in motion and stays there when still.
// Both are drawn in the skin's palette (useDrawn, drawnColours.ts), handed to
// the drawing; a change of skin mounts this afresh.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDrawn, type Drawn } from "./drawnColours.ts";
import { framesOnDemand, type Frames } from "./framesOnDemand.ts";
import { presetOf } from "./webColour.ts";
import { drawWeb, drawWebOver, newLookState, newStillWeb, startHeading, stirWeb, type LookState, type WebMotion, type WebScene } from "./webLook.ts";

/** The most pixels per CSS pixel the canvases are drawn at: sharp on a Retina screen, no more work than that. */
const MAX_DPR = 2;

/** How long a web left alone rests before it stirs, ms: `rest` and up to `spread` more at random, so about a minute, never on the dot. */
export const STIR = { rest: 50_000, spread: 20_000 };

/** A web's stirs now and then: `rest` starts its wait afresh (the map changed, the page was shown), `stop` drops it. */
export interface Stirs {
  rest(): void;
  stop(): void;
}

/**
 * Calls `stir` once a web left alone has rested STIR, and again after each such rest, for as long as nothing restarts
 * the wait (`rest`); never while the page is hidden, where a wait shown again starts afresh, nor while `still` (reduced
 * motion) says it moves not at all. No React here.
 */
export function stirsNowAndThen(stir: () => void, still: () => boolean, random: () => number = Math.random): Stirs {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(waiting);
    waiting = undefined;
  };
  const rest = () => {
    stop();
    if (document.hidden || still()) return;
    waiting = setTimeout(() => {
      stir();
      rest();
    }, STIR.rest + random() * STIR.spread);
  };
  return { rest, stop };
}

export function WebLayer({ scene, motion, children }: { scene: WebScene; motion: { current: WebMotion }; children: ReactNode }) {
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const drawn = useDrawn();
  const latest = useRef({ scene, drawn });
  latest.current = { scene, drawn };
  const { width, height, colour } = scene;
  // What the drawing keeps between frames (webLook.ts): the spider, its lines, and the pictures of what holds still.
  const [look] = useState(() => newLookState(startHeading(globalThis.location?.search ?? "", Math.random)));
  const frames = useRef<Frames | null>(null);
  const stirs = useRef<Stirs | null>(null);

  useEffect(() => {
    const [a, b] = [under.current, over.current];
    if (!a || !b) return;
    const on = framesOnDemand((now) => draw(a, b, latest.current.drawn, latest.current.scene, motion.current, now, look));
    frames.current = on;
    // Left alone, it stirs now and then; hidden, it waits for nothing, and shown again it is drawn, and waits afresh.
    const stirring = stirsNowAndThen(() => {
      stirWeb(look);
      on.wake();
    }, () => latest.current.scene.reduced);
    stirs.current = stirring;
    const shown = () => {
      on.wake();
      stirring.rest();
    };
    document.addEventListener("visibilitychange", shown);
    // The screen's pixel ratio (the window moved to another screen, the page zoomed) is watched one value at a time:
    // each change asks for a drawing at the new ratio, and watches that one.
    let ratio: MediaQueryList | undefined;
    const rewatch = () => {
      ratio?.removeEventListener("change", rewatch);
      ratio = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);
      ratio?.addEventListener("change", rewatch);
      on.wake();
    };
    rewatch();
    // A canvas the browser lost and has given back is blank, and so may every picture kept off the page be: paint them all again.
    const restored = () => {
      look.still = newStillWeb();
      on.wake();
    };
    for (const canvas of [a, b]) canvas.addEventListener("contextrestored", restored);
    return () => {
      on.stop();
      stirring.stop();
      frames.current = null;
      stirs.current = null;
      document.removeEventListener("visibilitychange", shown);
      ratio?.removeEventListener("change", rewatch);
      for (const canvas of [a, b]) canvas.removeEventListener("contextrestored", restored);
    };
  }, [motion, look]);

  // Whatever Orbits or the skin has changed is drawn at the next frame, and the web's rest before it stirs starts afresh.
  useEffect(() => {
    frames.current?.wake();
    stirs.current?.rest();
  }, [scene, drawn]);

  return (
    <>
      <canvas ref={under} className={`orbits-web orbits-web--under orbits-web--${presetOf(colour)}`} style={{ width, height }} aria-hidden />
      {children}
      <canvas ref={over} className={`orbits-web orbits-web--over orbits-web--${presetOf(colour)}`} style={{ width, height }} aria-hidden />
    </>
  );
}

function fit(canvas: HTMLCanvasElement, scene: WebScene, dpr: number): CanvasRenderingContext2D | null {
  const w = Math.round(scene.width * dpr);
  const h = Math.round(scene.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Draws both canvases at `now`, and says whether anything drawn is still moving. Under reduced motion each drawing
 * begins afresh, keeping only the pictures of what holds still: the spider as it first stood, turned to whoever is
 * looked at, and every line simply there.
 */
function draw(under: HTMLCanvasElement, over: HTMLCanvasElement, drawn: Drawn, scene: WebScene, motion: WebMotion, now: number, look: LookState): boolean {
  const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
  const a = fit(under, scene, dpr);
  const b = fit(over, scene, dpr);
  if (!a || !b) return false;
  const state = scene.reduced ? newLookState(look.heading, look.still) : look;
  // Both are drawn, whichever answers first: the canvas over the SVG draws from what the one under it worked out.
  const moving = drawWeb(a, drawn, scene, motion, now, state, dpr);
  return drawWebOver(b, drawn, scene, now, state) || moving;
}
