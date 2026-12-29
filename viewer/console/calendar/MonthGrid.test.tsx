// @vitest-environment jsdom
// The calendar's month (MonthGrid.tsx) at the keyboard: one Tab stop on the day the calendar is on, leaving by Tab and
// Shift+Tab wherever the arrows were; the arrows by where things are (a day along its week, onto and off the week's
// number, a week up or down), held at the edges; Home and End to the week's ends; each of those keys marked used, so
// the calendar's own ←→ never also act on them; Enter, Space and a press opening the day or the week; `takeFocus`; the
// grid's markup kept (a week a row of eight buttons); names and states; and axe.

import "../../ui/testing/setup.ts";
import "../../ui/testing/strict.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { monthGrid } from "./dates.ts";
import { MonthGrid } from "./MonthGrid.tsx";
import { kindsOf } from "./testing.ts";

const PICKED = "2026-11-17";
/** November 2026, Monday first: 26 October to 6 December, six weeks. */
const DAYS = monthGrid(PICKED);

/** The keys the document heard, each marked used or free: what the calendar's own key handler would see. */
const heard: string[] = [];
const hear = (event: KeyboardEvent) => heard.push(`${event.key}:${event.defaultPrevented ? "used" : "free"}`);

/** Lays the month out as a browser would: a week a row 80 px tall, its number then its days 100 px apart. */
function layOut() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const row = this.parentElement;
    if (!row?.classList.contains("cal-month__week")) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
    const top = [...row.parentElement!.querySelectorAll(".cal-month__week")].indexOf(row) * 80 + 40;
    const left = [...row.children].indexOf(this) * 100;
    return { left, top, right: left + 90, bottom: top + 70, width: 90, height: 70, x: left, y: top, toJSON() {} } as DOMRect;
  });
}

beforeEach(() => {
  document.addEventListener("keydown", hear);
  layOut();
});
afterEach(() => {
  document.removeEventListener("keydown", hear);
  heard.splice(0);
  vi.restoreAllMocks();
});

function setup({ picked = PICKED, takeFocus }: { picked?: string; takeFocus?: number } = {}) {
  const onDay = vi.fn<(day: string) => void>();
  const onWeek = vi.fn<(monday: string) => void>();
  const page = (props: { picked: string; takeFocus?: number }) => (
    <>
      <button type="button">Before</button>
      <MonthGrid days={DAYS} month="2026-11" today="2026-11-17" picked={props.picked} glances={[]} kinds={kindsOf("waves", "knocks")} loading={false} takeFocus={props.takeFocus} onDay={onDay} onWeek={onWeek} />
      <button type="button">After</button>
    </>
  );
  const view = render(page({ picked, takeFocus }));
  return { user: userEvent.setup(), onDay, onWeek, container: view.container, rerender: (props: { picked: string; takeFocus?: number }) => view.rerender(page(props)) };
}

/** The day or week the focus is on: a day's date, a week's "week:" and its Monday, else the element's words. */
const focused = () => {
  const el = document.activeElement as HTMLElement | null;
  if (el?.dataset.day) return el.dataset.day;
  if (el?.classList.contains("cal-mweek")) return `week:${el.closest(".cal-month__week")!.querySelector<HTMLElement>(".cal-mday")!.dataset.day}`;
  return el?.textContent ?? null;
};
const tabStops = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".cal-mweek, .cal-mday")].filter((el) => el.tabIndex === 0);

test("the grid's markup is kept: a region of six weeks, each a row of its number and seven days, every one a button", () => {
  const { container } = setup();
  const region = screen.getByRole("region", { name: "The month's calendar" });
  expect(region.className).toBe("cal-month");
  expect(region.getAttribute("aria-busy")).toBe("false");
  expect(region.style.gridTemplateRows).toBe("auto repeat(6, minmax(var(--cal-mrow), 1fr))");
  const weeks = container.querySelectorAll(".cal-month__week");
  expect(weeks.length).toBe(6);
  for (const week of weeks) {
    expect([...week.children].map((el) => `${el.tagName}.${el.classList[0]}`)).toEqual(["BUTTON.cal-mweek", ...Array(7).fill("BUTTON.cal-mday")]);
    for (const button of week.children) expect(button.getAttribute("type")).toBe("button");
  }
  expect(container.querySelector(".cal-month__heads")!.getAttribute("aria-hidden")).toBe("true");
});

test("names, titles and states as before", () => {
  setup();
  const day = screen.getByRole("button", { name: "Tuesday 17 November 2026: Nothing. Open the day." });
  expect(day.title).toBe("Tuesday 17 November 2026: Nothing. Open the day.");
  expect(day.className).toBe("cal-mday is-today is-picked");
  expect(screen.getByRole("button", { name: "Tuesday 24 November 2026: still to come. Open the day." }).className).toBe("cal-mday");
  expect(screen.getByRole("button", { name: /^Sunday 6 December 2026/ }).className).toBe("cal-mday is-out");
  const week = screen.getByRole("button", { name: "Week 47, 16 – 22 Nov: open the week" });
  expect(week.title).toBe("Open the week of 16 – 22 Nov");
  expect(week.closest(".cal-month__week")!.className).toBe("cal-month__week is-now");
});

test("one Tab stop, on the day the calendar is on; Tab and Shift+Tab leave it wherever the arrows were", async () => {
  const { user, container } = setup();
  expect(tabStops(container).map((el) => el.dataset.day)).toEqual([PICKED]);
  await user.tab();
  await user.tab();
  expect(focused()).toBe(PICKED);
  await user.tab();
  expect(focused()).toBe("After");
  await user.tab({ shift: true });
  expect(focused()).toBe(PICKED);
  await user.keyboard("{ArrowRight}{ArrowDown}");
  expect(focused()).toBe("2026-11-25");
  expect(tabStops(container).map((el) => el.dataset.day)).toEqual(["2026-11-25"]);
  await user.tab({ shift: true });
  expect(focused()).toBe("Before");
  // Back from outside, it lands on the day the calendar is on again.
  expect(tabStops(container).map((el) => el.dataset.day)).toEqual([PICKED]);
  await user.tab();
  expect(focused()).toBe(PICKED);
  await user.keyboard("{ArrowUp}");
  await user.tab();
  expect(focused()).toBe("After");
});

test("another day picked while the focus is elsewhere takes the Tab stop", async () => {
  const { user, container, rerender } = setup();
  rerender({ picked: "2026-11-03" });
  expect(tabStops(container).map((el) => el.dataset.day)).toEqual(["2026-11-03"]);
  await user.tab();
  await user.tab();
  expect(focused()).toBe("2026-11-03");
});

test("←→ a day along its week, onto and off its number; ↑↓ a week; held at the edges; every press used", async () => {
  const { user } = setup();
  screen.getByRole("button", { name: /^Tuesday 17 November/ }).focus();
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("2026-11-16");
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("week:2026-11-16");
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("week:2026-11-16");
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe("week:2026-11-23");
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(focused()).toBe("2026-11-24");
  await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}");
  expect(focused()).toBe("2026-10-27");
  await user.keyboard("{ArrowUp}");
  expect(focused()).toBe("2026-10-27");
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
  expect(focused()).toBe("2026-12-01");
  await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
  expect(focused()).toBe("2026-12-06");
  expect(heard.every((key) => key.endsWith(":used"))).toBe(true);
  expect(heard.length).toBe(23);
});

test("Home and End go to the week's Monday and Sunday, from a day or its number, and are used", async () => {
  const { user } = setup();
  screen.getByRole("button", { name: /^Tuesday 17 November/ }).focus();
  await user.keyboard("{End}");
  expect(focused()).toBe("2026-11-22");
  await user.keyboard("{Home}");
  expect(focused()).toBe("2026-11-16");
  await user.keyboard("{ArrowLeft}{End}");
  expect(focused()).toBe("2026-11-22");
  expect(heard).toEqual(["End:used", "Home:used", "ArrowLeft:used", "End:used"]);
  // Held with a modifier, they are neither the grid's nor marked.
  heard.splice(0);
  await user.keyboard("{Control>}{Home}{/Control}");
  expect(focused()).toBe("2026-11-22");
  expect(heard).toEqual(["Control:free", "Home:free"]);
});

test("the calendar's letters are left to it", async () => {
  const { user } = setup();
  screen.getByRole("button", { name: /^Tuesday 17 November/ }).focus();
  await user.keyboard("tw");
  expect(heard).toEqual(["t:free", "w:free"]);
});

test("Enter, Space and a press open the day; on a week's number, its week", async () => {
  const { user, onDay, onWeek } = setup();
  screen.getByRole("button", { name: /^Tuesday 17 November/ }).focus();
  await user.keyboard("{Enter}");
  await user.keyboard("{ArrowRight} ");
  await user.click(screen.getByRole("button", { name: /^Monday 2 November/ }));
  expect(onDay.mock.calls).toEqual([["2026-11-17"], ["2026-11-18"], ["2026-11-02"]]);
  await user.keyboard("{ArrowLeft}{Enter}");
  await user.click(screen.getByRole("button", { name: /^Week 49/ }));
  expect(onWeek.mock.calls).toEqual([["2026-11-02"], ["2026-11-30"]]);
});

test("takeFocus puts the focus on the day picked as it is drawn with one, and again at each new one", () => {
  const first = setup({ takeFocus: 1 });
  expect(focused()).toBe(PICKED);
  (document.activeElement as HTMLElement).blur();
  first.rerender({ picked: "2026-11-05", takeFocus: 1 });
  // The same one: no new focus, but the Tab stop follows the day picked.
  expect(document.activeElement).toBe(document.body);
  first.rerender({ picked: "2026-11-24", takeFocus: 2 });
  expect(focused()).toBe("2026-11-24");
  (document.activeElement as HTMLElement).blur();
  first.rerender({ picked: "2026-11-05", takeFocus: 0 });
  expect(document.activeElement).toBe(document.body);
  first.rerender({ picked: "2026-11-05", takeFocus: 1 });
  expect(focused()).toBe("2026-11-05");
});

test("without takeFocus it takes no focus", () => {
  setup();
  expect(document.activeElement).toBe(document.body);
});

test("axe finds nothing wrong, at rest and with the arrows moved on", async () => {
  const { user, container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(await check()).toEqual([]);
});
