// @vitest-environment jsdom
// The console's blocks' table (blocks.tsx's Table): rows of the table, a row with a link still a row, its link in its
// first cell heard as a link and named by it, a press on it reaching the row's callback; a row tinted by its tone; each
// cell after the first carrying its column's name, which a phone's stacked row writes beside it or over it, and
// holding its content in a box of its own for that row to place; with no rows, the empty words a row of their own
// across every column, nothing in the table that is not a row; and axe on each. A
// status word, one class for every page's tables, in its tone. And the chart (BarChart): its scale's round marks, whole
// for a chart of counts, its bars' heights on that scale, and which bars are named under it.

import "../ui/testing/setup.ts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { expect, test, vi } from "vitest";
import { BarChart, namedBars, Status, statusClass, Table, valueTicks, type Column, type TableRow } from "./blocks.tsx";

const COLUMNS: readonly Column[] = [{ label: "Source" }, { label: "Count", numeric: true, mono: true }, { label: "Kind", phone: "hide" }];
const check = async (container: HTMLElement) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

test("plain rows: a row of cells each, the first leading, as before", async () => {
  const rows: TableRow[] = [
    { key: "a", cells: ["Calls", "12", "phone"] },
    { key: "b", cells: ["Workouts", "3", "watch"], tone: "out" },
    { key: "c", cells: ["Hangouts", "1", "phone"], tone: "mild" },
  ];
  const { container } = render(<Table label="What came in" columns={COLUMNS} rows={rows} />);
  const table = screen.getByRole("table", { name: "What came in" });
  const [head, first, second, third] = within(table).getAllByRole("row");
  expect(within(head).getAllByRole("columnheader").map((el) => el.textContent)).toEqual(["Source", "Count", "Kind"]);
  expect(first.className).toBe("c-table__row");
  expect(second.className).toBe("c-table__row c-table__row--out");
  expect(third.className).toBe("c-table__row c-table__row--mild");
  expect(within(first).getAllByRole("cell").map((el) => el.className)).toEqual([
    "c-table__cell c-table__cell--lead",
    "c-table__cell c-table__cell--mono c-table__cell--numeric",
    "c-table__cell c-table__cell--phone-hide",
  ]);
  // Each cell after the first says which column it is in, for a phone's stacked row; the first leads the row and needs none.
  expect(within(first).getAllByRole("cell").map((el) => el.getAttribute("data-label"))).toEqual([null, "Count", "Kind"]);
  expect(within(head).getAllByRole("columnheader").map((el) => el.getAttribute("data-label"))).toEqual([null, null, null]);
  // What such a cell holds is in one box, which a phone's row puts beside the name or, when it is too long, under it.
  expect(within(first).getAllByRole("cell").map((el) => [...el.children].map((child) => `${child.className}: ${child.textContent}`))).toEqual([[], ["c-table__value: 12"], ["c-table__value: phone"]]);
  expect(within(table).queryAllByRole("link")).toEqual([]);
  expect(await check(container)).toEqual([]);
});

test("a row with a link stays a row; its first cell holds the link, named by it, and a press on it reaches the callback", async () => {
  const opened = vi.fn((event: React.MouseEvent) => event.preventDefault());
  const rows: TableRow[] = [
    { key: "a", cells: ["Calls", "12", "phone"], href: "/dev/events/calls", onClick: opened, tone: "out" },
    { key: "b", cells: ["Workouts", "3", "watch"] },
  ];
  const { container } = render(<Table label="What came in" columns={COLUMNS} rows={rows} />);
  const table = screen.getByRole("table");
  const linked = within(table).getAllByRole("row")[1];
  expect(linked.tagName).toBe("DIV");
  expect(linked.className).toBe("c-table__row c-table__row--link c-table__row--out");
  const link = within(linked).getByRole("link", { name: "Calls" });
  expect(link.getAttribute("href")).toBe("/dev/events/calls");
  expect(link.className).toBe("c-table__link");
  expect(link.parentElement!.getAttribute("role")).toBe("cell");
  expect(within(linked).getAllByRole("cell").map((el) => el.textContent)).toEqual(["Calls", "12", "phone"]);
  // Only the row with a link has one.
  expect(within(table).getAllByRole("link").length).toBe(1);
  const user = userEvent.setup();
  await user.tab();
  expect(document.activeElement).toBe(link);
  await user.keyboard("{Enter}");
  await user.click(link);
  expect(opened).toHaveBeenCalledTimes(2);
  expect(await check(container)).toEqual([]);
});

test("with no rows, the empty words are a row of their own, one cell across every column; the table holds rows alone", async () => {
  const { container } = render(<Table label="What came in" columns={COLUMNS} rows={[]} empty="Nothing came in." />);
  const table = screen.getByRole("table");
  expect([...table.children].map((el) => el.getAttribute("role"))).toEqual(["row", "row"]);
  const empty = within(table).getAllByRole("row")[1];
  expect(empty.className).toBe("c-table__empty");
  const cell = within(empty).getByRole("cell");
  expect(cell.textContent).toBe("Nothing came in.");
  expect(cell.getAttribute("aria-colspan")).toBe("3");
  expect(await check(container)).toEqual([]);
  render(<Table columns={COLUMNS} rows={[]} />);
  expect(screen.getAllByRole("table")[1].textContent).toContain("Nothing yet.");
});

test("a status word: one class for every page, in its tone, as an element of its own or on a part's (a Tip's)", () => {
  render(<Status tone="out">Broken</Status>);
  expect(screen.getByText("Broken").outerHTML).toBe('<span class="c-status c-status--out">Broken</span>');
  expect(statusClass("mild")).toBe("c-status c-status--mild");
});

test("a chart's scale: nought and up to three round marks, the last at or over the tallest bar, whole for a chart of counts", () => {
  expect(valueTicks(46, true)).toEqual([0, 20, 40, 60]);
  // No mark stands wholly over the tallest bar: 35 ends at 40, not 60, and 10 at 10.
  expect(valueTicks(35, true)).toEqual([0, 20, 40]);
  expect(valueTicks(10, true)).toEqual([0, 5, 10]);
  expect(valueTicks(4, true)).toEqual([0, 2, 4]);
  expect(valueTicks(3, true)).toEqual([0, 1, 2, 3]);
  expect(valueTicks(2400, true)).toEqual([0, 1000, 2000, 3000]);
  // A chart of counts is never marked 0.5: its tallest bar 1, or nothing in it at all.
  expect(valueTicks(1, true)).toEqual([0, 1]);
  expect(valueTicks(0, true)).toEqual([0, 1]);
  // Hours asleep are not whole, and are marked in halves of five where that is the round step.
  expect(valueTicks(7.4, false)).toEqual([0, 2.5, 5, 7.5]);
  expect(valueTicks(0.4, false)).toEqual([0, 0.2, 0.4]);
  expect(valueTicks(0.5, false)).toEqual([0, 0.2, 0.4, 0.6]);
});

test("the bars named under a chart: every one where they fit, else every few counted back from the last", () => {
  const years = ["2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"];
  expect(namedBars(years)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  const days = Array.from({ length: 30 }, (_, i) => `${i + 1} Nov 2026`);
  const named = namedBars(days);
  // The latest bar is always named, the names are evenly apart, and they reach back through the whole range.
  expect(named.at(-1)).toBe(29);
  expect(new Set(named.slice(1).map((at, i) => at - named[i])).size).toBe(1);
  expect(named.length).toBeGreaterThanOrEqual(5);
  expect(named[0]).toBeLessThan(named[1] - named[0]);
  expect(namedBars([])).toEqual([]);
  expect(namedBars(["2026"])).toEqual([0]);
});

test("a chart: its bars as tall as their values on the scale, the scale's marks beside them, the named bars under theirs", async () => {
  const bars = [
    { label: "2023", value: 10 },
    { label: "2024", value: 0 },
    { label: "2025", value: 30, title: "2025: thirty results" },
    { label: "2026", value: 46 },
  ];
  const { container } = render(<BarChart bars={bars} label="Results taken each year" />);
  const chart = screen.getByRole("img", { name: "Results taken each year. 2023: 10; 2024: 0; 2025: thirty results; 2026: 46." });
  // The scale runs to 60, the mark at or over the tallest bar, so 46 is 77% of the chart's height and nothing is 0%.
  expect([...chart.querySelectorAll("i")].map((bar) => bar.style.height)).toEqual(["17%", "0%", "50%", "77%"]);
  expect([...container.querySelectorAll(".c-chart__scale span")].map((mark) => mark.textContent)).toEqual(["0", "20", "40", "60"]);
  expect(container.querySelectorAll(".c-chart__lines span").length).toBe(4);
  const names = [...container.querySelectorAll<HTMLElement>(".c-chart__cap span")];
  expect(names.map((name) => [name.textContent, name.style.gridColumn])).toEqual([["2023", "1"], ["2024", "2"], ["2025", "3"], ["2026", "4"]]);
  // The scale and the names are for the eye: the chart's words say every bar.
  expect(container.querySelector(".c-chart__scale")!.getAttribute("aria-hidden")).toBe("true");
  expect(container.querySelector(".c-chart__cap")!.getAttribute("aria-hidden")).toBe("true");
  expect(await check(container)).toEqual([]);
});
