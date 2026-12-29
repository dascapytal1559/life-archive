// @vitest-environment jsdom
// The seam's sortable (sortable.tsx) as a page draws it, a person's names as chips: one Tab stop among them and the
// arrows along them (in rows, a column and with a loop); the order's callback by Option, by Space and the arrows, and by
// a drag of a mouse or a touch, a drag's click swallowed and the slot under it; the page's own keys (Enter or F2 to
// write a name again, Delete or Backspace to remove one); a name written again in place, its field holding its keys,
// and the focus put back on its chip under its new name; a chip removed while it has the focus handing it to its
// neighbour, by a key and by a pointer's remove mark; the page-wide keys a chip uses; and axe at rest, with a chip
// picked up and with one written again. Under StrictMode, as the page draws it.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { pageKey } from "./pageKey.ts";
import { EDIT_HINT, MOVE_HINT, REMOVE_HINT, Sortable, SortableItem, useSortable } from "./sortable.tsx";
import type { SortOrientation } from "./sortable.ts";
import { settle } from "./testing/settle.ts";
import { seamSheet } from "./testing/sheet.ts";
import { endSlide, holdSlides } from "./testing/slides.ts";

const NAMES = ["Ada", "Bea", "Cleo"];

/** A chip written again in place: Enter gives the text, Escape gives null (as NameChips.tsx's ChipEditor does). */
function Editor({ name, onDone }: { name: string; onDone: (text: string | null) => void }) {
  const [draft, setDraft] = useState(name);
  return (
    <input
      aria-label={`Change the name ${name}`}
      autoFocus
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") onDone(draft.trim() || null);
        if (event.key === "Escape") {
          event.stopPropagation();
          onDone(null);
        }
      }}
    />
  );
}

type Setup = { names?: string[]; orientation?: SortOrientation; loop?: boolean; sortable?: boolean; edits?: boolean };

/** The chips between two buttons, keeping their names as the callbacks give them. */
function setup({ names = NAMES, orientation = "rows", loop = false, sortable = true, edits = true }: Setup = {}) {
  const ordered = vi.fn<(keys: string[]) => void>();
  const edited = vi.fn<(key: string) => void>();
  const removed = vi.fn<(key: string) => void>();
  function Page() {
    const [list, setList] = useState(names);
    const [editing, setEditing] = useState<string | null>(null);
    const chips = useSortable();
    const remove = (key: string) => {
      removed(key);
      setList((now) => now.filter((name) => name !== key));
    };
    return (
      <>
        <button type="button">Before</button>
        <Sortable
          as="span"
          className="name-chips"
          aria-label="Names"
          orientation={orientation}
          loop={loop}
          order={list}
          onOrder={sortable ? (next) => (ordered(next), setList(next)) : undefined}
          editing={editing}
          onEdit={edits ? (key) => (edited(key), setEditing(key)) : undefined}
          // Nobody is without a name: the last one left cannot be removed.
          onRemove={list.length > 1 ? remove : undefined}
          handle={chips}
        >
          {(order) =>
            order.map((key) => (
              <SortableItem key={key} item={key} label={key} as="span" className="name-chip" title="Click to change" onClick={() => setEditing(key)}>
                {editing === key ? (
                  <Editor
                    name={key}
                    onDone={(text) => {
                      setEditing(null);
                      if (text !== null && text !== key) setList((now) => now.map((name) => (name === key ? text : name)));
                      chips.focus(text ?? key);
                    }}
                  />
                ) : (
                  <>
                    {key}
                    {list.length > 1 && (
                      <span className="name-chip__remove" aria-hidden="true" onPointerDown={(event) => event.preventDefault()} onClick={(event) => (event.stopPropagation(), remove(key))}>
                        ×
                      </span>
                    )}
                  </>
                )}
              </SortableItem>
            ))
          }
        </Sortable>
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), ordered, edited, removed, container: view.container, unmount: view.unmount };
}

const chip = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const chipsOf = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-part="sortable-item"]')];
const drawn = (container: HTMLElement) => chipsOf(container).map((el) => el.dataset.key);
const focusedName = () => {
  const active = document.activeElement as HTMLElement | null;
  return active?.dataset.key ?? active?.getAttribute("aria-label") ?? active?.textContent?.trim();
};
/** What a screen reader has been told: the library's live regions, which it keeps at the document's end. */
const heard = () => [...document.querySelectorAll('[role="status"], [role="alert"]')].map((region) => region.textContent).join(" ");

const press = (el: Element, init: PointerEventInit = {}) =>
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, pointerType: "mouse", clientX: 5, clientY: 5, isPrimary: true, ...init });
const moveTo = (x: number, init: PointerEventInit = {}) => fireEvent.pointerMove(document, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: 5, buttons: 1, ...init });
const release = (x: number, init: PointerEventInit = {}) => fireEvent.pointerUp(document, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: 5, ...init });

/** Lays the chips out as a browser would, 70 px apart along one row, so a drag can find its place and a move can slide. */
function layOut() {
  const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = this.dataset.part === "sortable-item" ? [...this.parentElement!.querySelectorAll('[data-part="sortable-item"]')].indexOf(this) : 0;
    const shift = Number.parseFloat(this.style.translate.split(" ")[0] ?? "0") || 0;
    const left = at * 70 + shift;
    return { top: 0, bottom: 32, left, right: left + 60, width: 60, height: 32, x: left, y: 0, toJSON() {} } as DOMRect;
  });
  return () => spy.mockRestore();
}

afterEach(() => vi.restoreAllMocks());

test("a toolbar of the page's own elements, each pressed as a whole, its keys told by a hidden hint", () => {
  const { container } = setup();
  const set = screen.getByRole("toolbar", { name: "Names" });
  expect(set.tagName).toBe("SPAN");
  expect(set.className).toBe("name-chips");
  expect(set.getAttribute("data-part")).toBe("sortable");
  expect(set.getAttribute("aria-orientation")).toBe("horizontal");
  expect(set.getAttribute("data-orientation")).toBe("rows");
  expect(set.hasAttribute("data-sortable")).toBe(true);
  expect(drawn(container)).toEqual(NAMES);
  expect(chipsOf(container).map((el) => el.tabIndex)).toEqual([0, -1, -1]);
  for (const name of NAMES) {
    const el = chip(name);
    expect(el.tagName).toBe("SPAN");
    expect(el.className).toBe("name-chip");
    expect(el.title).toBe("Click to change");
    expect(el.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown");
    expect(el.getAttribute("draggable")).toBe("false");
    const hint = document.getElementById(el.getAttribute("aria-describedby")!)!;
    expect(hint.hidden).toBe(true);
    expect(hint.textContent).toBe(`${MOVE_HINT} ${EDIT_HINT} ${REMOVE_HINT}`);
  }
});

test("one Tab stop; in rows ←↑ go back and →↓ on, holding at the ends; Home and End; Tab comes back to the one left", async () => {
  const { user } = setup();
  await user.tab();
  await user.tab();
  expect(focusedName()).toBe("Ada");
  await user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("Bea");
  await user.keyboard("{ArrowDown}");
  expect(focusedName()).toBe("Cleo");
  await user.keyboard("{ArrowRight}{ArrowDown}");
  expect(focusedName()).toBe("Cleo");
  await user.keyboard("{ArrowUp}");
  expect(focusedName()).toBe("Bea");
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(focusedName()).toBe("Ada");
  await user.keyboard("{End}");
  expect(focusedName()).toBe("Cleo");
  await user.keyboard("{Home}{ArrowRight}");
  expect(focusedName()).toBe("Bea");
  await user.tab();
  expect(focusedName()).toBe("After");
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Bea");
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Before");
});

test("with a loop the arrows carry on round; in a column ↑↓ move and ←→ do nothing", async () => {
  const looped = setup({ loop: true });
  await looped.user.tab();
  await looped.user.tab();
  await looped.user.keyboard("{ArrowLeft}");
  expect(focusedName()).toBe("Cleo");
  await looped.user.keyboard("{ArrowRight}");
  expect(focusedName()).toBe("Ada");
  looped.unmount();

  const column = setup({ orientation: "vertical" });
  expect(screen.getByRole("toolbar").getAttribute("aria-orientation")).toBe("vertical");
  expect(chip("Ada").getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
  await column.user.tab();
  await column.user.tab();
  await column.user.keyboard("{ArrowDown}");
  expect(focusedName()).toBe("Bea");
  await column.user.keyboard("{ArrowRight}{ArrowLeft}");
  expect(focusedName()).toBe("Bea");
  await column.user.keyboard("{ArrowUp}");
  expect(focusedName()).toBe("Ada");
});

test("Option with an arrow moves a chip a place at once, calls with the new order, keeps the focus, and is read out", async () => {
  const { user, ordered, container } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(ordered.mock.calls).toEqual([[["Bea", "Ada", "Cleo"]]]);
  expect(drawn(container)).toEqual(["Bea", "Ada", "Cleo"]);
  await settle();
  expect(focusedName()).toBe("Ada");
  await waitFor(() => expect(heard()).toContain("Ada moved to 2 of 3."));
  // In rows ↓ is on, as → is.
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(ordered.mock.calls.at(-1)).toEqual([["Bea", "Cleo", "Ada"]]);
  await waitFor(() => expect(heard()).toContain("Ada moved to 3 of 3."));
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  await waitFor(() => expect(heard()).toContain("Ada is already last."));
  expect(ordered).toHaveBeenCalledTimes(2);
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  expect(ordered.mock.calls.at(-1)).toEqual([["Bea", "Ada", "Cleo"]]);
  await settle();
  expect(focusedName()).toBe("Ada");
});

test("laid out right to left, Option with ← moves a chip on and with → back, as the arrows alone step", async () => {
  document.documentElement.setAttribute("dir", "rtl");
  try {
    const { user, ordered } = setup({ orientation: "horizontal" });
    await user.tab();
    await user.tab();
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(ordered.mock.calls).toEqual([[["Bea", "Ada", "Cleo"]]]);
    await settle();
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(ordered.mock.calls.at(-1)).toEqual([["Ada", "Bea", "Cleo"]]);
  } finally {
    document.documentElement.removeAttribute("dir");
  }
});

test("a chip alone is already last when Option moves it on, and already first when it moves it back", async () => {
  const { user, ordered } = setup({ names: ["Ada"] });
  await user.tab();
  await user.tab();
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  await waitFor(() => expect(heard()).toContain("Ada is already last."));
  await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
  await waitFor(() => expect(heard()).toContain("Ada is already first."));
  expect(ordered).not.toHaveBeenCalled();
});

test("Space picks a chip up, the arrows carry it a place at a time (↓ too, in rows), Space drops it; Escape puts it back; Enter drops it and writes nothing", async () => {
  const { user, ordered, edited } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard(" ");
  expect(chip("Ada").hasAttribute("data-grabbed")).toBe(true);
  await user.keyboard("{ArrowDown}");
  expect(ordered).not.toHaveBeenCalled();
  await user.keyboard(" ");
  expect(ordered.mock.calls).toEqual([[["Bea", "Ada", "Cleo"]]]);
  expect(chip("Ada").hasAttribute("data-grabbed")).toBe(false);
  await settle();
  expect(focusedName()).toBe("Ada");
  await waitFor(() => expect(heard()).toMatch(/2 of 3/));

  await user.keyboard(" {ArrowRight}{Escape}");
  expect(ordered).toHaveBeenCalledTimes(1);
  expect(chip("Ada").hasAttribute("data-grabbed")).toBe(false);

  await user.keyboard(" {ArrowUp}{Enter}");
  expect(ordered.mock.calls.at(-1)).toEqual([["Ada", "Bea", "Cleo"]]);
  expect(edited).not.toHaveBeenCalled();
});

test("Enter or F2 writes a chip again in place: its field has the focus and every key, and Enter gives the chip its new name and the focus", async () => {
  const { user, edited, ordered, container } = setup();
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowRight}{F2}");
  expect(edited.mock.calls).toEqual([["Bea"]]);
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Change the name Bea" });
  expect(document.activeElement).toBe(field);
  const item = field.closest<HTMLElement>('[data-part="sortable-item"]')!;
  expect(item.hasAttribute("data-editing")).toBe(true);
  expect(item.hasAttribute("role")).toBe(false);
  expect(item.hasAttribute("tabindex")).toBe(false);
  expect(item.hasAttribute("aria-describedby")).toBe(false);
  // The arrows, Space, the letters, Home, Delete: the field's, never the set's.
  await user.keyboard("{End}{ArrowLeft}{ArrowRight} x{Backspace}{Backspace}{Home}");
  field.setSelectionRange(0, 0); // Home moves no caret in a Mac's own browser.
  await user.keyboard("{Delete}");
  expect(document.activeElement).toBe(field);
  expect(field).toHaveProperty("value", "ea");
  expect(item.hasAttribute("data-grabbed")).toBe(false);
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(ordered).not.toHaveBeenCalled();
  await user.clear(field);
  await user.type(field, "Bo{Enter}");
  expect(drawn(container)).toEqual(["Ada", "Bo", "Cleo"]);
  await settle();
  expect(focusedName()).toBe("Bo");
  // Its Tab stop again: Tab leaves, Shift+Tab comes back to it.
  await user.tab();
  await user.tab({ shift: true });
  expect(focusedName()).toBe("Bo");
  // Enter does it too; Escape in the field puts the focus back on the chip, and the set does not hear the key.
  const outer = vi.fn();
  addEventListener("keydown", outer);
  try {
    await user.keyboard("{Enter}");
    expect(edited.mock.calls.at(-1)).toEqual(["Bo"]);
    await user.keyboard("{Escape}");
    await settle();
    expect(focusedName()).toBe("Bo");
    expect(outer.mock.calls.filter(([event]) => (event as KeyboardEvent).key === "Escape")).toEqual([]);
  } finally {
    removeEventListener("keydown", outer);
  }
});

test("a click writes it again; the arrows pass over one being written, and it cannot be dragged", async () => {
  const laidOut = layOut();
  try {
    const { user, ordered } = setup();
    fireEvent.click(chip("Bea"));
    const field = screen.getByRole("textbox", { name: "Change the name Bea" });
    await waitFor(() => expect(document.activeElement).toBe(field));
    // From another chip the arrows step over it.
    chip("Ada").focus();
    await user.keyboard("{ArrowRight}");
    expect(focusedName()).toBe("Cleo");
    press(field.parentElement!, { clientX: 75 });
    moveTo(200);
    await settle();
    expect(field.parentElement!.hasAttribute("data-dragging")).toBe(false);
    release(200);
    expect(ordered).not.toHaveBeenCalled();
  } finally {
    laidOut();
  }
});

test("Delete or Backspace removes a chip, the focus going to its neighbour; the last name left cannot be removed", async () => {
  const { user, removed, container } = setup({ names: ["Ada", "Bea", "Cleo", "Dev"] });
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowRight}{Delete}");
  expect(removed.mock.calls).toEqual([["Bea"]]);
  expect(drawn(container)).toEqual(["Ada", "Cleo", "Dev"]);
  await settle();
  // After it first.
  expect(focusedName()).toBe("Cleo");
  await user.keyboard("{End}{Backspace}");
  await settle();
  // The last one's neighbour is before it.
  expect(focusedName()).toBe("Cleo");
  await user.keyboard("{Delete}");
  await settle();
  expect(focusedName()).toBe("Ada");
  expect(drawn(container)).toEqual(["Ada"]);
  expect(chip("Ada").tabIndex).toBe(0);
  await user.keyboard("{Delete}{Backspace}");
  expect(drawn(container)).toEqual(["Ada"]);
  expect(removed).toHaveBeenCalledTimes(3);
  // With nothing to remove, the hint says nothing of Delete.
  expect(document.getElementById(chip("Ada").getAttribute("aria-describedby")!)!.textContent).toBe(`${MOVE_HINT} ${EDIT_HINT}`);
});

test("a pointer's remove mark never drags the chip, nor writes it again, and the focus in it goes to its neighbour", async () => {
  const laidOut = layOut();
  try {
    const { user, removed, edited, ordered, container } = setup();
    await user.tab();
    await user.tab();
    const mark = chip("Ada").querySelector(".name-chip__remove")!;
    press(mark);
    moveTo(200);
    await settle();
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(false);
    release(200);
    fireEvent.click(mark);
    expect(removed.mock.calls).toEqual([["Ada"]]);
    expect(edited).not.toHaveBeenCalled();
    expect(ordered).not.toHaveBeenCalled();
    expect(drawn(container)).toEqual(["Bea", "Cleo"]);
    await settle();
    expect(focusedName()).toBe("Bea");
  } finally {
    laidOut();
  }
});

test("a mouse drag shows the slot where it would land, calls with the new order on its drop, and its click writes nothing", async () => {
  const laidOut = layOut();
  try {
    const { ordered, edited, container } = setup();
    press(chip("Ada"));
    moveTo(9);
    moveTo(160);
    await settle();
    const set = screen.getByRole("toolbar");
    expect(set.hasAttribute("data-dragging")).toBe(true);
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(true);
    expect(chip("Ada").style.getPropertyValue("--drag-x")).not.toBe("");
    const slot = container.querySelector<HTMLElement>('[data-part="sortable-slot"]')!;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(slot.hasAttribute("data-placed")).toBe(true);
    expect(drawn(container)).not.toEqual(NAMES);
    expect(ordered).not.toHaveBeenCalled();
    release(160);
    fireEvent.click(chip("Ada"));
    await settle();
    expect(ordered).toHaveBeenCalledTimes(1);
    expect(ordered.mock.calls[0][0]).not.toEqual(NAMES);
    expect(ordered.mock.calls[0][0][0]).not.toBe("Ada");
    expect(edited).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(set.hasAttribute("data-dragging")).toBe(false);
    expect(container.querySelector('[data-part="sortable-slot"]')).toBeNull();
    // A click after it is a click again.
    fireEvent.click(chip("Ada"));
    expect(screen.getByRole("textbox", { name: "Change the name Ada" })).toBeTruthy();
  } finally {
    laidOut();
  }
});

test("while a pointer drags, the set, its chips and what they hold show the grabbing hand; the page around keeps its own", async () => {
  const laidOut = layOut();
  const unstyle = seamSheet("sortable.css");
  try {
    const { container } = setup();
    const set = screen.getByRole("toolbar");
    const held = chip("Bea").querySelector(".name-chip__remove")!;
    const around = screen.getByRole("button", { name: "Before" });
    const grabbing = () => [set, ...chipsOf(container), held, around].map((el) => getComputedStyle(el).cursor === "grabbing");
    press(chip("Ada"));
    moveTo(9);
    moveTo(160);
    await settle();
    expect(grabbing()).toEqual([true, ...chipsOf(container).map(() => true), true, false]);
    release(160);
    await settle();
    expect(grabbing()).not.toContain(true);
  } finally {
    unstyle();
    laidOut();
  }
});

test("a touch drags a chip too; another button or a modifier never does, and a press that does not move is a click", async () => {
  const laidOut = layOut();
  try {
    const { ordered } = setup();
    for (const init of [{ button: 2 }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { ctrlKey: true }]) {
      press(chip("Ada"), init);
      moveTo(160);
      await settle();
      expect(chip("Ada").hasAttribute("data-dragging"), JSON.stringify(init)).toBe(false);
      release(160);
    }
    press(chip("Ada"), { pointerType: "touch" });
    moveTo(9, { pointerType: "touch" });
    moveTo(160, { pointerType: "touch" });
    await settle();
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(true);
    release(160, { pointerType: "touch" });
    await settle();
    expect(ordered).toHaveBeenCalledTimes(1);
    press(chip("Bea"));
    moveTo(6);
    release(6);
    fireEvent.click(chip("Bea"));
    expect(screen.getByRole("textbox", { name: "Change the name Bea" })).toBeTruthy();
  } finally {
    laidOut();
  }
});

test("Escape puts a dragged chip back, and no one around it hears the key; a drag ends with the set", async () => {
  const laidOut = layOut();
  const outer = vi.fn();
  addEventListener("keydown", outer);
  try {
    const first = setup();
    press(chip("Ada"));
    moveTo(160);
    await settle();
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await settle();
    expect(chip("Ada").hasAttribute("data-dragging")).toBe(false);
    expect(drawn(first.container)).toEqual(NAMES);
    release(160);
    await settle();
    expect(first.ordered).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
    first.unmount();

    const second = setup();
    press(chip("Ada"));
    moveTo(160);
    await settle();
    second.unmount();
    release(160);
    await settle();
    release(160);
    await settle();
    expect(second.ordered).not.toHaveBeenCalled();
  } finally {
    removeEventListener("keydown", outer);
    laidOut();
  }
});

test("each chip a move puts elsewhere slides there from where it was drawn", async () => {
  const laidOut = layOut();
  const unstyle = seamSheet("sortable.css");
  const letRun = holdSlides();
  try {
    const { user } = setup();
    await user.tab();
    await user.tab();
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    // Each is drawn back where it was, sliding home in the skin's settling time.
    for (const name of ["Ada", "Bea"]) {
      expect(chip(name).hasAttribute("data-sliding"), name).toBe(true);
      expect(getComputedStyle(chip(name)).transitionDuration, name).toBe("0.3s");
    }
    expect(chip("Cleo").hasAttribute("data-sliding")).toBe(false);
    await endSlide(chip("Ada"));
    expect(chip("Ada").hasAttribute("data-sliding")).toBe(false);
    expect(chip("Bea").hasAttribute("data-sliding")).toBe(true);
  } finally {
    letRun();
    unstyle();
    laidOut();
  }
});

test("a second move while a chip still slides lets it slide on: the first slide's cancel, heard after, does not end the second", async () => {
  const laidOut = layOut();
  const unstyle = seamSheet("sortable.css");
  const letRun = holdSlides();
  try {
    const { user } = setup();
    await user.tab();
    await user.tab();
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(chip("Ada").hasAttribute("data-sliding")).toBe(true);
    // Moved on again before it is home: it slides from where it is now to its next place.
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    const ada = chip("Ada");
    expect(ada.hasAttribute("data-sliding")).toBe(true);
    // What the browser says of it then: the second slide's transition running, while the first's cancel arrives.
    const running = [{ transitionProperty: "translate", playState: "running" }] as unknown as Animation[];
    ada.getAnimations = () => running;
    ada.dispatchEvent(Object.assign(new Event("transitioncancel"), { propertyName: "translate" }));
    expect(ada.hasAttribute("data-sliding")).toBe(true);
    // The second slide's own end, nothing running any more: home.
    ada.getAnimations = () => [];
    ada.dispatchEvent(Object.assign(new Event("transitionend"), { propertyName: "translate" }));
    expect(ada.hasAttribute("data-sliding")).toBe(false);
  } finally {
    letRun();
    unstyle();
    laidOut();
  }
});

test("unsortable, nothing moves and nothing says it does; Enter writes it again, and with no onEdit Enter picks it up", async () => {
  const fixed = setup({ sortable: false });
  await fixed.user.tab();
  await fixed.user.tab();
  await fixed.user.keyboard("{Alt>}{ArrowRight}{/Alt} {ArrowRight} ");
  expect(fixed.ordered).not.toHaveBeenCalled();
  expect(focusedName()).toBe("Bea");
  expect(chip("Ada").hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(screen.getByRole("toolbar").hasAttribute("data-sortable")).toBe(false);
  expect(document.getElementById(chip("Ada").getAttribute("aria-describedby")!)!.textContent).toBe(`${EDIT_HINT} ${REMOVE_HINT}`);
  await fixed.user.keyboard("{Enter}");
  expect(fixed.edited.mock.calls).toEqual([["Bea"]]);
  fixed.unmount();

  const plain = setup({ edits: false });
  await plain.user.tab();
  await plain.user.tab();
  await plain.user.keyboard("{Enter}");
  expect(chip("Ada").hasAttribute("data-grabbed")).toBe(true);
  await plain.user.keyboard("{F2}{ArrowRight}{Enter}");
  expect(plain.edited).not.toHaveBeenCalled();
  expect(plain.ordered.mock.calls).toEqual([[["Bea", "Ada", "Cleo"]]]);
});

test("the keys a chip uses are not the page's: its arrows, Space and Delete; a letter is", async () => {
  const { user } = setup();
  const keys: (string | null)[] = [];
  const listen = (event: KeyboardEvent) => keys.push(pageKey(event));
  await user.tab();
  await user.tab();
  addEventListener("keydown", listen);
  try {
    await user.keyboard("{ArrowRight}");
    await user.keyboard(" ");
    await user.keyboard("{ArrowRight} ");
    await user.keyboard("{Delete}");
    await user.keyboard("h");
    expect(keys).toEqual([null, null, null, null, null, "h"]);
  } finally {
    removeEventListener("keydown", listen);
  }
});

test("axe finds nothing wrong, at rest, with a chip picked up, and with one written again", async () => {
  const { user, container } = setup();
  const rules = { rules: { "color-contrast": { enabled: false } } };
  const check = async () => expect((await axe.run(container, rules)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`)).toEqual([]);
  await check();
  await user.tab();
  await user.tab();
  await user.keyboard(" ");
  expect(chip("Ada").hasAttribute("data-grabbed")).toBe(true);
  await check();
  await user.keyboard("{Escape}{ArrowRight}{Enter}");
  expect(screen.getByRole("textbox")).toBeTruthy();
  await check();
});
