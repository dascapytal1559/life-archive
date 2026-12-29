// @vitest-environment jsdom
// The playback as the seam's dialog (Playback.tsx), its scenes stood in for: named and modal, the focus on Close while
// the route loads, then on Play, kept inside it, and Escape closing it; what the route is shown over and the speed each
// a radio group with one Tab stop, a kind that failed shown and not chosen; the page-wide keys giving way to a focused
// control (a button's own Space, a radio group's arrows, the slider's keys) and heard once for the playback's life; the
// slider named, its value said as a clock, its arrows and Page keys a recording's steps; the ?record=1 rig; axe; and
// the scenes made in the skin's palette where the player sits, a new one reaching each scene made while it is open.

// What jsdom lacks for the seam's controls, and React's StrictMode as the page draws it: the SDK's start of a test.
import { BASEMAP_TOKENS, installTokens, readTokens } from "life-archive/sdk/testingDom.ts";
import { MAP_COLOURS, mapPaletteOf } from "life-archive/sdk/viewer.ts";
import { join } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PlaybackTrack } from "../../wire.ts";
import { localScene } from "./localScene.ts";
import { photorealScene } from "./photorealScene.ts";
import { Playback } from "./Playback.tsx";
import { SCENE_COLOURS, SCENE_NUMBERS, type PlaybackScene, type ScenePalette } from "./scene.ts";

vi.mock("./localScene.ts", () => ({ localScene: vi.fn() }));
vi.mock("./photorealScene.ts", () => ({ photorealScene: vi.fn() }));
vi.mock("./terrainSampler.ts", () => ({ groundUnder: vi.fn(async () => () => null) }));

/** A metre in degrees of longitude at the equator. */
const M = 1 / 111_195;

/** A made-up ride east along the equator in the sea, a point a second at 5 m/s for ten minutes, no pauses. */
function madeUpTrack(photoreal: boolean): PlaybackTrack {
  const t = Array.from({ length: 601 }, (_, i) => i);
  return {
    id: "made-up-ride",
    title: "Morning ride",
    start: "2026-11-02T07:30",
    family: "ride",
    points: { t, lat: t.map(() => 0), lon: t.map((i) => i * 5 * M), distance: t.map((i) => i * 5), altitude: null },
    heartRate: null,
    heartRateNote: "No heart rate recorded",
    zones: [],
    map: { region: "made-up-sea", maxZoom: 14, south: 0, west: 0 },
    terrain: null,
    photoreal: photoreal ? { via: "google", key: "made-up-key" } : null,
  };
}

const scene = (kind: "local" | "photoreal"): PlaybackScene =>
  ({ kind, show: vi.fn(), setPalette: vi.fn(), resize: vi.fn(), destroy: vi.fn(), groundAt: () => null }) as unknown as PlaybackScene;

const TOKEN_FILES = [BASEMAP_TOKENS, join(import.meta.dirname, "playback.tokens.css")];
afterAll(installTokens(TOKEN_FILES));
const tokens = readTokens(TOKEN_FILES);
/** The scenes' palette in a look, as the token files give it. */
const paletteIn = (look: "light" | "dark"): ScenePalette => ({
  map: mapPaletteOf(tokens.colours(MAP_COLOURS, look), { "--map-flavour": tokens.value("--map-flavour", look) }),
  colours: tokens.colours(SCENE_COLOURS, look),
  numbers: tokens.numbers(SCENE_NUMBERS, look),
});

/** The skin's root the page draws the playback in (the console's), in the day look. */
let skinRoot: HTMLDivElement;
beforeEach(() => {
  skinRoot = Object.assign(document.createElement("div"), { className: "console" });
  skinRoot.dataset.skin = "console";
  skinRoot.dataset.theme = "light";
  document.body.append(skinRoot);
});
afterEach(() => skinRoot.remove());

/** Two frames: the dialog takes the focus, and the frame loop writes the slider, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

let answer: (track: PlaybackTrack) => void;

beforeEach(() => {
  history.replaceState(null, "", "/console/fitness?activity=made-up-ride&play=1");
  vi.mocked(localScene).mockImplementation(async () => scene("local"));
  vi.mocked(photorealScene).mockImplementation(async () => scene("photoreal"));
  globalThis.fetch = vi.fn(
    () =>
      new Promise((done) => {
        answer = (track) => done({ ok: true, status: 200, statusText: "OK", json: async () => track } as Response);
      }),
  ) as typeof fetch;
});
afterEach(() => (cleanup(), vi.clearAllMocks()));

/** The playback opened from a page with a button before it; the route answered once `load` is called. */
async function open({ photoreal = false, loaded = true } = {}) {
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <main>
      <button type="button">Play back in 3D</button>
      <Playback id="made-up-ride" onClose={onClose} />
    </main>,
    { container: skinRoot },
  );
  await settled();
  const load = async () => {
    await act(async () => answer(madeUpTrack(photoreal)));
    await settled();
  };
  if (loaded) await load();
  return { onClose, user, load };
}

const dialog = () => screen.getByRole("dialog", { name: "Playback of the route" });
const scrubber = () => screen.getByRole("slider", { name: "Where in the activity" }) as HTMLInputElement;
const radio = (name: string | RegExp) => screen.getByRole("radio", { name });
/** The archive's own 3D, by the end of its name. */
const LOCAL = /3D$/;

async function noViolations(): Promise<void> {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("a modal dialog named for what it plays: the focus on Close while the route loads, then on Play; Escape asks to close", async () => {
  const { onClose, user, load } = await open({ loaded: false });
  expect(dialog().getAttribute("aria-modal")).toBe("true");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
  await noViolations();
  await load();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Play" }));
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("says why it has no heart rate, where it would stand", async () => {
  await open();
  expect(screen.getByText("No heart rate recorded.").closest("dl")).not.toBeNull();
});

test("Tab stays inside it: the page beneath is out of reach, and each set of chips is one stop", async () => {
  const { user } = await open({ photoreal: true });
  const seen = new Set<Element | null>();
  for (let i = 0; i < 12; i++) {
    await user.tab();
    seen.add(document.activeElement);
  }
  expect(seen.has(screen.getByRole("button", { name: "Play back in 3D", hidden: true }))).toBe(false);
  expect([...seen].every((element) => dialog().contains(element))).toBe(true);
  // ✕, the kinds (one stop), Play, the slider, the speeds (one stop): five stops, all met.
  const radios = [...seen].filter((element) => element?.getAttribute("role") === "radio");
  expect(radios).toHaveLength(2);
  expect(radios).toEqual(expect.arrayContaining([radio(LOCAL), radio("1x")]));
  expect(seen.size).toBe(5);
  await noViolations();
});

test("the kinds: a radio group, the arrows choosing; a kind that failed is shown, said unavailable and skipped", async () => {
  let fail!: (error: Error) => void;
  vi.mocked(photorealScene).mockImplementation(() => new Promise((_, no) => (fail = no)));
  const { user } = await open({ photoreal: true });
  const kinds = screen.getByRole("radiogroup", { name: "What the route is shown over" });
  expect(kinds).toBeTruthy();
  expect(radio(LOCAL).getAttribute("aria-checked")).toBe("true");
  radio(LOCAL).focus();
  await user.keyboard("{ArrowRight}");
  expect(radio("Photoreal city").getAttribute("aria-checked")).toBe("true");
  await settled();
  await act(async () => fail(new Error("no tiles")));
  await settled();
  expect(radio(LOCAL).getAttribute("aria-checked")).toBe("true");
  const city = radio("Photoreal city");
  expect(city.hasAttribute("disabled") || city.getAttribute("aria-disabled") === "true").toBe(true);
  expect(screen.getByRole("status").textContent).toContain("The photoreal city is unavailable (no tiles)");
  // The focus, on the city as it failed, is not left on a disabled control (in a browser, the page's body): it is on the
  // kind shown.
  expect(document.activeElement).toBe(radio(LOCAL));
  // The arrows pass the failed kind by.
  radio(LOCAL).focus();
  await user.keyboard("{ArrowRight}");
  expect(radio(LOCAL).getAttribute("aria-checked")).toBe("true");
  // The page's ←→ did not hear the arrows the group used.
  expect(Number(scrubber().value)).toBe(0);
  await noViolations();
});

test("the speeds: a radio group of five, the arrows choosing without seeking", async () => {
  const { user } = await open();
  const speeds = screen.getByRole("radiogroup", { name: "Speed" });
  expect(speeds.querySelectorAll("[role=radio]")).toHaveLength(5);
  expect(radio("1x").getAttribute("aria-checked")).toBe("true");
  radio("1x").focus();
  await user.keyboard("{ArrowRight}");
  expect(radio("2x").getAttribute("aria-checked")).toBe("true");
  expect(document.activeElement).toBe(radio("2x"));
  await user.click(radio("Flyover"));
  expect(radio("Flyover").getAttribute("aria-checked")).toBe("true");
  await settled();
  expect(Number(scrubber().value)).toBe(0);
});

test("Space: a focused button's own (Play plays once, the ✕ closes), else the playback's; ←→ step ten seconds a press", async () => {
  const { onClose, user } = await open();
  const play = screen.getByRole("button", { name: "Play" });
  expect(document.activeElement).toBe(play);
  await user.keyboard(" ");
  expect(screen.getByRole("button", { name: "Pause" })).toBe(play);
  await user.keyboard(" ");
  expect(screen.getByRole("button", { name: "Play" })).toBe(play);
  // Where the pause left it: a frame may have run between the two presses (a busy machine), moving it a little.
  const paused = Number(scrubber().value);
  expect(paused).toBeLessThan(0.5);
  // The ←→ seek from a button, which has no use for them: ten seconds at 1x, twenty at 2x.
  await user.keyboard("{ArrowRight}");
  await settled();
  expect(Number(scrubber().value)).toBeCloseTo(paused + 10, 6);
  expect(scrubber().getAttribute("aria-valuetext")).toBe("0:10 of 10:00");
  await user.click(radio("2x"));
  play.focus();
  await user.keyboard("{ArrowRight}");
  await settled();
  expect(Number(scrubber().value)).toBeCloseTo(paused + 30, 6);
  await user.keyboard("{ArrowLeft}");
  await settled();
  expect(Number(scrubber().value)).toBeCloseTo(paused + 10, 6);
  // On the dialog itself (no control), Space is the playback's.
  act(() => dialog().focus());
  await user.keyboard(" ");
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  // The ✕'s Space closes, and plays nothing.
  screen.getByRole("button", { name: "Close the playback" }).focus();
  await user.keyboard(" ");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
});

test("the slider: named, its value said on the recording's clock, its arrows and Page keys a recording's steps, Space playing", async () => {
  const { user } = await open();
  expect(scrubber().getAttribute("aria-valuetext")).toBe("0:00 of 10:00");
  scrubber().focus();
  await user.keyboard("{ArrowRight}");
  expect(Number(scrubber().value)).toBe(10);
  expect(scrubber().getAttribute("aria-valuetext")).toBe("0:10 of 10:00");
  await user.keyboard("{PageUp}");
  expect(Number(scrubber().value)).toBe(70);
  expect(scrubber().getAttribute("aria-valuetext")).toBe("1:10 of 10:00");
  await user.keyboard("{ArrowDown}{PageDown}");
  expect(Number(scrubber().value)).toBe(0);
  // Its own keys alone: the page's ←→ did not step as well.
  await user.keyboard("{ArrowUp}");
  await settled();
  expect(Number(scrubber().value)).toBe(10);
  await user.keyboard(" ");
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
});

test("its keys are heard once for its life, not again each time the readouts are drawn", async () => {
  const listen = vi.spyOn(window, "addEventListener");
  const { user } = await open();
  const before = listen.mock.calls.filter(([type]) => type === "keydown").length;
  await user.keyboard(" ");
  // The readouts are drawn ten times a second while it plays.
  await act(() => new Promise((done) => setTimeout(done, 350)));
  expect(listen.mock.calls.filter(([type]) => type === "keydown").length).toBe(before);
  listen.mockRestore();
});

test("?record=1: the clock stands still, window.__playback steps and seeks it, and the slider follows", async () => {
  history.replaceState(null, "", "/console/fitness?activity=made-up-ride&play=1&record=1");
  await open();
  const rig = (window as unknown as { __playback?: { step(dt: number): void; seek(at: number): void } }).__playback;
  expect(rig).toBeDefined();
  act(() => rig!.seek(42));
  act(() => rig!.step(1 / 30));
  expect(Number(scrubber().value)).toBe(42);
  expect(scrubber().getAttribute("aria-valuetext")).toBe("0:42 of 10:00");
});

/** A change of the skin's root's look, heard by the reader as the console's own (the device turning to night). */
const turn = (look: "light" | "dark") => act(async () => void (skinRoot.dataset.theme = look));

test("its scenes are made in the look's palette, read where the player sits", async () => {
  await open();
  expect(localScene).toHaveBeenCalledTimes(1);
  expect(vi.mocked(localScene).mock.calls[0]![3]).toEqual(paletteIn("light"));
});

test("the look changing while it is open reaches every scene made, in place, with no pointer moving", async () => {
  const made: PlaybackScene[] = [];
  vi.mocked(localScene).mockImplementation(async () => (made.push(scene("local")), made.at(-1)!));
  vi.mocked(photorealScene).mockImplementation(async () => (made.push(scene("photoreal")), made.at(-1)!));
  const { user } = await open({ photoreal: true });
  radio(LOCAL).focus();
  await user.keyboard("{ArrowRight}");
  await settled();
  expect(made.map((s) => s.kind)).toEqual(["local", "photoreal"]);
  expect(vi.mocked(photorealScene).mock.calls[0]![5]).toEqual(paletteIn("light"));

  await turn("dark");
  for (const shown of made) {
    expect(shown.setPalette).toHaveBeenCalledTimes(1);
    expect(shown.setPalette).toHaveBeenLastCalledWith(paletteIn("dark"));
  }
  await turn("light");
  for (const shown of made) expect(shown.setPalette).toHaveBeenLastCalledWith(paletteIn("light"));
  // Set again, not made again: the city's tileset is asked for once a playback.
  expect(localScene).toHaveBeenCalledTimes(1);
  expect(photorealScene).toHaveBeenCalledTimes(1);
  expect(made.every((shown) => vi.mocked(shown.destroy).mock.calls.length === 0)).toBe(true);
});

test("a scene still being made as the look changes takes the new palette once it is made", async () => {
  let finish!: () => void;
  const local = scene("local");
  vi.mocked(localScene).mockImplementation(() => new Promise((done) => (finish = () => done(local))));
  await open();
  await turn("dark");
  expect(local.setPalette).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(local.setPalette).toHaveBeenCalledTimes(1);
  expect(local.setPalette).toHaveBeenLastCalledWith(paletteIn("dark"));
});
