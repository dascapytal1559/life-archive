// @vitest-environment jsdom
// The seam's grid of rows: a table drawn a window of rows at a time. Its roles and row numbers; one Tab stop, on the
// page's entry row and then on the row the focus was on last; ↑↓, Home, End, Page Up and Page Down, held at the ends and
// marked used; a row not drawn brought into sight and focused once drawn; keys from inside a row left alone; a focus
// from code; rows of something else starting afresh; what it reports; and axe.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { GridRow, GridRows, useGridRows, type GridRowsHandle } from "./grid.tsx";
import { Sheet } from "./sheet.tsx";

/** The keys the document heard, each marked used or free. */
const heard: string[] = [];
const hear = (event: KeyboardEvent) => heard.push(`${event.key}:${event.defaultPrevented ? "used" : "free"}`);
document.addEventListener("keydown", hear);
afterEach(() => void heard.splice(0));

const SHOWN = 10;

/** A table of `count` rows drawing ten at a time from `first`, scrolled by the grid's reveal, the row with the focus kept drawn. */
function setup({ count = 200, entry = 0, of = "a" }: { count?: number; entry?: number; of?: string } = {}) {
  const onRow = vi.fn<(row: number | null) => void>();
  const onOpen = vi.fn<(row: number) => void>();
  const revealed: number[] = [];
  let handle: GridRowsHandle | null = null;
  let scroll: (first: number) => void = () => undefined;
  let change: (next: { of?: string; count?: number }) => void = () => undefined;
  function Page() {
    const rows = useGridRows();
    handle = rows;
    const [first, setFirst] = useState(0);
    const [kept, setKept] = useState<number | null>(null);
    const [opts, setOpts] = useState({ of, count });
    scroll = setFirst;
    change = (next) => setOpts((was) => ({ ...was, ...next }));
    const drawn = new Set<number>();
    for (let i = first; i < Math.min(opts.count, first + SHOWN); i++) drawn.add(i);
    if (kept !== null && kept < opts.count) drawn.add(kept);
    return (
      <>
        <button type="button">Before</button>
        <GridRows
          aria-label="Calls"
          count={opts.count}
          entry={Math.max(entry, first)}
          page={SHOWN}
          of={opts.of}
          handle={rows}
          reveal={(row) => {
            revealed.push(row);
            if (row < first) setFirst(row);
            else if (row >= first + SHOWN) setFirst(row - SHOWN + 1);
          }}
          onRow={(row) => (onRow(row), setKept(row))}
        >
          <thead>
            <tr aria-rowindex={1}>
              <th>
                <button type="button">When</button>
              </th>
            </tr>
          </thead>
          <tbody>
            {[...drawn].sort((a, b) => a - b).map((i) => (
              <GridRow key={i} row={i} data-testid={`row-${i}`} onKeyDown={(event) => event.key === "Enter" && event.target === event.currentTarget && onOpen(i)}>
                <td>
                  <span>Row {i}</span> <button type="button" tabIndex={-1}>chip {i}</button>
                </td>
              </GridRow>
            ))}
          </tbody>
        </GridRows>
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onRow, onOpen, revealed, handle: () => handle!, scroll: (first: number) => act(() => scroll(first)), change: (next: { of?: string; count?: number }) => act(() => change(next)), container: view.container };
}

const row = (i: number) => screen.getByTestId(`row-${i}`);
const stops = () => [...document.querySelectorAll('tr[tabindex="0"]')].map((el) => el.getAttribute("data-testid"));
/** Waits for the frames the library takes to give a focus to a row just drawn. */
const frames = () => act(() => new Promise((done) => setTimeout(done, 40)));

test("a named grid of rows, each saying where it is among them all", () => {
  setup();
  const grid = screen.getByRole("grid", { name: "Calls" });
  expect(grid.tagName).toBe("TABLE");
  expect(grid.getAttribute("aria-rowcount")).toBe("201");
  expect(screen.getAllByRole("row")).toHaveLength(SHOWN + 1);
  expect(row(0).getAttribute("role")).toBe("row");
  expect(row(0).getAttribute("aria-rowindex")).toBe("2");
  expect(row(9).getAttribute("aria-rowindex")).toBe("11");
});

test("one Tab stop, on the page's entry row before the rows have had the focus, then on the row the focus was on", async () => {
  const { user } = setup({ entry: 3 });
  expect(stops()).toEqual(["row-3"]);
  await user.tab();
  await user.tab();
  expect(document.activeElement?.textContent).toBe("When");
  await user.tab();
  expect(document.activeElement).toBe(row(3));
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(document.activeElement).toBe(row(5));
  expect(stops()).toEqual(["row-5"]);
  await user.tab();
  expect(document.activeElement?.textContent).toBe("After");
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(row(5));
  await user.tab({ shift: true });
  expect(document.activeElement?.textContent).toBe("When");
});

test("↑↓ move a row, held at the ends; each press is the grid's", async () => {
  const { user, onRow } = setup();
  row(0).focus();
  await user.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(row(0));
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(row(1));
  expect(onRow).toHaveBeenLastCalledWith(1);
  await user.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(row(0));
  expect(heard).toEqual(["ArrowUp:used", "ArrowDown:used", "ArrowUp:used"]);
});

test("a row not drawn is brought into sight and focused once drawn: ↓ past the window, End, Home, Page Down and Up", async () => {
  const { user, revealed } = setup();
  row(9).focus();
  await user.keyboard("{ArrowDown}");
  await frames();
  expect(revealed).toContain(10);
  expect(document.activeElement).toBe(row(10));
  await user.keyboard("{End}");
  await frames();
  expect(document.activeElement).toBe(row(199));
  expect(row(199).getAttribute("aria-rowindex")).toBe("201");
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(row(199));
  await user.keyboard("{Home}");
  await frames();
  expect(document.activeElement).toBe(row(0));
  await user.keyboard("{PageDown}");
  await frames();
  expect(document.activeElement).toBe(row(SHOWN));
  await user.keyboard("{PageDown}");
  await frames();
  expect(document.activeElement).toBe(row(2 * SHOWN));
  await user.keyboard("{PageUp}");
  await frames();
  expect(document.activeElement).toBe(row(SHOWN));
  await user.keyboard("{Control>}{End}{/Control}");
  await frames();
  expect(document.activeElement).toBe(row(199));
  expect(heard.every((key) => key.endsWith(":used") || key === "Control:free")).toBe(true);
});

test("the row with the focus scrolled out of the window stays drawn and keeps the focus; ↓ goes on from it", async () => {
  const { user, scroll } = setup();
  row(2).focus();
  await user.keyboard("{ArrowDown}");
  scroll(100);
  expect(document.activeElement).toBe(row(3));
  expect(stops()).toEqual(["row-3"]);
  await user.keyboard("{ArrowDown}");
  await frames();
  expect(document.activeElement).toBe(row(4));
});

test("keys pressed inside a row (on a chip, in an editor) are not the grid's; Enter is the page's", async () => {
  const { user, onOpen } = setup();
  row(2).focus();
  await user.keyboard("{Enter}");
  expect(onOpen).toHaveBeenCalledWith(2);
  screen.getByText("chip 2").focus();
  await user.keyboard("{ArrowDown}{End}");
  expect(document.activeElement?.textContent).toBe("chip 2");
  expect(heard.slice(1)).toEqual(["ArrowDown:free", "End:free"]);
  expect(onOpen).toHaveBeenCalledTimes(1);
});

test("a press on a row makes it the grid's: Tab comes back to it", async () => {
  const { user, onRow } = setup();
  await user.click(screen.getByText("Row 6"));
  expect(document.activeElement).toBe(row(6));
  expect(onRow).toHaveBeenLastCalledWith(6);
  await user.tab();
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(row(6));
});

test("a focus from code brings the row into sight and focuses it once drawn", async () => {
  const { handle, revealed } = setup();
  act(() => handle().focus(150));
  await frames();
  expect(revealed).toContain(150);
  expect(document.activeElement).toBe(row(150));
  act(() => handle().focus(500));
  await frames();
  expect(document.activeElement).toBe(row(199));
});

test("rows of something else start afresh: Tab lands on the entry row again, and the page hears none has the focus", async () => {
  const { user, onRow, change } = setup();
  row(4).focus();
  await user.keyboard("{ArrowDown}");
  expect(stops()).toEqual(["row-5"]);
  (document.activeElement as HTMLElement).blur();
  change({ of: "b" });
  expect(onRow).toHaveBeenLastCalledWith(null);
  expect(stops()).toEqual(["row-0"]);
});

test("rows fewer than the row the focus was on: Tab lands on the entry row", async () => {
  const { user, change } = setup();
  row(8).focus();
  await user.keyboard("{ArrowDown}");
  (document.activeElement as HTMLElement).blur();
  change({ count: 5 });
  expect(stops()).toEqual(["row-0"]);
});

test("a focused row leaving the page recovers focus to its nearest surviving row", async () => {
  const { change } = setup({ count: 6 });
  row(5).focus();
  expect(document.activeElement).toBe(row(5));
  change({ count: 4 });
  await act(() => Promise.resolve());
  expect(document.activeElement).toBe(row(3));
});

test("a sheet opened from a row whose rows redraw returns to the same item, or its neighbour when removed", async () => {
  type Entry = { id: string; label: string };
  let update!: (next: { entries: Entry[]; of?: string }) => void;
  function Page() {
    const [state, setState] = useState<{ entries: Entry[]; of: string }>({
      entries: [
        { id: "a", label: "Alpha" },
        { id: "b", label: "Beta" },
        { id: "c", label: "Gamma" },
      ],
      of: "all",
    });
    const [open, setOpen] = useState<string | null>(null);
    update = (next) => setState((was) => ({ entries: next.entries, of: next.of ?? was.of }));
    return (
      <main>
        <GridRows aria-label="Calls" count={state.entries.length} of={state.of}>
          <tbody>
            {state.entries.map((entry, i) => (
              <GridRow key={`${state.of}-${entry.id}`} row={i} item={entry.id} data-testid={`item-${entry.id}`} onKeyDown={(e) => e.key === "Enter" && setOpen(entry.id)}>
                <td>{entry.label}</td>
              </GridRow>
            ))}
          </tbody>
        </GridRows>
        {open !== null && (
          <Sheet open title="Call" side="right" onClose={() => setOpen(null)}>
            <button type="button">Inside</button>
          </Sheet>
        )}
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  const betaBefore = screen.getByTestId("item-b");
  betaBefore.focus();
  await user.keyboard("{Enter}");
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  // Redraw with a new `of` where Beta moves to index 0 (new element).
  act(() => update({ entries: [{ id: "b", label: "Beta" }, { id: "c", label: "Gamma" }], of: "filtered" }));
  expect(betaBefore.isConnected).toBe(false);
  await user.keyboard("{Escape}");
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect(document.activeElement).toBe(screen.getByTestId("item-b"));

  // Reopen Gamma (last row), remove Gamma on the same `of`: focus lands on its neighbour (Beta).
  screen.getByTestId("item-c").focus();
  await user.keyboard("{Enter}");
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  act(() => update({ entries: [{ id: "b", label: "Beta" }] }));
  await user.keyboard("{Escape}");
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect(document.activeElement).toBe(screen.getByTestId("item-b"));
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  row(1).focus();
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations).toEqual([]);
});
