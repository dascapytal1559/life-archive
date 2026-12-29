// @vitest-environment jsdom
// The seam's tips (tip.tsx) as a page draws them: a Tip's thing a button named by what it shows and described by its
// note, its note shown on the pointer resting on it, at once on its focus, on a press, a key's press and a tap, and
// hidden by the next press, Escape (the focus staying) and the focus leaving; a PointerTip shown and hidden by the page's
// own handlers, about what it is shown for, beside the element it is shown at, hidden from a screen reader and never
// a stop; and axe on each, shown and hidden.

import { SIMULATED_PAGE } from "./testing/setup.ts";
import "./testing/strict.ts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import { settle } from "./testing/settle.ts";
import { PointerTip, Tip, usePointerTip, type PointerTipHandle } from "./tip.tsx";

const check = async (container: HTMLElement) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

afterEach(() => vi.restoreAllMocks());

function setup() {
  const view = render(
    <p>
      <button type="button">Before</button>
      <Tip note="Failing since 3 Nov: the token expired" className="status status--alert" noteClassName="status__why">
        Failing
      </Tip>
      <button type="button">After</button>
    </p>,
  );
  const thing = screen.getByRole("button", { name: "Failing" });
  const note = view.container.querySelector<HTMLElement>('[data-part="tip"]')!;
  return { user: userEvent.setup(), container: view.container, thing, note, shown: () => note.hasAttribute("data-open") };
}

test("the thing is a button named by what it shows, in the page's look, described by its note, which is hidden at rest", () => {
  const { thing, note, shown } = setup();
  expect(thing.tagName).toBe("BUTTON");
  expect(thing.getAttribute("type")).toBe("button");
  expect(thing.dataset.part).toBe("tip-on");
  expect(thing.className).toBe("status status--alert");
  expect(thing.tabIndex).toBe(0);
  expect(thing.getAttribute("aria-describedby")).toBe(note.id);
  expect(note.textContent).toBe("Failing since 3 Nov: the token expired");
  expect(note.getAttribute("role")).toBe("tooltip");
  expect(note.className).toBe("status__why");
  expect(shown()).toBe(false);
  expect(note.hidden).toBe(true);
});

test("a page names the thing's part", () => {
  render(
    <Tip note="Every source" part="sources-cut">
      Calls, …
    </Tip>,
  );
  expect(screen.getByRole("button", { name: "Calls, …" }).dataset.part).toBe("sources-cut");
});

test("the focus shows it at once; Escape hides it, the focus staying; Enter shows and hides it; the focus leaving hides it", async () => {
  const { user, thing, shown } = setup();
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(thing);
  await settle();
  expect(shown()).toBe(true);
  await user.keyboard("{Escape}");
  await settle();
  expect(shown()).toBe(false);
  expect(document.activeElement).toBe(thing);
  await user.keyboard("{Enter}");
  await settle();
  expect(shown()).toBe(true);
  await user.keyboard("{Enter}");
  await settle();
  expect(shown()).toBe(false);
  await user.keyboard(" ");
  await settle();
  expect(shown()).toBe(true);
  await user.tab();
  await settle();
  expect(document.activeElement?.textContent).toBe("After");
  expect(shown()).toBe(false);
});

test("a press shows it and the next hides it; a press elsewhere hides it", async () => {
  const { user, thing, shown } = setup();
  await user.click(thing);
  await settle();
  expect(shown()).toBe(true);
  await user.click(thing);
  await settle();
  expect(shown()).toBe(false);
  await user.click(thing);
  await settle();
  expect(shown()).toBe(true);
  await user.click(screen.getByRole("button", { name: "After" }));
  await settle();
  expect(shown()).toBe(false);
});

test("a pointer's click gives the thing the focus where the browser gives a pressed button none (Safari), as the seam's Button does", () => {
  const { thing } = setup();
  screen.getByRole("button", { name: "Before" }).focus();
  fireEvent.click(thing, { detail: 1 });
  expect(document.activeElement).toBe(thing);
});

test("a tap shows it, where no pointer rests", async () => {
  const { user, thing, shown } = setup();
  await user.pointer({ keys: "[TouchA]", target: thing });
  await settle();
  expect(shown()).toBe(true);
});

test("the pointer resting on it shows it, and leaving hides it", async () => {
  const { user, thing, shown } = setup();
  await user.hover(thing);
  await waitFor(() => expect(shown()).toBe(true));
  await user.unhover(thing);
  fireEvent.pointerMove(document.body, { clientX: 900, clientY: 900, pointerType: "mouse" });
  await waitFor(() => expect(shown()).toBe(false));
});

test("axe finds nothing wrong, hidden or shown", async () => {
  const { user, container, thing, shown } = setup();
  expect(await check(container)).toEqual([]);
  await user.click(thing);
  await settle();
  expect(shown()).toBe(true);
  expect(await check(container)).toEqual([]);
});

const SQUARE = { position: "fixed", top: 300, width: 10, height: 10 } as const;

/** In jsdom, which lays nothing out: a window with room, and each element's box where its own style puts it, as a browser's is. */
function layOut() {
  if (!SIMULATED_PAGE) return;
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1280);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const [top = 0, , , left = 0] = (this.style.inset || "").split(" ").map((side) => Number.parseFloat(side) || 0);
    const px = (value: string, or = 0) => Number.parseFloat(value) || or;
    return new DOMRect(px(this.style.left, left), px(this.style.top, top), px(this.style.width), px(this.style.height));
  });
}

/** Where a note at rest points: the middle of its foot. */
function footOf(note: HTMLElement) {
  for (const motion of note.getAnimations()) motion.finish();
  const box = note.getBoundingClientRect();
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.bottom) };
}

/** A page's squares and its one note, shown by the page's own pointer handlers. */
function Squares({ onHandle }: { onHandle?: (handle: PointerTipHandle<string>) => void }) {
  const tip = usePointerTip<string>();
  onHandle?.(tip);
  return (
    <div>
      <button type="button">
        November
        <span
          aria-hidden="true"
          onPointerOver={(event) => {
            const square = (event.target as HTMLElement).closest<HTMLElement>("[data-day]");
            if (square) tip.show(square.dataset.day!, square);
            else tip.hide();
          }}
          onPointerLeave={() => tip.hide()}
        >
          <span data-day="2026-11-03" style={{ ...SQUARE, left: 100 }}>3</span>
          <span data-day="2026-11-04" style={{ ...SQUARE, left: 400 }}>4</span>
        </span>
      </button>
      <PointerTip handle={tip} className="days__tip" gap={8}>
        {(day) => <strong>{day}</strong>}
      </PointerTip>
    </div>
  );
}

test("a PointerTip: shown about where the pointer rests, beside it, moving with it, hidden as it leaves", async () => {
  layOut();
  const user = userEvent.setup();
  const { container } = render(<Squares />);
  const note = container.querySelector<HTMLElement>('[data-part="tip"]')!;
  const shown = () => note.hasAttribute("data-open");
  expect(shown()).toBe(false);
  expect(note.getAttribute("aria-hidden")).toBe("true");
  expect(note.className).toBe("days__tip");
  const third = container.querySelector<HTMLElement>('[data-day="2026-11-03"]')!;
  const fourth = container.querySelector<HTMLElement>('[data-day="2026-11-04"]')!;
  await user.hover(third);
  await settle();
  expect(shown()).toBe(true);
  expect(note.textContent).toBe("2026-11-03");
  expect(footOf(note)).toEqual({ x: 105, y: 292 });
  expect(note.dataset.side).toBe("top");
  await user.hover(fourth);
  await settle();
  expect(shown()).toBe(true);
  expect(note.textContent).toBe("2026-11-04");
  expect(footOf(note)).toEqual({ x: 405, y: 292 });
  // Nothing a screen reader or the keyboard reaches: the squares are not stops and nothing is described by it.
  expect(container.querySelectorAll("[aria-describedby]").length).toBe(0);
  expect(third.tabIndex).toBe(-1);
  await user.unhover(fourth);
  await user.hover(screen.getByRole("button", { name: "November" }));
  await settle();
  expect(shown()).toBe(false);
});

test("a PointerTip shown at a point of the page's (a photo in a canvas), moving with it", async () => {
  layOut();
  let handle: PointerTipHandle<string> | null = null;
  const { container } = render(<Squares onHandle={(tip) => (handle = tip)} />);
  const note = container.querySelector<HTMLElement>('[data-part="tip"]')!;
  act(() => handle!.show("2026-11-03", { x: 100, y: 300 }));
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
  expect(note.textContent).toBe("2026-11-03");
  expect(note.dataset.side).toBe("top");
  expect(footOf(note)).toEqual({ x: 100, y: 292 });
  act(() => handle!.show("2026-11-04", { x: 400, y: 340 }));
  await settle();
  expect(note.textContent).toBe("2026-11-04");
  expect(footOf(note)).toEqual({ x: 400, y: 332 });
  act(() => handle!.hide());
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
});

test("a PointerTip hidden while hidden, or shown twice, stays as it is; axe finds nothing wrong, hidden or shown", async () => {
  let handle: PointerTipHandle<string> | null = null;
  const { container } = render(<Squares onHandle={(tip) => (handle = tip)} />);
  const note = container.querySelector<HTMLElement>('[data-part="tip"]')!;
  act(() => handle!.hide());
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
  expect(await check(container)).toEqual([]);
  const third = container.querySelector<HTMLElement>('[data-day="2026-11-03"]')!;
  act(() => handle!.show("2026-11-03", third));
  act(() => handle!.show("2026-11-03", third));
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
  expect(note.textContent).toBe("2026-11-03");
  expect(await check(container)).toEqual([]);
  act(() => handle!.hide());
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
});
