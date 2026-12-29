// @vitest-environment jsdom
// The Friend map skin (friendMap.tokens.css), the page's one look: a token file like any other, setting every name the
// Console skin sets, so a part of the seam drawn on this page (whose sheets read the Console's names) never meets an
// unset name, which the reader would throw on (docs/skins.md's "Drawn views"); the page's own names are --fm-…; its
// scale (sizes, corners, timings) is the Console's, so a value of the page's on that scale becomes its token unchanged.
// The person panel's night is read as the browser resolves it: the skin and the panel's sheet in jsdom's page, and the
// skin's reader at a panel on a map view.

import { installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readColours } from "life-archive/sdk/page.ts";

const SKIN = join(import.meta.dirname, "friendMap.tokens.css");
const PANEL = join(import.meta.dirname, "demos/sheets/panel-night.css");
const consoleSkin = readTokens([], "console");
const skin = readTokens([SKIN], "friend-map");

/** Every name the Console skin sets, by day or at night. */
const consoleNames = [...new Set([...consoleSkin.names("light"), ...consoleSkin.names("dark")])].sort();

describe("the Friend map skin", () => {
  it("sets every name the Console skin sets", () => {
    const missing = consoleNames.filter((name) => !skin.names("dark").includes(name));
    expect(missing).toEqual([]);
  });

  it("sets nothing but the Console's names and its own (--fm-…)", () => {
    const stray = skin.names("dark").filter((name) => !consoleNames.includes(name) && !name.startsWith("--fm-"));
    expect(stray).toEqual([]);
  });

  it("is one look, the night's, whatever the root's data-theme says", () => {
    const names = skin.names("dark");
    expect(skin.names("light")).toEqual(names);
    for (const name of names) expect(skin.value(name, "light")).toBe(skin.value(name, "dark"));
  });

  it("resolves every name it sets, each var() to a name it sets too", () => {
    const unresolved = skin.names("dark").filter((name) => {
      try {
        return skin.value(name, "dark").includes("var(");
      } catch {
        return true;
      }
    });
    expect(unresolved).toEqual([]);
  });

  it("takes the Console's scale: its sizes of type, corners, timings and easings", () => {
    const scale = consoleNames.filter((name) => /^--c-(size|radius|dur|ease|pop|sheet)/.test(name));
    expect(scale.length).toBeGreaterThan(30);
    for (const name of scale) expect([name, skin.value(name, "dark")]).toEqual([name, consoleSkin.value(name, "light")]);
  });

  it("draws the stage as it is today: its ground, its words, its accent (you), its lines", () => {
    expect(skin.colours(["--c-page", "--c-text", "--c-muted", "--c-accent", "--c-line", "--c-line-2", "--c-surface", "--c-rail"], "dark")).toEqual({
      "--c-page": { r: 7, g: 11, b: 22, a: 1 },
      "--c-text": { r: 232, g: 238, b: 252, a: 1 },
      "--c-muted": { r: 141, g: 151, b: 173, a: 1 },
      "--c-accent": { r: 244, g: 184, b: 96, a: 1 },
      "--c-line": { r: 200, g: 214, b: 255, a: 0.08 },
      "--c-line-2": { r: 141, g: 151, b: 173, a: 0.28 },
      "--c-surface": { r: 12, g: 18, b: 36, a: 1 },
      "--c-rail": { r: 9, g: 13, b: 26, a: 1 },
    });
  });
});

describe("the person panel's night (demos/sheets/panel-night.css)", () => {
  const ACCENTS = ["--c-accent", "--c-accent-soft", "--c-accent-line"] as const;
  /** A view's glow, made up for these tests. */
  const GLOW = { r: 61, g: 123, b: 255, a: 1 };
  let remove: () => void = () => {};
  beforeAll(() => {
    remove = installTokens([SKIN, PANEL]);
  });
  afterAll(() => remove());

  /** The accent's three colours inside the person panel on a map view whose glow is GLOW, as the browser resolves them. */
  const inPanel = () => {
    const root = document.createElement("div");
    root.dataset.skin = "friend-map";
    root.dataset.theme = "dark";
    const page = document.createElement("div");
    page.className = "demos";
    page.style.setProperty("--panel-glow", `rgb(${GLOW.r} ${GLOW.g} ${GLOW.b})`);
    const panel = document.createElement("aside");
    panel.className = "side-panel";
    page.append(panel);
    root.append(page);
    document.body.append(root);
    try {
      return readColours(panel, ACCENTS)!;
    } finally {
      root.remove();
    }
  };

  it("sets the accent again with its tint and line, so nothing in the panel draws the page's gold", () => {
    const accents = skin.names("dark").filter((name) => name.startsWith("--c-accent"));
    expect(accents.sort()).toEqual([...ACCENTS].sort());
    const panel = inPanel();
    for (const name of ACCENTS) expect([name, { ...panel[name], a: 1 }]).toEqual([name, GLOW]);
  });

  it("makes the tint and line the same strengths of the glow as the skin makes them of the gold", () => {
    const { "--c-accent": gold, "--c-accent-soft": soft, "--c-accent-line": line } = skin.colours(ACCENTS, "dark");
    expect({ ...soft, a: 1 }).toEqual(gold);
    expect({ ...line, a: 1 }).toEqual(gold);
    const panel = inPanel();
    expect(panel["--c-accent"].a).toBe(1);
    expect(panel["--c-accent-soft"].a).toBeCloseTo(soft.a, 2);
    expect(panel["--c-accent-line"].a).toBeCloseTo(line.a, 2);
  });
});
