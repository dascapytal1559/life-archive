// A small made-up scene for the Spider web's drawing (page/src/demos/webLook.ts), and a 2D context that draws nothing,
// for its tests: jsdom has neither a canvas to draw on nor a Path2D. Tests alone import it.

import type { Frame } from "../page/src/demos/orbitsSky.ts";
import type { WebColour } from "../page/src/demos/webColour.ts";
import { webShape } from "../page/src/demos/webGeometry.ts";
import type { WebScene } from "../page/src/demos/webLook.ts";

// Four made-up people round the sun, one to reach out to (their halo in their colour), one drawn as their name in place
// of their icon, one silent on the belt; a web of twelve spokes and two rank rings.
export const SHAPE = webShape({ inner: 30, outer: 110, count: 4, far: 420, spokes: 12, ranks: [{ r: 60, label: "TOP 5" }, { r: 100, label: "TOP 10" }], curve: 0.5 });
export const FRAMES = new Map<number, Frame>([
  [1, { angle: -0.6, r: 50, size: 6, glow: 0, opacity: 1, silent: false }],
  [2, { angle: 2.2, r: 80, size: 5, glow: 1, opacity: 1, silent: false }],
  [3, { angle: 1.0, r: 100, size: 4, glow: 0, opacity: 0.9, silent: false }],
  [4, { angle: 3.6, r: 118, size: 3, glow: 0, opacity: 1, silent: true }],
]);
export const PEOPLE = [{ id: 1, colour: "#a6da95" }, { id: 2, colour: "#f5a97f" }, { id: 3, colour: "#8bd5ca" }, { id: 4, colour: "#b7bdf8" }];

/** The scene in `colour`, with `hoverId` under the pointer and `heldId` selected; `over` changes anything else of it. */
export function sceneOf(colour: WebColour, hoverId: number | null, heldId: number | null, over: Partial<WebScene> = {}): WebScene {
  return {
    colour, webStrength: 0.8, reachGlow: 1, shadow: true, width: 400, height: 320, top: 60, sun: { x: 200, y: 180 }, k: 1.4,
    inner: 30, outer: 110, shape: SHAPE, frames: FRAMES, people: PEOPLE, strength: (id) => (id === 3 ? 0.3 : 0.9), arrived: () => 1,
    lockIn: (id) => id <= 2, focusId: heldId, linked: new Set(), glows: () => true, hoverId, heldId, reduced: false,
    names: new Map([[3, { wide: 44, tall: 13 }]]),
    ...over,
  };
}

/** A path that does nothing, to stand in for Path2D (vi.stubGlobal("Path2D", BlankPath)). */
export function BlankPath(): object {
  return new Proxy({}, { get: () => () => {} });
}

/**
 * A 2D context that draws nothing and keeps, in `drawn`, the name of every method called on it, in order (a
 * `fillRect`, a `stroke`, a `drawImage`, a `createPattern`): enough to say whether a canvas was drawn on, and how.
 */
export function blankContext(drawn: string[] = []): CanvasRenderingContext2D {
  const kept: Record<string | symbol, unknown> = {};
  return new Proxy(kept, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {
        if (typeof prop === "string") drawn.push(prop);
        // What the drawing goes on to use: a gradient to add stops to, a pattern to fill with.
        return prop === "createLinearGradient" || prop === "createRadialGradient" ? { addColorStop: () => {} } : prop === "createPattern" ? {} : undefined;
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}
