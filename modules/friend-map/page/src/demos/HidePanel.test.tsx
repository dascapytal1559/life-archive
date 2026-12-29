// @vitest-environment jsdom
// Hide on the seam's Popover: its button's name, tooltip and look state, the panel's name and look, the rows as plain
// checkboxes (no switch role), the focus in as it opens and back as it closes (Escape, the button again), Select all
// keeping the focus, an Escape in it never the page's, a press beside it closing it, and axe open and closed.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import type { HideChoices, HideEntry } from "./hideChoices.ts";
import { HidePanel } from "./HidePanel.tsx";

/** Waits two frames: what a popup schedules as it opens and closes. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** What a page-wide listener (the person panel's Escape) would act on: its key, or "-" when the key is not the page's. */
const heard: string[] = [];
addEventListener("keydown", (event) => heard.push(pageKey(event) ?? "-"));
afterEach(() => void heard.splice(0));

const ENTRIES: HideEntry[] = [
  { tag: "archive", count: 4 },
  { tag: "commercial", count: 12 },
  { tag: "school", count: null },
];

function Page() {
  // Said outright: "commercial" is on unless said off (hideChoices.ts's defaults).
  const [choices, setChoices] = useState<HideChoices>({ archive: true, commercial: false, school: false });
  return (
    <div>
      <button type="button">Before</button>
      <HidePanel entries={ENTRIES} choices={choices} onChange={setChoices} />
      <button type="button">After</button>
    </div>
  );
}

function setup() {
  const view = render(<Page />);
  return { user: userEvent.setup(), container: view.container };
}

const hide = () => screen.getByRole("button", { name: "Hide" });
const panel = () => screen.queryByRole("dialog", { name: "Hide by tag" });
const box = (tag: string) => screen.getByRole("checkbox", { name: new RegExp(`^${tag}`) });
const focused = () => document.activeElement;

test("the button is named Hide, says how many are on in its tooltip, and is pressed in while open", async () => {
  const { user } = setup();
  expect(hide().getAttribute("title")).toMatch(/\(1 on\)$/);
  expect(hide().getAttribute("aria-haspopup")).toBe("dialog");
  expect(hide().className).toBe("demos__method tag-filter__button");
  expect(hide().hasAttribute("data-open")).toBe(false);
  expect(hide().parentElement!.className).toBe("tag-filter");
  await user.click(hide());
  expect(hide().getAttribute("aria-expanded")).toBe("true");
  expect(hide().hasAttribute("data-open")).toBe(true);
  expect(panel()!.className).toBe("tag-filter__panel");
});

test("it opens right-aligned under its button, the focus on the first row, each a plain checkbox", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  expect(panel()!.getAttribute("data-side")).toBe("bottom");
  expect(panel()!.getAttribute("data-align")).toBe("end");
  expect(focused()).toBe(box("archive"));
  for (const entry of ENTRIES) expect(box(entry.tag).getAttribute("role")).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  expect((box("archive") as HTMLInputElement).checked).toBe(true);
  expect((box("commercial") as HTMLInputElement).checked).toBe(false);
});

test("Space ticks a row, its count in its name, and the tooltip follows", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  await user.tab();
  expect(focused()).toBe(box("commercial"));
  expect(box("commercial").closest("label")!.textContent).toBe("commercial12");
  await user.keyboard(" ");
  expect((box("commercial") as HTMLInputElement).checked).toBe(true);
  expect(hide().getAttribute("title")).toMatch(/\(2 on\)$/);
  expect(box("commercial").closest("label")!.className).toBe("tag-filter__off");
});

test("Select all ticks every row and becomes Unselect all, the focus staying on it", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  await user.click(screen.getByRole("button", { name: "Select all" }));
  await frames();
  expect(ENTRIES.every((entry) => (box(entry.tag) as HTMLInputElement).checked)).toBe(true);
  expect(focused()).toBe(screen.getByRole("button", { name: "Unselect all" }));
});

test("Escape closes it, the focus back on Hide, and a page-wide listener does not hear it", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  await user.tab();
  await user.keyboard("{Escape}");
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
  expect(heard.at(-1)).toBe("-");
  // Closed, an Escape on its button is the page's again.
  await user.keyboard("{Escape}");
  expect(heard.at(-1)).toBe("Escape");
});

test("Enter on the button opens it and again closes it, the focus on the button", async () => {
  const { user } = setup();
  await user.tab();
  await user.tab();
  expect(focused()).toBe(hide());
  await user.keyboard("{Enter}");
  await frames();
  expect(focused()).toBe(box("archive"));
  await user.tab({ shift: true });
  await user.keyboard("{Enter}");
  expect(panel()).toBeNull();
  expect(focused()).toBe(hide());
});

test("a press beside it closes it, and Tab past its last control closes it and goes on", async () => {
  const { user } = setup();
  await user.click(hide());
  await frames();
  await user.click(screen.getByRole("button", { name: "Before" }));
  expect(panel()).toBeNull();
  await frames();
  await user.click(hide());
  await frames();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Select all" }));
  await user.tab();
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "After" }));
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await check()).toEqual([]);
  await user.click(hide());
  await frames();
  expect(await check()).toEqual([]);
});
