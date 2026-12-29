// @vitest-environment jsdom
// The seam's strip: which ways more lies, what its buttons do (and do not, once spent), that they are a pointer's
// alone, and that the current one is brought into sight. jsdom lays nothing out, so each test says how wide the box
// and the row are and where it is scrolled.
import "./testing/setup.ts";
import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Strip, moreOf, shiftOf, stepOf } from "./strip.tsx";
import { seamSheet } from "./testing/sheet.ts";

/** Says the box is `width` wide over a row `length` long, scrolled to `left`, and tells the strip it scrolled. */
function lay(view: HTMLElement, { width, length, left }: { width: number; length: number; left: number }) {
  Object.defineProperty(view, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(view, "scrollWidth", { configurable: true, value: length });
  Object.defineProperty(view, "scrollLeft", { configurable: true, writable: true, value: left });
  fireEvent.scroll(view);
}

function drawn(reveal?: string) {
  const got = render(
    <Strip reveal={reveal}>
      <div>
        <a href="#one">One</a>
        <a href="#two" aria-current="page">
          Two
        </a>
      </div>
    </Strip>,
  );
  const strip = got.container.querySelector<HTMLElement>('[data-slot="strip"]')!;
  const view = strip.querySelector<HTMLElement>('[data-part="strip-view"]')!;
  const step = (side: "start" | "end") => strip.querySelector<HTMLElement>(`[data-part="strip-step"][data-side="${side}"]`)!;
  return { ...got, strip, view, step };
}

afterEach(() => vi.restoreAllMocks());

describe("which ways more lies", () => {
  it("is neither when the row fits, the end at the start, both in the middle, the start at the end", () => {
    expect(moreOf(0, 300, 300)).toEqual({ start: false, end: false });
    expect(moreOf(0, 300, 500)).toEqual({ start: false, end: true });
    expect(moreOf(100, 300, 500)).toEqual({ start: true, end: true });
    expect(moreOf(200, 300, 500)).toEqual({ start: true, end: false });
    // A fraction of a pixel short of an end is at it.
    expect(moreOf(199.5, 300, 500)).toEqual({ start: true, end: false });
  });

  it("is said on the group and on each button as the row scrolls", () => {
    const { strip, view, step } = drawn();
    expect(strip.dataset.moreStart).toBeUndefined();
    expect(strip.dataset.moreEnd).toBeUndefined();
    lay(view, { width: 300, length: 500, left: 0 });
    expect(strip.dataset.moreEnd).toBe("");
    expect(step("end").dataset.more).toBe("");
    expect(step("start").dataset.more).toBeUndefined();
    lay(view, { width: 300, length: 500, left: 200 });
    expect(strip.dataset.moreStart).toBe("");
    expect(strip.dataset.moreEnd).toBeUndefined();
  });
});

describe("the buttons", () => {
  it("are a pointer's alone: hidden from a screen reader, and no Tab stop", () => {
    const { step } = drawn();
    for (const side of ["start", "end"] as const) {
      expect(step(side).getAttribute("aria-hidden")).toBe("true");
      expect(step(side).tabIndex).toBe(-1);
      expect(step(side).querySelector("button, a, [tabindex]")).toBeNull();
    }
  });

  it("scroll a page of the row on, less what is kept clear at each end, and never under the least", () => {
    expect(stepOf(390, 28)).toBe(334);
    expect(stepOf(100, 37)).toBe(64);
    const off = seamSheet("strip.css");
    // The skin's fade, as its token file has it.
    document.documentElement.style.setProperty("--c-strip-fade", "28px");
    try {
      const { view, step } = drawn();
      const scrollBy = vi.fn();
      Object.assign(view, { scrollBy });
      lay(view, { width: 300, length: 900, left: 300 });
      fireEvent.click(step("end"));
      fireEvent.click(step("start"));
      // With a mouse the edge fades past its button, and all of that is kept clear: a button's width (26px), its inset
      // (1px) and the skin's fade (28px) at each end: 300 - 2 × 55.
      expect(scrollBy.mock.calls.map(([to]) => to.left)).toEqual([190, -190]);
    } finally {
      document.documentElement.style.removeProperty("--c-strip-fade");
      off();
    }
  });

  it("do nothing once there is no more their way", () => {
    const { view, step } = drawn();
    const scrollBy = vi.fn();
    Object.assign(view, { scrollBy });
    lay(view, { width: 300, length: 500, left: 200 });
    fireEvent.click(step("end"));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("right to left, run from the right: the start is scrolled to 0, the end to the left, and each steps its own way", () => {
    document.documentElement.setAttribute("dir", "rtl");
    try {
      const { strip, view, step } = drawn();
      const scrollBy = vi.fn();
      Object.assign(view, { scrollBy });
      lay(view, { width: 300, length: 900, left: 0 });
      expect([strip.hasAttribute("data-more-start"), strip.hasAttribute("data-more-end")]).toEqual([false, true]);
      fireEvent.click(step("end"));
      expect(scrollBy.mock.calls.at(-1)?.[0].left).toBeLessThan(0);
      lay(view, { width: 300, length: 900, left: -600 });
      expect([strip.hasAttribute("data-more-start"), strip.hasAttribute("data-more-end")]).toEqual([true, false]);
      lay(view, { width: 300, length: 900, left: -300 });
      fireEvent.click(step("start"));
      expect(scrollBy.mock.calls.at(-1)?.[0].left).toBeGreaterThan(0);
      expect(step("start").querySelector("path")?.getAttribute("d")).toBe("M6 3.5 10.5 8 6 12.5");
    } finally {
      document.documentElement.removeAttribute("dir");
    }
  });

  it("take no focus from the row when pressed", () => {
    const { step } = drawn();
    expect(fireEvent.mouseDown(step("end"))).toBe(false);
    expect(fireEvent.pointerDown(step("end"))).toBe(false);
  });
});

describe("what is current", () => {
  /** Says where the box and a link lie in the window, as a browser would have laid them out. */
  const place = (el: Element, left: number, right: number) => vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ left, right, top: 0, bottom: 36, width: right - left, height: 36, x: left, y: 0, toJSON: () => ({}) });
  /** The box 300 wide, nothing kept clear at its ends, though the strip's own sheet is on the page (a real browser). */
  const placeBox = (view: HTMLElement) => {
    view.style.setProperty("scroll-padding-inline-start", "0px");
    place(view, 0, 300);
  };

  it("how far it takes to clear both ends: nothing when it already does", () => {
    const box = { left: 0, right: 300 };
    expect(shiftOf(box, { left: 60, right: 140 }, 37)).toBe(0);
    expect(shiftOf(box, { left: 10, right: 90 }, 37)).toBe(-27);
    expect(shiftOf(box, { left: 240, right: 320 }, 37)).toBe(57);
  });

  it("is put at the middle of the box at once as the row is first drawn, and moved no more than it takes when it changes", () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const { rerender, view, container } = drawn("a");
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0][0]).toMatchObject({ behavior: "instant" });
    const scrollBy = vi.fn();
    Object.assign(view, { scrollBy });
    placeBox(view);
    // In sight already: the tab just pressed stays under the pointer.
    place(container.querySelector('a[href="#two"]')!, 100, 160);
    rerender(
      <Strip reveal="b">
        <div>
          <a href="#one">One</a>
          <a href="#two" aria-current="page">
            Two
          </a>
        </div>
      </Strip>,
    );
    expect(scrollBy).not.toHaveBeenCalled();
    // Half out of the box: brought in, sideways, by what it lacks.
    place(container.querySelector('a[href="#two"]')!, 270, 330);
    rerender(
      <Strip reveal="c">
        <div>
          <a href="#one">One</a>
          <a href="#two" aria-current="page">
            Two
          </a>
        </div>
      </Strip>,
    );
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ left: 30, behavior: "smooth" });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("is brought into sight when it takes the focus, and the page itself is never scrolled", () => {
    const into = vi.spyOn(Element.prototype, "scrollIntoView");
    const { container, view } = drawn();
    const scrollBy = vi.fn();
    Object.assign(view, { scrollBy });
    placeBox(view);
    const one = container.querySelector<HTMLElement>('a[href="#one"]')!;
    place(one, -40, 20);
    one.focus();
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ left: -40, behavior: "smooth" });
    expect(into).not.toHaveBeenCalled();
  });
});
