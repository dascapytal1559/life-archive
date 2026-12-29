// The skin's tokens read by code that paints (a canvas, a map, a scene in WebGL), and the word that they changed:
// docs/skins.md's "Drawn views". A stylesheet follows the skin by itself; a view drawing in code reads its colours
// here, where its element sits inside the skin's root (the console's `[data-skin][data-theme]`), and draws again when
// the root's look or skin changes.
//
// A colour comes back resolved to plain sRGB, whatever the token is written in (a hex, `rgb()`, `oklch()`, a
// `color-mix()` of other tokens, a `var()` of another), so a map's or a scene's own colour parser never sees CSS it
// cannot read. The browser does the resolving: a hidden probe inside the element takes `color: var(<token>)`, and its
// computed colour is either sRGB already (`rgb()`/`rgba()`, which a hex, a named colour and `hsl()` compute to, read
// to the same bytes; `color(srgb …)`, which a `color-mix(in srgb, …)` computes to) or a colour of another space
// (`oklch()`, `lab()`, `color(display-p3 …)`), which a 1 by 1 canvas paints and gives back as sRGB bytes (clipped to
// sRGB's gamut, as every renderer here draws). A token that is not set where it is read, or set to something that is
// no colour, is an error: thrown in development (the archive runs its page through Vite's development server, so
// there too), and in a built page (the demo) said on the console with the whole read giving null, never a fallback.

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** A colour in sRGB: red, green and blue as whole bytes (0 to 255), and alpha from 0 to 1. */
export interface Colour {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** Each named token's colour. */
export type Palette<N extends string> = { readonly [K in N]: Colour };
/** Each named token's value, as the browser computes a custom property (its `var()`s substituted, trimmed). */
export type Values<N extends string> = { readonly [K in N]: string };
/** Each named token's number (numberOf). */
export type Numbers<N extends string> = { readonly [K in N]: number };

/** Whether a wrong read throws: in development and in tests, not in a built page. */
const LOUD = import.meta.env?.DEV !== false;

/** A token that cannot be read: thrown while developing, said on the console in a built page. */
class TokenError extends Error {
  override name = "TokenError";
}

function wrong(message: string): null {
  if (LOUD) throw new TokenError(message);
  console.error(`TokenError: ${message}`);
  return null;
}

/**
 * The reader's rule for a view's own demand of a token it has read (a colour it can only draw with opaque, say): the
 * view's read is wrong as a token not set is, thrown while developing and, in a built page, said on the console with
 * null for the view to draw nothing from. Never a fallback colour.
 */
export const wrongToken: (message: string) => null = wrong;

/** An element as an error names it: its tag, id, classes and skin's attributes. */
function named(el: Element): string {
  const id = el.id ? `#${el.id}` : "";
  const classes = [...el.classList].map((name) => `.${name}`).join("");
  const skin = ["data-skin", "data-theme"].map((key) => (el.hasAttribute(key) ? `[${key}="${el.getAttribute(key)}"]` : "")).join("");
  return `<${el.localName}${id}${classes}${skin}>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Colours, handed on.

const byte = (value: number) => Math.round(Math.min(255, Math.max(0, value)));
const unitAlpha = (value: number) => Math.min(1, Math.max(0, value));
const hex2 = (value: number) => value.toString(16).padStart(2, "0");

/**
 * A colour as CSS every consumer here reads (a canvas, MapLibre, Cesium's `Color.fromCssColorString`, a meta tag):
 * `#rrggbb` when opaque, else `rgba(r, g, b, a)` with commas.
 */
export function css(colour: Colour): string {
  const { r, g, b, a } = colour;
  return a === 1 ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** A colour as four numbers from 0 to 1, red, green, blue and alpha: a shader's uniform, or Cesium's `new Color(...)`. */
export function unit(colour: Colour): readonly [number, number, number, number] {
  return [colour.r / 255, colour.g / 255, colour.b / 255, colour.a];
}

/** The colour with another alpha (0 to 1). */
export function withAlpha(colour: Colour, alpha: number): Colour {
  return { r: colour.r, g: colour.g, b: colour.b, a: unitAlpha(alpha) };
}

/** `from` with `amount` (0 to 1) of `to` mixed in, channel by channel in sRGB, each rounded to a byte. */
export function mix(from: Colour, to: Colour, amount: number): Colour {
  const at = (x: number, y: number) => x + (y - x) * amount;
  return { r: byte(at(from.r, to.r)), g: byte(at(from.g, to.g)), b: byte(at(from.b, to.b)), a: unitAlpha(at(from.a, to.a)) };
}

/** A palette's signature: equal for palettes that draw alike, for a cache's key or an effect's dependency. */
export function paletteKey(palette: Palette<string>): string {
  return Object.entries(palette)
    .map(([name, colour]) => `${name}=${css(colour)}`)
    .join(";");
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading a colour's text.

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`;
const LEGACY_RGB = new RegExp(String.raw`^rgba?\(\s*(${NUMBER})\s*,\s*(${NUMBER})\s*,\s*(${NUMBER})\s*(?:,\s*(${NUMBER})(%?)\s*)?\)$`, "i");
const MODERN_RGB = new RegExp(String.raw`^rgba?\(\s*(${NUMBER})\s+(${NUMBER})\s+(${NUMBER})\s*(?:/\s*(${NUMBER})(%?)\s*)?\)$`, "i");
const SRGB = new RegExp(String.raw`^color\(\s*srgb\s+(${NUMBER}|none)\s+(${NUMBER}|none)\s+(${NUMBER}|none)\s*(?:/\s*(${NUMBER}|none)(%?)\s*)?\)$`, "i");

const alphaOf = (text: string | undefined, percent: string | undefined) =>
  text === undefined ? 1 : text === "none" ? 0 : unitAlpha(Number(text) / (percent ? 100 : 1));
const channel = (text: string) => (text === "none" ? 0 : Number(text));

/**
 * A colour written in sRGB, as a browser computes one or a token file writes one: `#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`, `rgb()`/`rgba()` with commas or spaces (numbers, not percentages), `color(srgb …)` and `transparent`;
 * null for anything else (a colour of another space, a name, a mix: the browser's to resolve).
 */
export function parseColour(text: string): Colour | null {
  const value = text.trim();
  if (/^transparent$/i.test(value)) return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value)?.[1];
  if (hex) {
    const pairs = hex.length <= 4 ? [...hex].map((digit) => digit + digit) : hex.match(/../g)!;
    const [r, g, b, a = "ff"] = pairs;
    return { r: parseInt(r!, 16), g: parseInt(g!, 16), b: parseInt(b!, 16), a: Math.round((parseInt(a, 16) / 255) * 1000) / 1000 };
  }
  const rgb = LEGACY_RGB.exec(value) ?? MODERN_RGB.exec(value);
  if (rgb) return { r: byte(Number(rgb[1])), g: byte(Number(rgb[2])), b: byte(Number(rgb[3])), a: alphaOf(rgb[4], rgb[5]) };
  const srgb = SRGB.exec(value);
  if (srgb) {
    const [r, g, b] = [srgb[1]!, srgb[2]!, srgb[3]!].map((part) => byte(channel(part) * 255));
    return { r: r!, g: g!, b: b!, a: alphaOf(srgb[4], srgb[5]) };
  }
  return null;
}

/** A computed colour of another space than sRGB's, its alpha split off (`oklch(0.5 0.1 200 / 0.4)`). */
const SPLIT_ALPHA = new RegExp(String.raw`^(.*?)\s*/\s*(${NUMBER}|none)(%?)\s*\)$`, "i");

/** The canvas colours are painted on (a browser gives the same context each time it is asked). */
let canvas: HTMLCanvasElement | undefined;

/**
 * A computed colour of another space resolved to sRGB bytes by painting it, opaque, into a 1 by 1 canvas (its alpha
 * kept apart, so the canvas's premultiplying loses nothing); `what` names it in the error when there is no canvas, or
 * the canvas will not take it (it keeps the colour it had, which it would paint instead).
 */
function painted(computed: string, what: string): Colour | null {
  const split = SPLIT_ALPHA.exec(computed);
  const opaque = split ? `${split[1]})` : computed;
  const alpha = split ? alphaOf(split[2], split[3]) : 1;
  canvas ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return wrong(`${what} needs a canvas to resolve, and there is none here`);
  const takes = (before: string) => {
    context.fillStyle = before;
    context.fillStyle = opaque;
    return context.fillStyle !== before;
  };
  if (!takes("#000000") && !takes("#ffffff")) return wrong(`${what} is no colour the canvas can paint`);
  context.clearRect(0, 0, 1, 1);
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return { r: r!, g: g!, b: b!, a: alpha };
}

/**
 * A token's value as the browser computes a custom property where `el` sits (its `var()`s substituted), "" when unset.
 */
function computedValue(style: CSSStyleDeclaration, name: string): string {
  return style.getPropertyValue(name).trim();
}

/** Where a probe can sit to read `el`'s tokens: inside it, or beside it when it holds no children of its own (a canvas). */
const REPLACED = new Set(["canvas", "img", "video", "audio", "iframe", "input", "textarea", "select", "svg", "object", "embed"]);

// ---------------------------------------------------------------------------------------------------------------------
// The reads.

/**
 * Each named token's colour where `el` sits, resolved to sRGB; null (in a built page, after saying why) when any
 * is not set there or is no colour. Every view's colours come through here.
 */
export function readColours<const N extends string>(el: Element, names: readonly N[]): Palette<N> | null {
  const host = REPLACED.has(el.localName) && el.parentElement ? el.parentElement : el;
  const style = getComputedStyle(host);
  const probe = document.createElement("span");
  probe.hidden = true;
  probe.setAttribute("aria-hidden", "true");
  probe.dataset.tokenProbe = "";
  host.append(probe);
  try {
    const palette = {} as Record<N, Colour>;
    for (const name of names) {
      const value = computedValue(style, name);
      if (!value) return wrong(`${name} is not set where ${named(el)} reads it: is the element inside the skin's root, and its token file imported?`);
      if (!CSS.supports("color", value)) return wrong(`${name} is not a colour where ${named(el)} reads it: "${value}"`);
      probe.style.color = `var(${name})`;
      const computed = getComputedStyle(probe).color;
      const colour = parseColour(computed) ?? painted(computed, `${name} ("${value}", computed "${computed}")`);
      if (!colour) return null;
      palette[name] = colour;
    }
    return palette;
  } finally {
    probe.remove();
  }
}

/** Each named token's value where `el` sits, as the browser computes a custom property; null (after saying why) when any is unset. */
export function readValues<const N extends string>(el: Element, names: readonly N[]): Values<N> | null {
  const style = getComputedStyle(el);
  const values = {} as Record<N, string>;
  for (const name of names) {
    const value = computedValue(style, name);
    if (!value) return wrong(`${name} is not set where ${named(el)} reads it: is the element inside the skin's root, and its token file imported?`);
    values[name] = value;
  }
  return values;
}

const PLAIN_NUMBER = new RegExp(String.raw`^(${NUMBER})(%|px|s|ms)?$`, "i");

/**
 * A token's text as a number: a plain number as it is, a percentage as a fraction (`13%` is 0.13), a length in
 * pixels as pixels (`6px` is 6), a time as milliseconds (`0.12s` is 120, `150ms` 150); null for anything else (a
 * length in `em`, a `calc()`): read that with readValues.
 */
export function numberOf(text: string): number | null {
  const match = PLAIN_NUMBER.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]);
  switch (match[2]?.toLowerCase()) {
    case "%":
      return value / 100;
    case "s":
      return value * 1000;
    default:
      return value;
  }
}

/** Each named token's number where `el` sits (numberOf); null (after saying why) when any is unset or no such number. */
export function readNumbers<const N extends string>(el: Element, names: readonly N[]): Numbers<N> | null {
  const values = readValues(el, names);
  if (!values) return null;
  const numbers = {} as Record<N, number>;
  for (const name of names) {
    const number = numberOf(values[name]);
    if (number === null) return wrong(`${name} is not a plain number, percentage, length in px or time where ${named(el)} reads it: "${values[name]}"`);
    numbers[name] = number;
  }
  return numbers;
}

// ---------------------------------------------------------------------------------------------------------------------
// Knowing when to read again.

/** The skin's root an element is inside: the nearest with a `data-skin`. */
const rootOf = (el: Element) => el.closest("[data-skin]");
const lookOf = (root: Element) => `${root.getAttribute("data-skin")}|${root.getAttribute("data-theme") ?? ""}`;

interface Watched {
  readonly observer: MutationObserver;
  readonly listeners: Set<() => void>;
  look: string;
}

/** One observer a root, for all its readers. */
const watched = new WeakMap<Element, Watched>();

/**
 * Calls `onChange` each time the skin or the look of the root `el` is inside changes (its `data-skin` or
 * `data-theme`, whoever sets them: the console, a test, a later setting), once a change, and not for an attribute set
 * to what it was or any other attribute. Gives the function that stops it. The tokens are read again in `onChange`.
 */
export function watchSkin(el: Element, onChange: () => void): () => void {
  const root = rootOf(el);
  if (!root) {
    wrong(`${named(el)} is not inside a skin's root (an element with data-skin), so nothing tells it the look changed`);
    return () => {};
  }
  let entry = watched.get(root);
  if (!entry) {
    const created: Watched = {
      listeners: new Set(),
      look: lookOf(root),
      observer: new MutationObserver(() => {
        const look = lookOf(root);
        if (look === created.look) return;
        created.look = look;
        let failed: unknown = null;
        for (const listener of [...created.listeners]) {
          try {
            listener();
          } catch (error) {
            failed ??= error;
          }
        }
        if (failed) throw failed;
      }),
    };
    created.observer.observe(root, { attributes: true, attributeFilter: ["data-skin", "data-theme"] });
    watched.set(root, created);
    entry = created;
  }
  const owned = entry;
  // Each watch its own, so the same function watching twice is two watches.
  const listener = () => onChange();
  owned.listeners.add(listener);
  return () => {
    owned.listeners.delete(listener);
    if (owned.listeners.size > 0 || watched.get(root) !== owned) return;
    owned.observer.disconnect();
    watched.delete(root);
  };
}

/** Whether two reads give the same: their names and values alike. */
const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

/** What a token read is bound to now: the element it reads, what it reads there, and the watch that tells it to again. */
interface Bound {
  readonly el: Element;
  readonly list: string;
  readonly read: unknown;
  readonly stop: () => void;
}

/**
 * A read of the element `ref` holds, made as it mounts and again on each change of skin or look: of the element it
 * holds then, and none while it holds none on the page (the view drawing something else in its place). Each time the
 * view is drawn with another element in `ref` (the one it drew in its place gone again), that one is read at once and
 * watched from then.
 */
function useRead<N extends string, T extends object>(ref: RefObject<Element | null>, names: readonly N[], read: (el: Element, names: readonly N[]) => T | null): T | null {
  const list = names.join("\n");
  const [held, hold] = useState<T | null>(null);
  const bound = useRef<Bound | null>(null);
  const asked = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current?.isConnected ? ref.current : null;
    const was = bound.current;
    if (was && was.el === el && was.list === list && was.read === read) return;
    was?.stop();
    bound.current = null;
    const first = !asked.current;
    asked.current = true;
    if (!el) {
      if (first) wrong(`a token read was asked for a ref that holds no element as it mounted (${list.replaceAll("\n", ", ")})`);
      return;
    }
    const wanted = list.split("\n") as N[];
    const update = () => {
      const now = ref.current;
      if (!now?.isConnected) return;
      const next = read(now, wanted);
      hold((had) => (had && next && same(had, next) ? had : next));
    };
    update();
    bound.current = { el, list, read, stop: watchSkin(el, update) };
  });
  useLayoutEffect(
    () => () => {
      bound.current?.stop();
      bound.current = null;
    },
    [],
  );
  return held;
}

/**
 * The palette where the element `ref` holds sits (readColours), read as it mounts, before the browser paints, and
 * again each time the skin or the look changes: a new object when a colour changed, the same object otherwise, so
 * it can be an effect's dependency. Null before the element mounts (and in a built page when a read fails).
 */
export function useColours<const N extends string>(ref: RefObject<Element | null>, names: readonly N[]): Palette<N> | null {
  return useRead(ref, names, readColours);
}

/** The values where `ref`'s element sits (readValues), read again as useColours's palette is. */
export function useValues<const N extends string>(ref: RefObject<Element | null>, names: readonly N[]): Values<N> | null {
  return useRead(ref, names, readValues);
}

/** The numbers where `ref`'s element sits (readNumbers), read again as useColours's palette is. */
export function useNumbers<const N extends string>(ref: RefObject<Element | null>, names: readonly N[]): Numbers<N> | null {
  return useRead(ref, names, readNumbers);
}
