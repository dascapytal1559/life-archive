// @vitest-environment jsdom
// The seam's links (links.tsx) as a page draws them: real links with their names, titles and states; a plain click
// opening one in place and any other left to the link; one tab stop between the page's other stops; the order's
// callback by Option, by Space and by a drag; a drag's click swallowed; the slot under a dragged link; each change of
// the drawn order sliding (as far as jsdom can lay one out); a drag ended by the links turning unsortable or leaving;
// and axe at rest and with a link picked up.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { HINT, Links, type LinkEntry } from "./links.tsx";
import { settle } from "./testing/settle.ts";
import { seamSheet } from "./testing/sheet.ts";
import { endSlide, holdSlides, noMotion } from "./testing/slides.ts";

const ENTRIES: LinkEntry[] = [
  { key: "events", label: "Events", href: "/dev/events", title: "Every event", content: "Events" },
  { key: "garden", label: "Garden", href: "/dev/garden", title: "The beds", content: <span>Garden</span> },
  { key: "fitness", label: "Fitness", href: "/dev/fitness", content: "Fitness" },
];

/** The links in a page between two buttons, keeping their order as the callback gives it (or not, unsortable). */
function setup({ sortable = true, current = "garden", out = false }: { sortable?: boolean; current?: string; out?: boolean } = {}) {
  const opened = vi.fn<(key: string) => void>();
  const ordered = vi.fn<(keys: string[]) => void>();
  let setSortable: (next: boolean) => void = () => {};
  function Page() {
    const [order, setOrder] = useState(ENTRIES.map((entry) => entry.key));
    const [canSort, setCanSort] = useState(sortable);
    setSortable = setCanSort;
    const links = [
      ...order.map((key) => ({ ...ENTRIES.find((entry) => entry.key === key)!, current: key === current })),
      ...(out ? [{ key: "out:map", label: "Map", href: "https://example.org/map", out: true, content: "Map" }] : []),
    ];
    return (
      <>
        <button type="button">Before</button>
        <nav aria-label="Aspects">
          <Links part="rail-pages" links={links} onOpen={opened} onOrder={canSort ? (next) => (ordered(next), setOrder(next)) : undefined} />
        </nav>
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), opened, ordered, container: view.container, unmount: view.unmount, sortable: (next: boolean) => act(() => setSortable(next)) };
}

const link = (name: string) => screen.getByRole("link", { name });
const focusedName = () => (document.activeElement as HTMLElement | null)?.textContent?.trim();
const drawn = (container: HTMLElement) => [...container.querySelectorAll('[data-part="link"]')].map((el) => el.textContent);
/** What a screen reader has been told: the library's live regions, which it keeps at the document's end. */
const heard = () => [...document.querySelectorAll('[role="status"], [role="alert"]')].map((region) => region.textContent).join(" ");

const press = (el: Element, init: PointerEventInit = {}) =>
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, pointerType: "mouse", clientX: 5, clientY: 5, isPrimary: true, ...init });
const moveTo = (y: number, init: PointerEventInit = {}) => fireEvent.pointerMove(document, { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: y, buttons: 1, ...init });
const release = (y: number) => fireEvent.pointerUp(document, { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: y });

/** Lays the links out as a browser would, 40 px apart down the page, so a drag can find its place and a move can slide. */
function layOut() {
  const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = this.dataset.part === "link" ? [...this.parentElement!.querySelectorAll('[data-part="link"]')].indexOf(this) : 0;
    const shift = Number.parseFloat(this.style.translate.split(" ")[1] ?? "0") || 0;
    const top = at * 40 + shift;
    return { top, bottom: top + 30, left: 0, right: 200, width: 200, height: 30, x: 0, y: top, toJSON() {} } as DOMRect;
  });
  return () => spy.mockRestore();
}

afterEach(() => vi.restoreAllMocks());

test("draws real links with their names, titles and the page shown, in a group named by its part", () => {
  const { container } = setup({ out: true });
  const group = container.querySelector('[data-part="rail-pages"]')!;
  expect(group.tagName).toBe("DIV");
  expect(group.getAttribute("role")).toBeNull();
  expect(group.getAttribute("data-orientation")).toBe("vertical");
  expect(link("Garden").getAttribute("href")).toBe("/dev/garden");
  expect(link("Garden").getAttribute("aria-current")).toBe("page");
  expect(link("Garden").hasAttribute("data-current")).toBe(true);
  expect(link("Events").hasAttribute("aria-current")).toBe(false);
  expect(link("Events").getAttribute("title")).toBe("Every event");
  expect(link("Fitness").hasAttribute("title")).toBe(false);
  expect(link("Events").getAttribute("data-part")).toBe("link");
  expect(link("Events").hasAttribute("target")).toBe(false);
  // An out link opens in a new tab.
  expect(link("Map").getAttribute("target")).toBe("_blank");
  expect(link("Map").getAttribute("rel")).toBe("noopener");
  expect(link("Map").hasAttribute("data-out")).toBe(true);
  expect(link("Events").hasAttribute("data-out")).toBe(false);
});

test("a plain click opens a link in place; a modified click, another button's and an out link's are the link's own", async () => {
  const { opened } = setup({ out: true });
  const plain = fireEvent.click(link("Events"), { button: 0 });
  expect(plain).toBe(false);
  expect(opened.mock.calls).toEqual([["events"]]);
  for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    expect(fireEvent.click(link("Fitness"), init), JSON.stringify(init)).toBe(true);
  }
  expect(fireEvent.click(link("Map"))).toBe(true);
  expect(opened.mock.calls).toEqual([["events"]]);
});

test("Enter on a link opens it", async () => {
  const { user, opened } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(opened.mock.calls).toEqual([["garden"]]);
});

test("one tab stop, landing on the page shown even after the arrows moved on; the arrows wrap", async () => {
  const { user } = setup();
  await user.tab();
  expect(focusedName()).toBe("Before");
  await user.tab();
  expect(focusedName()).toBe("Garden");
  await user.keyboard("{ArrowDown}");
  expect(focusedName()).toBe("Fitness");
  await user.tab();
  expect(focusedName()).toBe("After");
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Garden");
  await user.keyboard("{ArrowUp}{ArrowUp}");
  expect(focusedName()).toBe("Fitness");
  await user.keyboard("{Home}");
  expect(focusedName()).toBe("Events");
  await user.keyboard("{End}");
  expect(focusedName()).toBe("Fitness");
});

test("once the arrows have moved off the page shown, Shift+Tab and Tab leave the links, never landing on it", async () => {
  // The page shown before the link the arrows reach: Shift+Tab leaves for what is before the links.
  const before = setup();
  await before.user.tab();
  await before.user.tab();
  await before.user.keyboard("{ArrowDown}");
  expect(focusedName()).toBe("Fitness");
  await before.user.tab({ shift: true });
  expect(focusedName()).toBe("Before");
  // Back in, Tab lands on the page shown again, and the links hold one tab stop.
  await before.user.tab();
  expect(focusedName()).toBe("Garden");
  expect(drawn(before.container).length).toBe(3);
  expect([...before.container.querySelectorAll<HTMLElement>('[data-part="link"]')].filter((el) => el.tabIndex === 0).map((el) => el.textContent)).toEqual(["Garden"]);
  before.unmount();
  // The page shown after it: Tab leaves for what is after the links.
  const after = setup({ current: "fitness" });
  await after.user.tab();
  await after.user.tab();
  expect(focusedName()).toBe("Fitness");
  await after.user.keyboard("{ArrowUp}");
  expect(focusedName()).toBe("Garden");
  await after.user.tab();
  expect(focusedName()).toBe("After");
  await after.user.tab({ shift: true });
  expect(focusedName()).toBe("Fitness");
});

test("a new page shown while the focus is elsewhere takes the tab stop at once", async () => {
  let show: (key: string) => void = () => {};
  function Page() {
    const [current, setCurrent] = useState("garden");
    show = setCurrent;
    return (
      <>
        <button type="button">Before</button>
        <Links links={ENTRIES.map((entry) => ({ ...entry, current: entry.key === current }))} onOpen={() => undefined} />
        <button type="button">After</button>
      </>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowUp}");
  expect(focusedName()).toBe("Events");
  await user.tab();
  expect(focusedName()).toBe("After");
  act(() => show("fitness"));
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Fitness");
});

test("Option with ↓ calls with every key in the new order, keeps the focus, and is read out", async () => {
  const { user, ordered, container } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(ordered.mock.calls).toEqual([[["events", "fitness", "garden"]]]);
  expect(drawn(container)).toEqual(["Events", "Fitness", "Garden"]);
  await settle();
  expect(focusedName()).toBe("Garden");
  await waitFor(() => expect(heard()).toContain("Garden moved to 3 of 3."));
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  await waitFor(() => expect(heard()).toContain("Garden is already last."));
  expect(ordered).toHaveBeenCalledTimes(1);
});

test("Space picks one up, the arrows carry it, Space drops it, calling with the new order", async () => {
  const { user, ordered } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard(" ");
  expect(link("Garden").hasAttribute("data-grabbed")).toBe(true);
  await user.keyboard("{ArrowUp}");
  expect(ordered).not.toHaveBeenCalled();
  await user.keyboard(" ");
  expect(ordered.mock.calls).toEqual([[["garden", "events", "fitness"]]]);
  expect(link("Garden").hasAttribute("data-grabbed")).toBe(false);
  await settle();
  expect(focusedName()).toBe("Garden");
});

test("unsortable, nothing moves, no link says it does, and there is no hint", async () => {
  const { user, ordered, container } = setup({ sortable: false });
  await user.tab();
  await user.tab();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt} {ArrowDown} ");
  expect(ordered).not.toHaveBeenCalled();
  expect(link("Events").hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(link("Events").hasAttribute("aria-describedby")).toBe(false);
  expect(container.textContent).not.toContain(HINT);
});

test("sortable, each link names Option's keys and is described by the hint", () => {
  setup();
  for (const name of ["Events", "Garden", "Fitness"]) {
    expect(link(name).getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
    expect(link(name)).toHaveProperty("draggable", false);
    const hint = document.getElementById(link(name).getAttribute("aria-describedby")!)!;
    expect(hint.textContent).toBe(HINT);
    expect(hint.hidden).toBe(true);
  }
});

test("a pointer drag shows the slot where it would land, calls with the new order on its drop, and its click opens nothing", async () => {
  const laidOut = layOut();
  try {
    const { ordered, opened, container } = setup();
    press(link("Events"));
    moveTo(9);
    moveTo(95);
    await settle();
    const group = container.querySelector('[data-part="rail-pages"]')!;
    expect(group.hasAttribute("data-dragging")).toBe(true);
    expect(link("Events").hasAttribute("data-dragging")).toBe(true);
    expect(link("Events").hasAttribute("data-grabbed")).toBe(true);
    const slot = container.querySelector<HTMLElement>('[data-part="link-slot"]')!;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(slot.hasAttribute("data-placed")).toBe(true);
    expect(drawn(container)).not.toEqual(["Events", "Garden", "Fitness"]);
    expect(ordered).not.toHaveBeenCalled();
    release(95);
    fireEvent.click(link("Events"));
    await settle();
    expect(ordered).toHaveBeenCalledTimes(1);
    expect(ordered.mock.calls[0][0]).not.toEqual(["events", "garden", "fitness"]);
    expect(opened).not.toHaveBeenCalled();
    expect(group.hasAttribute("data-dragging")).toBe(false);
    expect(container.querySelector('[data-part="link-slot"]')).toBeNull();
    // A click after it is a click again.
    fireEvent.click(link("Events"));
    expect(opened.mock.calls).toEqual([["events"]]);
  } finally {
    laidOut();
  }
});

test("while a pointer drags, the group, its links and what they hold show the grabbing hand; the page around keeps its own", async () => {
  const laidOut = layOut();
  const unstyle = seamSheet("links.css");
  try {
    const { container } = setup();
    const group = container.querySelector<HTMLElement>('[data-part="rail-pages"]')!;
    const held = within(link("Garden")).getByText("Garden");
    const around = screen.getByRole("button", { name: "Before" });
    const grabbing = () => [group, ...["Events", "Garden", "Fitness"].map(link), held, around].map((el) => getComputedStyle(el).cursor === "grabbing");
    press(link("Events"));
    moveTo(9);
    moveTo(95);
    await settle();
    expect(grabbing()).toEqual([true, true, true, true, true, false]);
    release(95);
    await settle();
    expect(grabbing()).not.toContain(true);
  } finally {
    unstyle();
    laidOut();
  }
});

test("a press that does not move is a click; a touch, another button or a modifier never drags", async () => {
  const { ordered, opened } = setup();
  press(link("Events"));
  moveTo(6);
  fireEvent.pointerUp(document, { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: 6 });
  fireEvent.click(link("Events"));
  expect(opened.mock.calls).toEqual([["events"]]);
  for (const init of [{ pointerType: "touch" }, { button: 2 }, { metaKey: true }, { altKey: true }]) {
    press(link("Events"), init);
    moveTo(90, { pointerType: init.pointerType ?? "mouse" });
    await settle();
    expect(link("Events").hasAttribute("data-dragging"), JSON.stringify(init)).toBe(false);
    release(90);
  }
  expect(ordered).not.toHaveBeenCalled();
});

test("Escape puts a dragged link back, and no one around it hears the key", async () => {
  const laidOut = layOut();
  const heard = vi.fn();
  addEventListener("keydown", heard);
  try {
    const { ordered, container } = setup();
    press(link("Events"));
    moveTo(95);
    await settle();
    expect(link("Events").hasAttribute("data-dragging")).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await settle();
    expect(link("Events").hasAttribute("data-dragging")).toBe(false);
    expect(drawn(container)).toEqual(["Events", "Garden", "Fitness"]);
    release(95);
    await settle();
    expect(ordered).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
  } finally {
    removeEventListener("keydown", heard);
    laidOut();
  }
});

test("a drag ends when the links turn unsortable mid-drag, or leave the page", async () => {
  const laidOut = layOut();
  try {
    const first = setup();
    press(link("Events"));
    moveTo(95);
    await settle();
    expect(link("Events").hasAttribute("data-dragging")).toBe(true);
    first.sortable(false);
    await settle();
    expect(link("Events").hasAttribute("data-dragging")).toBe(false);
    expect(drawn(first.container)).toEqual(["Events", "Garden", "Fitness"]);
    release(95);
    await settle();
    expect(first.ordered).not.toHaveBeenCalled();
    first.unmount();

    const second = setup();
    press(link("Events"));
    moveTo(95);
    await settle();
    second.unmount();
    // Let go at once, before the library has ended its instance, and after.
    release(95);
    await settle();
    release(95);
    await settle();
    expect(second.ordered).not.toHaveBeenCalled();
  } finally {
    laidOut();
  }
});

test("each link a move puts elsewhere slides there from where it was drawn", async () => {
  const laidOut = layOut();
  const unstyle = seamSheet("links.css");
  const letRun = holdSlides();
  try {
    const { user } = setup();
    await user.tab();
    await user.tab();
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    // Garden went up a place and Events down one: each is drawn back where it was, sliding home in the skin's settling time.
    for (const name of ["Garden", "Events"]) {
      expect(link(name).hasAttribute("data-sliding"), name).toBe(true);
      expect(getComputedStyle(link(name)).transitionDuration, name).toBe("0.3s");
    }
    expect(link("Fitness").hasAttribute("data-sliding")).toBe(false);
    await endSlide(link("Garden"));
    expect(link("Garden").hasAttribute("data-sliding")).toBe(false);
    expect(link("Events").hasAttribute("data-sliding")).toBe(true);
  } finally {
    letRun();
    unstyle();
    laidOut();
  }
});

test("with no motion, a move is home at once", async () => {
  const laidOut = layOut();
  const moving = noMotion();
  try {
    const { user } = setup();
    await user.tab();
    await user.tab();
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    for (const name of ["Garden", "Events", "Fitness"]) {
      expect(link(name).hasAttribute("data-sliding"), name).toBe(false);
      expect(link(name).style.translate, name).toBe("");
    }
  } finally {
    moving();
    laidOut();
  }
});

test("axe finds nothing wrong, at rest or with a link picked up", async () => {
  const { user, container } = setup({ out: true });
  const rules = { rules: { "color-contrast": { enabled: false } } };
  expect((await axe.run(container, rules)).violations.map((v) => v.id)).toEqual([]);
  await user.tab();
  await user.tab();
  await user.keyboard(" ");
  expect(link("Garden").hasAttribute("data-grabbed")).toBe(true);
  expect((await axe.run(container, rules)).violations.map((v) => v.id)).toEqual([]);
});
