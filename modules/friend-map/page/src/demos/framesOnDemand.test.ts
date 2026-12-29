// @vitest-environment jsdom
// Frames on demand (framesOnDemand.ts), on animation frames this test hands out one at a time: nothing is drawn until
// asked, a drawing that says something is still moving gets the next frame, and one that says nothing is gets no more
// until it is asked again. The Spider web once drew every frame for as long as the page was open.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { framesOnDemand } from "./framesOnDemand.ts";

/** The frames asked for and not yet run, and whether the page is hidden. */
let asked = new Map<number, FrameRequestCallback>();
let handles = 0;
let hidden = false;

/** Runs the frames asked for, at `now`; says how many there were. */
function frame(now: number): number {
  const due = [...asked.values()];
  asked.clear();
  for (const callback of due) callback(now);
  return due.length;
}

beforeEach(() => {
  asked = new Map();
  handles = 0;
  hidden = false;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    asked.set(++handles, callback);
    return handles;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => void asked.delete(handle));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("nothing is drawn until a frame is asked for, and then once, however often it is asked", () => {
  const drawn: number[] = [];
  const frames = framesOnDemand((now) => (drawn.push(now), false));
  expect(frame(10)).toBe(0);
  frames.wake();
  frames.wake();
  frames.wake();
  expect(asked.size).toBe(1);
  frame(20);
  expect(drawn).toEqual([20]);
});

test("it is drawn each frame while something moves, and stops by itself once nothing does", () => {
  const drawn: number[] = [];
  // Something moves until the clock reads 50.
  const frames = framesOnDemand((now) => (drawn.push(now), now < 50));
  frames.wake();
  for (let now = 10; now <= 200; now += 10) frame(now);
  expect(drawn).toEqual([10, 20, 30, 40, 50]);
  expect(asked.size).toBe(0);
});

test("once still, the next change starts it again", () => {
  const drawn: number[] = [];
  let until = 30;
  const frames = framesOnDemand((now) => (drawn.push(now), now < until));
  frames.wake();
  for (let now = 10; now <= 100; now += 10) frame(now);
  expect(drawn).toEqual([10, 20, 30]);
  until = 130;
  frames.wake();
  for (let now = 110; now <= 200; now += 10) frame(now);
  expect(drawn).toEqual([10, 20, 30, 110, 120, 130]);
});

test("asked again from inside the drawing, it gets the one frame it would have had anyway", () => {
  let calls = 0;
  const frames = framesOnDemand(() => {
    frames.wake();
    return ++calls < 3;
  });
  frames.wake();
  frame(10);
  expect(asked.size).toBe(1);
});

test("no frame is asked for while the page is hidden; asked again once it shows, it is drawn", () => {
  const drawn: number[] = [];
  const frames = framesOnDemand((now) => (drawn.push(now), false));
  hidden = true;
  frames.wake();
  expect(asked.size).toBe(0);
  hidden = false;
  frames.wake();
  frame(10);
  expect(drawn).toEqual([10]);
});

test("a drawing in motion as the page is hidden asks for no more frames until it shows again", () => {
  const drawn: number[] = [];
  const frames = framesOnDemand((now) => (drawn.push(now), true));
  frames.wake();
  frame(10);
  hidden = true;
  frame(20);
  expect(asked.size).toBe(0);
  hidden = false;
  frames.wake();
  frame(30);
  expect(drawn).toEqual([10, 20, 30]);
});

test("stop drops the frame asked for", () => {
  const drawn: number[] = [];
  const frames = framesOnDemand((now) => (drawn.push(now), true));
  frames.wake();
  frames.stop();
  expect(frame(10)).toBe(0);
  expect(drawn).toEqual([]);
});
