// @vitest-environment jsdom
// The Cloud's drawing (cloud.ts) on the made-up library alone (fixtures/madeUp.ts, through the server's own index of it),
// with WebGL stood in for by a context that records what it is asked to draw with, so no picture is loaded, decoded or
// measured and no photo's own colour is read: its palette read from the skin's token files against what it drew before
// (within a byte's rounding), the palette reaching the drawing, nothing drawn before a palette, an idle Cloud asking for
// no frame (and the spin's wait a timer), the keyboard's photo ringed, brought into view and told to the page, and a
// month round the rings standing out past a busy day's stack.

import { installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { showMadeUp } from "../fixtures/madeUp.ts";
import { PhotoMemory } from "../server/memory.ts";
import { Cloud, CLOUD_COLOURS, CLOUD_NUMBERS, cloudPalette, type CloudEvents, type CloudPalette } from "./cloud.ts";
import type { Arrangement, LayoutInput } from "./layouts.ts";

const TOKEN_FILES = [join(import.meta.dirname, "photos.tokens.css")];
afterAll(installTokens(TOKEN_FILES));
const tokens = readTokens(TOKEN_FILES);
const paletteOf = (look: "light" | "dark"): CloudPalette => cloudPalette(tokens.colours(CLOUD_COLOURS, look), tokens.numbers(CLOUD_NUMBERS, look));

/** What the Cloud drew with before its colours were the skin's: cloud.ts's own floats, by day and at night. */
const BEFORE = {
  light: { ground: [1, 1, 1], ink: [0.06, 0.06, 0.06], inkMix: 0.08, guide: [0.7, 0.72, 0.75], land: [0.7, 0.73, 0.77], coast: [0.36, 0.41, 0.48], border: [0.52, 0.56, 0.62], sea: [0.89, 0.9, 0.92], plain: [0.5, 0.5, 0.5], glow: 0, corner: 0.26 },
  dark: { ground: [0, 0, 0], ink: [0.06, 0.06, 0.06], inkMix: 0, guide: [0.34, 0.37, 0.42], land: [0.3, 0.34, 0.4], coast: [0.62, 0.68, 0.76], border: [0.46, 0.51, 0.58], sea: [0.1, 0.11, 0.13], plain: [0.5, 0.5, 0.5], glow: 1, corner: 0.26 },
} as const;
/** A byte's rounding: a float of before against a token's byte. */
const BYTE = 0.5 / 255 + 1e-9;

test("the palette read from the token files is what the Cloud drew with before, by day and at night, within a byte's rounding", () => {
  for (const look of ["light", "dark"] as const) {
    const now = paletteOf(look), before = BEFORE[look];
    for (const key of Object.keys(before) as Array<keyof CloudPalette>) {
      const was = before[key], is = now[key];
      // The ink is not drawn at night (none of it mixed in), so its colour there is the console's text and need not match.
      if (key === "ink" && look === "dark") continue;
      if (typeof was === "number") expect(is, `${look} ${key}`).toBeCloseTo(was, 9);
      else (is as readonly number[]).forEach((v, c) => expect(Math.abs(v - was[c]!), `${look} ${key}[${c}]`).toBeLessThanOrEqual(BYTE));
    }
  }
  // The ground is the console's page exactly, and the tile's corner the near pictures' (13% of a width, 0.26 of a half).
  expect(paletteOf("light").ground).toEqual([1, 1, 1]);
  expect(paletteOf("dark").ground).toEqual([0, 0, 0]);
});

// ---- WebGL stood in for -----------------------------------------------------------------------------------------------

interface Call { readonly name: string; readonly args: readonly unknown[] }
/** A WebGL context that compiles anything and records every call made of it; a uniform's place is its name. */
function fakeGl(calls: Call[]): WebGLRenderingContext {
  const answers: Record<string, (...args: unknown[]) => unknown> = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (_program, name) => name,
    getAttribLocation: () => 0,
    createProgram: () => ({}),
    createShader: () => ({}),
    createBuffer: () => ({}),
    createTexture: () => ({}),
  };
  return new Proxy({} as WebGLRenderingContext, {
    get: (_, name: string) => {
      // Its constants, any number: the Cloud only passes them back.
      if (/^[A-Z0-9_]+$/.test(name)) return 1;
      return (...args: unknown[]) => { calls.push({ name, args }); return answers[name]?.(...args); };
    },
  });
}

let calls: Call[];
let frames: number;
let calm = false;
beforeEach(() => {
  calls = [];
  frames = 0;
  calm = false;
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout", "performance"] });
  const ask = window.requestAnimationFrame.bind(window);
  vi.stubGlobal("requestAnimationFrame", (done: FrameRequestCallback) => { frames++; return ask(done); });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" && calm, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((kind: string) => (kind === "webgl" ? fakeGl(calls) : null)) as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The made-up library's facts, its colours switched off (no photo's colour is ever handed to the Cloud here). */
function madeUpInput(count = 12): LayoutInput {
  const memory = new PhotoMemory();
  showMadeUp(memory, count, false, 1);
  const index = memory.index();
  return { taken: index.taken, zone: index.zone, lat: index.lat, lon: index.lon, placeName: index.place.map((at) => (at >= 0 ? index.places[at]! : null)), colours: null };
}

/** A Cloud on a stage 800 by 600, its events recorded. */
function made(view: Arrangement = "rings", pages: readonly string[] = [], input: LayoutInput = madeUpInput()) {
  const box = (tag: "div" | "canvas") => {
    const node = document.body.appendChild(document.createElement(tag));
    Object.defineProperty(node, "clientWidth", { value: 800 });
    Object.defineProperty(node, "clientHeight", { value: 600 });
    return node;
  };
  const surface = box("div"), canvas = box("canvas") as HTMLCanvasElement, labels = box("div"), near = box("div"), ring = box("div");
  const told = { chosen: [] as number[], pointed: [] as Array<[number, number, number]> };
  const events: CloudEvents = { chosen: (slot) => told.chosen.push(slot), hovered: () => {}, close: () => {}, pointed: (slot, x, y) => told.pointed.push([slot, x, y]) };
  const cloud = new Cloud({ surface, canvas, labels, near, ring }, { input, pages, thumb: () => "about:blank" }, events, view);
  return { cloud, ring, told, labels };
}

/** The frames for `ms` of the clock (16 ms each). */
const run = (ms: number) => vi.advanceTimersByTime(ms);
const named = (name: string) => calls.filter((call) => call.name === name);
const uniform = (name: string) => calls.filter((call) => call.args[0] === name).at(-1)?.args.slice(1);
const pending = () => vi.getTimerCount();

test("nothing is drawn before the palette comes, and no frame is asked for meanwhile", () => {
  made();
  run(500);
  expect(named("drawArrays")).toEqual([]);
  expect(named("clearColor")).toEqual([]);
  expect(pending()).toBe(0);
});

test("the palette reaches the drawing: the ground cleared to, each colour and number a uniform, one pass by day", () => {
  const { cloud } = made("globe");
  const day = paletteOf("light"), from = calls.length;
  cloud.setPalette(day);
  run(16);
  // By day, no glow: one pass of every particle (one frame drawn: nothing moves after it).
  expect(calls.slice(from).filter((call) => call.name === "drawArrays")).toHaveLength(1);
  expect(calls.slice(from).some((call) => call.args[0] === "uGlowPass" && call.args[1] === 1)).toBe(false);
  expect(named("clearColor").at(-1)!.args).toEqual([...day.ground, 1]);
  for (const [name, value] of [["uGround", day.ground], ["uInk", day.ink], ["uGuideColor", day.guide], ["uLandColor", day.land], ["uCoastColor", day.coast], ["uBorderColor", day.border], ["uSeaColor", day.sea], ["uPlainColor", day.plain]] as const) expect(uniform(name), name).toEqual([...value]);
  expect(uniform("uInkMix")).toEqual([0.08]);
  expect(uniform("uCorner")![0]).toBeCloseTo(0.26, 9);
  // Colours switched off: every photo the plain colour.
  expect(uniform("uNoColours")).toEqual([1]);
});

test("a new palette (the night's) is drawn with at once, with its glow pass first", () => {
  const { cloud } = made();
  cloud.setPalette(paletteOf("light"));
  run(48);
  const night = paletteOf("dark"), from = calls.length;
  cloud.setPalette(night);
  run(16);
  const since = calls.slice(from);
  expect(since.find((call) => call.name === "clearColor")!.args).toEqual([0, 0, 0, 1]);
  expect(since.filter((call) => call.args[0] === "uSeaColor").at(-1)!.args.slice(1)).toEqual([...night.sea]);
  // Each frame at night: the glow pass (added up), then the particles.
  const frame = since.slice(since.findIndex((call) => call.name === "clearColor"));
  const draws = frame.slice(0, frame.findIndex((call, i) => i > 0 && call.name === "clearColor") >>> 0).filter((call) => call.name === "drawArrays" || (call.name === "uniform1f" && call.args[0] === "uGlowPass"));
  expect(draws.map((call) => (call.name === "drawArrays" ? "draw" : `pass ${String(call.args[1])}`)).slice(0, 4)).toEqual(["pass 1", "draw", "pass 0", "draw"]);
  expect(since.filter((call) => call.args[0] === "uGlow").at(-1)!.args[1]).toBe(1);
});

test("the atlas pages still waiting for their pictures are painted in the palette's plain colour", () => {
  const { cloud } = made("rings", ["atlas-0"]);
  const from = calls.length;
  cloud.setPalette(paletteOf("dark"));
  const upload = calls.slice(from).find((call) => call.name === "texImage2D")!;
  expect([...(upload.args.at(-1) as Uint8Array)]).toEqual([128, 128, 128]);
});

test("at rest, with motion stilled, the Cloud asks for no frame; a change wakes it for as long as it moves", () => {
  calm = true;
  const { cloud } = made();
  cloud.setPalette(paletteOf("light"));
  run(5000);
  expect(pending()).toBe(0);
  const asked = frames, drawn = named("drawArrays").length;
  run(5000);
  expect(frames).toBe(asked);
  expect(named("drawArrays")).toHaveLength(drawn);
  // Closer: the camera eases in, frame by frame, then rests again.
  cloud.zoomBy(0.5);
  run(100);
  expect(frames).toBeGreaterThan(asked + 3);
  run(10_000);
  expect(pending()).toBe(0);
  const settled = frames;
  run(5000);
  expect(frames).toBe(settled);
  // A new palette is a change: one frame, then rest.
  cloud.setPalette(paletteOf("dark"));
  run(5000);
  expect(frames).toBe(settled + 1);
  expect(pending()).toBe(0);
});

test("the slow spin is a change: it begins after a rest by a timer, not frames, and rests while a photo is chosen or pointed at", () => {
  // A page opened a while after the browser's clock began, as any is (the spin waits on the last touch, none yet).
  run(3000);
  const { cloud } = made();
  cloud.setPalette(paletteOf("light"));
  // It spins from the start, every frame.
  run(1000);
  expect(frames).toBeGreaterThan(50);
  // A photo chosen: the spin rests, the camera settles, and no frame is asked for.
  cloud.mark(3);
  run(10_000);
  expect(pending()).toBe(0);
  const resting = frames;
  run(5000);
  expect(frames).toBe(resting);
  // None chosen, the last touch long past: it spins again at once.
  cloud.mark(-1);
  run(500);
  expect(frames).toBeGreaterThan(resting + 20);
  // A touch (the zoom) rests it for 2.6 s: the camera settles, and then a timer wakes the spin, not frames.
  cloud.zoomBy(1);
  run(2000);
  const waiting = frames;
  expect(pending()).toBe(1);
  run(500);
  expect(frames).toBe(waiting);
  run(500);
  expect(frames).toBeGreaterThan(waiting + 10);
  // The keyboard on a photo: the spin rests again.
  cloud.point(5);
  run(10_000);
  expect(pending()).toBe(0);
});

test("the keyboard's photo is ringed and told to the page while it is in sight; none, and the ring and the note go", () => {
  calm = true;
  const { cloud, ring, told } = made();
  cloud.setPalette(paletteOf("light"));
  run(100);
  expect(ring.style.display).toBe("none");
  cloud.point(2);
  run(5000);
  expect(ring.style.display).toBe("block");
  const [slot, x, y] = told.pointed.at(-1)!;
  expect(slot).toBe(2);
  const [rx, ry] = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(ring.style.transform)!.slice(1).map(Number);
  expect(rx).toBeCloseTo(x, 2);
  expect(ry).toBeCloseTo(y, 2);
  // Told only as it changes: resting, nothing more.
  const count = told.pointed.length;
  cloud.setPalette(paletteOf("dark"));
  run(100);
  expect(told.pointed).toHaveLength(count);
  cloud.point(-1);
  run(100);
  expect(ring.style.display).toBe("none");
  expect(told.pointed.at(-1)).toEqual([-1, 0, 0]);
  // With a card open (a photo chosen), the ring is the card's photo's and the page is told of no keyboard photo.
  cloud.point(2);
  cloud.mark(7);
  run(5000);
  expect(told.pointed.at(-1)![0]).toBe(-1);
  expect(ring.style.display).toBe("block");
});

test("a photo the keyboard points at on the globe's far side is brought round into view, and is then no longer hidden", () => {
  calm = true;
  const { cloud, told } = made("globe");
  cloud.setPalette(paletteOf("light"));
  run(100);
  // Every photo in turn: each, pointed at and rested on, is in sight (told to the page), none behind the ball.
  for (let slot = 0; slot < 12; slot++) {
    cloud.point(slot);
    run(6000);
    expect(told.pointed.at(-1)![0], `photo ${slot}`).toBe(slot);
    const [, x, y] = told.pointed.at(-1)!;
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(800);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(600);
  }
});

test("the photo drawn nearest the middle is where the keyboard starts", () => {
  calm = true;
  const { cloud } = made();
  cloud.setPalette(paletteOf("light"));
  run(100);
  const middle = cloud.middle();
  expect(middle).toBeGreaterThanOrEqual(0);
  expect(middle).toBeLessThan(12);
});

test("a month round the rings stands out past a busy day's stack in its way; the months with nothing in their way stay on their ring", () => {
  calm = true;
  const base = madeUpInput(), year = new Date(Math.max(...base.taken)).getUTCFullYear();
  // 240 photos on one day of the newest year's December: a stack 80 storeys tall at the rings' far edge.
  const busy = Array.from({ length: 240 }, (_, i) => Date.UTC(year, 11, 16, 12) + i * 60_000), none = busy.map(() => null);
  const crowded: LayoutInput = { taken: [...base.taken, ...busy], zone: [...base.zone, ...busy.map(() => 0)], lat: [...base.lat, ...none], lon: [...base.lon, ...none], placeName: [...base.placeName, ...none], colours: null };
  const places = (input: LayoutInput) => {
    const { cloud, labels } = made("rings", [], input);
    cloud.setPalette(paletteOf("light"));
    run(100);
    const at = new Map([...labels.querySelectorAll("span")].map((node) => [node.textContent, /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(node.style.transform)!.slice(1).map(Number) as [number, number]]));
    cloud.destroy();
    return at;
  };
  const plain = places(base), stacked = places(crowded);
  // December is at the top of the view, the stack under it: its label goes up the screen, past the stack's top.
  expect(plain.get("DEC")![1] - stacked.get("DEC")![1]).toBeGreaterThan(40);
  for (const month of ["MAR", "JUN", "SEP"]) expect(stacked.get(month), month).toEqual(plain.get(month));
});
