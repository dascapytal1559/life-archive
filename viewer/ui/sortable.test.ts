// @vitest-environment jsdom
// The seam's sortable as a primitive (sortable.ts), with UI SDK's own tools (@ui-sdk/core/testing): its order's changes
// and their reasons, what a screen reader hears, an order that refuses a change, right to left, the item being written
// again as state, a move from code, and that it renders on a server reading no browser. The shared reorder's words and
// keys (createSorting's) are held here too; the links' own walk is links.test.ts's.

import "./testing/setup.ts";
import { checkDirection, checkServer, mount } from "@ui-sdk/core/testing";
import { describe, expect, test } from "vitest";
import { movedWords, shortcutsOf, sortable } from "./sortable.ts";

const MARKUP = `<root aria-label="Names">
  <item value="ada" label="Ada">Ada</item>
  <item value="bea" label="Bea">Bea</item>
  <item value="cleo" label="Cleo">Cleo</item>
  <landing></landing>
  <hint>How to move it</hint>
</root>`;
const ORDER = ["ada", "bea", "cleo"];

const focused = () => (document.activeElement as HTMLElement | null)?.textContent?.trim();

/** Mounts the sortable, runs `body` on it, and unmounts it whatever happens. */
async function withSortable(options: Parameters<typeof mount<typeof sortable>>[1], body: (view: ReturnType<typeof mount<typeof sortable>>) => Promise<void> | void) {
  const view = mount(sortable, options, MARKUP);
  try {
    await body(view);
  } finally {
    view.unmount();
  }
}

describe("its order's changes", () => {
  test("Option with an arrow is a key's move, read out in the rail's words", () =>
    withSortable({ defaultOrder: ORDER, sortable: true, orientation: "horizontal" }, async (view) => {
      await view.keys("Tab", "Alt+ArrowRight");
      expect(view.state.order).toEqual(["bea", "ada", "cleo"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "move-key", source: "keyboard" });
      await view.settle();
      expect(view.announced.at(-1)).toBe("Ada moved to 2 of 3.");
      expect(focused()).toBe("Ada");
    }));

  test("Space, an arrow and Space are a key's move; each step is read out", () =>
    withSortable({ defaultOrder: ORDER, sortable: true, orientation: "rows" }, async (view) => {
      await view.keys("Tab", "Space");
      expect(view.state.moving).toMatchObject({ key: "ada", pointer: false });
      expect(view.part("item", "ada")!.hasAttribute("data-grabbed")).toBe(true);
      // In rows ↓ carries it a place, as → does; the draft is drawn, the order not yet changed.
      await view.keys("ArrowDown");
      expect(view.state.moving?.order).toEqual(["bea", "ada", "cleo"]);
      expect(view.state.order).toEqual(ORDER);
      await view.keys("ArrowUp", "ArrowRight", "ArrowRight", "Space");
      expect(view.state.order).toEqual(["bea", "cleo", "ada"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "move-key" });
      await view.settle();
      expect(view.announced.join(" ")).toMatch(/Ada.*3 of 3/);
    }));

  test("a pointer's drop is a drag", () =>
    withSortable({ defaultOrder: ORDER, sortable: true, orientation: "vertical" }, async (view) => {
      await view.drag(view.part("item", "ada")!, { to: view.part("item", "cleo")! });
      await view.settle();
      expect(view.state.order).toEqual(["bea", "ada", "cleo"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "drag" });
    }));

  test("a move from code is imperative", () =>
    withSortable({ defaultOrder: ORDER, sortable: true }, (view) => {
      expect(view.api.move("cleo", 0)).toBe(true);
      expect(view.state.order).toEqual(["cleo", "ada", "bea"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "imperative" });
    }));

  test("a controlled order that refuses a change stays as it was, and says nothing moved", () =>
    withSortable({ order: ORDER, sortable: true, orientation: "horizontal", onOrderChange: (_order, details) => details.cancel() }, async (view) => {
      await view.keys("Tab", "Alt+ArrowRight");
      expect(view.state.order).toEqual(ORDER);
      await view.settle();
      expect(view.announced).toEqual([]);
    }));
});

describe("an item written again", () => {
  test("takes no Tab stop, no role and no keys; the arrows pass over it", () =>
    withSortable({ defaultOrder: ORDER, sortable: true, orientation: "horizontal", editing: "bea" }, async (view) => {
      const bea = view.part("item", "bea")!;
      expect(bea.hasAttribute("data-editing")).toBe(true);
      expect(bea.hasAttribute("role")).toBe(false);
      expect(bea.hasAttribute("tabindex")).toBe(false);
      expect(bea.hasAttribute("aria-keyshortcuts")).toBe(false);
      expect(view.part("item", "ada")!.getAttribute("role")).toBe("button");
      await view.keys("Tab", "ArrowRight");
      expect(focused()).toBe("Cleo");
      // Keys reaching it (from its field, which is not in this markup) are never the set's.
      for (const init of [{ key: " " }, { key: "Enter" }, { key: "ArrowLeft", altKey: true }]) bea.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
      await view.settle();
      expect(view.state.moving).toBeNull();
      expect(view.changes).toEqual([]);
    }));
});

test("laid out right to left, ←→ turn", () => checkDirection(sortable, { defaultOrder: ORDER, orientation: "horizontal" }, MARKUP));

test("its keys and words", () => {
  expect(shortcutsOf("vertical")).toBe("Alt+ArrowUp Alt+ArrowDown");
  expect(shortcutsOf("horizontal")).toBe("Alt+ArrowLeft Alt+ArrowRight");
  expect(shortcutsOf("rows")).toBe("Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown");
  expect(movedWords("Ada", 1, 3)).toBe("Ada moved to 2 of 3.");
  expect(movedWords("Ada", -1, 3, false)).toBe("Ada is already first.");
  expect(movedWords("Ada", 3, 3, false)).toBe("Ada is already last.");
  expect(movedWords("Ada", 1, 1, false)).toBe("Ada is already last.");
});

test("it renders on a server, reading no browser: a toolbar of items, one of them the Tab stop", () => {
  const html = checkServer(sortable, { defaultOrder: ORDER, sortable: true, orientation: "rows" }, MARKUP);
  expect(html).toContain('role="toolbar"');
  expect(html).toContain('aria-orientation="horizontal"');
  expect(html).toContain('data-slot="sortable-item"');
  expect(html.match(/role="button"/g)).toHaveLength(3);
  expect(html.match(/tabindex="0"/g)).toHaveLength(1);
});
