// @vitest-environment jsdom
// The table's keyboard: a grid named by its table, its rows one Tab stop (each saying where it is among them all, the
// open one selected), the header's sort buttons each a stop as before, their arrow hidden from a screen reader; ↑↓,
// Home and End over the whole table, Page Up and Page Down a screenful, a row not drawn fetched, scrolled to and focused;
// the row with the focus kept drawn as the table scrolls away; Enter opening a row and Escape heard by the page; cells and
// chips out of the Tab order, a press on them still editing and narrowing (a chip in the drawer still a stop); a cell's
// editor closed (put back, saved, or not editable) giving the focus to its row, and an Escape its editor or its list
// takes (closing the list, putting the value back) not the page's; axe. And the drawing's arithmetic.

import "./ui/testing/setup.ts";
import "./ui/testing/strict.ts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeAll, expect, onTestFinished, test, vi } from "vitest";
import { fetchEditState, fetchOptions, fetchRow } from "./api.ts";
import type { EditState, LocksAnswer } from "./editWire.ts";
import { RowDrawer } from "./RowDrawer.tsx";
import { CellView, ROW, VirtualTable, drawnRows, scrollToRow } from "./VirtualTable.tsx";
import { NO_FILTERS, type Filters, type KindSpec, type Row, type RowDetail, type RowsAnswer } from "./wire.ts";
import { useState } from "react";

const TOTAL = 300;
const LOCKED = "an imported call's topic is its source's";

const rowOf = (i: number): Row => ({
  id: `c${i}`,
  cells: {
    when: Date.UTC(2026, 0, 1) + i * 3_600_000,
    with: { ids: i % 2 === 1 ? [1, 3] : [1], others: 0 },
    chat: { filter: "chat", value: "7", label: "Book club" },
    topic: `Topic ${i}`,
  },
  edited: i === 2 ? ["topic"] : undefined,
});

vi.mock("./api.ts", () => ({
  fetchRows: vi.fn(async (_kind: string, filters: Filters, ask: { offset: number; limit: number }): Promise<RowsAnswer> => {
    const all: Row[] = [];
    for (let i = 0; i < TOTAL; i++) {
      const r = rowOf(i);
      const withCell = r.cells.with as { ids: number[]; others: number };
      if (filters.person === null || withCell.ids.includes(filters.person)) all.push(r);
    }
    return {
      total: all.length,
      offset: ask.offset,
      rows: all.slice(ask.offset, ask.offset + ask.limit),
      people: { 1: "Ada Sample", 3: "Cleo Example" },
      next: null,
    };
  }),
  fetchRow: vi.fn(async (_kind: string, id: string): Promise<RowDetail> => ({
    row: rowOf(Number(id.slice(1))),
    more: [],
    people: { 1: "Ada Sample", 3: "Cleo Example" },
    views: [],
  })),
  fetchEdits: vi.fn(async () => ({ edits: [] })),
  fetchLocks: vi.fn(async (_kind: string, ids: readonly string[]): Promise<LocksAnswer> => ({
    rows: Object.fromEntries(ids.map((id): [string, Record<string, string>] => [id, id === "c1" ? { topic: LOCKED } : {}])),
  })),
  fetchEditState: vi.fn(async (_kind: string, id: string): Promise<EditState> => ({
    fields: { topic: id === "c4" ? { value: "Topic 4", locked: "it changed meanwhile" } : { value: `Topic ${id.slice(1)}` } },
    people: {},
  })),
  fetchOptions: vi.fn(async () => ({ options: [] })),
  fetchNote: vi.fn(),
  fetchText: vi.fn(),
  postDelete: vi.fn(),
  postEdit: vi.fn(),
  postUndo: vi.fn(),
}));

// jsdom keeps no scroll position: the scroller remembers what it is set to, as a browser's does.
beforeAll(() => {
  const tops = new WeakMap<Element, number>();
  Object.defineProperty(HTMLElement.prototype, "scrollTop", {
    configurable: true,
    get() {
      return tops.get(this) ?? 0;
    },
    set(value: number) {
      tops.set(this, value);
    },
  });
  HTMLElement.prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (typeof options === "object" && options.top !== undefined) this.scrollTop = options.top;
  } as typeof HTMLElement.prototype.scrollTo;
});

const SPEC = {
  kind: "calls",
  label: "Calls",
  noun: ["call", "calls"],
  columns: [
    { key: "when", label: "When", kind: "time", width: 180, sortable: true },
    { key: "with", label: "With", kind: "people", width: 200 },
    { key: "chat", label: "Chat", kind: "link", width: 160 },
    { key: "topic", label: "Topic", kind: "text", width: 200 },
  ],
  filters: [],
  measures: [],
  sort: "when",
  splits: [],
  edits: [{ key: "topic", label: "Topic", input: "text" }],
} as unknown as KindSpec;

/** The same table with its people editable in place (a cell's editor with a list of its own). */
const WITH_PEOPLE = { ...SPEC, edits: [{ key: "with", label: "With", input: "people" }] } as unknown as KindSpec;
const PEOPLE = [
  { value: 3, label: "Cleo Example" },
  { value: 4, label: "Dev Testington" },
  { value: 5, label: "Dara Sample" },
];

function setup({ open = null, edit = true, spec = SPEC }: { open?: string | null; edit?: boolean; spec?: KindSpec } = {}) {
  const onOpen = vi.fn<(id: string) => void>();
  const onNarrow = vi.fn<(filter: string, value: string) => void>();
  const onEscape = vi.fn();
  const onSort = vi.fn();
  const onEdit = vi.fn(async () => undefined);
  const view = render(
    <>
      <button type="button">Before</button>
      <VirtualTable
        spec={spec}
        filters={NO_FILTERS}
        sort="when"
        direction="desc"
        onSort={onSort}
        onNarrow={onNarrow}
        open={open}
        onOpen={onOpen}
        onEscape={onEscape}
        onTotal={() => undefined}
        onError={() => undefined}
        onEdit={edit ? onEdit : undefined}
      />
      <button type="button">After</button>
    </>,
  );
  return { user: userEvent.setup(), onOpen, onNarrow, onEscape, onSort, onEdit, container: view.container };
}

const grid = () => screen.getByRole("grid", { name: "Calls" });
/** Row `i` of the table (0 is the first after the header), by its place. */
const row = (i: number) => grid().querySelector<HTMLElement>(`tr[aria-rowindex="${i + 2}"]`)!;
const loaded = () => act(() => new Promise((done) => setTimeout(done, 30)));
/** Waits two frames: what the library schedules after a list closes. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const scroller = () => grid().parentElement!;
/** Scrolls the table to `top`, as a wheel would. */
const scrollTo = (top: number) =>
  act(() => {
    scroller().scrollTop = top;
    fireEvent.scroll(scroller());
  });

test("a grid named by its table: rows saying where they are among them all, the open one selected; the sort arrow hidden", async () => {
  setup({ open: "c3" });
  await loaded();
  expect(grid().tagName).toBe("TABLE");
  expect(grid().getAttribute("aria-rowcount")).toBe(String(TOTAL + 1));
  expect(grid().querySelector("thead tr")!.getAttribute("aria-rowindex")).toBe("1");
  expect(row(0).getAttribute("role")).toBe("row");
  expect(row(0).textContent).toContain("Topic 0");
  expect(row(3).getAttribute("aria-selected")).toBe("true");
  expect(row(4).getAttribute("aria-selected")).toBe("false");
  const header = screen.getByRole("columnheader", { name: "When, sorted descending" });
  expect(header.getAttribute("aria-sort")).toBe("descending");
  expect(within(header).getByText("↓").getAttribute("aria-hidden")).toBe("true");
});

test("a sort button says the order in its name, and a press says the order it asks for aloud", async () => {
  // VoiceOver says a header's button alone, not its aria-sort, and says nothing as a pressed button's name changes.
  const { user, onSort } = setup();
  await loaded();
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("");
  await user.click(screen.getByRole("button", { name: "When, sorted descending" }));
  expect(onSort).toHaveBeenCalledWith("when", "asc");
  expect(status.textContent).toBe("Sorted by When, ascending");
});

test("one Tab stop for the rows, after the header's sort button; cells and chips are not stops", async () => {
  const { user } = setup();
  await loaded();
  const focusable = [...grid().querySelectorAll<HTMLElement>("[tabindex], button, a, input")].filter((el) => el.tabIndex >= 0);
  expect(focusable.map((el) => el.textContent)).toEqual(["When, sorted descending↓", row(0).textContent]);
  for (const chip of grid().querySelectorAll("tbody button.chip")) expect(chip.getAttribute("tabindex")).toBe("-1");
  for (const cell of grid().querySelectorAll("tbody td")) expect(cell.hasAttribute("tabindex")).toBe(false);
  await user.tab();
  await user.tab();
  expect(document.activeElement?.textContent).toBe("When, sorted descending↓");
  await user.tab();
  expect(document.activeElement).toBe(row(0));
  await user.tab();
  expect(document.activeElement?.textContent).toBe("After");
});

test("↑↓ move along the rows; Enter opens the row; Escape is the page's; Tab comes back to the row left", async () => {
  const { user, onOpen, onEscape } = setup();
  await loaded();
  row(0).focus();
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
  expect(document.activeElement).toBe(row(1));
  await user.keyboard("{Enter}");
  expect(onOpen).toHaveBeenCalledWith("c1");
  await user.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledTimes(1);
  await user.tab();
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(row(1));
});

test("End goes to the last row of the whole table, fetched and scrolled to; Home back to the first; Page Down a screenful", async () => {
  const { user } = setup();
  await loaded();
  expect(row(TOTAL - 1)).toBeNull();
  row(0).focus();
  await user.keyboard("{End}");
  await loaded();
  expect(document.activeElement).toBe(row(TOTAL - 1));
  expect(row(TOTAL - 1).textContent).toContain(`Topic ${TOTAL - 1}`);
  // Scrolled just so far that the last row shows whole at the bottom of the 600 px view: its bottom, under the header, at the view's.
  expect(scroller().scrollTop).toBe((TOTAL + 1) * ROW - 600);
  await user.keyboard("{Home}");
  await loaded();
  expect(document.activeElement).toBe(row(0));
  expect(scroller().scrollTop).toBe(0);
  await user.keyboard("{PageDown}");
  await loaded();
  // A view 600 px tall, its header 34: 16 rows.
  expect(document.activeElement).toBe(row(16));
});

test("the row with the focus stays drawn, and focused, as the table scrolls far from it; ↓ goes on from it", async () => {
  const { user } = setup();
  await loaded();
  row(3).focus();
  const focused = row(3);
  await scrollTo(200 * ROW);
  await loaded();
  expect(row(3)).toBe(focused);
  expect(document.activeElement).toBe(focused);
  expect(row(200)).not.toBeNull();
  await user.keyboard("{ArrowDown}");
  await loaded();
  expect(document.activeElement).toBe(row(4));
});

test("before any row has had the focus, Tab lands on the first row in sight", async () => {
  const { user } = setup();
  await loaded();
  await scrollTo(50 * ROW);
  await loaded();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(row(50));
});

test("a press on a chip narrows and opens nothing; a press on a row opens it; a chip in the drawer is a stop", async () => {
  const { user, onNarrow, onOpen } = setup();
  await loaded();
  await user.click(within(row(0)).getByRole("button", { name: "Ada Sample" }));
  expect(onNarrow).toHaveBeenCalledWith("person", "1");
  await user.click(within(row(0)).getByRole("button", { name: "Book club" }));
  expect(onNarrow).toHaveBeenLastCalledWith("chat", "7");
  expect(onOpen).not.toHaveBeenCalled();
  await user.click(within(row(5)).getByText("Topic 5", { exact: false }).closest("td")!.previousElementSibling!);
  expect(onOpen).toHaveBeenCalledWith("c5");
  render(<CellView column={{ kind: "link", label: "Chat" }} cell={{ filter: "chat", value: "7", label: "Garden club" }} people={{}} onNarrow={() => undefined} />);
  expect(screen.getByRole("button", { name: "Garden club" }).hasAttribute("tabindex")).toBe(false);
});

test("a locked cell keeps its why as a pointer's title; an editable one says what a press does; a row is read as its values", async () => {
  setup();
  await loaded();
  const cell = (i: number) => within(row(i)).getByText(`Topic ${i}`).closest("td")!;
  // A title only while a pointer is on the cell: WebKit reads a cell's title into its row's name, before its value.
  expect(cell(1).hasAttribute("title")).toBe(false);
  expect(row(1).querySelector("td[title]")).toBeNull();
  fireEvent.pointerEnter(cell(1));
  expect(cell(1).getAttribute("title")).toBe(`Not editable: ${LOCKED}`);
  fireEvent.pointerLeave(cell(1));
  expect(cell(1).hasAttribute("title")).toBe(false);
  fireEvent.pointerEnter(cell(0));
  expect(cell(0).getAttribute("title")).toBe("Edit topic");
  expect(cell(0).classList.contains("table__editable")).toBe(true);
});

test("a cell's editor put back with Escape gives the focus to its row; the page does not hear the Escape", async () => {
  const { user, onEscape } = setup();
  await loaded();
  await user.click(within(row(0)).getByText("Topic 0"));
  await loaded();
  const input = within(row(0)).getByRole("textbox");
  expect(document.activeElement).toBe(input);
  await user.keyboard("{Escape}");
  await loaded();
  expect(within(row(0)).queryByRole("textbox")).toBeNull();
  expect(document.activeElement).toBe(row(0));
  expect(onEscape).not.toHaveBeenCalled();
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(row(1));
});

test("an Escape a cell's editor takes, closing its list or putting the value back, closes nothing beside the table", async () => {
  const options = vi.mocked(fetchOptions).getMockImplementation();
  const state = vi.mocked(fetchEditState).getMockImplementation();
  onTestFinished(() => {
    vi.mocked(fetchOptions).mockImplementation(options!);
    vi.mocked(fetchEditState).mockImplementation(state!);
  });
  vi.mocked(fetchOptions).mockImplementation(async (_kind, _field, q) => ({ options: PEOPLE.filter((person) => person.label.toLowerCase().includes(q.trim().toLowerCase())) }));
  vi.mocked(fetchEditState).mockImplementation(async () => ({ fields: { with: { value: [1] } }, people: { 1: "Ada Sample" } }));
  const { user, onEscape } = setup({ spec: WITH_PEOPLE });
  await loaded();
  await user.click(row(0).querySelector("td.table__editable")!);
  const box = await screen.findByRole("combobox", { name: "With: add someone" });
  await waitFor(() => expect(document.activeElement).toBe(box));
  await user.keyboard("d");
  await waitFor(() => expect(document.querySelectorAll('[data-part="chips-option"]')).toHaveLength(2));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(document.querySelector(".table__cell-editor")).not.toBeNull();
  await frames();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(document.querySelector(".table__cell-editor")).toBeNull());
  expect(onEscape).not.toHaveBeenCalled();
  // Its row has the focus back, and an Escape there is the page's again.
  expect(document.activeElement).toBe(row(0));
  await user.keyboard("{Escape}");
  expect(onEscape).toHaveBeenCalledTimes(1);
});

test("a cell's editor saved with Enter gives the focus to its row", async () => {
  const { user, onEdit } = setup();
  await loaded();
  await user.click(within(row(2)).getByText("Topic 2"));
  await loaded();
  await user.keyboard("{Control>}a{/Control}New topic{Enter}");
  await loaded();
  expect(onEdit).toHaveBeenCalledWith("c2", expect.objectContaining({ key: "topic" }), "New topic");
  expect(document.activeElement).toBe(row(2));
});

test("a save that lands after the order changed gives the focus to no row of the new order", async () => {
  let saved!: () => void;
  const onEdit = vi.fn(() => new Promise<void>((done) => (saved = done)));
  const table = (direction: "asc" | "desc") => (
    <VirtualTable
      spec={SPEC}
      filters={NO_FILTERS}
      sort="when"
      direction={direction}
      onSort={() => undefined}
      onNarrow={() => undefined}
      open={null}
      onOpen={() => undefined}
      onEscape={() => undefined}
      onTotal={() => undefined}
      onError={() => undefined}
      onEdit={onEdit}
    />
  );
  const { rerender } = render(table("desc"));
  const user = userEvent.setup();
  await loaded();
  await user.click(within(row(2)).getByText("Topic 2"));
  await loaded();
  await user.keyboard("{Control>}a{/Control}New topic{Enter}");
  expect(onEdit).toHaveBeenCalledTimes(1);
  // The person turns the order over while the save is out: the editor goes, the rows start again.
  rerender(table("asc"));
  (document.activeElement as HTMLElement | null)?.blur();
  await act(async () => saved());
  await loaded();
  expect(row(2)).not.toBeNull();
  expect(document.activeElement).toBe(document.body);
});

test("a cell found not editable as it opens, closed, gives the focus to its row", async () => {
  const { user } = setup();
  await loaded();
  await user.click(within(row(4)).getByText("Topic 4"));
  await loaded();
  expect(within(row(4)).getByRole("alert").textContent).toBe("Not editable: it changed meanwhile");
  await user.click(within(row(4)).getByRole("button", { name: "Close" }));
  await loaded();
  expect(document.activeElement).toBe(row(4));
});

test("a cell's editor left with Tab leaves the focus where Tab took it", async () => {
  const { user } = setup();
  await loaded();
  await user.click(within(row(0)).getByText("Topic 0"));
  await loaded();
  await user.tab();
  await loaded();
  expect(document.activeElement).not.toBe(row(0));
  expect(document.activeElement).not.toBe(document.body);
});

test("axe finds nothing wrong, a row focused", async () => {
  const { container } = setup({ open: "c1" });
  await loaded();
  row(1).focus();
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations).toEqual([]);
});

test("the rows drawn: the window, and the row with the focus wherever it is", () => {
  expect(drawnRows(10, 15, null, 100)).toEqual([10, 11, 12, 13, 14]);
  expect(drawnRows(10, 13, 2, 100)).toEqual([2, 10, 11, 12]);
  expect(drawnRows(10, 13, 50, 100)).toEqual([10, 11, 12, 50]);
  expect(drawnRows(10, 13, 11, 100)).toEqual([10, 11, 12]);
  expect(drawnRows(10, 13, 120, 100)).toEqual([10, 11, 12]);
  expect(drawnRows(98, 120, null, 100)).toEqual([98, 99]);
});

test("where the table scrolls to show a row whole, clear of the header", () => {
  // In sight already: no scroll.
  expect(scrollToRow(5, 0, 600)).toBe(0);
  // Above the view (or under the header): its top at the view's top, under the header.
  expect(scrollToRow(3, 10 * ROW, 600)).toBe(3 * ROW);
  // Below: its bottom at the view's bottom (the header one row above the rows).
  expect(scrollToRow(40, 0, 600)).toBe(ROW + 41 * ROW - 600);
});

test("filtering from a row's drawer redraws the table; Escape returns focus to the same row, a neighbour, or the table header", async () => {
  const HANGOUT_SPEC = { ...SPEC, edits: [] } as unknown as KindSpec;
  let setFilter!: (person: number | null) => void;
  function Page() {
    const [filters, setFilters] = useState<Filters>(NO_FILTERS);
    const [open, setOpen] = useState<string | null>(null);
    setFilter = (person) => setFilters({ ...NO_FILTERS, person });
    return (
      <main>
        <VirtualTable
          spec={HANGOUT_SPEC}
          filters={filters}
          sort="when"
          direction="desc"
          onSort={() => undefined}
          onNarrow={(key, value) => key === "person" && setFilters({ ...NO_FILTERS, person: Number(value) })}
          open={open}
          onOpen={setOpen}
          onEscape={() => setOpen(null)}
          onTotal={() => undefined}
          onError={() => undefined}
        />
        {open !== null && (
          <RowDrawer
            spec={HANGOUT_SPEC}
            id={open}
            onClose={() => setOpen(null)}
            onNarrow={(key, value) => key === "person" && setFilters({ ...NO_FILTERS, person: Number(value) })}
            onView={() => undefined}
            canView={() => false}
          />
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await waitFor(() => expect(row(3)?.textContent).toContain("Topic 3"));

  // Exact reproduction path: focus row 3 (with Cleo Example), Enter to open drawer, Tab to person chip, Enter to filter, Escape.
  // Before filtering, c3 is at row 3; after filtering to Cleo Example (odd rows only: c1, c3, c5...), c3 moves to row 1.
  const originalRow = row(3);
  originalRow.focus();
  await user.keyboard("{Enter}");
  const drawer = await screen.findByRole("dialog", { name: "Call" });
  const chip = await within(drawer).findByRole("button", { name: "Cleo Example" });
  while (document.activeElement !== chip) await user.tab();
  expect(document.activeElement).toBe(chip);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(row(1)?.textContent).toContain("Topic 3"));
  expect(originalRow.isConnected).toBe(false);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await frames();
  expect(document.activeElement).toBe(row(1));
  expect(row(1).textContent).toContain("Topic 3");
  expect(row(1).getAttribute("tabindex")).toBe("0");

  // Filtered so the opened row (c3) is no longer in the table: lands on a sensible row in the table (row 0), never body.
  await user.keyboard("{Enter}");
  await screen.findByRole("dialog", { name: "Call" });
  vi.mocked(fetchRow).mockResolvedValueOnce({ row: rowOf(3), more: [], people: { 1: "Ada Sample", 3: "Cleo Example" }, views: [] });
  act(() => setFilter(null));
  await waitFor(() => expect(row(0)?.textContent).toContain("Topic 0"));
  // Filter to a person with no rows (empty table): lands on a control inside the table (the sort header), never body.
  act(() => setFilter(99));
  await waitFor(() => expect(screen.getByText("No calls here")).toBeTruthy());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await frames();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "When, sorted descending" }));

  // Reopen on unfiltered table, filter to person 3 while row 0 (c0, Ada alone — not in person 3's rows) is open: lands on row 0 of filtered table.
  act(() => setFilter(null));
  await waitFor(() => expect(row(0)?.textContent).toContain("Topic 0"));
  row(0).focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("dialog", { name: "Call" });
  await frames();
  act(() => setFilter(3));
  await waitFor(() => expect(row(0)?.textContent).toContain("Topic 1"));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await frames();
  expect(document.activeElement).toBe(row(0));
  expect(row(0).textContent).toContain("Topic 1");
});
