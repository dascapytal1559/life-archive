// @vitest-environment jsdom
// The seam's disclosure (disclosure.tsx) as a page draws it: a toggle that is a button named by its words, saying it is
// closed and what it opens nothing yet; a press, Enter or Space opening what it names in place under it and closing it
// again, the focus staying on the toggle; Tab going on into what it opened and skipping it closed; open as first drawn
// when asked; the page told of each change and holding the state when it asks; a press heard as the seam's other
// controls are; and axe on it, closed and open.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Disclosure } from "./disclosure.tsx";
import { feel, feelPress } from "./feel.ts";

vi.mock("./feel.ts", async (actual) => ({ ...(await actual<typeof import("./feel.ts")>()), feel: vi.fn(), feelPress: vi.fn() }));

const REASON = "modules/garden/package.json says it runs on SDK ^2.0.0, and this life archive's SDK is 1.5.0";
const check = async (container: HTMLElement) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

afterEach(() => vi.clearAllMocks());

function setup(props: { defaultOpen?: boolean } = {}) {
  const view = render(
    <div>
      <button type="button">Before</button>
      <Disclosure label="Detail" className="modules__detail" {...props}>
        <code>{REASON}</code>
        <a href="#more">More</a>
      </Disclosure>
      <button type="button">After</button>
    </div>,
  );
  const toggle = screen.getByRole("button", { name: "Detail" });
  const panel = () => view.container.querySelector<HTMLElement>('[data-part="disclosure-panel"]');
  return { user: userEvent.setup(), container: view.container, toggle, panel };
}

test("the toggle is a button named by its words, closed, in the page's look; what it opens is not on the page", () => {
  const { container, toggle, panel } = setup();
  const whole = container.querySelector<HTMLElement>('[data-part="disclosure"]')!;
  expect(whole.className).toBe("modules__detail");
  expect(toggle.tagName).toBe("BUTTON");
  expect(toggle.dataset.part).toBe("disclosure-toggle");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.hasAttribute("data-closed")).toBe(true);
  expect(toggle.querySelector('[data-part="disclosure-mark"]')!.getAttribute("aria-hidden")).toBe("true");
  expect(panel()).toBeNull();
  expect(screen.queryByText(REASON)).toBeNull();
});

test("a press opens it in place under the toggle, naming it, and the next closes it; the focus stays on the toggle", async () => {
  const { user, container, toggle, panel } = setup();
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(toggle.hasAttribute("data-open")).toBe(true);
  expect(panel()!.hasAttribute("data-open")).toBe(true);
  expect(toggle.getAttribute("aria-controls")).toBe(panel()!.id);
  expect(panel()!.textContent).toBe(`${REASON}More`);
  // In place: after the toggle, inside the whole, not in a layer of its own.
  expect(panel()!.parentElement).toBe(container.querySelector('[data-part="disclosure"]'));
  expect(document.activeElement).toBe(toggle);
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(toggle);
});

test("by keyboard: Enter and Space open and close it on the toggle; Tab goes into what it opened, and skips it closed", async () => {
  const { user, toggle, panel } = setup();
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(toggle);
  await user.tab();
  expect(document.activeElement?.textContent).toBe("After");
  await user.tab({ shift: true });
  await user.keyboard("{Enter}");
  expect(panel()).not.toBeNull();
  expect(document.activeElement).toBe(toggle);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "More" }));
  await user.tab({ shift: true });
  await user.keyboard(" ");
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(toggle);
});

test("open as first drawn when asked", () => {
  const { toggle, panel } = setup({ defaultOpen: true });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(panel()!.textContent).toContain(REASON);
});

test("the page is told of each change, and holds the state when it asks", async () => {
  const told: boolean[] = [];
  function Held() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Disclosure label="Detail" open={open} onOpenChange={(next) => (told.push(next), setOpen(next))}>
          {REASON}
        </Disclosure>
        <button type="button" onClick={() => setOpen(true)}>
          Open it from elsewhere
        </button>
      </>
    );
  }
  render(<Held />);
  const user = userEvent.setup();
  const toggle = screen.getByRole("button", { name: "Detail" });
  await user.click(screen.getByRole("button", { name: "Open it from elsewhere" }));
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(told).toEqual([]);
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(told).toEqual([false]);
});

test("a press goes down as the seam's press and is heard as a choice", async () => {
  const { user, toggle } = setup();
  await user.click(toggle);
  expect(vi.mocked(feelPress)).toHaveBeenCalledTimes(1);
  expect(vi.mocked(feel).mock.calls.map(([kind]) => kind)).toEqual(["choose"]);
});

test("axe finds nothing wrong, closed or open", async () => {
  const { user, container, toggle } = setup();
  expect(await check(container)).toEqual([]);
  await user.click(toggle);
  expect(await check(container)).toEqual([]);
});

test("a click gives the toggle the focus where the browser gives a pressed button none (Safari), so Tab goes on into what it opened", () => {
  const { toggle } = setup();
  const before = screen.getByRole("button", { name: "Before" });
  before.focus();
  fireEvent.click(toggle, { detail: 1 });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(toggle);
});

