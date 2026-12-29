// @vitest-environment jsdom
// The scene Orbits hands the Spider web's canvases (Orbits.tsx, WebLayer.tsx): the same one, render after render, until
// something in it changes. The canvases are drawn when they are handed a new scene, and the web is lively for a while
// after, so a scene made anew on every render (as it was) would have a page that merely re-rendered draw, and stay busy.
// Drawn in jsdom on a made-up sky of no one, with a web layer that only keeps the scenes it is handed.

import { installSkin, OnSkin } from "../../../testing/drawn.tsx";
import { act, render } from "@testing-library/react";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import { provideApp, type AppApi } from "../appApi.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import type { DemoModel } from "./model.ts";
import type { WebScene } from "./webLook.ts";

const scenes = vi.hoisted(() => [] as unknown[]);
vi.mock("./WebLayer.tsx", () => ({
  WebLayer: ({ scene, children }: { scene: unknown; children: ReactNode }) => {
    scenes.push(scene);
    return children;
  },
}));

const { WebView } = await import("./Orbits.tsx");

const MODEL = { now: Date.now(), months: ["2026-01", "2026-02"], people: [], groups: [], links: [], settings: DEFAULT_SETTINGS, archivedCount: 0, hideEntries: [], hiddenCount: 0 } as unknown as DemoModel;
const PROPS = { model: MODEL, width: 800, height: 600, inset: 60, hover: () => {}, open: () => {} };

provideApp({ mePhoto: async () => null } as unknown as AppApi);

let remove: () => void = () => {};
beforeAll(() => {
  remove = installSkin();
  // No animation frame runs: the people's move into place (useTween) would hand over a new scene each frame, as it should.
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterAll(() => {
  remove();
  vi.unstubAllGlobals();
});

test("the web layer is handed the same scene until something in it changes", () => {
  const view = (props: typeof PROPS) => (
    <OnSkin>
      <WebView {...props} />
    </OnSkin>
  );
  const { rerender } = render(view(PROPS));
  const first = scenes.at(-1) as WebScene;
  expect(first.width).toBe(800);
  // Drawn again with nothing changed: the layer is rendered again, with the scene it had.
  const renders = scenes.length;
  rerender(view({ ...PROPS }));
  expect(scenes.length).toBeGreaterThan(renders);
  expect(scenes.at(-1)).toBe(first);
  // A new size: a new scene.
  rerender(view({ ...PROPS, width: 820 }));
  const next = scenes.at(-1) as WebScene;
  expect(next).not.toBe(first);
  expect(next.width).toBe(820);
  // And that one stays.
  rerender(view({ ...PROPS, width: 820 }));
  expect(scenes.at(-1)).toBe(next);
});

test("turning on Reduce motion while the web is open stills it: the scene says so at once", () => {
  const heard = new Set<() => void>();
  const asked = { reduced: false };
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === "(prefers-reduced-motion: reduce)" && asked.reduced;
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => heard.add(listener),
    removeEventListener: (_: string, listener: () => void) => heard.delete(listener),
  }));
  render(
    <OnSkin>
      <WebView {...PROPS} />
    </OnSkin>,
  );
  expect((scenes.at(-1) as WebScene).reduced).toBe(false);
  asked.reduced = true;
  act(() => {
    for (const listener of heard) listener();
  });
  expect((scenes.at(-1) as WebScene).reduced).toBe(true);
});
