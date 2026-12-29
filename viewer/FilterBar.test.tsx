// @vitest-environment jsdom
// The filter bar's own rules over the seam's controls: which filters a table has, what each says, how a pick becomes a
// filter object, the last counts kept while new ones load, the range chip, Clear all, and the debounced search box.

import "./ui/testing/setup.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { dayStart } from "../src/time.ts";
import { FilterBar, TYPING } from "./FilterBar.tsx";
import { dateText } from "./format.ts";
import { NO_FILTERS, type FacetValue, type Filters, type KindSpec } from "./wire.ts";
import { pickList } from "./ui/testing/pick.ts";

const MESSAGES: KindSpec = {
  kind: "messages",
  label: "Messages",
  noun: ["message", "messages"],
  columns: [],
  filters: [
    { key: "app", label: "App", kind: "choice" },
    { key: "chat", label: "Chat", kind: "choice", find: "Find a chat" },
    { key: "person", label: "Person", kind: "person", find: "Find a person" },
  ],
  measures: [],
  sort: "at",
  splits: [],
};

const PEOPLE: KindSpec = { ...MESSAGES, kind: "people", label: "People", noun: ["person", "people"], filters: [{ key: "tag", label: "Tag", kind: "choice" }], search: "Search people" };

const FACETS: Record<string, FacetValue[]> = {
  app: [
    { value: "signal", label: "Signal", count: 1200 },
    { value: "sms", label: "SMS", count: 3 },
  ],
  chat: [
    { value: "c1", label: "Ada Sample", count: 40 },
    { value: "c2", label: "Hiking with Bruno", count: 12 },
  ],
  person: [
    { value: "1", label: "Ada Sample", count: 37 },
    { value: "2", label: "Bruno Placeholder", count: 5 },
  ],
  tag: [{ value: "family", label: "family", count: 4 }],
};

afterEach(() => vi.useRealTimers());

/**
 * The bar as Rows holds it: the filters are the page's, and every change sets the counts to null until the test gives
 * new ones (`counts`), as Rows does while it reads them again.
 */
function setup({ spec = MESSAGES, filters = NO_FILTERS, facets = FACETS as Record<string, FacetValue[]> | null, user = userEvent.setup() } = {}) {
  const onChange = vi.fn<(filters: Filters) => void>();
  let give: (facets: Record<string, FacetValue[]> | null) => void = () => {};
  let set: (filters: Filters) => void = () => {};
  function Rows() {
    const [now, setNow] = useState(filters);
    const [counts, setCounts] = useState(facets);
    give = setCounts;
    set = setNow;
    return (
      <>
        <FilterBar
          spec={spec}
          filters={now}
          facets={counts}
          onChange={(next) => {
            onChange(next);
            setNow(next);
            setCounts(null);
          }}
        />
        <button type="button">Outside</button>
      </>
    );
  }
  const view = render(<Rows />);
  return { user, onChange, counts: (next: Record<string, FacetValue[]> | null) => act(() => give(next)), filtersFromElsewhere: (next: Filters) => act(() => set(next)), container: view.container };
}

const bar = () => screen.getByRole("toolbar", { name: "Filters" });
const pick = (name: string) => pickList(name);
/** What each button says: its name, the label alone, and the value it shows ("App: All"). */
const buttonNames = () => screen.getAllByRole("combobox").map((button) => `${button.getAttribute("aria-label")}: ${button.querySelector('[data-part="pick-summary"]')?.textContent}`);
const options = () => [...document.querySelectorAll('[data-part="pick-option"]')].map((option) => option.textContent);
const focused = () => document.activeElement;

test("the bar is a toolbar named Filters, with a pick list for each of the table's filters, in its order", () => {
  setup();
  expect(bar().getAttribute("data-part")).toBe("filters");
  expect(buttonNames()).toEqual(["App: All", "Chat: All", "Person: Anyone"]);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
});

test("each button says what is chosen: All or Anyone, a name, a person not yet named, a value not counted, or how many", () => {
  setup({ filters: { ...NO_FILTERS, choices: { app: ["signal"], chat: ["c1", "c2"] }, person: 2 } });
  expect(buttonNames()).toEqual(["App: Signal", "Chat: 2 chosen", "Person: Bruno Placeholder"]);
  expect(pick("App").hasAttribute("data-on")).toBe(true);
  expect(pick("Person").hasAttribute("data-on")).toBe(true);
});

test("before the counts come, a person is Person and their number, and a value is itself", () => {
  setup({ filters: { ...NO_FILTERS, choices: { app: ["telegram"] }, person: 12 }, facets: null });
  expect(buttonNames()).toEqual(["App: telegram", "Chat: All", "Person: Person 12"]);
});

test("a list holds All or Anyone, then each value with its count; Loading… before the counts come, None when there are none", async () => {
  const { user, counts } = setup({ facets: null });
  await user.click(pick("App"));
  expect(options()).toEqual(["All"]);
  expect(screen.getByText("Loading…")).toBeTruthy();
  counts(FACETS);
  expect(options()).toEqual(["All", "Signal1,200", "SMS3"]);
  expect(screen.queryByText("Loading…")).toBeNull();
  counts({ ...FACETS, app: [] });
  expect(options()).toEqual(["All"]);
  expect(screen.getByText("None")).toBeTruthy();
});

test("a choice filter: each pick ticks or unticks a value, the list staying open, and a filter with none is gone from the object", async () => {
  const { user, onChange, counts } = setup({ filters: { ...NO_FILTERS, choices: { chat: ["c1"] } } });
  await user.tab();
  expect(focused()).toBe(pick("App"));
  await user.keyboard("{Enter}{ArrowDown} ");
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, choices: { chat: ["c1"], app: ["signal"] } });
  counts(FACETS);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, choices: { chat: ["c1"], app: ["signal", "sms"] } });
  expect(screen.getByRole("listbox", { name: "App" })).toBeTruthy();
  await user.keyboard("{ArrowUp} {ArrowDown} ");
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, choices: { chat: ["c1"] } });
  expect(Object.keys(onChange.mock.lastCall![0].choices)).toEqual(["chat"]);
});

test("the person filter: a pick sets the person, by number, and closes the list", async () => {
  const { user, onChange } = setup();
  await user.click(pick("Person"));
  await user.click(screen.getByRole("option", { name: /Bruno Placeholder/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...NO_FILTERS, person: 2 });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(buttonNames()[2]).toBe("Person: Bruno Placeholder");
});

test("the person filter: the person chosen, picked again, clears it, as Anyone does", async () => {
  const { user, onChange } = setup({ filters: { ...NO_FILTERS, person: 2 } });
  await user.click(pick("Person"));
  await user.click(screen.getByRole("option", { name: /Bruno Placeholder/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...NO_FILTERS, person: null });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(buttonNames()[2]).toBe("Person: Anyone");
});

test("All clears its filter alone, and Anyone the person; each closes its list", async () => {
  const { user, onChange } = setup({ filters: { ...NO_FILTERS, choices: { app: ["sms"], chat: ["c1"] }, person: 1 } });
  await user.click(pick("App"));
  await user.click(screen.getByRole("option", { name: "All" }));
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, choices: { chat: ["c1"] }, person: 1 });
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.click(pick("Person"));
  await user.click(screen.getByRole("option", { name: "Anyone" }));
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, choices: { chat: ["c1"] }, person: null });
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("while the counts load again after a pick, the list keeps the last ones, so the focus stays on the option picked", async () => {
  const { user, counts } = setup();
  await user.tab();
  await user.keyboard("{Enter}{ArrowDown} ");
  // The counts are null now, as Rows has them while it reads them again.
  expect(options()).toEqual(["All", "Signal1,200", "SMS3"]);
  expect(screen.queryByText("Loading…")).toBeNull();
  expect(focused()?.textContent).toBe("Signal1,200");
  counts({ ...FACETS, app: [{ value: "signal", label: "Signal", count: 1200 }, { value: "sms", label: "SMS", count: 0 }] });
  expect(options()).toEqual(["All", "Signal1,200", "SMS0"]);
  expect(focused()?.textContent).toBe("Signal1,200");
  await user.keyboard("{ArrowDown}");
  expect(focused()?.textContent).toBe("SMS0");
});

test("a filter's search narrows its values, and says so when none is by that name", async () => {
  const { user } = setup();
  await user.tab();
  await user.keyboard("{ArrowRight}{Enter}");
  expect(focused()).toBe(screen.getByRole("combobox", { name: "Find a chat" }));
  await user.keyboard("hik");
  expect(options()).toEqual(["Hiking with Bruno12"]);
  await user.keyboard("zz");
  expect(options()).toEqual([]);
  expect(screen.getByText("None by that name")).toBeTruthy();
});

test("one list is open at a time, and a press on another filter opens it at once", async () => {
  const { user } = setup();
  await user.click(pick("App"));
  expect(screen.getByRole("listbox", { name: "App" })).toBeTruthy();
  await user.click(pick("Chat"));
  expect(screen.getAllByRole("listbox")).toHaveLength(1);
  expect(screen.getByRole("listbox", { name: "Chat" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Outside" }));
  expect(screen.queryByRole("listbox")).toBeNull();
});

const day = dayStart;

test("the chart's range is a chip, its first day to its last, and its ✕ clears the range alone, the focus back on the bar", async () => {
  // A range ends at the start of the day after its last.
  const from = day("2026-03-03");
  const to = day("2026-03-10");
  const { user, onChange, filtersFromElsewhere } = setup({ filters: { ...NO_FILTERS, from, to, person: 1 } });
  const chip = bar().querySelector('[data-part="range-chip"]')!;
  expect(chip.textContent).toBe(`${dateText(from)} – ${dateText(day("2026-03-09"))}✕`);
  expect(chip.textContent).toMatch(/^3 Mar 2026 – 9 Mar 2026✕$/);
  const clear = screen.getByRole("button", { name: "Clear the time range" });
  expect(clear.getAttribute("data-part")).toBe("range-clear");
  await user.click(clear);
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...NO_FILTERS, person: 1 });
  expect(bar().querySelector('[data-part="range-chip"]')).toBeNull();
  expect(bar().contains(focused())).toBe(true);
  // One day, from a day on, and until one.
  filtersFromElsewhere({ ...NO_FILTERS, from, to: day("2026-03-04") });
  expect(bar().querySelector('[data-part="range-chip"]')!.textContent).toBe(`${dateText(from)}✕`);
  filtersFromElsewhere({ ...NO_FILTERS, from });
  expect(bar().querySelector('[data-part="range-chip"]')!.textContent).toBe(`from ${dateText(from)}✕`);
  filtersFromElsewhere({ ...NO_FILTERS, to });
  expect(bar().querySelector('[data-part="range-chip"]')!.textContent).toBe(`until ${dateText(to - 1)}✕`);
});

test("Clear all is there while anything narrows the table, clears everything, and puts the focus back on the bar", async () => {
  const { user, onChange } = setup({ filters: { ...NO_FILTERS, choices: { app: ["sms"] }, from: day("2026-03-03"), to: null } });
  const clear = screen.getByRole("button", { name: "Clear all" });
  expect(clear.getAttribute("data-part")).toBe("filters-clear");
  await user.tab();
  await user.keyboard("{End}");
  expect(focused()).toBe(clear);
  await user.keyboard("{Enter}");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(NO_FILTERS);
  expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  expect(buttonNames()).toEqual(["App: All", "Chat: All", "Person: Anyone"]);
  expect(bar().contains(focused())).toBe(true);
  expect(focused()).not.toBe(document.body);
});

test("the search box searches once typing pauses, or at once on Enter, trimmed, and follows the filters when they clear it", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const { onChange } = setup({ spec: PEOPLE, user });
  const box = screen.getByRole("searchbox", { name: "Search people" });
  expect(box.getAttribute("data-part")).toBe("filters-search");
  expect(box).toHaveProperty("placeholder", "Search people");
  expect(box).toHaveProperty("name", "search");
  await user.click(box);
  await user.keyboard(" Ada ");
  expect(box.hasAttribute("data-filled")).toBe(true);
  act(() => vi.advanceTimersByTime(TYPING - 50));
  expect(onChange).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(50));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...NO_FILTERS, search: "Ada" });
  // The box follows the search it made.
  expect(box).toHaveProperty("value", "Ada");
  await user.keyboard(" Sample{Enter}");
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, search: "Ada Sample" });
  // The pause after it asks for the same search again (as the old bar did), which changes nothing.
  act(() => vi.advanceTimersByTime(TYPING));
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, search: "Ada Sample" });
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  expect(onChange).toHaveBeenLastCalledWith(NO_FILTERS);
  expect(box).toHaveProperty("value", "");
  expect(box.hasAttribute("data-filled")).toBe(false);
  const cleared = onChange.mock.calls.length;
  act(() => vi.advanceTimersByTime(TYPING));
  expect(onChange).toHaveBeenCalledTimes(cleared);
  // Emptied by typing, it searches for nothing.
  await user.click(box);
  await user.keyboard("Bo");
  act(() => vi.advanceTimersByTime(TYPING));
  await user.keyboard("{Backspace}{Backspace}");
  act(() => vi.advanceTimersByTime(TYPING));
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, search: null });
});

test("the bar is one tab stop, the arrows moving along it from the search box to Clear all", async () => {
  const { user } = setup({ spec: PEOPLE, filters: { ...NO_FILTERS, search: "Ada" } });
  await user.tab();
  expect(focused()).toBe(screen.getByRole("searchbox", { name: "Search people" }));
  await user.keyboard("{End}{ArrowRight}");
  expect(focused()).toBe(pick("Tag"));
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(screen.getByRole("button", { name: "Clear all" }));
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Outside" }));
});

test("axe finds nothing wrong in the bar, a list closed or open", async () => {
  const { user, container } = setup({ filters: { ...NO_FILTERS, choices: { app: ["sms"] }, from: day("2026-03-03"), to: day("2026-03-05") } });
  const check = async () => (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
  expect(await check()).toEqual([]);
  await user.click(pick("Person"));
  expect(await check()).toEqual([]);
});
