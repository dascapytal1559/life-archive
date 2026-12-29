// @vitest-environment jsdom
// The person panel's name chips (NameChips.tsx) on the seam's Sortable, drawn with their own props and made-up names: one
// Tab stop, their names for a screen reader and the first one's; reordered by Alt and an arrow, by Space and the
// arrows, by a mouse's drag and a touch's; written again in place (Enter, F2, a click), its Escape the field's alone,
// leaving it saving and not pulling the focus back; removed by Delete, by the pointer's ×, and by the Remove button
// beside a name written again (the way of a touch screen's screen reader), each handing the focus to the neighbour; the
// last name never removable; and axe at rest, carried and written again. Under StrictMode, as the page draws it.

import "life-archive/sdk/testingDom.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import { NameChips } from "./NameChips.tsx";

const NAMES = ["Ada", "Bruno", "Cleo"];

/** The chips between two buttons, keeping the names each change gives them, as the panel does. */
function setup(names: readonly string[] = NAMES) {
  const changed = vi.fn<(next: readonly string[]) => void>();
  function Page() {
    const [list, setList] = useState(names);
    return (
      <div className="side-panel">
        <button type="button">Before</button>
        <NameChips
          names={list}
          onChange={(next) => {
            changed(next);
            setList(next);
          }}
        />
        <button type="button">After</button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), changed, container: view.container };
}

const chip = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const items = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-part="sortable-item"]')];
const drawn = (container: HTMLElement) => items(container).map((el) => el.dataset.key);
const focused = () => {
  const active = document.activeElement as HTMLElement | null;
  return active?.dataset.key ?? active?.getAttribute("aria-label") ?? active?.textContent?.trim();
};
/** What a screen reader has been told: the library's live regions. */
const heard = () => [...document.querySelectorAll('[role="status"], [role="alert"]')].map((region) => region.textContent).join(" ");
/** Two frames and a timer: what the library schedules after a change. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
/** Into the chips: past the button before them. */
const tabIn = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.tab();
  await user.tab();
};

const press = (el: Element, init: PointerEventInit = {}) =>
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, pointerType: "mouse", clientX: 5, clientY: 5, isPrimary: true, ...init });
const moveTo = (x: number, init: PointerEventInit = {}) => fireEvent.pointerMove(document, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: 5, buttons: 1, ...init });
const release = (x: number, init: PointerEventInit = {}) => fireEvent.pointerUp(document, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: 5, ...init });

/** Lays the chips out as a browser would, 70 px apart along one row, so a drag can find its place. */
function layOut() {
  const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = this.dataset.part === "sortable-item" ? [...this.parentElement!.querySelectorAll('[data-part="sortable-item"]')].indexOf(this) : 0;
    const shift = Number.parseFloat(this.style.translate.split(" ")[0] ?? "0") || 0;
    const left = at * 70 + shift;
    return { top: 0, bottom: 32, left, right: left + 60, width: 60, height: 32, x: left, y: 0, toJSON() {} } as DOMRect;
  });
  return () => spy.mockRestore();
}

/** The Escapes a page-wide listener on `window` hears while `run` runs. */
async function escapesHeard(run: () => Promise<void>) {
  const heardKeys: string[] = [];
  const listen = (event: KeyboardEvent) => {
    if (pageKey(event) === "Escape") heardKeys.push(event.key);
  };
  addEventListener("keydown", listen);
  try {
    await run();
  } finally {
    removeEventListener("keydown", listen);
  }
  return heardKeys.length;
}

afterEach(() => vi.restoreAllMocks());

test("a toolbar of the names, one Tab stop, the first named as their name, the × hidden from a screen reader", async () => {
  const { user, container } = setup();
  const set = screen.getByRole("toolbar", { name: "Names: the first is their name" });
  expect(set.className).toBe("name-chips");
  expect(set.getAttribute("aria-orientation")).toBe("horizontal");
  expect(drawn(container)).toEqual(NAMES);
  expect(chip("Ada").getAttribute("aria-label")).toBe("Ada, their name");
  expect(chip("Ada").className).toBe("name-chip name-chip--first");
  expect(chip("Bruno").className).toBe("name-chip");
  expect(items(container).map((el) => el.tabIndex)).toEqual([0, -1, -1]);
  const hint = document.getElementById(chip("Bruno").getAttribute("aria-describedby")!)!;
  expect(hint.textContent).toMatch(/Option \(Alt\) with an arrow key.*Enter or F2 writes it again\. Delete removes it\. Press it to write it again or to remove it\.$/);
  for (const el of items(container)) {
    const mark = el.querySelector(".name-chip__remove")!;
    expect(mark.tagName).toBe("SPAN");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
  }
  expect(container.querySelector(".name-chip--drop-before, .name-chip--drop-after, .name-chip--dragged")).toBeNull();
  // One stop for them all.
  await tabIn(user);
  expect(focused()).toBe("Ada");
  await user.keyboard("{ArrowRight}{ArrowDown}{ArrowRight}");
  expect(focused()).toBe("Cleo");
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("Bruno");
  await user.tab();
  expect(focused()).toBe("After");
  await user.tab({ shift: true });
  expect(focused()).toBe("Bruno");
});

test("Alt with an arrow moves a chip, keeping the focus on it, and says so; Space and the arrows carry one", async () => {
  const { user, changed } = setup();
  await tabIn(user);
  await user.keyboard("{ArrowRight}{Alt>}{ArrowLeft}{/Alt}");
  expect(changed.mock.calls).toEqual([[["Bruno", "Ada", "Cleo"]]]);
  await settle();
  expect(focused()).toBe("Bruno");
  // Now their name, and named so.
  expect(chip("Bruno").getAttribute("aria-label")).toBe("Bruno, their name");
  await waitFor(() => expect(heard()).toMatch(/Bruno.*1 of 3/));
  // Space picks it up, ↓ carries it a place, Space drops it.
  await user.keyboard(" {ArrowDown} ");
  expect(changed.mock.calls.at(-1)).toEqual([["Ada", "Bruno", "Cleo"]]);
  await settle();
  expect(focused()).toBe("Bruno");
  // Escape while carried puts it back, and the page does not hear it.
  expect(await escapesHeard(() => user.keyboard(" {ArrowRight}{Escape}"))).toBe(0);
  expect(changed).toHaveBeenCalledTimes(2);
});

test("Enter or F2 writes a chip again in place; Enter saves it under its new name, the focus on it; Escape is the field's", async () => {
  const { user, changed, container } = setup();
  await tabIn(user);
  await user.keyboard("{ArrowRight}{F2}");
  const field = screen.getByRole("textbox", { name: "Change the name Bruno" });
  expect(document.activeElement).toBe(field);
  expect(field.className).toBe("name-chip name-chip__edit");
  await user.clear(field);
  await user.type(field, " Bo  {Enter}");
  expect(changed.mock.calls).toEqual([[["Ada", "Bo", "Cleo"]]]);
  await settle();
  expect(focused()).toBe("Bo");
  // Enter again, then Escape: nothing changes, the focus back on the chip, and the page (the panel) hears nothing.
  await user.keyboard("{Enter}");
  await user.type(screen.getByRole("textbox", { name: "Change the name Bo" }), "x");
  expect(await escapesHeard(() => user.keyboard("{Escape}"))).toBe(0);
  await settle();
  expect(changed).toHaveBeenCalledTimes(1);
  expect(drawn(container)).toEqual(["Ada", "Bo", "Cleo"]);
  expect(focused()).toBe("Bo");
  // Escape on a chip not written again nor carried is the page's (it closes the panel).
  expect(await escapesHeard(() => user.keyboard("{Escape}"))).toBe(1);
});

test("a click writes a chip again; leaving its field saves it and leaves the focus where it went", async () => {
  const { user, changed } = setup();
  await user.click(chip("Cleo"));
  const field = screen.getByRole("textbox", { name: "Change the name Cleo" });
  await waitFor(() => expect(document.activeElement).toBe(field));
  await user.clear(field);
  await user.type(field, "Cleo Sample");
  await user.click(screen.getByRole("button", { name: "Before" }));
  expect(changed.mock.calls).toEqual([[["Ada", "Bruno", "Cleo Sample"]]]);
  await settle();
  expect(focused()).toBe("Before");
});

test("beside a name written again, a Remove button: Tab reaches it without leaving, and it removes the name, the focus to the neighbour", async () => {
  const { user, changed, container } = setup();
  await tabIn(user);
  await user.keyboard("{ArrowRight}{Enter}");
  const field = screen.getByRole("textbox", { name: "Change the name Bruno" });
  await user.type(field, "typed");
  // From the field to its Remove: still being written, nothing saved.
  await user.tab();
  const remove = screen.getByRole("button", { name: "Remove the name Bruno" });
  expect(document.activeElement).toBe(remove);
  expect(changed).not.toHaveBeenCalled();
  // And back.
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(field);
  await user.tab();
  // Escape on it is the field's too.
  expect(await escapesHeard(() => user.keyboard("{Escape}"))).toBe(0);
  await settle();
  expect(focused()).toBe("Bruno");
  expect(changed).not.toHaveBeenCalled();
  // Enter on Remove removes the name as it was, not what was typed.
  await user.keyboard("{Enter}");
  await user.type(screen.getByRole("textbox", { name: "Change the name Bruno" }), "typed");
  await user.tab();
  await user.keyboard("{Enter}");
  expect(changed.mock.calls).toEqual([[["Ada", "Cleo"]]]);
  expect(drawn(container)).toEqual(["Ada", "Cleo"]);
  await settle();
  expect(focused()).toBe("Cleo");
});

test("a press on the field's Remove keeps the focus in the field until it removes, so nothing is saved first", async () => {
  const { user, changed } = setup();
  await user.click(chip("Cleo"));
  const field = screen.getByRole("textbox", { name: "Change the name Cleo" });
  await waitFor(() => expect(document.activeElement).toBe(field));
  await user.type(field, "typed");
  await user.click(screen.getByRole("button", { name: "Remove the name Cleo" }));
  expect(changed.mock.calls).toEqual([[["Ada", "Bruno"]]]);
  await settle();
  // The last chip gone, the one before it.
  expect(focused()).toBe("Bruno");
});

test("Delete removes a chip, the focus to its neighbour; the last name left has no ×, no Delete and no Remove", async () => {
  const { user, changed, container } = setup(["Ada", "Bruno"]);
  await tabIn(user);
  await user.keyboard("{Delete}");
  expect(changed.mock.calls).toEqual([[["Bruno"]]]);
  await settle();
  expect(focused()).toBe("Bruno");
  expect(container.querySelector(".name-chip__remove")).toBeNull();
  // Its hint says nothing of removing.
  const hint = document.getElementById(chip("Bruno").getAttribute("aria-describedby")!)!;
  expect(hint.textContent).not.toMatch(/remove/i);
  expect(hint.textContent).toMatch(/Press it to write it again\.$/);
  await user.keyboard("{Delete}{Backspace}");
  expect(changed).toHaveBeenCalledTimes(1);
  await user.keyboard("{Enter}");
  expect(screen.getByRole("textbox", { name: "Change the name Bruno" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
});

test("the pointer's × removes its chip without writing it again or dragging it, and the focus in it goes to the neighbour", async () => {
  const laidOut = layOut();
  try {
    const { user, changed, container } = setup();
    await tabIn(user);
    const mark = chip("Ada").querySelector(".name-chip__remove")!;
    press(mark);
    moveTo(200);
    await settle();
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(false);
    release(200);
    fireEvent.click(mark);
    expect(changed.mock.calls).toEqual([[["Bruno", "Cleo"]]]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(drawn(container)).toEqual(["Bruno", "Cleo"]);
    await settle();
    expect(focused()).toBe("Bruno");
  } finally {
    laidOut();
  }
});

test("a mouse drags a chip to another place, the slot showing, and its click writes nothing; a touch drags one too", async () => {
  const laidOut = layOut();
  try {
    const { changed, container } = setup();
    press(chip("Ada"));
    moveTo(9);
    moveTo(160);
    await settle();
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(true);
    expect(container.querySelector('[data-part="sortable-slot"]')).not.toBeNull();
    expect(changed).not.toHaveBeenCalled();
    release(160);
    fireEvent.click(chip("Ada"));
    await settle();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0][0][0]).not.toBe("Ada");
    expect(changed.mock.calls[0][0]).toEqual(expect.arrayContaining(NAMES));
    expect(screen.queryByRole("textbox")).toBeNull();

    const before = changed.mock.calls[0][0];
    press(chip(before[2]), { pointerType: "touch", clientX: 145 });
    moveTo(150, { pointerType: "touch" });
    moveTo(0, { pointerType: "touch" });
    await settle();
    expect(chip(before[2]).hasAttribute("data-dragging")).toBe(true);
    release(0, { pointerType: "touch" });
    await settle();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed.mock.calls[1][0][0]).toBe(before[2]);
    // A press that does not move is a click: it writes the chip again.
    press(chip("Cleo"));
    moveTo(6);
    release(6);
    fireEvent.click(chip("Cleo"));
    expect(screen.getByRole("textbox", { name: "Change the name Cleo" })).toBeTruthy();
  } finally {
    laidOut();
  }
});

test("axe finds nothing wrong at rest, with a chip carried, and with one written again beside its Remove", async () => {
  const { user, container } = setup();
  const rules = { rules: { "color-contrast": { enabled: false } } };
  const check = async () => expect((await axe.run(container, rules)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`)).toEqual([]);
  await check();
  await tabIn(user);
  await user.keyboard(" ");
  expect(chip("Ada").hasAttribute("data-grabbed")).toBe(true);
  await check();
  await user.keyboard("{Escape}{ArrowRight}{Enter}");
  expect(screen.getByRole("button", { name: "Remove the name Bruno" })).toBeTruthy();
  await check();
});
