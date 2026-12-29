// @vitest-environment jsdom
// The map views' page as a built page draws it, on Reciprocity over an empty made-up map the stub archive answers with
// at once, at a size the stage reports: with the skin as it is, the drawn view draws (its beam's gradient); with a drawn
// view's token wrong (drawnColours.ts), the reader says so on the console and the drawn view draws nothing, while the
// rest of the page, its header and view switcher, is drawn as ever. In a demo (demoMode.ts): "Friend Map" alone at the
// top left (the tab's title is its html's: demo/index.html's), no switcher, the settings menu holding Orbits and the Spider web and the view's settings
// unfolded, the Spider web for a view it does not offer, and the Query bar's examples; none of them outside one. Every other
// request is a stub that never answers. Each is drawn as the page's entry draws it (../main.tsx): the view the address
// names fetched first.

import { vi } from "vitest";

vi.hoisted(() => vi.stubEnv("DEV", false));

import { installSkin } from "../../../testing/drawn.tsx";
import { act, render, screen, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { type AppApi, provideApp } from "../appApi.ts";
import type { RelationshipsReport } from "../archive.ts";
import { type ArchiveApi, provideArchive } from "../archiveApi.ts";
import { appPath } from "../mount.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { demoAt, orbits3d, web } from "./catalog.ts";
import { Demos } from "./Demos.tsx";

const EMPTY_MAP: RelationshipsReport = { generatedAt: Date.now(), gapDays: 30, people: [], archivedCount: 0, groups: [], unlinks: [], catchUps: [], callDays: [] };

/** An api whose `answers` answer at once, and whose every other request never does. */
const stub = <T extends object>(answers: Record<string, unknown>) =>
  new Proxy({} as T, {
    get: (_t, key: string) => (key in answers ? async () => answers[key] : key === "follow" ? () => () => {} : () => new Promise(() => {})),
  });

/** A stage that reports a size as soon as it is watched, as a browser's does. */
class SizedObserver {
  private readonly told: ResizeObserverCallback;
  constructor(told: ResizeObserverCallback) {
    this.told = told;
  }
  observe(target: Element) {
    queueMicrotask(() => this.told([{ target, contentRect: { width: 800, height: 600 }, borderBoxSize: [{ inlineSize: 800, blockSize: 60 }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver));
  }
  unobserve() {}
  disconnect() {}
}

let remove: () => void = () => {};
const observer = globalThis.ResizeObserver;
beforeAll(() => {
  const skin = installSkin();
  document.documentElement.dataset.skin = "friend-map";
  document.documentElement.dataset.theme = "dark";
  globalThis.ResizeObserver = SizedObserver as unknown as typeof ResizeObserver;
  remove = () => {
    skin();
    delete document.documentElement.dataset.skin;
    delete document.documentElement.dataset.theme;
    globalThis.ResizeObserver = observer;
    vi.unstubAllEnvs();
  };
});
afterAll(() => remove());
beforeEach(() => {
  window.history.pushState(null, "", "/reciprocity");
  provideArchive(stub<ArchiveApi>({ relationships: EMPTY_MAP, tags: [] }));
  provideApp(stub<AppApi>({ settings: { settings: DEFAULT_SETTINGS, problems: [] } }));
});

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
/** The page, in a demo or not, drawn as its entry draws it: the code of the view at the address fetched first. */
const draw = async ({ demo = false } = {}) => {
  await demoAt(appPath(window.location.pathname), demo).load();
  render(<Demos demo={demo} />);
};
const beam = () => document.querySelector("#recip-beam");

test("with the skin as it is, the drawn view draws in it", async () => {
  await draw();
  await settle();
  expect(beam()).not.toBeNull();
});

let wrong: HTMLStyleElement;
afterEach(() => wrong?.remove());

test("a drawn token wrong in a built page draws no drawn view but leaves the page's header drawn, and says why on the console", async () => {
  wrong = Object.assign(document.createElement("style"), { textContent: `[data-skin="friend-map"] { --fm-me: rgba(244, 184, 96, 0.5); }` });
  document.head.append(wrong);
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await draw();
    await settle();
    expect(screen.getByRole("banner")).toBeDefined();
    expect(beam()).toBeNull();
    expect(said.mock.calls.map(([message]) => String(message))).toContainEqual(expect.stringMatching(/TokenError: --fm-me has an alpha of 0\.5/));
  } finally {
    said.mockRestore();
  }
});

/**
 * The page's parts a demo changes: the top left's heading and crumb, whether the view switcher and the settings menu
 * are there, and the Query bar's examples button.
 */
const demoParts = () => ({
  heading: screen.getByRole("heading", { level: 1 }).textContent,
  crumb: document.querySelector(".view-switcher__crumb")?.textContent ?? null,
  switcher: screen.queryByRole("button", { description: "Switch view" }) !== null,
  settings: screen.queryByRole("button", { name: "Settings" }) !== null,
  examples: screen.queryByRole("button", { name: /^Examples:/ }) !== null,
});
const transcript = () => within(screen.getByRole("search", { name: "Query" })).getByRole("textbox", { name: "Transcript" });
/** The settings menu's links, opened: each view's name, the one shown marked. */
const menuViews = async () => {
  await act(async () => screen.getByRole("button", { name: "Settings" }).click());
  const menu = screen.getByRole("dialog", { name: "Settings" });
  return within(menu).getAllByRole("link").map((link) => (link.getAttribute("aria-current") === "page" ? `${link.textContent} (shown)` : link.textContent));
};

test("in a demo, the top left is the page's name alone, the views and settings are in the settings menu, and the Query bar offers examples", async () => {
  window.history.pushState(null, "", "/spider");
  await draw({ demo: true });
  await settle();
  expect(demoParts()).toEqual({ heading: "Friend Map", crumb: null, switcher: false, settings: true, examples: true });
  // The box only shows the example picked: nothing to type into.
  expect(transcript().hasAttribute("readonly")).toBe(true);
  expect(screen.queryByRole("note")).toBeNull();
  expect(await menuViews()).toEqual(["Orbits", "Spider web (shown)"]);
  // The view's settings, shown at once under their heading: nothing to unfold.
  const menu = screen.getByRole("dialog", { name: "Settings" });
  expect(within(menu).getByRole("region", { name: "Spider web settings" })).toBeTruthy();
  expect(within(menu).queryByRole("button", { expanded: false })).toBeNull();
});

test("going to a view asks for its code afresh, by a link and by Back, so one whose code did not come is fetched again", async () => {
  window.history.pushState(null, "", "/spider");
  await draw({ demo: true });
  await settle();
  // A demo's Orbits is Orbits 3D.
  const toOrbits = vi.spyOn(orbits3d, "load");
  const toWeb = vi.spyOn(web, "load");
  try {
    await menuViews();
    await act(async () => within(screen.getByRole("dialog", { name: "Settings" })).getByRole("link", { name: "Orbits" }).click());
    await settle();
    expect([toOrbits.mock.calls.length, toWeb.mock.calls.length]).toEqual([1, 0]);
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    });
    await settle();
    expect([toOrbits.mock.calls.length, toWeb.mock.calls.length]).toEqual([1, 1]);
  } finally {
    toOrbits.mockRestore();
    toWeb.mockRestore();
  }
});

// The captain, 29 December 2026, of the life archive's demo: "default this to spider web as well".
test("in a demo, a view it does not offer opens the Spider web", async () => {
  // beforeEach's address is Reciprocity's, a frozen view.
  await draw({ demo: true });
  await settle();
  expect(await menuViews()).toEqual(["Orbits", "Spider web (shown)"]);
});

test("outside a demo, none of it: the switcher, and no settings menu", async () => {
  window.history.pushState(null, "", "/circles");
  await draw();
  await settle();
  expect(demoParts()).toEqual({ heading: "Circles", crumb: "Friend map", switcher: true, settings: false, examples: false });
  expect(transcript().hasAttribute("readonly")).toBe(false);
});
