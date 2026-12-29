// The skin's token files read by a test (docs/skins.md's "Drawn views"), its tests alone.
//
// readTokens parses the token files (the Console skin's, viewer/skin/console.tokens.css, always first, then the files
// named, in the order a page imports them) into each token's value by look, following each `var()` to its end as a
// browser does at the skin's root, so a test in Node can say "this view's palette, read from the token files, is what
// it drew before" with no browser. installTokens puts the same files into a jsdom page's head as stylesheets: jsdom
// (31) cascades custom properties, substitutes `var()` and computes `color`, `color-mix(in srgb, …)` included, so the
// reader (../read.ts) runs its own path there; only a colour of another space than sRGB's (`oklch()`), which a
// browser resolves through a canvas, has no answer in jsdom.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Theme } from "../../console/theme.ts";
import { numberOf, parseColour, type Colour, type Numbers, type Palette } from "../read.ts";

/** The repository's root, which a token file's path is read from (by the file's folder: in jsdom, its URL is no file's). */
const REPO = resolve(import.meta.dirname, "../../..");

/** The Console skin's own token file, read first wherever tokens are. */
export const CONSOLE_TOKENS = "viewer/skin/console.tokens.css";

/** The basemap's token file (../../maps/basemap.tokens.css), which a page that draws the archive's basemap reads beside the Console skin's. */
export const BASEMAP_TOKENS = "viewer/maps/basemap.tokens.css";

/** A block of a token file: the skin it sets, the look it is for (null: both), and its tokens in order. */
export interface TokenBlock {
  readonly skin: string;
  readonly theme: Theme | null;
  readonly tokens: readonly (readonly [name: string, value: string])[];
}

const SELECTOR = /^\[data-skin="([^"]+)"\](?:\[data-theme="(light|dark)"\])?$/;

/**
 * A token file's blocks, each under `[data-skin="<name>"]` or `[data-skin="<name>"][data-theme="<look>"]` (docs/skins.md:
 * a token file holds those and nothing else; any other selector throws). Declarations that are not tokens
 * (`color-scheme`) are left out.
 */
export function parseTokenFile(text: string, file = "a token file"): TokenBlock[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: TokenBlock[] = [];
  for (const [, selectorText, body] of code.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = selectorText!.replace(/\s+/g, "");
    const match = SELECTOR.exec(selector);
    if (!match) throw new Error(`${file}: "${selectorText!.trim()}" is not a token file's selector ([data-skin="…"], and its [data-theme="…"])`);
    const tokens = body!
      .split(";")
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration.startsWith("--"))
      .map((declaration) => {
        const colon = declaration.indexOf(":");
        return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()] as const;
      });
    blocks.push({ skin: match[1]!, theme: (match[2] as Theme | undefined) ?? null, tokens });
  }
  const rest = code.replace(/([^{}]+)\{([^{}]*)\}/g, "").trim();
  if (rest) throw new Error(`${file}: "${rest.slice(0, 40)}" is outside any block`);
  return blocks;
}

/** The text between a `(` at `open` and its own `)`. */
function inside(text: string, open: number): { body: string; end: number } {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    if (text[at] === "(") depth++;
    else if (text[at] === ")" && --depth === 0) return { body: text.slice(open + 1, at), end: at + 1 };
  }
  throw new Error(`"${text}" has a "(" with no ")"`);
}

/** `text` split at its commas that are not inside brackets. */
function topLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === "(") depth++;
    else if (text[at] === ")") depth--;
    else if (text[at] === "," && depth === 0) {
      parts.push(text.slice(from, at));
      from = at + 1;
    }
  }
  return [...parts, text.slice(from)];
}

/** The tokens of one skin in one look, as its root holds them: each `var()` followed when its value is asked for. */
class Look {
  private readonly declared: ReadonlyMap<string, string>;
  private readonly where: string;

  constructor(declared: ReadonlyMap<string, string>, where: string) {
    this.declared = declared;
    this.where = where;
  }

  /** The token's value with its `var()`s substituted, as getPropertyValue gives it; throws when it is not set. */
  value(name: string, seen: readonly string[] = []): string {
    if (seen.includes(name)) throw new Error(`${this.where}: ${[...seen, name].join(" → ")} is a cycle`);
    const raw = this.declared.get(name);
    if (raw === undefined) throw new Error(`${this.where}: ${name} is not set${seen.length ? ` (${seen.join(" → ")} uses it)` : ""}`);
    return this.substitute(raw, [...seen, name]);
  }

  names(): string[] {
    return [...this.declared.keys()];
  }

  private substitute(text: string, seen: readonly string[]): string {
    const at = text.indexOf("var(");
    if (at < 0) return text;
    const { body, end } = inside(text, at + 3);
    const [name, ...fallback] = topLevel(body);
    const token = name!.trim();
    const value = this.declared.has(token) || fallback.length === 0 ? this.value(token, seen) : this.substitute(fallback.join(",").trim(), seen);
    return this.substitute(text.slice(0, at) + value + text.slice(end), seen);
  }
}

/** A colour in a token's text: what parseColour reads, and `color-mix(in srgb, …)` of such, as a browser mixes it. */
export function colourOfText(text: string): Colour {
  const value = text.trim();
  const plain = parseColour(value);
  if (plain) return plain;
  if (/^color-mix\(/i.test(value)) return mixed(inside(value, value.indexOf("(")).body);
  throw new Error(`"${value}": a test reads a colour written as a hex, rgb(), color(srgb …) or color-mix(in srgb, …); a browser resolves the rest`);
}

/** `color-mix(in srgb, A [p%], B [q%])` (CSS Color 5): percentages made to add to 100, alpha premultiplied. */
function mixed(body: string): Colour {
  const [space, first, second] = topLevel(body).map((part) => part.trim());
  if (space !== "in srgb" || !first || !second) throw new Error(`color-mix(${body}): a test mixes in srgb alone`);
  const part = (text: string) => {
    const at = /\s+([\d.]+)%$/.exec(text) ?? /^([\d.]+)%\s+/.exec(text);
    return { colour: colourOfText(at ? text.replace(at[0], "") : text), share: at ? Number(at[1]) / 100 : null };
  };
  const [a, b] = [part(first), part(second)];
  let [p, q] = [a.share ?? (b.share === null ? 0.5 : 1 - b.share), b.share ?? 1 - (a.share ?? 0.5)];
  const sum = p + q;
  if (sum <= 0) throw new Error(`color-mix(${body}): its shares add to nothing`);
  [p, q] = [p / sum, q / sum];
  const alpha = a.colour.a * p + b.colour.a * q;
  // As a browser computes it: a channel from 0 to 1, given as `color(srgb …)` to six figures, then read to a byte
  // (which decides a byte that falls on a half: 196.5 is given as 0.770588, which is 196).
  const channel = (x: number, y: number) => (alpha === 0 ? 0 : Math.round(Number(((x * a.colour.a * p + y * b.colour.a * q) / alpha / 255).toPrecision(6)) * 255));
  return {
    r: channel(a.colour.r, b.colour.r),
    g: channel(a.colour.g, b.colour.g),
    b: channel(a.colour.b, b.colour.b),
    a: Math.round(alpha * Math.min(1, sum) * 1000) / 1000,
  };
}

/** The tokens a set of token files gives one skin, by look. */
export interface Tokens {
  /** Every token name set in the look. */
  names(theme: Theme): string[];
  /** The token's value in the look, as getPropertyValue gives it at the skin's root (its `var()`s followed); throws when unset. */
  value(name: string, theme: Theme): string;
  /** The token's colour in the look (colourOfText); throws when unset or no colour a test can read. */
  colour(name: string, theme: Theme): Colour;
  /** Each named token's colour in the look: the palette readColours gives a view there. */
  colours<const N extends string>(names: readonly N[], theme: Theme): Palette<N>;
  /** Each named token's number in the look (numberOf): what readNumbers gives a view there. */
  numbers<const N extends string>(names: readonly N[], theme: Theme): Numbers<N>;
}

/** The token files' texts, the Console skin's first, each once, by path from the repository's root or by its full path. */
function texts(files: readonly string[]): { file: string; text: string }[] {
  return [...new Set([CONSOLE_TOKENS, ...files])].map((file) => ({ file, text: readFileSync(resolve(REPO, file), "utf8") }));
}

/**
 * The tokens the Console skin's token file and then `files` (in the order the page imports them) set for `skin`, by
 * look: a look's own block over the skin's, a later file's over an earlier's. A file is named by its path from the
 * repository's root (the core's own) or by its full path: a module names its own from its test's folder
 * (`join(import.meta.dirname, "map.tokens.css")`), so the name holds wherever the module is kept.
 */
export function readTokens(files: readonly string[] = [], skin = "console"): Tokens {
  return tokensOf(texts(files), skin);
}

/** The tokens token files' texts set for `skin`, by look, as readTokens reads them from their files. */
export function tokensOf(sources: readonly { file: string; text: string }[], skin = "console"): Tokens {
  const blocks = sources.flatMap(({ file, text }) => parseTokenFile(text, file));
  const looks = new Map<Theme, Look>();
  for (const theme of ["light", "dark"] as const) {
    const declared = new Map<string, string>();
    // The skin's blocks first, then the look's: `[data-skin][data-theme]` is the weightier selector, whatever the order.
    for (const block of [...blocks.filter((b) => b.theme === null), ...blocks.filter((b) => b.theme === theme)]) {
      if (block.skin === skin) for (const [name, value] of block.tokens) declared.set(name, value);
    }
    looks.set(theme, new Look(declared, `the ${skin} skin by ${theme === "light" ? "day" : "night"}`));
  }
  const look = (theme: Theme) => looks.get(theme)!;
  const tokens: Tokens = {
    names: (theme) => look(theme).names(),
    value: (name, theme) => look(theme).value(name),
    colour: (name, theme) => colourOfText(look(theme).value(name)),
    colours: (names, theme) => Object.fromEntries(names.map((name) => [name, tokens.colour(name, theme)])) as Palette<(typeof names)[number]>,
    numbers: (names, theme) =>
      Object.fromEntries(
        names.map((name) => {
          const value = look(theme).value(name);
          const number = numberOf(value);
          if (number === null) throw new Error(`${name} is "${value}", not a plain number, percentage, length in px or time`);
          return [name, number];
        }),
      ) as Numbers<(typeof names)[number]>,
  };
  return tokens;
}

/**
 * For a component test in jsdom: the Console skin's token file and then `files` put into the page's head as
 * stylesheets, so the reader resolves a view's tokens from them as a browser would. Gives the function that takes
 * them out again (an `afterAll`'s, or `onTestFinished`'s).
 */
export function installTokens(files: readonly string[] = []): () => void {
  const sheets = texts(files).map(({ file, text }) => {
    const sheet = document.createElement("style");
    sheet.dataset.tokens = file;
    sheet.textContent = text;
    document.head.append(sheet);
    return sheet;
  });
  return () => sheets.forEach((sheet) => sheet.remove());
}
