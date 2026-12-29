// @vitest-environment jsdom
// Methodology's button and panel: the button says whether the panel is open; opened, the panel (a named region, never
// a Tab stop) takes the focus; closed by its ×, by the page's Escape (the person panel's listener, which closes
// Methodology first) or by the button again, the focus is back on the button, never on nothing; and axe on it open.
// In a demo, it says the box offers examples in place of a model, and offers no No name except….

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useEffect } from "react";
import { expect, test } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { Methodology, MethodologyButton, useMethodology } from "./Methodology.tsx";
import type { DemoModel } from "./model.ts";

/** Waits two frames: the focus handed on after a press. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** A map with nobody on it: Methodology reads only its settings and counts. */
const MODEL = { now: Date.now(), months: ["2026-01"], people: [], groups: [], links: [], settings: DEFAULT_SETTINGS, archivedCount: 0, hideEntries: [], hiddenCount: 0 } as unknown as DemoModel;

/** The header's button, the panel as Demos.tsx draws it, and the page's Escape closing it (useSidePanel's `over`). */
function Page() {
  const method = useMethodology();
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (pageKey(event) === "Escape" && method.open) method.close();
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [method]);
  return (
    <main>
      <MethodologyButton method={method} />
      <button type="button">Map</button>
      {method.open && <Methodology model={MODEL} onClose={method.close} />}
    </main>
  );
}

function setup() {
  const view = render(<Page />);
  return { user: userEvent.setup(), container: view.container };
}

const button = () => screen.getByRole("button", { name: "Methodology" });
const panel = () => screen.queryByRole("complementary", { name: "Methodology" });
const focused = () => document.activeElement;

test("opened, the button says so and the panel takes the focus, a named region and no Tab stop", async () => {
  const { user } = setup();
  expect(button().getAttribute("aria-expanded")).toBe("false");
  await user.click(button());
  expect(button().getAttribute("aria-expanded")).toBe("true");
  expect(focused()).toBe(panel());
  expect(panel()!.tabIndex).toBe(-1);
  // Tab goes on from the panel's top: its ×.
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Close" }));
});

test("its × closes it, the focus back on the button", async () => {
  const { user } = setup();
  await user.click(button());
  await user.tab();
  await user.keyboard("{Enter}");
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(button());
});

test("the page's Escape, with the focus in it, closes it with the focus back on the button", async () => {
  const { user } = setup();
  await user.click(button());
  await user.keyboard("{Escape}");
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(button());
});

test("closed with the focus elsewhere, the focus is left where it is", async () => {
  const { user } = setup();
  await user.click(button());
  await user.click(screen.getByRole("button", { name: "Map" }));
  await user.keyboard("{Escape}");
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(screen.getByRole("button", { name: "Map" }));
});

test("the button again closes it, the focus staying on the button", async () => {
  const { user } = setup();
  await user.click(button());
  await user.click(button());
  await frames();
  expect(panel()).toBeNull();
  expect(focused()).toBe(button());
});

test("axe finds nothing wrong with it open", async () => {
  const { user, container } = setup();
  await user.click(button());
  const violations = (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(violations).toEqual([]);
});

test("in a demo, it says to pick an example in the box, and no name is kept off but by the map's own choices", () => {
  const { container } = render(<Methodology model={MODEL} onClose={() => {}} demo />);
  expect(container.textContent).toContain("here, pick an example in the box");
  expect(container.textContent).not.toContain("hides every name but those you pick");
  expect(container.textContent).toContain("in their panel or Events’ People table");
});

test("outside a demo, it says to type in the box", () => {
  const { container } = render(<Methodology model={MODEL} onClose={() => {}} />);
  expect(container.textContent).toContain("Type in the box and press Enter");
  expect(container.textContent).toContain("hides every name but those you pick");
});
