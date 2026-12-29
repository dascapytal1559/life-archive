// @vitest-environment jsdom
// The reader of tokens for drawn views (read.ts), in jsdom with the Console skin's token files in the page
// (installTokens): jsdom cascades custom properties and computes colours, so the reader runs its own path. A hex comes
// back as its own bytes, a var() and a mix resolved, every colour token agreeing with the token files read in Node;
// a token not set, outside the root or no colour is an error, null in a built page; a colour of another space goes
// through a canvas, its alpha kept apart, and one the canvas will not take is an error, not the canvas's black. The watcher tells a change of look or skin once, and nothing else; the hooks
// give a new palette for a change and the same object otherwise, under StrictMode, and read nothing once their element
// has left the page; a scene made once hears it too.

import "../ui/testing/setup.ts";
import "../ui/testing/strict.ts";
import { act, render } from "@testing-library/react";
import { useRef, useState, type ReactNode } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { css, mix, numberOf, paletteKey, parseColour, readColours, readNumbers, readValues, unit, useColours, useNumbers, watchSkin, withAlpha, type Palette } from "./read.ts";
import { installTokens, readTokens } from "./testing/tokens.ts";

const CALENDAR = "viewer/console/calendar/calendar.tokens.css";
afterAll(installTokens([CALENDAR]));

/** A skin's root, as the console's, in the page. */
function skinRoot(theme: "light" | "dark" = "light", skin = "console") {
  const root = document.createElement("div");
  root.className = "console";
  root.dataset.skin = skin;
  root.dataset.theme = theme;
  document.body.append(root);
  return root;
}

/** An element inside a root. */
function inside(root: Element, tag = "div") {
  const el = document.createElement(tag);
  el.className = "view";
  root.append(el);
  return el;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("a colour, handed on", () => {
  const accent = { r: 21, g: 125, b: 61, a: 1 };

  test("as CSS: a hex when opaque, rgba() with commas otherwise", () => {
    expect(css(accent)).toBe("#157d3d");
    expect(css({ r: 15, g: 15, b: 15, a: 0.08 })).toBe("rgba(15, 15, 15, 0.08)");
  });

  test("as four numbers from 0 to 1, for a shader or Cesium", () => {
    expect(unit(accent)).toEqual([21 / 255, 125 / 255, 61 / 255, 1]);
  });

  test("with another alpha, and mixed with another colour as the Inspirations map mixes", () => {
    expect(withAlpha(accent, 0.75)).toEqual({ ...accent, a: 0.75 });
    expect(withAlpha(accent, 3).a).toBe(1);
    expect(mix({ r: 0, g: 100, b: 255, a: 1 }, { r: 255, g: 0, b: 255, a: 0 }, 0.3)).toEqual({ r: 77, g: 70, b: 255, a: 0.7 });
  });

  test("as a palette's signature, equal for palettes that draw alike", () => {
    const palette = { "--a": accent, "--b": withAlpha(accent, 0.5) };
    expect(paletteKey(palette)).toBe("--a=#157d3d;--b=rgba(21, 125, 61, 0.5)");
    expect(paletteKey({ ...palette })).toBe(paletteKey(palette));
  });
});

describe("parseColour", () => {
  test("reads sRGB as a browser computes it and a token file writes it", () => {
    expect(parseColour("rgb(21, 125, 61)")).toEqual(accentOf());
    expect(parseColour("rgba(15, 15, 15, 0.08)")).toEqual({ r: 15, g: 15, b: 15, a: 0.08 });
    expect(parseColour("rgb(21 125 61 / 40%)")).toEqual({ ...accentOf(), a: 0.4 });
    expect(parseColour("color(srgb 0.908235 0.94902 0.923922)")).toEqual({ r: 232, g: 242, b: 236, a: 1 });
    expect(parseColour("color(srgb 1.2 -0.1 0.5 / 0.5)")).toEqual({ r: 255, g: 0, b: 128, a: 0.5 });
    expect(parseColour(" #157D3D ")).toEqual(accentOf());
    expect(parseColour("#fff8")).toEqual({ r: 255, g: 255, b: 255, a: 0.533 });
  });

  test("leaves what is not sRGB to the browser", () => {
    for (const text of ["oklch(0.5 0.1 200)", "color(display-p3 1 0 0)", "red", "hsl(120 50% 50%)", "rgb(10%, 20%, 30%)", "#12345"]) expect(parseColour(text)).toBeNull();
  });
});

function accentOf() {
  return { r: 21, g: 125, b: 61, a: 1 };
}

test("numberOf reads a plain number, a percentage, a length in px and a time, and nothing else", () => {
  expect(["0.92", "13%", "6px", "0.12s", "150ms", "-2", " 1 "].map(numberOf)).toEqual([0.92, 0.13, 6, 120, 150, -2, 1]);
  for (const text of ["1em", "calc(1px + 2px)", "none", "", "12 px"]) expect(numberOf(text)).toBeNull();
});

/** A browser's canvas that knows no colour but a hex, standing in: told another, it keeps the one it held, and paints that. */
function refusing() {
  let fill = "#000000";
  return {
    get fillStyle() {
      return fill;
    },
    set fillStyle(value: string) {
      if (/^#[0-9a-f]{6}$/i.test(value)) fill = value;
    },
    clearRect() {},
    fillRect() {},
    getImageData() {
      return { data: new Uint8ClampedArray(fill === "#000000" ? [0, 0, 0, 255] : [255, 255, 255, 255]) };
    },
  };
}

describe("readColours", () => {
  test("gives a hex token back as its own bytes, an rgba() token with its alpha", () => {
    const view = inside(skinRoot());
    expect(readColours(view, ["--c-accent", "--c-page", "--c-line"])).toEqual({
      "--c-accent": accentOf(),
      "--c-page": { r: 255, g: 255, b: 255, a: 1 },
      "--c-line": { r: 15, g: 15, b: 15, a: 0.08 },
    });
  });

  test("follows var() and resolves a color-mix() where the element sits, in its root's look", () => {
    const view = inside(skinRoot("dark"));
    const palette = readColours(view, ["--c-series-1", "--cal-wash-1"])!;
    expect(css(palette["--c-series-1"])).toBe("#60a5fa");
    // color-mix(in srgb, #60a5fa 3%, #0f0f0f), as the browser mixes it.
    expect(palette["--cal-wash-1"]).toEqual(readTokens([CALENDAR]).colour("--cal-wash-1", "dark"));
  });

  test("agrees with the token files read in Node for every colour token of the Console skin and the calendar's, by day and at night", () => {
    const tokens = readTokens([CALENDAR]);
    for (const theme of ["light", "dark"] as const) {
      const view = inside(skinRoot(theme));
      const names = tokens.names(theme).filter((name) => CSS.supports("color", tokens.value(name, theme)));
      expect(names).toEqual(expect.arrayContaining(["--c-page", "--c-line-2", "--c-series-1", "--c-series-other", "--cal-wash-4", "--cal-fill-3"]));
      expect(names).toHaveLength(42);
      expect(readColours(view, names)).toEqual(tokens.colours(names, theme));
    }
  });

  test("reads beside an element that holds no children (a canvas), and leaves no probe behind", () => {
    const root = skinRoot();
    const holder = inside(root);
    const canvas = inside(holder, "canvas");
    const touched = new MutationObserver(() => {});
    touched.observe(canvas, { childList: true });
    expect(css(readColours(canvas, ["--c-text"])!["--c-text"])).toBe("#0f0f0f");
    expect(touched.takeRecords()).toEqual([]);
    expect(root.querySelectorAll("[data-token-probe]")).toHaveLength(0);
    expect(readColours(holder, ["--c-text"])).not.toBeNull();
    expect(root.querySelectorAll("[data-token-probe]")).toHaveLength(0);
  });

  test("throws for a token not set where it is read, naming the token and the element", () => {
    const view = inside(skinRoot());
    expect(() => readColours(view, ["--c-page", "--map-nowhere"])).toThrow(`--map-nowhere is not set where <div.view> reads it`);
    expect(view.childElementCount).toBe(0);
  });

  test("throws for an element outside the skin's root, where no token is set", () => {
    const loose = inside(document.body, "section");
    expect(() => readColours(loose, ["--c-page"])).toThrow("--c-page is not set where <section.view> reads it");
  });

  test("throws for a token that is no colour, rather than handing on the colour the probe inherits", () => {
    const view = inside(skinRoot());
    expect(() => readColours(view, ["--c-size-sm"])).toThrow(`--c-size-sm is not a colour where <div.view> reads it: "12px"`);
  });

  test("resolves a colour of another space through a canvas, painted opaque with its alpha kept apart", () => {
    const view = inside(skinRoot());
    view.style.setProperty("--p-deep", "oklch(0.5 0.1 200 / 0.4)");
    view.style.setProperty("--p-wide", "color(display-p3 1 0 0)");
    // jsdom paints no canvas: said, not guessed.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(() => readColours(view, ["--p-deep"])).toThrow(`--p-deep ("oklch(0.5 0.1 200 / 0.4)", computed "oklch(0.5 0.1 200 / 0.4)") needs a canvas`);
    // A browser's canvas, standing in: it gives back the bytes of what it was last told to fill with.
    const painted: string[] = [];
    const bytes: Record<string, number[]> = { "oklch(0.5 0.1 200)": [0, 117, 130, 255], "color(display-p3 1 0 0)": [255, 0, 0, 255] };
    const context = {
      fillStyle: "",
      clearRect() {},
      fillRect() {
        painted.push(this.fillStyle);
      },
      getImageData() {
        return { data: new Uint8ClampedArray(bytes[this.fillStyle] ?? [1, 1, 1, 255]) };
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    expect(readColours(view, ["--p-deep", "--p-wide", "--c-accent"])).toEqual({ "--p-deep": { r: 0, g: 117, b: 130, a: 0.4 }, "--p-wide": { r: 255, g: 0, b: 0, a: 1 }, "--c-accent": accentOf() });
    // sRGB already is read, not painted.
    expect(painted).toEqual(["oklch(0.5 0.1 200)", "color(display-p3 1 0 0)"]);
  });

  test("throws for a colour the canvas will not take, rather than painting what it held before", () => {
    const view = inside(skinRoot());
    view.style.setProperty("--p-new", "oklch(0.5 0.1 200)");
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(refusing() as unknown as CanvasRenderingContext2D);
    expect(() => readColours(view, ["--p-new"])).toThrow(`--p-new ("oklch(0.5 0.1 200)", computed "oklch(0.5 0.1 200)") is no colour the canvas can paint`);
  });
});

describe("readValues and readNumbers", () => {
  test("give a token's computed value, and its number", () => {
    const view = inside(skinRoot());
    expect(readValues(view, ["--c-size-sm", "--c-series-1", "--c-ease-settle"])).toEqual({ "--c-size-sm": "12px", "--c-series-1": "#2563eb", "--c-ease-settle": "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    expect(readNumbers(view, ["--c-size-sm", "--c-dur-slow", "--c-radius-round", "--c-sheet-slide"])).toEqual({ "--c-size-sm": 12, "--c-dur-slow": 240, "--c-radius-round": 0.5, "--c-sheet-slide": 0 });
  });

  test("throw for a token unset, and for one that is no plain number", () => {
    const view = inside(skinRoot());
    expect(() => readValues(view, ["--c-nowhere"])).toThrow("--c-nowhere is not set where <div.view> reads it");
    expect(() => readNumbers(view, ["--c-ease"])).toThrow(`--c-ease is not a plain number, percentage, length in px or time where <div.view> reads it: "ease"`);
  });
});

describe("in a built page", () => {
  beforeEach(() => {
    vi.stubEnv("DEV", false);
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllEnvs());

  test("a read that cannot be made gives null and says why on the console, never a fallback", async () => {
    const built = await import("./read.ts");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = inside(skinRoot());
    expect(built.readColours(view, ["--c-page", "--map-nowhere"])).toBeNull();
    expect(built.readNumbers(view, ["--c-ease"])).toBeNull();
    expect(built.readColours(view, ["--c-page"])).toEqual({ "--c-page": { r: 255, g: 255, b: 255, a: 1 } });
    expect(said.mock.calls.map(([text]) => String(text))).toEqual([
      "TokenError: --map-nowhere is not set where <div.view> reads it: is the element inside the skin's root, and its token file imported?",
      `TokenError: --c-ease is not a plain number, percentage, length in px or time where <div.view> reads it: "ease"`,
    ]);
  });

  test("a colour the canvas will not take gives null and says so, never the canvas's black", async () => {
    const built = await import("./read.ts");
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(refusing() as unknown as CanvasRenderingContext2D);
    const view = inside(skinRoot());
    view.style.setProperty("--p-new", "oklch(0.5 0.1 200)");
    expect(built.readColours(view, ["--c-page", "--p-new"])).toBeNull();
    expect(said.mock.calls.map(([text]) => String(text))).toEqual([`TokenError: --p-new ("oklch(0.5 0.1 200)", computed "oklch(0.5 0.1 200)") is no colour the canvas can paint`]);
  });
});

/** Lets the root's observers hear what changed. */
const heard = () => act(() => Promise.resolve());

describe("watchSkin", () => {
  test("tells a change of look or skin on the root once, and not an attribute set again or any other", async () => {
    const root = skinRoot();
    const onChange = vi.fn();
    watchSkin(inside(root), onChange);
    root.dataset.theme = "dark";
    await heard();
    expect(onChange).toHaveBeenCalledTimes(1);
    root.dataset.theme = "dark";
    root.setAttribute("aria-busy", "true");
    root.className = "console console--wide";
    await heard();
    expect(onChange).toHaveBeenCalledTimes(1);
    root.dataset.skin = "probe";
    await heard();
    expect(onChange).toHaveBeenCalledTimes(2);
    // Two attributes at once are one change.
    root.dataset.skin = "console";
    root.dataset.theme = "light";
    await heard();
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  test("watches a root with one observer for all its readers, and stops when the last is stopped", async () => {
    const observe = vi.spyOn(MutationObserver.prototype, "observe");
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    const root = skinRoot();
    const [one, two] = [vi.fn(), vi.fn()];
    const stopOne = watchSkin(inside(root), one);
    const stopTwo = watchSkin(inside(root), two);
    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe.mock.calls[0]![0]).toBe(root);
    stopOne();
    root.dataset.theme = "dark";
    await heard();
    expect([one.mock.calls.length, two.mock.calls.length]).toEqual([0, 1]);
    expect(disconnect).not.toHaveBeenCalled();
    stopTwo();
    expect(disconnect).toHaveBeenCalledTimes(1);
    root.dataset.theme = "light";
    await heard();
    expect(two).toHaveBeenCalledTimes(1);
    watchSkin(inside(root), one);
    expect(observe).toHaveBeenCalledTimes(2);
  });

  test("throws for an element outside any skin's root", () => {
    expect(() => watchSkin(inside(document.body), () => {})).toThrow("<div.view> is not inside a skin's root");
  });

  test("tells a scene made once outside React, which reads its palette again", async () => {
    const root = skinRoot();
    const canvas = inside(root, "canvas");
    const scene = { palette: readColours(canvas, ["--c-page", "--c-text"]), paints: 0 };
    watchSkin(canvas, () => {
      scene.palette = readColours(canvas, ["--c-page", "--c-text"]);
      scene.paints++;
    });
    expect(css(scene.palette!["--c-page"])).toBe("#ffffff");
    root.dataset.theme = "dark";
    await heard();
    expect(scene.paints).toBe(1);
    expect([css(scene.palette!["--c-page"]), css(scene.palette!["--c-text"])]).toEqual(["#000000", "#f5f5f5"]);
  });
});

describe("useColours", () => {
  const NAMES = ["--c-page", "--c-accent"] as const;

  /** A view drawing with the palette, keeping each palette it was given; its parent re-draws it on asking. */
  function setup(theme: "light" | "dark" = "light") {
    const root = skinRoot(theme);
    const given: (Palette<(typeof NAMES)[number]> | null)[] = [];
    let redraw = () => {};
    function View() {
      const ref = useRef<HTMLCanvasElement>(null);
      // A new array each draw, as a view writes it inline.
      const palette = useColours(ref, [...NAMES]);
      given.push(palette);
      return <canvas ref={ref} data-page={palette ? css(palette["--c-page"]) : ""} />;
    }
    function Parent({ children }: { children: ReactNode }) {
      const [, set] = useState(0);
      redraw = () => set((n) => n + 1);
      return children;
    }
    const drawn = render(
      <Parent>
        <View />
      </Parent>,
      { container: root },
    );
    const palettes = () => new Set(given.filter(Boolean));
    return { root, drawn, palettes, latest: () => given.at(-1), redraw: () => act(() => redraw()) };
  }

  test("gives the palette where the element sits once it mounts, before the browser paints", () => {
    const { root, latest } = setup("dark");
    expect(latest()).toEqual({ "--c-page": { r: 0, g: 0, b: 0, a: 1 }, "--c-accent": { r: 74, g: 222, b: 128, a: 1 } });
    expect(root.querySelector("canvas")!.dataset.page).toBe("#000000");
  });

  test("gives a new palette once for a change of look made outside React, and the same object otherwise", async () => {
    const { root, palettes, latest, redraw } = setup();
    expect(palettes().size).toBe(1);
    const day = latest();
    await redraw();
    root.setAttribute("aria-busy", "true");
    await heard();
    expect(latest()).toBe(day);
    root.dataset.theme = "dark";
    await heard();
    expect(palettes().size).toBe(2);
    expect(css(latest()!["--c-page"])).toBe("#000000");
    expect(root.querySelector("canvas")!.dataset.page).toBe("#000000");
    root.dataset.theme = "light";
    await heard();
    expect(palettes().size).toBe(3);
    expect(latest()).toEqual(day);
  });

  test("follows a change of skin", async () => {
    const { root, latest } = setup();
    const sheet = Object.assign(document.createElement("style"), { textContent: `[data-skin="probe"] { --c-page: #123456; --c-accent: rgb(1 2 3) }` });
    document.head.append(sheet);
    root.dataset.skin = "probe";
    await heard();
    expect(latest()).toEqual({ "--c-page": { r: 0x12, g: 0x34, b: 0x56, a: 1 }, "--c-accent": { r: 1, g: 2, b: 3, a: 1 } });
    sheet.remove();
  });

  test("keeps the same object for a change of skin that changes none of its colours", async () => {
    const { root, latest } = setup();
    const day = latest();
    const twin = Object.assign(document.createElement("style"), { textContent: `[data-skin="twin"] { --c-page: #ffffff; --c-accent: rgb(21, 125, 61) }` });
    document.head.append(twin);
    root.dataset.skin = "twin";
    await heard();
    expect(latest()).toBe(day);
    twin.remove();
  });

  test("stops watching as the view leaves the page", async () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    const { drawn } = setup();
    drawn.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});

test("a hook reads nothing once its element has left the page, and reads the one that comes back at once, in the look of then", async () => {
  const root = skinRoot();
  const given: unknown[] = [];
  let swap = (_failed: boolean) => {};
  function View() {
    const ref = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);
    swap = setFailed;
    given.push(useColours(ref, ["--c-page"]));
    return failed ? <p>its shape</p> : <div ref={ref} />;
  }
  const errors: unknown[] = [];
  const hear = (event: ErrorEvent) => errors.push(event.error);
  window.addEventListener("error", hear);
  onTestFinished(() => window.removeEventListener("error", hear));
  const day = { "--c-page": { r: 255, g: 255, b: 255, a: 1 } };
  const night = { "--c-page": { r: 0, g: 0, b: 0, a: 1 } };
  render(<View />, { container: root });
  act(() => swap(true));
  root.dataset.theme = "dark";
  await heard();
  expect(errors).toEqual([]);
  expect(given.at(-1)).toEqual(day);
  // Its element back, in the look that changed while it was away: the night's palette, at once.
  act(() => swap(false));
  expect(given.at(-1)).toEqual(night);
  // And watched from then: the day's again when the look goes back.
  root.dataset.theme = "light";
  await heard();
  expect(given.at(-1)).toEqual(day);
  expect(errors).toEqual([]);
});

test("useNumbers reads numbers as useColours reads colours", async () => {
  const root = skinRoot();
  const given: unknown[] = [];
  function View() {
    const ref = useRef<HTMLDivElement>(null);
    given.push(useNumbers(ref, ["--c-dur", "--c-radius-sm"]));
    return <div ref={ref} />;
  }
  render(<View />, { container: root });
  expect(given.at(-1)).toEqual({ "--c-dur": 150, "--c-radius-sm": 6 });
  const sheet = Object.assign(document.createElement("style"), { textContent: `[data-skin="probe"] { --c-dur: 0.3s; --c-radius-sm: 3px }` });
  document.head.append(sheet);
  root.dataset.skin = "probe";
  await heard();
  expect(given.at(-1)).toEqual({ "--c-dur": 300, "--c-radius-sm": 3 });
  sheet.remove();
});
