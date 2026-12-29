// The token files read by a test, in Node: the Console skin's by look, each var() followed to its end; a look's block
// over the skin's; a colour, a mix and a number read as a browser gives them; and a file that is not a token file, a
// token not set and a cycle each said, never a value made up.

import { describe, expect, test } from "vitest";
import { css } from "../read.ts";
import { colourOfText, parseTokenFile, readTokens, tokensOf } from "./tokens.ts";

describe("readTokens on the Console skin", () => {
  const tokens = readTokens();

  test("gives each token's value by look, the night's block over the skin's", () => {
    expect(tokens.value("--c-page", "light")).toBe("#ffffff");
    expect(tokens.value("--c-page", "dark")).toBe("#000000");
    // Set by the skin's block alone, the same in both looks.
    expect(tokens.value("--c-size-sm", "dark")).toBe("12px");
    expect(tokens.value("--c-line", "light")).toBe("rgba(15, 15, 15, 0.08)");
  });

  test("follows a var() to its end, in the look it is read in", () => {
    // --c-series-1 is var(--c-blue), declared once for both looks; at night it is --c-blue's night value.
    expect(tokens.value("--c-series-1", "light")).toBe("#2563eb");
    expect(tokens.value("--c-series-1", "dark")).toBe("#60a5fa");
    expect(tokens.value("--c-series-1", "dark")).toBe(tokens.value("--c-blue", "dark"));
  });

  test("reads colours and numbers as the reader gives them a view", () => {
    expect(tokens.colours(["--c-accent", "--c-line"], "light")).toEqual({ "--c-accent": { r: 21, g: 125, b: 61, a: 1 }, "--c-line": { r: 15, g: 15, b: 15, a: 0.08 } });
    expect(css(tokens.colour("--c-accent", "dark"))).toBe("#4ade80");
    expect(tokens.numbers(["--c-size-sm", "--c-dur", "--c-radius-round", "--c-pop-opacity"], "light")).toEqual({
      "--c-size-sm": 12,
      "--c-dur": 150,
      "--c-radius-round": 0.5,
      "--c-pop-opacity": 1,
    });
  });

  test("lists every token a look sets", () => {
    expect(tokens.names("light")).toEqual(expect.arrayContaining(["--c-page", "--c-series-8", "--c-sheet-slide"]));
    expect(tokens.names("dark")).toEqual(tokens.names("light"));
  });

  test("says a token that is not set, and one that is no colour or number, never a value made up", () => {
    expect(() => tokens.value("--c-nowhere", "light")).toThrow("--c-nowhere is not set");
    expect(() => tokens.colour("--c-sans", "light")).toThrow("a test reads a colour written as");
    expect(() => tokens.numbers(["--c-sans"], "light")).toThrow("--c-sans is");
  });
});

test("a module's token file is read after the Console skin's, its var()s reaching the skin's tokens, colour-mix()es mixed as a browser does", () => {
  const tokens = readTokens(["viewer/console/calendar/calendar.tokens.css"]);
  // color-mix(in srgb, var(--cal-much) 22%, var(--c-surface)), and --cal-much the skin's blue: #2563eb into #ffffff by day.
  expect(tokens.value("--cal-fill-1", "light")).toBe("color-mix(in srgb, #2563eb 22%, #ffffff)");
  expect(css(tokens.colour("--cal-fill-1", "light"))).toBe("#cfddfb");
  // The same declaration at night mixes the night's tokens.
  expect(tokens.value("--cal-fill-1", "dark")).toBe("color-mix(in srgb, #60a5fa 22%, #0f0f0f)");
  // What jsdom (and a browser) computes for 10% of #157d3d in #ffffff: color(srgb 0.908235 0.94902 0.923922).
  expect(css(colourOfText("color-mix(in srgb, #157d3d 10%, #ffffff)"))).toBe("#e8f2ec");
  // A channel on a half byte (196.5) is read as the browser gives it, to six figures: 0.770588, so 196.
  expect(colourOfText("color-mix(in srgb, #157d3d 45%, #ffffff)").g).toBe(196);
});

describe("colourOfText", () => {
  test("reads the ways a token writes a colour in sRGB", () => {
    expect(colourOfText("#abc")).toEqual({ r: 0xaa, g: 0xbb, b: 0xcc, a: 1 });
    expect(colourOfText("#0f0f0f80")).toEqual({ r: 15, g: 15, b: 15, a: 0.502 });
    expect(colourOfText("rgb(1 2 3 / 50%)")).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(colourOfText("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  test("mixes by the shares given, one left out the rest of a hundred, alpha premultiplied, under a hundred fading", () => {
    expect(colourOfText("color-mix(in srgb, #000000, #ffffff)")).toEqual({ r: 128, g: 128, b: 128, a: 1 });
    expect(colourOfText("color-mix(in srgb, #000000, 25% #ffffff)")).toEqual({ r: 64, g: 64, b: 64, a: 1 });
    expect(colourOfText("color-mix(in srgb, #ff0000 40%, transparent)")).toEqual({ r: 255, g: 0, b: 0, a: 0.4 });
    expect(colourOfText("color-mix(in srgb, #ff0000 20%, #0000ff 20%)")).toEqual({ r: 128, g: 0, b: 128, a: 0.4 });
  });

  test("leaves a colour of another space, or a mix in one, to a browser", () => {
    expect(() => colourOfText("oklch(0.5 0.1 200)")).toThrow("a browser resolves the rest");
    expect(() => colourOfText("color-mix(in oklch, #000, #fff)")).toThrow("a test mixes in srgb alone");
  });
});

describe("tokensOf", () => {
  const probe = (text: string) => tokensOf([{ file: "probe.tokens.css", text }], "probe");

  test("takes a look's block over the skin's whatever their order, and a later file's over an earlier's", () => {
    const tokens = tokensOf(
      [
        { file: "a.tokens.css", text: `[data-skin="probe"][data-theme="dark"] { --p: #000002 } [data-skin="probe"] { --p: #000001; --q: #00000a }` },
        { file: "b.tokens.css", text: `[data-skin="probe"] { --q: #00000b } [data-skin="other"] { --q: #00000c }` },
      ],
      "probe",
    );
    expect([tokens.value("--p", "light"), tokens.value("--p", "dark"), tokens.value("--q", "dark")]).toEqual(["#000001", "#000002", "#00000b"]);
  });

  test("takes a var()'s fallback only when its token is not set, and says a token a var() needs that is not", () => {
    const tokens = probe(`[data-skin="probe"] { --set: #111111; --a: var(--set, #222222); --b: var(--unset, var(--set)); --c: 0 0 2px var(--unset) }`);
    expect([tokens.value("--a", "light"), tokens.value("--b", "light")]).toEqual(["#111111", "#111111"]);
    expect(() => tokens.value("--c", "light")).toThrow("--unset is not set (--c uses it)");
  });

  test("says a cycle", () => {
    const tokens = probe(`[data-skin="probe"] { --a: var(--b); --b: var(--a) }`);
    expect(() => tokens.value("--a", "light")).toThrow("--a → --b → --a is a cycle");
  });
});

describe("parseTokenFile", () => {
  test("reads the skin's block and its looks', leaving out what is not a token", () => {
    const text = `/* a note */ [data-skin="probe"] { color-scheme: light; --p-ground: #123456; --p-ink: var(--p-ground) }
      [data-skin="probe"][data-theme="dark"] { --p-ground: #654321; }`;
    expect(parseTokenFile(text)).toEqual([
      { skin: "probe", theme: null, tokens: [["--p-ground", "#123456"], ["--p-ink", "var(--p-ground)"]] },
      { skin: "probe", theme: "dark", tokens: [["--p-ground", "#654321"]] },
    ]);
  });

  test("says a selector that is not a token file's, and text outside any block", () => {
    expect(() => parseTokenFile(`:root { --x: 1px; }`, "x.tokens.css")).toThrow(`x.tokens.css: ":root" is not a token file's selector`);
    expect(() => parseTokenFile(`[data-skin="a"] { --x: 1px; } stray`, "x.tokens.css")).toThrow(`x.tokens.css: "stray" is outside any block`);
  });
});
