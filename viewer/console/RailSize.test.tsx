// @vitest-environment jsdom
// The rail's width as the console draws it (RailSize.tsx's useRailWidth): the width this device kept given to the
// console's root before it is first drawn, its icons alone said as the root's `data-rail`; a key on the edge drawing
// and keeping the new width; a double click forgetting it (the rail's own again); and another tab's change followed.

import "../ui/testing/setup.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, test } from "vitest";
import { useRailWidth } from "./RailSize.tsx";
import { RAIL_WIDTH_KEY } from "./railWidth.ts";

afterEach(() => localStorage.clear());

function Shell() {
  const root = useRef<HTMLDivElement>(null);
  const rail = useRailWidth(root, "rail");
  return (
    <div ref={root} data-testid="root" data-rail={rail.icons ? "icons" : undefined} style={rail.style}>
      <nav id="rail" />
      {rail.edge}
    </div>
  );
}

const draw = () => {
  render(<Shell />);
  return { root: screen.getByTestId("root"), edge: screen.getByRole("separator", { name: "Resize the rail" }) };
};

test("the rail's own width when this device keeps none", () => {
  const { root, edge } = draw();
  expect(root.style.getPropertyValue("--console-rail")).toBe("256px");
  expect(root.dataset.rail).toBeUndefined();
  expect(edge.getAttribute("aria-valuetext")).toBe("256 pixels");
});

test("the width this device kept is the root's from its first drawing, its icons alone said as data-rail", () => {
  localStorage.setItem(RAIL_WIDTH_KEY, "69");
  const { root, edge } = draw();
  expect(root.style.getPropertyValue("--console-rail")).toBe("69px");
  expect(root.dataset.rail).toBe("icons");
  expect(edge.getAttribute("aria-valuetext")).toBe("Icons only");
});

test("a key on the edge draws the new width and keeps it; a double click forgets it", () => {
  const { root, edge } = draw();
  fireEvent.keyDown(edge, { key: "End" });
  expect(root.style.getPropertyValue("--console-rail")).toBe("400px");
  expect(localStorage.getItem(RAIL_WIDTH_KEY)).toBe("400");
  fireEvent.keyDown(edge, { key: "Home" });
  expect(root.dataset.rail).toBe("icons");
  expect(localStorage.getItem(RAIL_WIDTH_KEY)).toBe("69");
  fireEvent.doubleClick(edge);
  expect(root.style.getPropertyValue("--console-rail")).toBe("256px");
  expect(root.dataset.rail).toBeUndefined();
  expect(localStorage.getItem(RAIL_WIDTH_KEY)).toBeNull();
});

test("another tab's change is followed", () => {
  const { root } = draw();
  act(() => {
    dispatchEvent(new StorageEvent("storage", { key: RAIL_WIDTH_KEY, newValue: "320" }));
  });
  expect(root.style.getPropertyValue("--console-rail")).toBe("320px");
  act(() => {
    dispatchEvent(new StorageEvent("storage", { key: RAIL_WIDTH_KEY, newValue: null }));
  });
  expect(root.style.getPropertyValue("--console-rail")).toBe("256px");
});
