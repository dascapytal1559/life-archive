// @vitest-environment jsdom
// The drawn views' palette (drawnColours.ts): the skin's tokens at today's values, opaque, read once where the page's
// root sits inside the skin's root, handed by the provider to what is under it and to nothing beside it, its children
// mounted afresh when the skin changes and not drawn without a palette; useDrawn() outside one an error; the caches kept
// apart palette by palette.

import { installSkin, OnSkin, skinDrawn } from "../../../testing/drawn.tsx";
import { join } from "node:path";
import { readTokens } from "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { communityColor, DRAWN_TOKENS, drawnCache, drawnOf, drawnOnce, DrawnProvider, useDrawn, useDrawnColours, type Drawn } from "./drawnColours.ts";

const SKIN = join(import.meta.dirname, "../friendMap.tokens.css");
const palette = () => readTokens([SKIN], "friend-map").colours(DRAWN_TOKENS, "dark");

/** Today's colours, as the views drew them before the skin held them (palette.ts, ringColours.ts, orbitsTheme.ts, webTheme.ts, City.tsx, cityGl.ts). */
const TODAY: Drawn = {
  marks: { ground: "#070b16", text: "#e8eefc", muted: "#8d97ad", me: "#f4b860", them: "#6fd0c6", warm: "#ff9e5e", cool: "#6aa8ff", loner: "#8a93a6", sheen: "#ffffff", shade: "#000000", sunCore: "#fff8e8" },
  groups: ["#f6c177", "#9ccfd8", "#c4a7e7", "#ebbcba", "#a6da95", "#f5a97f", "#8bd5ca", "#b7bdf8", "#eed49f", "#91d7e3", "#f0c6c6", "#c6a0f6"],
  rings: ["#ec9a6a", "#c98196", "#8d7fbf"],
  web: { ground: "#030812", dark: "#070c17", strand: "#ffb347", beam: "#39d8ff", split: "#ff3b6b" },
  // The lights were linear [0.07, 0.62, 1] and [0.55, 0.88, 1]: the nearest sRGB bytes.
  city: { name: "#cdf3ff", picked: "#ffffff", avenue: "#5fc4d8", you: "#bdf4ff", glow: "#4de3ff", neon: "#4bceff", neonWhite: "#c4f1ff" },
};

describe("the drawn views' palette", () => {
  it("is the skin's tokens at the values the views drew with before", () => {
    expect(skinDrawn()).toEqual(TODAY);
  });

  it("names each token once, every one set in the skin and opaque", () => {
    expect(new Set(DRAWN_TOKENS).size).toBe(DRAWN_TOKENS.length);
    const read = palette();
    expect(DRAWN_TOKENS.filter((name) => read[name].a !== 1)).toEqual([]);
  });

  it("takes the City's lights back to within a byte's rounding of what they were in linear light", () => {
    const linear = (hex: string) => [1, 3, 5].map((at) => ((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))(parseInt(hex.slice(at, at + 2), 16) / 255));
    const near = (got: number[], was: number[]) => got.every((x, i) => Math.abs(x - was[i]!) < 0.005);
    expect(near(linear(TODAY.city.neon), [0.07, 0.62, 1])).toBe(true);
    expect(near(linear(TODAY.city.neonWhite), [0.55, 0.88, 1])).toBe(true);
  });

  it("refuses a token with an alpha, naming it", () => {
    const read = palette();
    expect(() => drawnOf({ ...read, "--fm-web-beam": { ...read["--fm-web-beam"], a: 0.5 } })).toThrow(/--fm-web-beam has an alpha of 0\.5/);
    expect(() => drawnOf({ ...read, "--c-page": { ...read["--c-page"], a: 0 } })).toThrow(/--c-page/);
  });

  it("in a built page says a token with an alpha on the console and gives no palette, never a crash", async () => {
    vi.stubEnv("DEV", false);
    vi.resetModules();
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const built = await import("./drawnColours.ts");
      const read = palette();
      expect(built.drawnOf({ ...read, "--fm-sun-core": { ...read["--fm-sun-core"], a: 0.5 } })).toBeNull();
      expect(said.mock.calls.map(([text]) => String(text))).toEqual([expect.stringMatching(/^TokenError: --fm-sun-core has an alpha of 0\.5/)]);
      expect(built.drawnOf(read)).toEqual(TODAY);
    } finally {
      said.mockRestore();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("gives a friend group its colour in turn, and the lone ones the grey", () => {
    const drawn = skinDrawn();
    expect([-1, 0, 11, 12, 25].map((n) => communityColor(drawn, n))).toEqual(["#8a93a6", "#f6c177", "#c6a0f6", "#f6c177", "#9ccfd8"]);
  });
});

describe("the caches", () => {
  const other = (): Drawn => ({ ...skinDrawn(), marks: { ...skinDrawn().marks } });

  it("works a thing out once for each palette, and again for another", () => {
    const make = vi.fn((drawn: Drawn) => ({ me: drawn.marks.me }));
    const once = drawnOnce(make);
    const a = skinDrawn();
    const b = other();
    expect(once(a)).toBe(once(a));
    expect(once(b)).not.toBe(once(a));
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("keeps a key's thing apart palette by palette, and starts again past its limit", () => {
    const make = vi.fn((drawn: Drawn, key: string) => `${drawn.marks.me} ${key}`);
    const cache = drawnCache(make, 2);
    const a = skinDrawn();
    const b = { ...other(), marks: { ...other().marks, me: "#123456" as const } };
    expect(cache(a, "#3d7bff")).toBe("#f4b860 #3d7bff");
    expect(cache(b, "#3d7bff")).toBe("#123456 #3d7bff");
    expect(cache(a, "#3d7bff")).toBe("#f4b860 #3d7bff");
    expect(make).toHaveBeenCalledTimes(2);
    // Past two keys for one palette, it starts again: the first key is worked out anew.
    for (const key of ["#000001", "#000002", "#000003"]) cache(a, key);
    cache(a, "#3d7bff");
    expect(make).toHaveBeenCalledTimes(6);
  });
});

describe("useDrawnColours, <DrawnProvider> and useDrawn()", () => {
  let remove: () => void = () => {};
  beforeAll(() => {
    remove = installSkin();
  });
  afterAll(() => remove());

  /** Each mount of Shows, by its own object (StrictMode runs an effect twice on one mount). */
  const mounts = new Set<object>();
  function Shows() {
    const drawn = useDrawn();
    const [self] = useState(() => ({}));
    useEffect(() => {
      mounts.add(self);
    }, [self]);
    return <output aria-label="sun">{drawn.marks.me}</output>;
  }

  it("reads the palette where the page sits, as the skin file gives it, and hands it on", () => {
    let seen: Drawn | null = null;
    function Takes() {
      seen = useDrawn();
      return null;
    }
    render(
      <OnSkin>
        <Shows />
        <Takes />
      </OnSkin>,
    );
    expect(screen.getByLabelText("sun").textContent).toBe("#f4b860");
    expect(seen).toEqual(TODAY);
  });

  it("leaves nothing of the reader's in the page once it has read", () => {
    const { container } = render(
      <OnSkin>
        <Shows />
      </OnSkin>,
    );
    expect(screen.getByLabelText("sun").textContent).toBe("#f4b860");
    expect(container.querySelector("[data-token-probe]")).toBeNull();
  });

  it("without a palette (a wrong token in a built page) draws nothing under it, and what is beside it as ever", () => {
    render(
      <>
        <button type="button">Beside</button>
        <DrawnProvider drawn={null}>
          <Shows />
        </DrawnProvider>
      </>,
    );
    expect(screen.queryByLabelText("sun")).toBeNull();
    expect(screen.getByRole("button", { name: "Beside" })).toBeDefined();
  });

  it("mounts its children afresh when the skin gives another palette, and not when it gives the same", async () => {
    // A look of the page's skin that moves the sun, for this test alone.
    const look = document.createElement("style");
    look.textContent = `[data-skin="friend-map"][data-theme="light"] { --fm-me: #123456; }`;
    document.head.append(look);
    try {
      mounts.clear();
      const { container } = render(
        <OnSkin>
          <Shows />
        </OnSkin>,
      );
      const root = container.querySelector("[data-skin]")!;
      expect(mounts.size).toBe(1);
      // The same palette under another attribute: nothing mounts again.
      // The skin's root is watched by a MutationObserver, which answers in a microtask.
      await act(async () => root.setAttribute("data-theme", "dark"));
      expect(mounts.size).toBe(1);
      await act(async () => root.setAttribute("data-theme", "light"));
      expect(screen.getByLabelText("sun").textContent).toBe("#123456");
      expect(mounts.size).toBe(2);
    } finally {
      look.remove();
    }
  });

  it("is an error under no provider, never a fallback", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => render(<Shows />)).toThrow(/useDrawn\(\) was called outside <DrawnProvider>/);
    } finally {
      quiet.mockRestore();
    }
  });

  it("is an error outside the skin's root", () => {
    function Page() {
      const root = useRef<HTMLDivElement>(null);
      const drawn = useDrawnColours(root);
      return (
        <div ref={root} className="page">
          <DrawnProvider drawn={drawn}>
            <Shows />
          </DrawnProvider>
        </div>
      );
    }
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      let thrown: unknown = null;
      try {
        render(
          <div data-skin="console">
            <Page />
          </div>,
        );
      } catch (error) {
        thrown = error;
      }
      // StrictMode runs the read twice, so React gives both errors together.
      const errors = thrown instanceof AggregateError ? thrown.errors : [thrown];
      expect(errors.length).toBeGreaterThan(0);
      for (const error of errors) expect(String(error)).toMatch(/TokenError: --fm-me is not set where <div\.page> reads it/);
    } finally {
      quiet.mockRestore();
    }
  });
});
