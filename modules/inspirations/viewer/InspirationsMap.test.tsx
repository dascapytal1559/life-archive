// @vitest-environment jsdom
// The Map tab's controls (InspirationsMap.tsx), with its routes and its canvas's scene mocked (the drawn map itself is
// not here), under StrictMode: the view a radio group; the feeling words and the clusters each one toolbar of toggles in the seam's strip,
// the clusters still lighting the map under the pointer and outlined from it, each chip the same button from one
// drawing to the next; the hits one Tab stop, the open one current; the item in the seam's sheet, which takes the focus
// and gives it back, and Escape closing it from the page beside it but not from a field; Make again and the notice
// handing the focus on; the canvas named for what it is; the skin's colours handed to the scene, and again at once
// when the look changes, no pointer moving, the chips' colours the canvas's own; and axe.

import "../testing/viewerDom.ts";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { css, readColours } from "life-archive/sdk/viewer.ts";
import type { MapAnswer, MapItem, MapSearchAnswer } from "../mapWire.ts";
import { focused, noViolations, settle } from "../testing/viewerDom.ts";
import { InspirationsMap } from "./InspirationsMap.tsx";
import { askMapAgain, fetchMap, fetchMapItem, searchMap } from "./mapApi.ts";
import type { Theme } from "./mapDraw.ts";
import type { SceneEvents } from "./mapScene.ts";

/** The page's own token file. */
const TOKEN_FILES = [join(import.meta.dirname, "inspirations.tokens.css")];
afterAll(installTokens(TOKEN_FILES));

vi.mock("./api.ts", () => ({ fileUrl: (id: number) => `/files/${id}` }));
vi.mock("./mapApi.ts", () => ({ fetchMap: vi.fn(), fetchMapItem: vi.fn(), searchMap: vi.fn(), askMapAgain: vi.fn() }));
/** The scene, drawn by itself in a canvas jsdom has not got: what the page asks of it, and its events to send. */
const scene = vi.hoisted(() => ({ calls: [] as unknown[][], events: null as SceneEvents | null }));
vi.mock("./mapScene.ts", () => ({
  MapScene: class {
    constructor(_canvas: HTMLCanvasElement, on: SceneEvents) {
      scene.events = on;
    }
    destroy() {}
    setData() {}
    setLight() {}
    setTheme(theme: Theme) {
      scene.calls.push(["setTheme", theme]);
    }
    setView(view: string) {
      scene.calls.push(["setView", view]);
    }
    setChipPreview(n: number | null) {
      scene.calls.push(["setChipPreview", n]);
    }
    flyToItems(items: number[]) {
      scene.calls.push(["flyToItems", items]);
    }
    flyToCluster(n: number) {
      scene.calls.push(["flyToCluster", n]);
    }
    zoomBy() {}
    fit() {}
  },
}));

const cluster = (n: number, name: string) => ({ n, name, blurb: `the ${name} ones`, size: 10 + n });
const MAP: MapAnswer = {
  status: { set: "real", items: 3, described: null, embedded: 3, embedder: { model: "made-up-embedder", unavailable: null }, map: { madeAt: Date.UTC(2026, 10, 1), k: 2, items: 3, method: "kmeans", namedBy: "a made-up model", stale: false } },
  clusters: [cluster(0, "rain"), cluster(1, "harbours")],
  points: [1, 2, 3].map((item) => ({ item, x: item / 4, y: item / 4, cluster: item % 2, name: `thing ${item}`, captioned: false, form: "post", thumb: null, tile: null })),
  atlas: null,
};
const hit = (item: number) => ({ item, name: `thing ${item}`, score: 0.5 - item / 100, cluster: item % 2, caption: "", description: null, picture: null });
const FOUND: MapSearchAnswer = { set: "real", q: "rainy Sunday calm", hits: [hit(1), hit(2), hit(3)], clusters: [] };
const itemOf = (item: number): MapItem => ({ set: "real", item, name: `thing ${item}`, platform: "web", form: "post", link: null, author: null, caption: "", postText: null, description: null, tags: [], aiTags: [], picture: null, cluster: null });

beforeEach(() => {
  history.replaceState(null, "", "/console/inspirations/map");
  scene.calls.splice(0);
  vi.mocked(fetchMap).mockResolvedValue(MAP);
  vi.mocked(searchMap).mockResolvedValue(FOUND);
  vi.mocked(fetchMapItem).mockImplementation(async (_, item) => itemOf(item));
});
afterEach(() => {
  vi.clearAllMocks();
  root.remove();
});

const onOpen = vi.fn();
/** The console's root, as the page sits in it: the skin's tokens reach the map from here. */
let root: HTMLElement;
async function map() {
  root = Object.assign(document.createElement("div"), { className: "console" });
  root.dataset.skin = "console";
  root.dataset.theme = "light";
  document.body.append(root);
  render(<InspirationsMap onOpen={onOpen} />, { container: root });
  const user = userEvent.setup();
  await screen.findByRole("toolbar", { name: "Clusters" });
  return user;
}
const card = () => screen.queryByRole("dialog", { name: "The item" });
const query = (name: string) => new URLSearchParams(location.search).get(name);

test("the view is one of two, a radio group with one Tab stop, the arrows choosing; each says what it shows", async () => {
  const user = await map();
  const views = screen.getByRole("radiogroup", { name: "How the map is drawn" });
  const [plain, patches] = within(views).getAllByRole("radio");
  expect([plain.textContent, plain.getAttribute("aria-checked"), plain.tabIndex, patches.tabIndex]).toEqual(["Map", "true", 0, -1]);
  expect(patches.title).toBe("Each cluster packed apart, its name inside it");
  act(() => plain.focus());
  await user.keyboard("{ArrowRight}");
  expect(patches.getAttribute("aria-checked")).toBe("true");
  expect(query("view")).toBe("patches");
  expect(scene.calls).toContainEqual(["setView", "patches"]);
  await noViolations();
});

test("the feeling words: one toolbar of toggles, the arrows along it, the one searched pressed", async () => {
  const user = await map();
  const feel = screen.getByRole("toolbar", { name: "Feel" });
  const words = within(feel).getAllByRole("button");
  // A row too long for its box (a phone's, one line) scrolls in the strip, never the page.
  expect(feel.closest('[data-slot="strip"]')?.getAttribute("data-part")).toBe("imap-strip");
  expect(words.map((word) => word.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
  expect(words[0].className).toBe("insp__tag");
  act(() => words[0].focus());
  await user.keyboard("{ArrowRight}{Enter}");
  expect(query("feel")).toBe("electric late-night");
  await waitFor(() => expect(words[1].getAttribute("aria-pressed")).toBe("true"));
  expect(words[0].getAttribute("aria-pressed")).toBe("false");
});

test("the clusters: one toolbar of toggles, the pointer's link both ways, each chip the same button from one drawing to the next", async () => {
  const user = await map();
  const clusters = screen.getByRole("toolbar", { name: "Clusters" });
  const [rain, harbours] = within(clusters).getAllByRole("button");
  expect(clusters.closest('[data-slot="strip"]')?.getAttribute("data-part")).toBe("imap-strip");
  expect([rain.className, rain.style.getPropertyValue("--dot") !== "", rain.title, rain.tabIndex, harbours.tabIndex]).toEqual(["imap__cluster", true, "the rain ones", 0, -1]);
  // A mouse on a chip lights its cluster on the map; a finger does not.
  fireEvent.pointerEnter(harbours, { pointerType: "mouse" });
  fireEvent.pointerLeave(harbours, { pointerType: "mouse" });
  fireEvent.pointerEnter(rain, { pointerType: "touch" });
  expect(scene.calls.filter(([what]) => what === "setChipPreview")).toEqual([["setChipPreview", 1], ["setChipPreview", null]]);
  // The pointer on a cluster on the map outlines its chip: the same buttons, drawn again.
  act(() => scene.events!.preview!(1));
  expect(harbours.hasAttribute("data-preview")).toBe(true);
  expect(rain.hasAttribute("data-preview")).toBe(false);
  expect(within(clusters).getAllByRole("button")).toEqual([rain, harbours]);
  act(() => scene.events!.preview!(null));
  expect(harbours.hasAttribute("data-preview")).toBe(false);
  // Chosen by a key: pressed, flown to, its blurb said under the chips.
  act(() => rain.focus());
  await user.keyboard("{ArrowRight} ");
  expect(harbours.getAttribute("aria-pressed")).toBe("true");
  expect(scene.calls).toContainEqual(["flyToCluster", 1]);
  expect(screen.getByText("the harbours ones")).toBeTruthy();
  await user.keyboard(" ");
  expect(harbours.getAttribute("aria-pressed")).toBe("false");
  await noViolations();
});

test("the hits: one Tab stop, the arrows down them; one opened is current, its item in the sheet, which takes the focus and gives it back", async () => {
  history.replaceState(null, "", "/console/inspirations/map?feel=rainy+Sunday+calm");
  const user = await map();
  const hits = await screen.findByRole("list", { name: "Hits" });
  const [first, second, third] = within(hits).getAllByRole("button");
  expect([first.tabIndex, second.tabIndex, third.tabIndex]).toEqual([0, -1, -1]);
  act(() => first.focus());
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(document.activeElement).toBe(third);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(card()).not.toBeNull());
  await settle();
  expect(card()!.contains(document.activeElement)).toBe(true);
  expect(third.getAttribute("aria-current")).toBe("true");
  expect(third.tabIndex).toBe(0);
  expect(scene.calls).toContainEqual(["flyToItems", [3]]);
  expect(await within(card()!).findByRole("heading", { name: "3thing 3" })).toBeTruthy();
  await noViolations();
  await user.click(within(card()!).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(card()).toBeNull());
  await settle();
  expect(document.activeElement).toBe(third);
  expect(third.getAttribute("aria-current")).toBeNull();
  // Escape from inside it: the same.
  await user.keyboard("{Enter}");
  await waitFor(() => expect(card()).not.toBeNull());
  await settle();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(card()).toBeNull());
  await settle();
  expect(document.activeElement).toBe(third);
});

test("Escape closes the item from the page beside it, but not from the feeling search, which keeps its own", async () => {
  history.replaceState(null, "", "/console/inspirations/map?feel=rainy+Sunday+calm");
  const user = await map();
  const [first, second] = within(await screen.findByRole("list", { name: "Hits" })).getAllByRole("button");
  await user.click(first);
  await waitFor(() => expect(card()).not.toBeNull());
  // In the feeling search: the field's.
  await user.click(screen.getByRole("searchbox", { name: "Feeling search" }));
  await user.keyboard("{Escape}");
  await settle();
  expect(card()).not.toBeNull();
  // On another hit, beside it: the page's, and the card closes.
  await user.click(second);
  await waitFor(() => expect(within(card()!).getByRole("heading", { name: "2thing 2" })).toBeTruthy());
  act(() => second.focus());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(card()).toBeNull());
});

test("Make again, gone while the map is made again, hands the focus to the notice's ✕; the ✕ to the view chosen", async () => {
  vi.mocked(askMapAgain).mockImplementation(async () => {
    vi.mocked(fetchMap).mockResolvedValue({ ...MAP, status: { ...MAP.status, map: { ...MAP.status.map!, stale: true } } });
    return MAP.status;
  });
  const user = await map();
  await user.click(screen.getByRole("button", { name: "Make again" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Make again" })).toBeNull());
  await settle();
  expect(screen.getByRole("status").textContent).toBe("Asked: the server makes the map again within a minute or two.");
  expect(focused()).toBe("Dismiss");
  await user.keyboard("{Enter}");
  await settle();
  expect(screen.queryByRole("status")).toBeNull();
  expect(focused()).toBe("Map");
});

test("the canvas: an application of its own keys, named a map, its keys said", async () => {
  await map();
  const canvas = screen.getByRole("application");
  expect(canvas.getAttribute("aria-roledescription")).toBe("map");
  expect(canvas.getAttribute("aria-keyshortcuts")).toBe("+ - 0 ArrowUp ArrowDown ArrowLeft ArrowRight");
  expect(canvas.getAttribute("aria-label")).toMatch(/^A map of 3 inspirations in 2 clusters/);
  expect(canvas.tabIndex).toBe(0);
});

/** Every theme the page handed the scene, in order. */
const themes = () => scene.calls.filter(([what]) => what === "setTheme").map(([, theme]) => theme as Theme);
/** A chip's colour, resolved where it sits, as the canvas takes a colour. */
const chipColour = (chip: HTMLElement) => css(readColours(chip, ["--dot"])!["--dot"]);
const sheets: HTMLStyleElement[] = [];
afterEach(() => sheets.splice(0).forEach((sheet) => sheet.remove()));
/** A second skin, put in the page: every colour written another way (rgb(), a name, a mix of two), its own faces. */
function probeSkin(): void {
  const clusters = Array.from({ length: 20 }, (_, i) => `--insp-cluster-${i + 1}: rgb(${i * 10}, 100, 200);`).join(" ");
  const sheet = Object.assign(document.createElement("style"), {
    textContent: `[data-skin="probe"] { --c-surface: rgb(18, 52, 86); --c-text: white; --c-muted: color-mix(in srgb, #000000 50%, #ffffff); --c-faint: #333333; --insp-name-fog-edge: transparent; ${clusters} --c-sans: serif; --c-mono: monospace; }`,
  });
  document.head.append(sheet);
  sheets.push(sheet);
}

test("the skin's colours reach the scene as it mounts, read from the token files, the chips' colours the canvas's own", async () => {
  await map();
  const tokens = readTokens(TOKEN_FILES);
  const day = themes().at(-1)!;
  expect(day).toMatchObject({ surface: "#ffffff", text: "#0f0f0f", muted: "#525252", fogEdge: "rgba(0, 0, 0, 0)" });
  expect(day.clusters.slice(0, 4)).toEqual(["#4e79a7", "#f28e2b", "#e15759", "#76b7b2"]);
  expect(day.tints[5]).toBe("#524720");
  expect([day.font, day.mono]).toEqual([tokens.value("--c-sans", "light"), tokens.value("--c-mono", "light")]);
  // One theme, however often the page draws: StrictMode's second scene is given the same one.
  expect(new Set(themes()).size).toBe(1);
  const [rain, harbours] = within(screen.getByRole("toolbar", { name: "Clusters" })).getAllByRole("button");
  expect([chipColour(rain!), chipColour(harbours!)]).toEqual([day.clusters[0], day.clusters[1]]);
  // Choosing a cluster draws the page again, but the look has not changed: no new theme.
  fireEvent.click(harbours!);
  await settle();
  expect(new Set(themes()).size).toBe(1);
});

test("a change of look or of skin hands the scene its new colours at once, no pointer moving, and the chips follow", async () => {
  await map();
  const before = themes().length;
  root.dataset.theme = "dark";
  await act(() => Promise.resolve());
  expect(themes().length).toBe(before + 1);
  const night = themes().at(-1)!;
  expect(night).toMatchObject({ surface: "#0f0f0f", text: "#f5f5f5", muted: "#a8a8a8", fogEdge: "rgba(0, 0, 0, 0)" });
  expect(night.tints[5]).toBe("#f3e8c1");
  expect(night.clusters[3]).toBe("#76b7b2");
  probeSkin();
  root.dataset.skin = "probe";
  await act(() => Promise.resolve());
  const probe = themes().at(-1)!;
  expect(probe).toMatchObject({ surface: "#123456", text: "#ffffff", muted: "#808080", fogEdge: "rgba(0, 0, 0, 0)", font: "serif", mono: "monospace" });
  expect(probe.clusters.slice(0, 2)).toEqual(["#0064c8", "#0a64c8"]);
  const [rain] = within(screen.getByRole("toolbar", { name: "Clusters" })).getAllByRole("button");
  expect(chipColour(rain!)).toBe("#0064c8");
});
