// @vitest-environment jsdom
// The seam's links as a primitive (links.ts), with UI SDK's own tools (@ui-sdk/core/testing): its one tab stop and
// its keys both ways, its order's changes and their reasons, what a screen reader hears at each step, its states as
// attributes, a pointer drag as far as jsdom plays one, and that it renders on a server reading no browser.

import "./testing/setup.ts";
import { checkDirection, checkServer, mount } from "@ui-sdk/core/testing";
import { describe, expect, test } from "vitest";
import { links, movedWords, shortcutsOf } from "./links.ts";

const MARKUP = `<root aria-label="Aspects">
  <item value="events" label="Events" as="a" href="#events">Events</item>
  <item value="garden" label="Garden" as="a" href="#garden">Garden</item>
  <item value="fitness" label="Fitness" as="a" href="#fitness">Fitness</item>
  <landing></landing>
  <hint>How to move it</hint>
</root>`;
const ORDER = ["events", "garden", "fitness"];

const focused = () => (document.activeElement as HTMLElement | null)?.textContent?.trim();

/** Mounts the links, runs `body` on them, and unmounts them whatever happens. */
async function withLinks(options: Parameters<typeof mount<typeof links>>[1], body: (view: ReturnType<typeof mount<typeof links>>) => Promise<void> | void) {
  const view = mount(links, options, MARKUP);
  try {
    await body(view);
  } finally {
    view.unmount();
  }
}

describe("the tab stop and the arrows", () => {
  test("one tab stop, on the page shown, marked current", () =>
    withLinks({ defaultOrder: ORDER, current: "garden" }, async (view) => {
      expect(ORDER.map((key) => view.part("item", key)!.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
      expect(view.part("item", "garden")!.getAttribute("aria-current")).toBe("page");
      expect(view.part("item", "garden")!.hasAttribute("data-current")).toBe(true);
      for (const key of ["events", "fitness"]) {
        expect(view.part("item", key)!.hasAttribute("aria-current")).toBe(false);
        expect(view.part("item", key)!.hasAttribute("data-current")).toBe(false);
      }
      await view.keys("Tab");
      expect(focused()).toBe("Garden");
    }));

  test("the first, when none is shown", () =>
    withLinks({ defaultOrder: ORDER }, async (view) => {
      expect(ORDER.map((key) => view.part("item", key)!.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
      await view.keys("Tab");
      expect(focused()).toBe("Events");
    }));

  test("↓ and ↑ move along them and wrap; Home and End go to their ends; ←→ do nothing", () =>
    withLinks({ defaultOrder: ORDER, current: "events" }, async (view) => {
      expect(view.root.getAttribute("data-orientation")).toBe("vertical");
      await view.keys("Tab", "ArrowDown");
      expect(focused()).toBe("Garden");
      await view.keys("ArrowDown", "ArrowDown");
      expect(focused()).toBe("Events");
      await view.keys("ArrowUp");
      expect(focused()).toBe("Fitness");
      await view.keys("Home");
      expect(focused()).toBe("Events");
      await view.keys("End");
      expect(focused()).toBe("Fitness");
      await view.keys("ArrowRight", "ArrowLeft");
      expect(focused()).toBe("Fitness");
      expect(view.state.order).toEqual(ORDER);
      expect(view.changes).toEqual([]);
    }));

  test("laid out in a row, → and ← move along them and wrap, ↑↓ do nothing, and right to left turns them", async () => {
    await withLinks({ defaultOrder: ORDER, current: "events", orientation: "horizontal" }, async (view) => {
      expect(view.part("item", "events")!.getAttribute("data-orientation")).toBe("horizontal");
      await view.keys("Tab", "ArrowRight");
      expect(focused()).toBe("Garden");
      await view.keys("ArrowLeft", "ArrowLeft");
      expect(focused()).toBe("Fitness");
      await view.keys("ArrowDown", "ArrowUp");
      expect(focused()).toBe("Fitness");
    });
    await checkDirection(links, { defaultOrder: ORDER, current: "events", orientation: "horizontal" }, MARKUP);
  });

  test("Enter is the link's own: it never picks one up", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      await view.keys("Tab", "Enter");
      expect(view.state.moving).toBeNull();
      expect(view.part("item", "events")!.hasAttribute("data-grabbed")).toBe(false);
    }));
});

describe("moving a link from the keyboard", () => {
  test("Option with ↓ or ↑ moves it a place at once, says where it went in the rail's words, and keeps its focus", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      await view.keys("Tab", "Alt+ArrowDown");
      expect(view.state.order).toEqual(["garden", "events", "fitness"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "move-key", source: "keyboard" });
      await view.settle();
      expect(view.announced.at(-1)).toBe("Events moved to 2 of 3.");
      expect(focused()).toBe("Events");
      await view.keys("Alt+ArrowUp");
      expect(view.state.order).toEqual(ORDER);
      await view.settle();
      expect(view.announced.at(-1)).toBe("Events moved to 1 of 3.");
      expect(focused()).toBe("Events");
    }));

  test("at an end it stays, and says so", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      await view.keys("Tab", "Alt+ArrowUp");
      await view.settle();
      expect(view.announced.at(-1)).toBe("Events is already first.");
      await view.keys("End", "Alt+ArrowDown");
      await view.settle();
      expect(view.announced.at(-1)).toBe("Fitness is already last.");
      expect(view.state.order).toEqual(ORDER);
      expect(view.changes).toEqual([]);
    }));

  test("in a row, Option with → or ← moves it", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true, orientation: "horizontal" }, async (view) => {
      await view.keys("Tab", "Alt+ArrowRight");
      expect(view.state.order).toEqual(["garden", "events", "fitness"]);
      await view.keys("Alt+ArrowDown");
      expect(view.state.order).toEqual(["garden", "events", "fitness"]);
    }));

  test("Space picks it up, the arrows carry it, Space drops it; each step is read out", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      await view.keys("Tab", "Space");
      expect(view.state.moving).toMatchObject({ key: "events", pointer: false });
      expect(view.part("item", "events")!.hasAttribute("data-grabbed")).toBe(true);
      expect(view.part("item", "events")!.hasAttribute("data-dragging")).toBe(false);
      expect(view.root.hasAttribute("data-dragging")).toBe(false);
      await view.keys("ArrowDown");
      // The draft is drawn; the order is not yet changed.
      expect(view.state.moving?.order).toEqual(["garden", "events", "fitness"]);
      expect(view.state.order).toEqual(ORDER);
      await view.keys("Space");
      expect(view.state.order).toEqual(["garden", "events", "fitness"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "move-key", source: "keyboard" });
      expect(view.part("item", "events")!.hasAttribute("data-grabbed")).toBe(false);
      await view.settle();
      const heard = view.announced.join(" ");
      expect(heard).toContain("Events");
      expect(heard).toMatch(/2 of 3/);
      expect(focused()).toBe("Events");
    }));

  test("Enter drops it too; Escape puts it back; Tab puts it back and moves on", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      await view.keys("Tab", "Space", "ArrowDown", "Escape");
      expect(view.state.moving).toBeNull();
      expect(view.state.order).toEqual(ORDER);
      await view.keys("Space", "End", "Enter");
      expect(view.state.order).toEqual(["garden", "fitness", "events"]);
      await view.keys("Space", "ArrowUp", "Tab");
      expect(view.state.moving).toBeNull();
      expect(view.state.order).toEqual(["garden", "fitness", "events"]);
    }));

  test("each sortable link names its keys and is described by the hint; Option does nothing while one is carried", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      const hint = view.part("hint")!;
      expect(hint.isConnected).toBe(true);
      expect(hint.hidden).toBe(true);
      for (const key of ORDER) {
        const item = view.part("item", key)!;
        expect(item.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
        expect(item.getAttribute("aria-describedby")).toBe(hint.id);
        expect(item.hasAttribute("data-sortable")).toBe(true);
        expect(item.getAttribute("draggable")).toBe("false");
      }
      expect(view.root.hasAttribute("data-sortable")).toBe(true);
      await view.keys("Tab", "Space", "Alt+ArrowDown");
      expect(view.changes).toEqual([]);
      expect(shortcutsOf("horizontal")).toBe("Alt+ArrowLeft Alt+ArrowRight");
    }));
});

describe("when it cannot be sorted", () => {
  test("nothing moves, the arrows still step, and nothing says it moves", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: false }, async (view) => {
      await view.keys("Tab", "Alt+ArrowDown", "Space", "ArrowDown", "Space");
      expect(view.state.order).toEqual(ORDER);
      expect(view.state.moving).toBeNull();
      expect(focused()).toBe("Garden");
      for (const key of ORDER) {
        const item = view.part("item", key)!;
        expect(item.hasAttribute("data-sortable")).toBe(false);
        expect(item.hasAttribute("aria-keyshortcuts")).toBe(false);
        expect(item.hasAttribute("aria-describedby")).toBe(false);
      }
      expect(view.part("hint")!.isConnected).toBe(false);
      expect(view.root.hasAttribute("data-sortable")).toBe(false);
    }));

  test("a controlled order that refuses a change stays as it was, and says nothing moved", () =>
    withLinks({ order: ORDER, current: "events", sortable: true, onOrderChange: (_order, details) => details.cancel() }, async (view) => {
      await view.keys("Tab", "Alt+ArrowDown");
      expect(view.state.order).toEqual(ORDER);
      await view.settle();
      expect(view.announced).toEqual([]);
    }));
});

describe("a pointer drag", () => {
  test("moves the link with the pointer, the group and it marked dragging, and a drop changes the order", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      const events = view.part("item", "events")!;
      events.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, button: 0, pointerType: "mouse", clientX: 5, clientY: 5, bubbles: true, isPrimary: true }));
      document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: 40, buttons: 1, bubbles: true }));
      await view.settle();
      expect(view.state.moving).toMatchObject({ key: "events", pointer: true });
      expect(events.hasAttribute("data-dragging")).toBe(true);
      expect(events.hasAttribute("data-grabbed")).toBe(true);
      expect(view.root.hasAttribute("data-dragging")).toBe(true);
      expect(events.style.getPropertyValue("--drag-y")).not.toBe("");
      expect(view.part("landing")!.isConnected).toBe(true);
      document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: 40, bubbles: true }));
      await view.settle();
      expect(view.state.moving).toBeNull();
      expect(view.root.hasAttribute("data-dragging")).toBe(false);
      expect(view.part("landing")!.isConnected).toBe(false);
      // Down the list, with the library's own stand-in for layout (where jsdom's lays nothing out, it lands one on).
      await view.drag(view.part("item", "events")!, { to: view.part("item", "fitness")! });
      await view.settle();
      expect(view.state.order).toEqual(["garden", "events", "fitness"]);
      expect(view.changes.at(-1)).toMatchObject({ key: "order", reason: "drag" });
    }));

  test("is never a touch's, another button's or a modified press's", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      const events = view.part("item", "events")!;
      const presses: PointerEventInit[] = [{ pointerType: "touch", button: 0 }, { pointerType: "mouse", button: 1 }, { pointerType: "mouse", button: 2 }, { pointerType: "mouse", button: 0, metaKey: true }, { pointerType: "pen", button: 0, altKey: true }, { pointerType: "mouse", button: 0, shiftKey: true }, { pointerType: "mouse", button: 0, ctrlKey: true }];
      for (const [at, press] of presses.entries()) {
        events.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 10 + at, clientX: 5, clientY: 5, bubbles: true, isPrimary: true, ...press }));
        document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 10 + at, pointerType: press.pointerType, clientX: 5, clientY: 60, buttons: 1, bubbles: true }));
        await view.settle();
        expect(view.state.moving, JSON.stringify(press)).toBeNull();
        document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 10 + at, pointerType: press.pointerType, bubbles: true }));
      }
      // A pen's plain press is one.
      events.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 30, pointerType: "pen", button: 0, clientX: 5, clientY: 5, bubbles: true, isPrimary: true }));
      document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 30, pointerType: "pen", clientX: 5, clientY: 60, buttons: 1, bubbles: true }));
      await view.settle();
      expect(view.state.moving).toMatchObject({ key: "events", pointer: true });
    }));

  test("Escape puts it back, and the key reaches nothing around it", () =>
    withLinks({ defaultOrder: ORDER, current: "events", sortable: true }, async (view) => {
      const heard: string[] = [];
      const listen = (event: KeyboardEvent) => heard.push(event.key);
      addEventListener("keydown", listen);
      try {
        view.part("item", "events")!.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, button: 0, pointerType: "mouse", clientX: 5, clientY: 5, bubbles: true, isPrimary: true }));
        document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: 60, buttons: 1, bubbles: true }));
        await view.settle();
        expect(view.state.moving).not.toBeNull();
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await view.settle();
        expect(view.state.moving).toBeNull();
        expect(view.state.order).toEqual(ORDER);
        expect(heard).toEqual([]);
        document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "mouse", bubbles: true }));
        await view.settle();
        expect(view.changes).toEqual([]);
      } finally {
        removeEventListener("keydown", listen);
      }
    }));
});

test("a pointer drag ends with the links: a drop after they have gone changes nothing", async () => {
  const view = mount(links, { defaultOrder: ORDER, current: "events", sortable: true }, MARKUP);
  view.part("item", "events")!.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, button: 0, pointerType: "mouse", clientX: 5, clientY: 5, bubbles: true, isPrimary: true }));
  document.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: 60, buttons: 1, bubbles: true }));
  await view.settle();
  expect(view.state.moving).not.toBeNull();
  const changes = view.changes.length;
  view.unmount();
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "mouse", clientX: 5, clientY: 60, bubbles: true }));
  await view.settle();
  expect(view.changes.length).toBe(changes);
  expect(view.state.moving).toBeNull();
});

test("the rail's words", () => {
  expect(movedWords("Events", 0, 7)).toBe("Events moved to 1 of 7.");
  expect(movedWords("Events", -1, 7, false)).toBe("Events is already first.");
  expect(movedWords("Events", 7, 7, false)).toBe("Events is already last.");
});

test("it renders on a server, reading no browser", () => {
  const html = checkServer(links, { defaultOrder: ORDER, current: "garden", sortable: true }, MARKUP);
  expect(html).toContain('aria-current="page"');
  expect(html).toContain('data-slot="links-item"');
  expect(html.match(/tabindex="0"/g)).toHaveLength(1);
});
