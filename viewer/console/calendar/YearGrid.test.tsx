// @vitest-environment jsdom
// The calendar's year (YearGrid.tsx) at the keyboard and the pointer: the months one Tab stop on the calendar's month
// (today's, else January, when not told), leaving by Tab and Shift+Tab; the arrows to the nearest month that way however
// many a row, held at the edges; Home and End to January and December; each of those keys marked used; Enter, Space and
// a press opening the month; `takeFocus`; a day's counts the pointer's alone, about the day it rests on, hidden from a
// screen reader, never a touch's; the legend's note a Tip; and axe.

import "../../ui/testing/setup.ts";
import "../../ui/testing/strict.ts";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { kindsOf } from "./testing.ts";
import { planYear, yearDays, yearMonths } from "./year.ts";
import { YearGrid } from "./YearGrid.tsx";

const TODAY = "2026-11-17";
const MONTHS = yearMonths(TODAY);
const KINDS = kindsOf("knocks");
const PLAN = planYear({ knocks: { "2026-03-04": 3, "2026-03-05": 1 } }, yearDays(TODAY), KINDS);

const heard: string[] = [];
const hear = (event: KeyboardEvent) => heard.push(`${event.key}:${event.defaultPrevented ? "used" : "free"}`);
/** How many months a row, as the box's width would make it. */
let columns = 4;

/** Lays the months out as a browser would, `columns` a row; a day's square at its own made-up place. */
function layOut() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const at = this.classList.contains("cal-ymonth") ? [...this.parentElement!.children].indexOf(this) : -1;
    const day = this.dataset.day ? Number(this.dataset.day.slice(8)) : 0;
    const left = at >= 0 ? (at % columns) * 200 : day * 10;
    const top = at >= 0 ? Math.floor(at / columns) * 200 + 100 : 300;
    return { left, top, right: left + 180, bottom: top + 180, width: 180, height: 180, x: left, y: top, toJSON() {} } as DOMRect;
  });
}

beforeEach(() => {
  columns = 4;
  document.addEventListener("keydown", hear);
  layOut();
});
afterEach(() => {
  document.removeEventListener("keydown", hear);
  heard.splice(0);
  vi.restoreAllMocks();
});

interface Props {
  picked?: string;
  takeFocus?: number;
  months?: readonly string[];
}

function setup(props: Props = {}) {
  const onMonth = vi.fn<(first: string) => void>();
  const page = ({ picked, takeFocus, months = MONTHS }: Props) => (
    <div className="cal">
      <button type="button">Before</button>
      <YearGrid months={months} plan={PLAN} kinds={KINDS} today={TODAY} picked={picked} loading={false} takeFocus={takeFocus} onMonth={onMonth} />
      <button type="button">After</button>
    </div>
  );
  const view = render(page(props));
  return { user: userEvent.setup(), onMonth, container: view.container, rerender: (next: Props) => view.rerender(page(next)) };
}

const month = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name} \\d{4}`) });
/** The first word of what the focus is on: a month's name, the legend's "How", a button's words. */
const focused = () => document.activeElement?.textContent?.split(/[ ,:]/)[0] ?? null;
const tabStops = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".cal-ymonth")].filter((el) => el.tabIndex === 0).map((el) => el.querySelector(".cal-ymonth__name")!.textContent);
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));

test("each month a button named by its month, year and tally, opening the month; the days hidden in it", () => {
  const { container } = setup();
  expect(container.querySelectorAll(".cal-ymonth").length).toBe(12);
  const march = screen.getByRole("button", { name: "March 2026, 4 knocks: open the month" });
  expect(march.tagName).toBe("BUTTON");
  expect(march.getAttribute("type")).toBe("button");
  expect(march.querySelector(".cal-ymonth__grid")!.getAttribute("aria-hidden")).toBe("true");
  expect(month("November").className).toBe("cal-ymonth is-now");
  expect(container.querySelector(".cal-year__months")!.parentElement!.getAttribute("aria-label")).toBe("The year's calendar");
});

test("one Tab stop, on the calendar's month; Tab and Shift+Tab leave it wherever the arrows were", async () => {
  const { user, container } = setup({ picked: "2026-06-09" });
  expect(tabStops(container)).toEqual(["June"]);
  await user.tab();
  await user.tab();
  // The legend's note comes first: it is its own stop.
  expect(focused()).toBe("How");
  await user.tab();
  expect(focused()).toBe("June");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe("July");
  await user.tab();
  expect(focused()).toBe("After");
  await user.tab({ shift: true });
  expect(focused()).toBe("June");
  await user.keyboard("{ArrowLeft}");
  await user.tab({ shift: true });
  expect(focused()).toBe("How");
});

test("not told the calendar's day, Tab lands on today's month in today's year, else on January", () => {
  const today = setup();
  expect(tabStops(today.container)).toEqual(["November"]);
  today.rerender({ months: yearMonths("2025-05-01") });
  expect(tabStops(today.container)).toEqual(["January"]);
});

test("the arrows go to the nearest month that way, however many a row; held at the edges; Home and End; every press used", async () => {
  const { user } = setup({ picked: "2026-01-01" });
  month("January").focus();
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe("February");
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe("June");
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(focused()).toBe("October");
  await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
  expect(focused()).toBe("December");
  await user.keyboard("{Home}");
  expect(focused()).toBe("January");
  await user.keyboard("{ArrowUp}{ArrowLeft}");
  expect(focused()).toBe("January");
  await user.keyboard("{End}");
  expect(focused()).toBe("December");
  expect(heard.length).toBe(11);
  expect(heard.every((key) => key.endsWith(":used"))).toBe(true);
  // Three a row, on a narrower box.
  columns = 3;
  month("January").focus();
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe("April");
});

test("Enter, Space and a press open the month", async () => {
  const { user, onMonth } = setup({ picked: "2026-03-10" });
  month("March").focus();
  await user.keyboard("{Enter}{ArrowRight} ");
  await user.click(month("May"));
  expect(onMonth.mock.calls).toEqual([["2026-03-01"], ["2026-04-01"], ["2026-05-01"]]);
});

test("takeFocus puts the focus on the calendar's month as it is drawn with one, and again at each new one", () => {
  const view = setup({ picked: "2026-08-20", takeFocus: 1 });
  expect(focused()).toBe("August");
  (document.activeElement as HTMLElement).blur();
  view.rerender({ picked: "2026-08-20", takeFocus: 1 });
  expect(document.activeElement).toBe(document.body);
  view.rerender({ picked: "2026-05-20", takeFocus: 2 });
  expect(focused()).toBe("May");
  (document.activeElement as HTMLElement).blur();
  view.rerender({ picked: "2026-05-20", takeFocus: 0 });
  expect(document.activeElement).toBe(document.body);
  view.rerender({ picked: "2026-05-20", takeFocus: 1 });
  expect(focused()).toBe("May");
});

test("a day's counts show while a mouse rests on its square, about that day, hidden from a screen reader; a touch shows nothing", async () => {
  const { container } = setup();
  const note = container.querySelector<HTMLElement>(".cal-ytip")!;
  expect(note.dataset.part).toBe("tip");
  expect(note.getAttribute("aria-hidden")).toBe("true");
  expect(note.hasAttribute("data-open")).toBe(false);
  const square = container.querySelector<HTMLElement>('.cal-yday[data-day="2026-03-04"]')!;
  fireEvent.pointerOver(square, { pointerType: "mouse" });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
  expect(note.querySelector("strong")!.textContent).toBe("Wednesday 4 March 2026");
  expect(note.querySelector(".cal-ytip__counts")!.textContent).toBe("3 knocks");
  fireEvent.pointerOver(container.querySelector<HTMLElement>('.cal-yday[data-day="2026-03-06"]')!, { pointerType: "mouse" });
  await settle();
  expect(note.querySelector("strong")!.textContent).toBe("Friday 6 March 2026");
  expect(note.querySelector(".cal-ytip__none")!.textContent).toBe("Nothing");
  fireEvent.pointerOver(container.querySelector<HTMLElement>('.cal-yday[data-day="2026-12-25"]')!, { pointerType: "pen" });
  await settle();
  expect(note.querySelector(".cal-ytip__none")!.textContent).toBe("Still to come");
  // Off the squares, and out of the months, it goes.
  fireEvent.pointerOver(month("March").querySelector(".cal-ymonth__name")!, { pointerType: "mouse" });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
  fireEvent.pointerOver(square, { pointerType: "mouse" });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
  fireEvent.pointerLeave(container.querySelector(".cal-year__months")!, { pointerType: "mouse" });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
  fireEvent.pointerOver(square, { pointerType: "touch" });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
});

test("the legend's note on how a day is shaded: a stop of its own, named, described by it, shown on its focus and a tap", async () => {
  const { user, container } = setup();
  const legend = screen.getByRole("button", { name: "How a day is shaded, from Less to More" });
  expect(legend.className).toBe("cal-year__legend");
  const note = document.getElementById(legend.getAttribute("aria-describedby")!)!;
  expect(note.textContent).toMatch(/^Each kind on gives a day up to a point/);
  expect(container.querySelectorAll(".cal-year__legend .cal-yday--key").length).toBe(5);
  await user.tab();
  await user.tab();
  await settle();
  expect(document.activeElement).toBe(legend);
  expect(note.hasAttribute("data-open")).toBe(true);
  await user.keyboard("{Escape}");
  await settle();
  expect(note.hasAttribute("data-open")).toBe(false);
  await user.pointer({ keys: "[TouchA]", target: legend });
  await settle();
  expect(note.hasAttribute("data-open")).toBe(true);
});

test("axe finds nothing wrong, at rest and with a day's counts shown", async () => {
  const { container } = setup();
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(await check()).toEqual([]);
  fireEvent.pointerOver(container.querySelector<HTMLElement>('.cal-yday[data-day="2026-03-04"]')!, { pointerType: "mouse" });
  await settle();
  expect(await check()).toEqual([]);
});
