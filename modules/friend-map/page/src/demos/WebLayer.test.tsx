// @vitest-environment jsdom
// The Spider web's canvases (WebLayer.tsx) in a page, on animation frames this test hands out and contexts that draw
// nothing: they are drawn when the scene changes and for as long as something moves, and not otherwise. They were
// drawn every frame for as long as the page was open, which is what the page cost while nobody touched it. Left alone,
// the web stirs about once a minute for a few seconds (STIR), never while hidden or under reduced motion.

import { installSkin, OnSkin } from "../../../testing/drawn.tsx";
import { act, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { BlankPath, blankContext, sceneOf } from "../../../testing/webScene.ts";
import { STIR, WebLayer } from "./WebLayer.tsx";
import { LIVELY, type WebScene } from "./webLook.ts";

let remove: () => void = () => {};
beforeAll(() => {
  remove = installSkin();
});
afterAll(() => remove());

/** The frames asked for and not yet run, and every call made on any canvas, on the page or off it. */
let asked = new Map<number, FrameRequestCallback>();
let handles = 0;
let drawn: string[] = [];

/** Runs the frames asked for, at `now`; says how many there were. */
function frame(now: number): number {
  const due = [...asked.values()];
  asked.clear();
  act(() => due.forEach((callback) => callback(now)));
  return due.length;
}

/** Frames every 16 ms from `from` until none is asked for: how many were drawn, and when the last one was. */
function untilStill(from: number): { frames: number; last: number } {
  let [frames, now] = [0, from];
  for (; asked.size > 0 && frames < 5000; now += 16) frames += frame(now);
  return { frames, last: now - 16 };
}

beforeEach(() => {
  asked = new Map();
  handles = 0;
  drawn = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    asked.set(++handles, callback);
    return handles;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => void asked.delete(handle));
  vi.stubGlobal("Path2D", BlankPath);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => blankContext(drawn)) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Booted: the boot is the tween's to start (useTween), and none is running here.
const MOTION = { current: { bootStart: null } };
/** The made-up scene at the usual Reach-out glow, where no halo swells. */
const scene = (hoverId: number | null = null, over: Partial<WebScene> = {}) => sceneOf("amber", hoverId, null, { reachGlow: 0, ...over });
const layer = (of: WebScene) => (
  <OnSkin>
    <WebLayer scene={of} motion={MOTION}>
      <svg />
    </WebLayer>
  </OnSkin>
);

test("it is drawn when it opens, goes on while the web is lively, then asks for no more frames and draws nothing", () => {
  render(layer(scene()));
  expect(asked.size).toBe(1);
  const { frames, last } = untilStill(0);
  expect(last).toBeGreaterThanOrEqual(LIVELY.stay + LIVELY.ease);
  expect(last).toBeLessThan(LIVELY.stay + LIVELY.ease + 6000);
  expect(frames).toBeGreaterThan(100);
  // Still: no frame waits, and whatever time passes nothing more is drawn.
  const calls = drawn.length;
  expect(calls).toBeGreaterThan(0);
  for (const later of [1000, 60_000]) expect(frame(last + later)).toBe(0);
  expect(drawn.length).toBe(calls);
});

test("a render that hands it the same scene draws nothing; a new scene is drawn, and its motion plays out", () => {
  const one = scene();
  const { rerender } = render(layer(one));
  const { last } = untilStill(0);
  const calls = drawn.length;
  rerender(layer(one));
  expect(asked.size).toBe(0);
  expect(drawn.length).toBe(calls);
  // Someone hovered: a new scene.
  rerender(layer(scene(1)));
  expect(asked.size).toBe(1);
  const again = untilStill(last + 5000);
  expect(again.frames).toBeGreaterThan(100);
  expect(drawn.length).toBeGreaterThan(calls);
  expect(asked.size).toBe(0);
});

test("the pictures kept of what holds still are painted when it opens and not again for a hover", () => {
  // The ground's painting is the only one that makes patterns: its grid and its scanlines.
  const patterns = () => drawn.filter((call) => call === "createPattern").length;
  const { rerender } = render(layer(scene()));
  const { last } = untilStill(0);
  expect(patterns()).toBe(2);
  rerender(layer(scene(1)));
  untilStill(last + 1000);
  expect(patterns()).toBe(2);
});

test("under reduced motion each change is drawn once", () => {
  const { rerender } = render(layer(scene(null, { reduced: true })));
  expect(untilStill(0).frames).toBe(1);
  rerender(layer(scene(1, { reduced: true })));
  expect(untilStill(100).frames).toBe(1);
});

test("shown again after being hidden, it is drawn again", () => {
  render(layer(scene()));
  const { last } = untilStill(0);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  expect(asked.size).toBe(1);
  // Nothing has changed, so once is enough.
  expect(untilStill(last + 60_000).frames).toBe(1);
});

test("a canvas the browser lost and gave back is drawn again, and the pictures kept are painted afresh", () => {
  const patterns = () => drawn.filter((call) => call === "createPattern").length;
  const { container } = render(layer(scene()));
  const { last } = untilStill(0);
  expect(patterns()).toBe(2);
  act(() => void container.querySelector("canvas.orbits-web--under")!.dispatchEvent(new Event("contextrestored")));
  expect(asked.size).toBe(1);
  untilStill(last + 60_000);
  expect(patterns()).toBe(4);
});

describe("left alone, now and then a stir", () => {
  // Each rest drawn at the middle of its spread: a minute exactly.
  const REST = STIR.rest + STIR.spread / 2;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(Math, "random").mockReturnValue(0.5);
  });
  afterEach(() => vi.useRealTimers());
  /** Lets `ms` pass on the page's timers: whether a frame was asked for meanwhile. */
  const after = (ms: number) => {
    act(() => void vi.advanceTimersByTime(ms));
    return asked.size > 0;
  };

  test("about a minute after the map last changed it is lively for as long as a change makes it, then still again, and a minute or so later again", () => {
    render(layer(scene()));
    let { last } = untilStill(0);
    expect(REST).toBe(60_000);
    expect(after(REST - 1)).toBe(false);
    expect(after(1)).toBe(true);
    for (let stir = 0; stir < 2; stir++) {
      const from = last + 60_000;
      const stilled = untilStill(from);
      expect(stilled.last - from).toBeGreaterThanOrEqual(LIVELY.stay + LIVELY.ease);
      expect(stilled.last - from).toBeLessThan(LIVELY.stay + LIVELY.ease + 6000);
      last = stilled.last;
      expect(after(REST - 1)).toBe(false);
      expect(after(1)).toBe(true);
    }
  });

  test("a change starts its rest afresh", () => {
    const { rerender } = render(layer(scene()));
    const { last } = untilStill(0);
    expect(after(REST - 10_000)).toBe(false);
    rerender(layer(scene(1)));
    untilStill(last + 1000);
    expect(after(REST - 1)).toBe(false);
    expect(after(1)).toBe(true);
  });

  test("never while the page is hidden; shown again, its rest starts afresh", () => {
    render(layer(scene()));
    const { last } = untilStill(0);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(after(10 * (STIR.rest + STIR.spread))).toBe(false);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    untilStill(last + 1000);
    expect(after(REST - 1)).toBe(false);
    expect(after(1)).toBe(true);
  });

  test("never under reduced motion", () => {
    render(layer(scene(null, { reduced: true })));
    untilStill(0);
    expect(after(10 * (STIR.rest + STIR.spread))).toBe(false);
  });
});

test("taken off the page, it drops the frame it had asked for", () => {
  const { unmount } = render(layer(scene()));
  expect(asked.size).toBe(1);
  unmount();
  expect(asked.size).toBe(0);
});
