// @vitest-environment jsdom
// The view switcher (ViewSwitcher.tsx) on the seam's Popover, and the open view's settings in it (ViewSettings.tsx) on
// the seam's Segmented: the title a button in the page's h1, its panel named Views; where the focus goes as it opens
// (the open view's link) and closes (back on the title, after Escape, a link followed or the page's own close; on to
// what follows after Tab out of it); Escape the panel's alone (pageKey gives it to no page-wide listener); a link
// followed in place; each setting's choices one Tab stop, the arrows choosing as they go; a theme colour's presets one
// group with Custom beside it; the fold's state; and axe on it open and closed. A demo has no switcher (Demos.test.tsx
// holds its settings menu). Under StrictMode (sdk/testingDom.ts).

import "life-archive/sdk/testingDom.ts";
import { pageKey } from "life-archive/sdk/page.ts";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { nameStyleStore } from "./names.ts";
import { orbitsThemeStore } from "./demos/orbitsTheme.ts";
import { webShadowStore } from "./demos/webShadow.ts";
import { settingsOpenStore } from "./ViewSettings.tsx";
import { ViewSwitcher } from "./ViewSwitcher.tsx";

/** Waits two frames: what a popup schedules as it opens, and what must pass before it opens again after closing. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** What a page-wide listener would act on, a key at a time: its own name for the key, or "-" when the key is not its own. */
const heard: string[] = [];
const listen = (event: KeyboardEvent) => heard.push(pageKey(event) ?? "-");
beforeEach(() => {
  addEventListener("keydown", listen);
  settingsOpenStore.set(false);
});
afterEach(() => {
  removeEventListener("keydown", listen);
  heard.splice(0);
});

function setup(props: Partial<Parameters<typeof ViewSwitcher>[0]> = {}) {
  const go = vi.fn<(to: string) => void>();
  const navigate = (to: string) => (event: React.MouseEvent) => {
    event.preventDefault();
    go(to);
  };
  render(
    <div>
      <ViewSwitcher current="web" crumb="Friend map" navigate={navigate} names {...props} />
      <button type="button">After</button>
    </div>,
  );
  return { user: userEvent.setup(), go };
}

const title = () => screen.getByRole("button", { name: "Spider web" });
const panel = () => screen.queryByRole("dialog", { name: "Views" });
const focused = () => document.activeElement;
// jsdom judges no colour; the page's landmarks are the page's (Demos.tsx), not drawn here.
const violations = async () =>
  (await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

test("the title is the button, alone in the page's h1, saying it opens a dialog; open, the panel is named Views and holds every view's link", async () => {
  const { user } = setup();
  expect(screen.getByRole("heading", { level: 1, name: "Spider web" })).toBeTruthy();
  expect(title().closest("h1")).not.toBeNull();
  expect(title().getAttribute("aria-haspopup")).toBe("dialog");
  expect(title().getAttribute("title")).toBe("Switch view");
  expect(title().getAttribute("aria-expanded")).toBe("false");
  expect(title().className).toBe("view-switcher__button");
  expect(panel()).toBeNull();
  expect(await violations()).toEqual([]);
  await user.click(title());
  expect(title().hasAttribute("data-open")).toBe(true);
  expect(panel()!.classList.contains("view-switcher__menu")).toBe(true);
  // The panel follows the heading: the heading's name is the title's alone.
  expect(panel()!.closest("h1")).toBeNull();
  const links = within(panel()!).getAllByRole("link").map((link) => link.textContent);
  expect(links).toEqual(expect.arrayContaining(["Orbits", "Spider web", "City", "Circles", "Demo"]));
  expect(links).not.toContain("Orbits 2D");
  expect(await violations()).toEqual([]);
});

test("opened by a click, Enter or Space, the focus is on the open view's link; Escape closes it alone, back on the title", async () => {
  const { user } = setup();
  for (const open of [() => user.click(title()), () => user.keyboard("{Enter}"), () => user.keyboard(" ")]) {
    await open();
    await frames();
    expect(panel()).not.toBeNull();
    expect(focused()).toBe(within(panel()!).getByRole("link", { name: "Spider web" }));
    expect(focused()?.getAttribute("aria-current")).toBe("page");
    heard.splice(0);
    await user.keyboard("{Escape}");
    expect(panel()).toBeNull();
    expect(focused()).toBe(title());
    // The page's own Escape (the person panel's) never hears it.
    expect(heard).toEqual(["-"]);
    await frames();
  }
});

test("a link followed in place closes the panel and puts the focus back on the title", async () => {
  const { user, go } = setup();
  await user.click(title());
  await frames();
  await user.keyboard("{Shift>}{Tab}{/Shift}");
  // Shift+Tab from the first focus goes back up the panel's links, never out of it to the title while there are links above.
  expect(focused()?.textContent).toBe("Orbits");
  await user.keyboard("{Enter}");
  expect(go).toHaveBeenCalledExactlyOnceWith("/orbits-3d");
  expect(panel()).toBeNull();
  expect(focused()).toBe(title());
});

test("Tab out of its last control closes it, the focus going on to what follows the title", async () => {
  const { user } = setup();
  await user.click(title());
  await frames();
  within(panel()!).getByRole("link", { name: "Demo" }).focus();
  await user.tab();
  expect(panel()).toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "After" }));
});

test("a click beside the panel closes it", async () => {
  const { user } = setup();
  await user.click(title());
  await frames();
  await user.click(screen.getByRole("button", { name: "After" }));
  expect(panel()).toBeNull();
});

test("the settings fold opens and folds away, saying so; each choice is one Tab stop, the arrows choosing as they go", async () => {
  nameStyleStore.set("full");
  webShadowStore.set(true);
  const { user } = setup();
  await user.click(title());
  await frames();
  const fold = within(panel()!).getByRole("button", { name: "Spider web settings" });
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(fold.hasAttribute("aria-controls")).toBe(false);
  await user.click(fold);
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  expect(document.getElementById(fold.getAttribute("aria-controls")!)).not.toBeNull();

  const format = screen.getByRole("radiogroup", { name: "Name format" });
  expect(format.getAttribute("data-part")).toBe("view-switcher-toggle");
  expect(format.closest(".view-switcher__setting")?.hasAttribute("data-wrap")).toBe(true);
  const chosen = within(format).getByRole("radio", { name: "Full name" });
  expect(chosen.getAttribute("aria-checked")).toBe("true");
  expect(chosen.hasAttribute("data-checked")).toBe(true);
  expect(chosen.getAttribute("title")).toBeTruthy();
  // From the fold, Tab lands on the chosen choice, and the next Tab leaves the group.
  await user.tab();
  expect(focused()).toBe(chosen);
  await user.keyboard("{ArrowRight}");
  const next = within(format).getAllByRole("radio")[within(format).getAllByRole("radio").indexOf(chosen) + 1]!;
  expect(focused()).toBe(next);
  expect(nameStyleStore.get()).not.toBe("full");
  expect(next.getAttribute("aria-checked")).toBe("true");
  await user.tab();
  expect(screen.getByRole("radiogroup", { name: "Show top names" }).contains(focused())).toBe(true);

  // A choice whose values are not strings: the Spider shadow's On and Off.
  const shadow = screen.getByRole("radiogroup", { name: "Spider shadow" });
  await user.click(within(shadow).getByRole("radio", { name: "Off" }));
  expect(webShadowStore.get()).toBe(false);
  expect(await violations()).toEqual([]);

  await user.click(fold);
  expect(screen.queryByRole("radiogroup", { name: "Name format" })).toBeNull();
  expect(settingsOpenStore.get()).toBe(false);
});

test("a theme colour's presets are one group, a swatch in each, with Custom beside the group and its own Tab stop", async () => {
  settingsOpenStore.set(true);
  const { user } = setup({ current: "orbits", names: false });
  await user.click(screen.getByRole("button", { name: "Orbits 2D" }));
  await frames();
  const theme = screen.getByRole("radiogroup", { name: "Theme" });
  const [orange, ...others] = within(theme).getAllByRole("radio");
  // One preset today (the sun's orange): a group of one.
  expect(others).toEqual([]);
  expect(orange!.querySelector(".view-switcher__swatch")).not.toBeNull();
  const custom = () => screen.getByLabelText(/^Custom theme/) as HTMLInputElement;
  expect(theme.contains(custom())).toBe(false);
  expect(custom().closest(".view-switcher__track")).toBe(theme.parentElement);
  // A colour picked: Custom is on, and no preset is.
  fireEvent.change(custom(), { target: { value: "#3366ff" } });
  expect(orbitsThemeStore.get()).toBe("#3366ff");
  expect(custom().getAttribute("aria-label")).toBe("Custom theme, chosen");
  expect(custom().closest("label")?.hasAttribute("data-on")).toBe(true);
  expect(orange!.getAttribute("aria-checked")).toBe("false");
  expect(await violations()).toEqual([]);
  // The preset by the keyboard: Tab into the group, Space.
  screen.getByRole("button", { name: "Orbits 2D settings" }).focus();
  await user.tab();
  expect(focused()).toBe(orange);
  await user.keyboard(" ");
  expect(orbitsThemeStore.get()).not.toBe("#3366ff");
  expect(orange!.getAttribute("aria-checked")).toBe("true");
  expect(custom().closest("label")?.hasAttribute("data-on")).toBe(false);
  await user.tab();
  expect(focused()).toBe(custom());
});
