// @vitest-environment jsdom
// The Spider web holding still (webLook.ts), on contexts that draw nothing: what of it is kept as pictures is painted
// again only when a value it is painted from changes, never for a hover; and the drawing says, each frame, whether
// anything is still moving, which is all that keeps it being drawn (WebLayer.tsx), so a map left alone comes to rest
// and stays a still picture until it changes. Before, the web's picture was painted again on every hover, zoom step
// and drag (it was kept by the scene, and Orbits made a new scene each time it drew), and both canvases were drawn
// every frame for as long as the page was open.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { skinDrawn } from "../../../testing/drawn.tsx";
import { BlankPath, blankContext, sceneOf } from "../../../testing/webScene.ts";
import { BOOT_MS } from "./webChoreography.ts";
import { drawWeb, drawWebOver, LIVELY, newLookState, stirWeb, UP, type LookState, type WebMotion, type WebScene } from "./webLook.ts";

const drawn = skinDrawn();
let under: string[] = [];
let over: string[] = [];

beforeEach(() => {
  under = [];
  over = [];
  vi.stubGlobal("Path2D", BlankPath);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => blankContext()) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The made-up scene at the usual Reach-out glow, where no halo swells (the fixture's own glows at the strongest, which swells for ever). */
const scene = (hoverId: number | null = null, heldId: number | null = null, over: Partial<WebScene> = {}) => sceneOf("amber", hoverId, heldId, { reachGlow: 0, ...over });

/** One frame of both canvases at `now`: whether anything drawn is still moving. */
function frame(state: LookState, of: WebScene, now: number, motion: WebMotion = { bootStart: null }): boolean {
  const moving = drawWeb(blankContext(under), drawn, of, motion, now, state, 2);
  return drawWebOver(blankContext(over), drawn, of, now, state) || moving;
}

/** Frames every 16 ms from `from` for as long as something moves, `most` ms at most: when the last one was drawn. */
function untilStill(state: LookState, of: WebScene, from: number, motion?: WebMotion, most = 60_000): number {
  let now = from;
  while (frame(state, of, now, motion) && now - from < most) now += 16;
  return now;
}

/** What the spider would begin of its own at once, its time having come already: none, when each is still to come. */
function waiting(state: LookState): string[] {
  const due: Array<[string, number | undefined]> = [["an idle act", state.rig?.idleAt], ["a leg's drift", state.rig?.driftAt], ["an act of its eyes", state.eyes.next]];
  return due.filter(([, at]) => at === undefined || at <= state.clock).map(([what]) => what);
}

describe("the pictures kept of what holds still", () => {
  it("are painted once, and not again for a hover, a hold or their letting go", () => {
    const state = newLookState(UP);
    const made = () => [state.still.ground.made, state.still.web.made];
    frame(state, scene(), 0);
    expect(made()).toEqual([1, 1]);
    // Each a new scene, as Orbits gives one whenever anything in it changes.
    for (const [now, hoverId, heldId] of [[100, 1, null], [200, 2, null], [300, 2, 2], [400, 1, 2], [500, null, null]] as const) frame(state, scene(hoverId, heldId), now);
    expect(made()).toEqual([1, 1]);
  });

  it("the web's is painted again for a zoom, a pan, a web setting or a new shape, the ground's only for a new size or colour", () => {
    const state = newLookState(UP);
    const made = () => [state.still.ground.made, state.still.web.made];
    const base = scene();
    frame(state, base, 0);
    frame(state, { ...base, k: 2 }, 16);
    expect(made()).toEqual([1, 2]);
    frame(state, { ...base, k: 2, sun: { x: 210, y: 180 } }, 32);
    expect(made()).toEqual([1, 3]);
    // The same place again, in a new object: nothing to paint.
    frame(state, { ...base, k: 2, sun: { x: 210, y: 180 } }, 48);
    expect(made()).toEqual([1, 3]);
    frame(state, { ...base, k: 2, sun: { x: 210, y: 180 }, webStrength: 0.5 }, 64);
    expect(made()).toEqual([1, 4]);
    frame(state, { ...base, width: 500 }, 80);
    expect(made()).toEqual([2, 5]);
    frame(state, sceneOf("#c0306a", null, null, { reachGlow: 0, width: 500 }), 96);
    expect(made()).toEqual([3, 6]);
  });

  it("are painted again at a new pixel ratio", () => {
    const state = newLookState(UP);
    const one = scene();
    drawWeb(blankContext(), drawn, one, { bootStart: null }, 0, state, 2);
    drawWeb(blankContext(), drawn, one, { bootStart: null }, 16, state, 1);
    expect([state.still.ground.made, state.still.web.made]).toEqual([2, 2]);
  });

  it("the web is not kept while it boots: it is drawn as far as the scan has reached, on the ground's picture", () => {
    const state = newLookState(UP);
    const one = scene();
    frame(state, one, 600, { bootStart: 0 });
    expect([state.still.ground.made, state.still.web.made]).toEqual([1, 0]);
    frame(state, one, BOOT_MS, { bootStart: 0 });
    expect([state.still.ground.made, state.still.web.made]).toEqual([1, 1]);
  });

  it("under reduced motion, turned on while the web boots, the whole web is drawn at once and no frame more is asked", () => {
    const state = newLookState(UP);
    const motion = { bootStart: 0 };
    frame(state, scene(), 300, motion);
    expect(state.still.web.made).toBe(0);
    expect(frame(state, scene(null, null, { reduced: true }), 600, motion)).toBe(false);
    expect(state.still.web.made).toBe(1);
  });

  it("once booted, a frame copies the web in: no fill of the whole stage, no pattern, no gradient but the header's fade", () => {
    const state = newLookState(UP);
    const one = scene();
    frame(state, one, 0);
    under = [];
    frame(state, one, 16);
    // The first thing drawn is the kept picture, and nothing is filled as a rectangle but the fade under the header.
    expect(under.find((call) => call === "drawImage" || call === "fillRect" || call === "stroke")).toBe("drawImage");
    expect(under.filter((call) => call === "fillRect")).toHaveLength(1);
    expect(under).not.toContain("createPattern");
  });
});

describe("whether anything is still moving", () => {
  it("the boot is, to its end, and the web goes on lively a while after the map last changed, then holds still", () => {
    const state = newLookState(UP);
    const one = scene();
    const motion = { bootStart: 0 };
    expect(frame(state, one, 16, motion)).toBe(true);
    expect(frame(state, one, BOOT_MS - 16, motion)).toBe(true);
    const stilled = untilStill(state, one, BOOT_MS, motion);
    // Lively from the scene's first frame (16) for LIVELY's length; then whatever the spider had begun plays out.
    expect(stilled).toBeGreaterThanOrEqual(16 + LIVELY.stay + LIVELY.ease);
    expect(stilled).toBeLessThan(16 + LIVELY.stay + LIVELY.ease + 6000);
    // And it stays still, however long it is left.
    for (const later of [1000, 60_000, 3_600_000]) expect(frame(state, one, stilled + later, motion)).toBe(false);
  });

  it("at rest the same scene is drawn the same, whenever it is drawn: nothing of it depends on the clock", () => {
    const state = newLookState(UP);
    const one = scene(1);
    const stilled = untilStill(state, one, 0);
    const calls = () => {
      under = [];
      over = [];
      return [under, over];
    };
    const [a, b] = [calls(), calls()];
    [under, over] = a;
    frame(state, one, stilled + 1000);
    [under, over] = b;
    frame(state, one, stilled + 777_777);
    expect(b).toEqual(a);
    expect(a[0].length).toBeGreaterThan(0);
  });

  it("a hover starts it again: the beam runs out, locks and is held energised, then holds still with the pointer still on them", () => {
    const state = newLookState(UP);
    const rest = untilStill(state, scene(), 0);
    const hovering = scene(1);
    const from = rest + 5000;
    expect(frame(state, hovering, from)).toBe(true);
    const stilled = untilStill(state, hovering, from + 16);
    expect(stilled - from).toBeGreaterThanOrEqual(LIVELY.stay + LIVELY.ease);
    expect(stilled - from).toBeLessThan(LIVELY.stay + LIVELY.ease + 6000);
    expect(state.hold.beam?.id).toBe(1);
    expect(frame(state, hovering, stilled + 60_000)).toBe(false);
  });

  it("a hold and its letting go each play out and end", () => {
    const state = newLookState(UP);
    const rest = untilStill(state, scene(), 0);
    const held = untilStill(state, scene(null, 2), rest + 1000);
    expect(state.hold.hold?.id).toBe(2);
    const free = scene();
    expect(frame(state, free, held + 1000)).toBe(true);
    expect(state.reeling).toHaveLength(1);
    const after = untilStill(state, free, held + 1016);
    expect(state.reeling).toHaveLength(0);
    expect(after - held).toBeLessThan(1000 + LIVELY.stay + LIVELY.ease + 6000);
  });

  it("a rest is no time at all to the spider: its own clock passes only as frames are drawn, so nothing has fallen due meanwhile", () => {
    const state = newLookState(UP);
    const stilled = untilStill(state, scene(), 0);
    const clock = state.clock;
    // Whatever it next does of its own is still to come.
    expect(waiting(state)).toEqual([]);
    // An hour later the map changes: the spider's clock moves on one frame, not an hour.
    frame(state, scene(), stilled + 3_600_000);
    expect(state.clock - clock).toBeLessThanOrEqual(64);
    expect(state.clock - clock).toBeGreaterThan(0);
  });

  it("what the spider would have begun while the web was not lively is passed over, not kept waiting for when it next is", () => {
    // A halo that swells keeps the web drawn, and the spider's clock running, long after the web has stopped being lively.
    const state = newLookState(UP);
    const glowing = sceneOf("amber", null, null);
    let began = 0;
    for (let now = 0; now <= 60_000; now += 16) {
      expect(frame(state, glowing, now)).toBe(true);
      if (now > LIVELY.stay + LIVELY.ease + 6000 && (state.rig?.idle || state.eyes.act || state.rig?.legs.some((leg) => leg.step))) began++;
    }
    expect(state.clock).toBeGreaterThan(59_000);
    expect(began).toBe(0);
    // So nothing begins the moment the map changes: each has its wait ahead of it yet.
    expect(waiting(state)).toEqual([]);
  });

  it("a stir makes it lively for as long as a change does, the spider beginning something of its own at once, then it holds still", () => {
    const state = newLookState(UP);
    const at = scene();
    const stilled = untilStill(state, at, 0);
    expect(waiting(state)).toEqual([]);
    stirWeb(state);
    const from = stilled + 60_000;
    expect(frame(state, at, from)).toBe(true);
    expect(state.rig?.idle).not.toBeNull();
    const after = untilStill(state, at, from + 16);
    expect(after - from).toBeGreaterThanOrEqual(LIVELY.stay + LIVELY.ease);
    expect(after - from).toBeLessThan(LIVELY.stay + LIVELY.ease + 6000);
    expect(frame(state, at, after + 60_000)).toBe(false);
  });

  it("a halo that swells keeps it moving for as long as it is shown, and none does at the usual glow", () => {
    const swelling = newLookState(UP);
    const glowing = sceneOf("amber", null, null);
    expect(glowing.reachGlow).toBe(1);
    frame(swelling, glowing, 0);
    expect(frame(swelling, glowing, 600_000)).toBe(true);
    const usual = newLookState(UP);
    const plain = scene();
    frame(usual, plain, 0);
    expect(frame(usual, plain, 600_000)).toBe(false);
  });

  it("under reduced motion nothing ever is", () => {
    for (const [now, hoverId, heldId] of [[0, null, null], [16, 1, null], [32, 1, 1], [48, null, null]] as const) {
      expect(frame(newLookState(UP), scene(hoverId, heldId, { reduced: true }), now)).toBe(false);
    }
  });
});
