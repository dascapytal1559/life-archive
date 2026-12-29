// @vitest-environment jsdom
// The seam's stops (stops.tsx, its primitive stops.ts) as a page draws them: the page's own elements and props, untouched
// and nothing added between them; one Tab stop, on the stop the page names; the arrows by a column, a row (both reading
// directions) and by place, Home and End, holding or wrapping at the ends, every press of theirs marked used; a stop that
// leaves with the focus handing it on; the handle's step and focus, before and after the set is drawn; autoFocus; a move
// of the Tab stop touching two stops of hundreds; the primitive on a server; and axe.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { checkDirection, checkServer } from "@ui-sdk/core/testing";
import axe from "axe-core";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { lineMove, stepIndex, stops } from "./stops.ts";
import { Stop, Stops, useStops, type StopsHandle } from "./stops.tsx";
import { settle } from "./testing/settle.ts";

const DAYS = ["mon", "tue", "wed", "thu", "fri"];

/** The keys the document heard, each marked used (defaultPrevented) or free: what a page-wide handler would see. */
const heard: string[] = [];
const hear = (event: KeyboardEvent) => heard.push(`${event.key}:${event.defaultPrevented ? "used" : "free"}`);
document.addEventListener("keydown", hear);
afterEach(() => {
  heard.splice(0);
  vi.restoreAllMocks();
});

const focused = () => (document.activeElement as HTMLElement | null)?.dataset.key ?? document.activeElement?.textContent ?? null;
const tabbable = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>("[data-key]")].filter((el) => el.tabIndex === 0).map((el) => el.dataset.key);

interface Setup {
  keys?: readonly string[];
  current?: string;
  arrows?: "column" | "row" | "layout";
  wrap?: boolean;
  autoFocus?: boolean;
  handle?: StopsHandle;
  onOpen?: (key: string) => void;
}

/** A page's list of days between two buttons: its own `ol`, `li`s and buttons, the set and its stops drawn by the seam. */
function Days({ keys = DAYS, current, arrows, wrap, autoFocus, handle, onOpen }: Setup) {
  return (
    <>
      <button type="button">Before</button>
      <Stops as="ol" className="days" aria-label="The days" arrows={arrows} wrap={wrap} current={current} autoFocus={autoFocus} handle={handle} data-testid="set">
        {keys.map((key) => (
          <li key={key} className="day">
            <Stop stop={key} className={`day__button${key === current ? " is-picked" : ""}`} data-key={key} title={`Open ${key}`} aria-label={`The day ${key}`} onClick={() => onOpen?.(key)}>
              {key}
            </Stop>
          </li>
        ))}
      </Stops>
      <button type="button">After</button>
    </>
  );
}

function setup(props: Setup = {}) {
  const view = render(<Days {...props} />);
  return { user: userEvent.setup(), ...view, redraw: (next: Setup) => view.rerender(<Days {...props} {...next} />) };
}

describe("the page's own markup", () => {
  test("the set and each stop are the page's elements with the page's props, nothing between them, no role added", async () => {
    const onOpen = vi.fn<(key: string) => void>();
    const { user, container } = setup({ current: "wed", onOpen });
    const set = screen.getByTestId("set");
    expect(set.tagName).toBe("OL");
    expect(set.className).toBe("days");
    expect(set.getAttribute("aria-label")).toBe("The days");
    expect(set.getAttribute("role")).toBeNull();
    expect(set.getAttribute("data-arrows")).toBe("column");
    const wed = screen.getByRole("button", { name: "The day wed" });
    expect(wed.className).toBe("day__button is-picked");
    expect(wed.getAttribute("title")).toBe("Open wed");
    expect(wed.getAttribute("type")).toBe("button");
    expect(wed.getAttribute("role")).toBeNull();
    // Each stop sits straight in the page's li, the li straight in the set.
    expect(wed.parentElement!.tagName).toBe("LI");
    expect(wed.parentElement!.parentElement).toBe(set);
    expect(container.querySelectorAll("li > button").length).toBe(DAYS.length);
    await user.click(wed);
    expect(onOpen).toHaveBeenCalledWith("wed");
  });

  test("a stop may be another element, with its own type kept, and the page's ref reaches it", () => {
    let held: HTMLElement | null = null;
    render(
      <Stops>
        <Stop stop="a" as="a" href="#a" data-key="a" ref={(el: HTMLElement | null) => void (held = el)}>
          A
        </Stop>
        <Stop stop="b" type="submit" data-key="b">
          B
        </Stop>
      </Stops>,
    );
    expect(screen.getByRole("link", { name: "A" }).getAttribute("href")).toBe("#a");
    expect(held).toBe(screen.getByRole("link", { name: "A" }));
    expect(screen.getByRole("button", { name: "B" }).getAttribute("type")).toBe("submit");
  });
});

describe("one Tab stop", () => {
  test("on the stop the page names", async () => {
    const { user, container } = setup({ current: "wed" });
    expect(tabbable(container)).toEqual(["wed"]);
    await user.tab();
    await user.tab();
    expect(focused()).toBe("wed");
    await user.tab();
    expect(document.activeElement?.textContent).toBe("After");
  });

  test("on the first while the page names none, or one not drawn", async () => {
    const { container, redraw } = setup();
    expect(tabbable(container)).toEqual(["mon"]);
    redraw({ current: "sun" });
    await settle();
    expect(tabbable(container)).toEqual(["mon"]);
  });

  test("the stop with the focus holds it, so Tab and Shift+Tab from it leave the set", async () => {
    const { user, container } = setup({ current: "tue" });
    await user.tab();
    await user.tab();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(focused()).toBe("thu");
    expect(tabbable(container)).toEqual(["thu"]);
    await user.tab({ shift: true });
    expect(document.activeElement?.textContent).toBe("Before");
    await user.tab();
    await user.keyboard("{ArrowDown}");
    await user.tab();
    expect(document.activeElement?.textContent).toBe("After");
  });

  test("back on the page's stop once the focus has left, and on the new one when the page names another", async () => {
    const { user, container, redraw } = setup({ current: "tue" });
    await user.tab();
    await user.tab();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.tab();
    expect(tabbable(container)).toEqual(["tue"]);
    await user.tab({ shift: true });
    expect(focused()).toBe("tue");
    // Named while the focus is in the set: the stop with the focus keeps it until the focus leaves.
    await user.keyboard("{ArrowDown}");
    redraw({ current: "fri" });
    await settle();
    expect(tabbable(container)).toEqual(["wed"]);
    await user.tab();
    expect(tabbable(container)).toEqual(["fri"]);
    // Named while the focus is elsewhere: at once.
    redraw({ current: "mon" });
    await settle();
    expect(tabbable(container)).toEqual(["mon"]);
  });

  test("a set that names none keeps the stop the focus was last on", async () => {
    const { user, container } = setup();
    await user.tab();
    await user.tab();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.tab();
    expect(tabbable(container)).toEqual(["wed"]);
  });
});

describe("the arrows", () => {
  test("down a column: ↓↑ move and hold at the ends, Home and End to the ends, each press used; ←→ are left free", async () => {
    const { user } = setup({ current: "mon" });
    screen.getByRole("button", { name: "The day mon" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(focused()).toBe("tue");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(focused()).toBe("mon");
    await user.keyboard("{End}");
    expect(focused()).toBe("fri");
    heard.splice(0);
    await user.keyboard("{ArrowDown}");
    expect(focused()).toBe("fri");
    expect(heard).toEqual(["ArrowDown:used"]);
    await user.keyboard("{Home}");
    expect(focused()).toBe("mon");
    heard.splice(0);
    await user.keyboard("{ArrowLeft}{ArrowRight}");
    expect(focused()).toBe("mon");
    expect(heard).toEqual(["ArrowLeft:free", "ArrowRight:free"]);
  });

  test("wrapping, when the page asks", async () => {
    const { user } = setup({ current: "fri", wrap: true });
    screen.getByRole("button", { name: "The day fri" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(focused()).toBe("mon");
    await user.keyboard("{ArrowUp}");
    expect(focused()).toBe("fri");
  });

  test("along a row: →← move, ↑↓ are left free; right to left turns →←", async () => {
    const { user } = setup({ current: "tue", arrows: "row" });
    screen.getByRole("button", { name: "The day tue" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(focused()).toBe("wed");
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(focused()).toBe("mon");
    heard.splice(0);
    await user.keyboard("{ArrowDown}{ArrowUp}");
    expect(focused()).toBe("mon");
    expect(heard).toEqual(["ArrowDown:free", "ArrowUp:free"]);
    await checkDirection(stops, { arrows: "row", current: "b" }, `<root><stop value="a" as="button">A</stop><stop value="b" as="button">B</stop><stop value="c" as="button">C</stop></root>`);
  });

  test("never with Alt, Control or Command", async () => {
    const { user } = setup({ current: "tue" });
    screen.getByRole("button", { name: "The day tue" }).focus();
    heard.splice(0);
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}{Control>}{ArrowDown}{/Control}{Meta>}{End}{/Meta}");
    expect(focused()).toBe("tue");
    expect(heard).toEqual(["Alt:free", "ArrowDown:free", "Control:free", "ArrowDown:free", "Meta:free", "End:free"]);
  });

  test("by place: each arrow to the nearest stop that way, uneven columns and all; held where nothing lies that way", async () => {
    // Three columns of uneven length, as a week's: mon and tue in the first, wed in the second, thu and fri in the third.
    const at: Record<string, [number, number]> = { mon: [0, 0], tue: [0, 1], wed: [1, 0], thu: [2, 0], fri: [2, 2] };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const [col, row] = at[this.dataset.key ?? ""] ?? [9, 9];
      const left = col * 100;
      const top = row * 40;
      return { left, top, right: left + 90, bottom: top + 30, width: 90, height: 30, x: left, y: top, toJSON() {} } as DOMRect;
    });
    const { user } = setup({ current: "mon", arrows: "layout" });
    screen.getByRole("button", { name: "The day mon" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(focused()).toBe("tue");
    await user.keyboard("{ArrowRight}");
    expect(focused()).toBe("wed");
    await user.keyboard("{ArrowRight}");
    expect(focused()).toBe("thu");
    await user.keyboard("{ArrowDown}");
    expect(focused()).toBe("fri");
    await user.keyboard("{ArrowLeft}");
    expect(focused()).toBe("wed");
    await user.keyboard("{ArrowUp}{ArrowLeft}");
    expect(focused()).toBe("mon");
    heard.splice(0);
    await user.keyboard("{ArrowUp}{ArrowLeft}");
    expect(focused()).toBe("mon");
    expect(heard).toEqual(["ArrowUp:used", "ArrowLeft:used"]);
    await user.keyboard("{End}");
    expect(focused()).toBe("fri");
    await user.keyboard("{Home}");
    expect(focused()).toBe("mon");
  });

  test("lineMove and stepIndex, as the arrows and the handle use them", () => {
    const key = (key: string, init: KeyboardEventInit = {}) => new KeyboardEvent("keydown", { key, ...init });
    expect(lineMove(key("ArrowDown"), "b", ["a", "b", "c"], "column", false)).toBe("c");
    expect(lineMove(key("ArrowDown"), "c", ["a", "b", "c"], "column", false)).toBe("c");
    expect(lineMove(key("ArrowDown"), "c", ["a", "b", "c"], "column", true)).toBe("a");
    expect(lineMove(key("ArrowRight"), "b", ["a", "b", "c"], "column", false)).toBeUndefined();
    expect(lineMove(key("ArrowRight"), "b", ["a", "b", "c"], "row", false, true)).toBe("a");
    expect(lineMove(key("x"), "b", ["a", "b", "c"], "row", false)).toBeUndefined();
    expect(lineMove(key("End", { shiftKey: true }), "a", ["a", "b", "c"], "row", false)).toBe("c");
    expect([stepIndex(0, -3, 5, false), stepIndex(4, 3, 5, false), stepIndex(4, 3, 5, true), stepIndex(0, -1, 5, true)]).toEqual([0, 4, 2, 4]);
  });
});

describe("a stop leaving with the focus", () => {
  test("hands it to the next stop, else the one before", async () => {
    const { redraw } = setup({ current: "wed" });
    screen.getByRole("button", { name: "The day wed" }).focus();
    redraw({ current: "wed", keys: ["mon", "tue", "thu", "fri"] });
    await settle();
    expect(focused()).toBe("thu");
    redraw({ current: "wed", keys: ["mon", "tue"] });
    await settle();
    expect(focused()).toBe("tue");
  });

  test("drawn again under its key, it keeps it", async () => {
    // Every stop drawn again, or the one with the focus alone among others that stay.
    function Swapped({ round, alone = false }: { round: number; alone?: boolean }) {
      return (
        <Stops>
          {["a", "b", "c"].map((key) => (
            <Stop key={alone && key !== "b" ? key : `${key}${round}`} stop={key} data-key={key}>
              {key}
            </Stop>
          ))}
        </Stops>
      );
    }
    for (const alone of [false, true]) {
      const view = render(<Swapped round={0} alone={alone} />);
      screen.getByRole("button", { name: "b" }).focus();
      view.rerender(<Swapped round={1} alone={alone} />);
      await settle();
      expect(focused(), alone ? "alone" : "all").toBe("b");
      expect(document.activeElement?.isConnected).toBe(true);
      view.unmount();
    }
  });

  test("under StrictMode (as on the page), a stop torn down and bound again at once has not left: the focus stays on it", async () => {
    // autoFocus onto the stop the page names.
    const auto = render(<Days current="wed" autoFocus />, { reactStrictMode: true });
    await settle();
    expect(focused()).toBe("wed");
    auto.unmount();
    // A focus asked through the handle in the page's own effect, as a view opened from inside the calendar asks it.
    function Page() {
      const days = useStops();
      useEffect(() => days.focus("thu"), []);
      return <Days current="mon" handle={days} />;
    }
    render(<Page />, { reactStrictMode: true });
    await settle();
    expect(focused()).toBe("thu");
  });

  test("a stop leaving without the focus moves nothing", async () => {
    const { redraw } = setup({ current: "wed" });
    screen.getByRole("button", { name: "Before" }).focus();
    redraw({ current: "wed", keys: ["mon", "tue"] });
    await settle();
    expect(document.activeElement?.textContent).toBe("Before");
  });
});

describe("the handle", () => {
  test("steps from the stop with the focus, held at the ends, and says where it landed", async () => {
    const handle = { current: null as StopsHandle | null };
    function Page() {
      const days = useStops();
      handle.current = days;
      return <Days current="tue" handle={days} />;
    }
    render(<Page />);
    screen.getByRole("button", { name: "The day wed" }).focus();
    let landed: string | undefined;
    act(() => void (landed = handle.current!.step(1)));
    expect([landed, focused()]).toEqual(["thu", "thu"]);
    act(() => void (landed = handle.current!.step(5)));
    expect([landed, focused()]).toEqual(["fri", "fri"]);
    act(() => void (landed = handle.current!.step(-2)));
    expect([landed, focused()]).toEqual(["wed", "wed"]);
  });

  test("from the stop the page names while the focus is elsewhere; from none, forward to the first and back to the last", async () => {
    const days: { handle: StopsHandle | null } = { handle: null };
    function Page({ current }: { current?: string }) {
      const handle = useStops();
      days.handle = handle;
      return <Days current={current} handle={handle} wrap />;
    }
    const view = render(<Page current="tue" />);
    screen.getByRole("button", { name: "Before" }).focus();
    act(() => void days.handle!.step(1));
    expect(focused()).toBe("wed");
    view.rerender(<Page />);
    screen.getByRole("button", { name: "Before" }).focus();
    act(() => void days.handle!.step(1));
    expect(focused()).toBe("mon");
    screen.getByRole("button", { name: "Before" }).focus();
    act(() => void days.handle!.step(-1));
    expect(focused()).toBe("fri");
    // Wrapping, as the arrows do.
    act(() => void days.handle!.step(1));
    expect(focused()).toBe("mon");
  });

  test("focuses a stop by its key; one not drawn gives the focus to the Tab stop; it may keep the page from scrolling", async () => {
    const days: { handle: StopsHandle | null } = { handle: null };
    function Page() {
      const handle = useStops();
      days.handle = handle;
      return <Days current="tue" handle={handle} />;
    }
    render(<Page />);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    act(() => days.handle!.focus("thu", { preventScroll: true }));
    expect(focused()).toBe("thu");
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    act(() => days.handle!.focus("sun"));
    expect(focused()).toBe("tue");
    screen.getByRole("button", { name: "Before" }).focus();
    act(() => days.handle!.focus());
    expect(focused()).toBe("tue");
  });

  test("asked before any stop is drawn, it gives the focus once one is, unless the focus has gone elsewhere since", async () => {
    const days: { handle: StopsHandle | null } = { handle: null };
    function Page({ keys }: { keys: string[] }) {
      const handle = useStops();
      days.handle = handle;
      return <Days keys={keys} current="wed" handle={handle} />;
    }
    const view = render(<Page keys={[]} />);
    act(() => days.handle!.focus("thu"));
    expect(document.activeElement).toBe(document.body);
    view.rerender(<Page keys={DAYS} />);
    await settle();
    expect(focused()).toBe("thu");

    view.rerender(<Page keys={[]} />);
    await settle();
    act(() => days.handle!.focus("thu"));
    screen.getByRole("button", { name: "After" }).focus();
    view.rerender(<Page keys={DAYS} />);
    await settle();
    expect(document.activeElement?.textContent).toBe("After");
  });

  test("used before its set is drawn, it gives the focus asked of it once the set is", async () => {
    let handle: StopsHandle | null = null;
    function Page({ shown }: { shown: boolean }) {
      const days = useStops();
      handle = days;
      return shown ? <Days current="tue" handle={days} /> : <button type="button">Before</button>;
    }
    const view = render(<Page shown={false} />);
    act(() => handle!.focus("fri"));
    expect(handle!.step(1)).toBeUndefined();
    view.rerender(<Page shown />);
    await settle();
    expect(focused()).toBe("fri");
  });
});

describe("autoFocus", () => {
  test("takes the focus onto the stop the page names as it is first drawn", async () => {
    setup({ current: "thu", autoFocus: true });
    await settle();
    expect(focused()).toBe("thu");
  });

  test("onto the Tab stop when the page names none drawn, and once the stops are drawn when they come later", async () => {
    const view = render(<Days keys={[]} current="sun" autoFocus />);
    await settle();
    expect(document.activeElement).toBe(document.body);
    view.rerender(<Days keys={DAYS} current="sun" autoFocus />);
    await settle();
    expect(focused()).toBe("mon");
  });

  test("only on its first drawing", async () => {
    const { redraw } = setup({ current: "thu", autoFocus: true });
    await settle();
    screen.getByRole("button", { name: "After" }).focus();
    redraw({ current: "fri", autoFocus: true });
    await settle();
    expect(document.activeElement?.textContent).toBe("After");
  });
});

test("hundreds of stops: a move of the Tab stop changes two of them", async () => {
  const keys = Array.from({ length: 400 }, (_, i) => `d${i}`);
  const { container } = setup({ keys, current: "d200" });
  await settle();
  const changed: string[] = [];
  const watch = new MutationObserver((records) => records.forEach((record) => changed.push((record.target as HTMLElement).dataset.key!)));
  watch.observe(screen.getByTestId("set"), { attributes: true, subtree: true, attributeFilter: ["tabindex"] });
  screen.getByRole("button", { name: "The day d200" }).focus();
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  await settle();
  watch.takeRecords().forEach((record) => changed.push((record.target as HTMLElement).dataset.key!));
  watch.disconnect();
  expect(focused()).toBe("d201");
  expect(new Set(changed)).toEqual(new Set(["d200", "d201"]));
  expect(tabbable(container)).toEqual(["d201"]);
});

test("the primitive renders on a server reading no browser, with one Tab stop", () => {
  const html = checkServer(stops, { current: "b" }, `<root><stop value="a" as="button">A</stop><stop value="b" as="button">B</stop></root>`);
  expect(html.match(/tabindex="0"/g)).toHaveLength(1);
  expect(html).toMatch(/<button[^>]*tabindex="0"[^>]*>B<\/button>/);
});

test("axe finds nothing wrong", async () => {
  const { container } = setup({ current: "wed" });
  const violations = (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(violations).toEqual([]);
});

test("a page's state may name the stop as the focus moves (the day's moment): Tab returns to it", async () => {
  function Page() {
    const [at, setAt] = useState("mon");
    return (
      <Stops current={at}>
        {DAYS.map((key) => (
          <Stop key={key} stop={key} data-key={key} onFocus={() => setAt(key)}>
            {key}
          </Stop>
        ))}
      </Stops>
    );
  }
  const view = render(
    <>
      <Page />
      <button type="button">After</button>
    </>,
  );
  const user = userEvent.setup();
  await user.tab();
  await user.keyboard("{ArrowDown}{ArrowDown}");
  await user.tab();
  expect(document.activeElement?.textContent).toBe("After");
  expect(tabbable(view.container)).toEqual(["wed"]);
  await user.tab({ shift: true });
  expect(focused()).toBe("wed");
});
