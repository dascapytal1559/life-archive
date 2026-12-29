// @vitest-environment jsdom
// The seam's resize handle (resize.tsx) as a page draws it: a focusable separator named by the page, saying its size as
// its value and its bounds; the keys and a double click telling the page the new size once (each step and its keeping);
// a drag telling each step as it moves and keeping only where it ends; Escape during a drag putting the start back and
// keeping nothing; and axe on it.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { ResizeHandle } from "./resize.tsx";

const BOUNDS = { min: 180, max: 400, folded: 60 };

function setup(start = 256) {
  const onResize = vi.fn();
  const onCommit = vi.fn();
  function Page() {
    const [size, setSize] = useState(start);
    return (
      <div>
        <nav id="pane" style={{ width: size }} />
        <ResizeHandle
          label="Resize the pane"
          controls="pane"
          size={size}
          bounds={BOUNDS}
          reset={256}
          valueText={(at) => (at === 60 ? "Folded" : `${at} pixels`)}
          onResize={onResize}
          onCommit={(at) => (onCommit(at), setSize(at))}
        />
      </div>
    );
  }
  const view = render(<Page />);
  const handle = screen.getByRole("separator", { name: "Resize the pane" });
  // jsdom has no pointer capture: the handle holds the pointer as a browser would.
  const held = new Set<number>();
  Object.assign(handle, {
    setPointerCapture: (id: number) => held.add(id),
    hasPointerCapture: (id: number) => held.has(id),
    releasePointerCapture: (id: number) => held.delete(id),
  });
  return { view, handle, onResize, onCommit };
}

const down = (el: HTMLElement, x: number) => fireEvent.pointerDown(el, { pointerId: 1, button: 0, pointerType: "mouse", clientX: x, isPrimary: true });
const move = (el: HTMLElement, x: number) => fireEvent.pointerMove(el, { pointerId: 1, pointerType: "mouse", clientX: x, buttons: 1 });
const up = (el: HTMLElement, x: number) => fireEvent.pointerUp(el, { pointerId: 1, pointerType: "mouse", clientX: x });

test("a focusable separator saying its size, its bounds and the pane it sizes", () => {
  const { handle } = setup();
  expect(handle.tabIndex).toBe(0);
  expect(handle.getAttribute("aria-orientation")).toBe("vertical");
  expect(handle.getAttribute("aria-controls")).toBe("pane");
  expect(handle.getAttribute("aria-valuenow")).toBe("256");
  expect(handle.getAttribute("aria-valuemin")).toBe("60");
  expect(handle.getAttribute("aria-valuemax")).toBe("400");
  expect(handle.getAttribute("aria-valuetext")).toBe("256 pixels");
  expect(handle.dataset.part).toBe("resize-handle");
});

test("the keys move it and keep each step; Enter folds it and opens it again at its size", () => {
  const { handle, onResize, onCommit } = setup();
  fireEvent.keyDown(handle, { key: "ArrowRight" });
  expect(onResize).toHaveBeenLastCalledWith(272);
  expect(onCommit).toHaveBeenLastCalledWith(272);
  expect(handle.getAttribute("aria-valuenow")).toBe("272");
  fireEvent.keyDown(handle, { key: "Enter" });
  expect(onCommit).toHaveBeenLastCalledWith(60);
  expect(handle.getAttribute("aria-valuetext")).toBe("Folded");
  fireEvent.keyDown(handle, { key: "Enter" });
  expect(onCommit).toHaveBeenLastCalledWith(272);
  fireEvent.keyDown(handle, { key: "End" });
  fireEvent.keyDown(handle, { key: "End" });
  // End at the most moves nothing, and keeps nothing again.
  expect(onCommit.mock.calls.map(([at]) => at)).toEqual([272, 60, 272, 400]);
});

test("a key not its own is left to the page", () => {
  const { handle, onCommit } = setup();
  const event = fireEvent.keyDown(handle, { key: "ArrowUp" });
  expect(event).toBe(true);
  expect(onCommit).not.toHaveBeenCalled();
});

test("Enter opens a pane folded from the start at the page's own size", () => {
  const { handle, onCommit } = setup(60);
  fireEvent.keyDown(handle, { key: "Enter" });
  expect(onCommit).toHaveBeenLastCalledWith(256);
});

test("a double click puts back the page's own size", () => {
  const { handle, onCommit } = setup(330);
  fireEvent.doubleClick(handle);
  expect(onCommit).toHaveBeenLastCalledWith(256);
  fireEvent.doubleClick(handle);
  expect(onCommit).toHaveBeenCalledTimes(1);
});

test("a drag tells each step as it moves, folds past half the way, and keeps only where it ends", () => {
  const { handle, onResize, onCommit } = setup();
  down(handle, 256);
  expect(handle.hasAttribute("data-dragging")).toBe(true);
  move(handle, 300);
  move(handle, 900);
  move(handle, 100);
  expect(onResize.mock.calls.map(([at]) => at)).toEqual([300, 400, 60]);
  expect(onCommit).not.toHaveBeenCalled();
  move(handle, 210);
  up(handle, 210);
  expect(handle.hasAttribute("data-dragging")).toBe(false);
  expect(onCommit.mock.calls).toEqual([[210]]);
  expect(handle.getAttribute("aria-valuenow")).toBe("210");
});

test("a drag that ends where it began keeps nothing", () => {
  const { handle, onCommit } = setup();
  down(handle, 256);
  move(handle, 256);
  up(handle, 256);
  expect(onCommit).not.toHaveBeenCalled();
});

test("Escape during a drag, wherever the focus is, puts back the size it started from and keeps nothing", () => {
  const { handle, onResize, onCommit } = setup();
  const page = vi.fn();
  document.addEventListener("keydown", page);
  down(handle, 256);
  move(handle, 350);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onResize).toHaveBeenLastCalledWith(256);
  expect(page).not.toHaveBeenCalled();
  expect(handle.hasAttribute("data-dragging")).toBe(false);
  // The pointer going up after is no drag any more.
  up(handle, 350);
  expect(onCommit).not.toHaveBeenCalled();
  // Escape with no drag on is the page's again.
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(page).toHaveBeenCalledTimes(1);
  document.removeEventListener("keydown", page);
});

test("axe finds nothing wrong with it", async () => {
  const { view } = setup();
  const found = await axe.run(view.container, { rules: { "color-contrast": { enabled: false } } });
  expect(found.violations.map((v) => v.id)).toEqual([]);
});
