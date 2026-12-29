// The seam's grid of rows (docs/skins.md): a long table the page draws a window of rows at a time (the Events page's
// table), whose rows are ONE Tab stop, with the keys among them. Behaviour and roles, not a look: the page keeps its
// markup (a `table`, its `tr`s), its classes and its sheet; this makes the table a `grid` whose rows take the focus,
// adds each row's tabindex, aria-rowindex and keys, and adds no element. The behaviour is the primitive's (grid.ts, on
// UI SDK's grid focus). Its props are this project's own, so another library can stand behind it and no page changes.
//
// What a page writes:
//
//   const rows = useGridRows();                          // a handle, kept for the component's life
//   <GridRows as="table" aria-label="Calls" count={total} entry={firstInSight} page={rowsInSight} of={filtersKey}
//             reveal={(row) => scrollTo(row)} onRow={setFocusedRow} handle={rows}>
//     <thead><tr aria-rowindex={1}>…</tr></thead>
//     <tbody>
//       …a spacer for the rows not drawn…
//       <GridRow as="tr" row={i} aria-selected={open} onClick={…} onKeyDown={enterOpens}>…cells…</GridRow>
//     </tbody>
//   </GridRows>
//   rows.focus(i);                                       // the focus back on a row (an editor in it closed)
//
// <GridRows> (the table):
//   as       the element it draws ("table" unless said); every other prop is that element's own (className, style,
//            aria-label, ref, children, data-*), passed through untouched. It is the `grid`, its aria-rowcount the
//            rows in all and the head's.
//   count    how many rows there are in all, drawn or not (0 while not known).
//   head     how many rows of heads come first (1 unless said); their aria-rowindex is the page's to write (1, …).
//   entry    the row Tab lands on before the rows have had the focus, or once the row that had it is gone: the first
//            row in sight, say. After, Tab comes back to the row the focus was on last.
//   page     how many rows Page Up and Page Down move: a screenful.
//   of       what the rows are of (the filters, the order): a new one starts afresh, as no row had had the focus.
//   reveal   (row) => brings row `row` into sight, so it is drawn: the grid calls it before it moves the focus to a row
//            (by a key, or from code), and gives the focus once the row is drawn, if it has not gone elsewhere. The
//            page scrolls so the row is not under a sticky head.
//   onRow    (row | null) the row the focus is on, which Tab comes back to, moved (null: none, the rows being new).
//            THE PAGE KEEPS THAT ROW DRAWN while it scrolls out of the window (else the focus would fall to nothing),
//            and gives `entry` when it is not drawn.
//   handle   a handle from useGridRows(): handle.focus(row) brings row `row` into sight and focuses it (once drawn).
//
// <GridRow> (each row drawn, the page's `tr`):
//   row      where it is among all the rows, from 0 (its aria-rowindex is this plus the head's plus 1).
//   item     what the row is of (its own id): if the rows are redrawn (filtered, sorted) while a dialog or sheet is
//            open from this row, focus returns to the row with the same item, else a sensible neighbour in the table.
//   as       the element it draws ("tr" unless said). Every other prop is that element's own (className,
//            aria-selected, onClick, onKeyDown, children), passed through untouched; a handler of the page's runs
//            first, and a preventDefault in it keeps the grid's from acting.
//
// The keys, on a row itself (never on what is inside it, a cell's editor or a chip): ↑↓ a row, Home and End the first
// and last of the whole table (Control or Command with them too), Page Up and Page Down a screenful; each held at the
// ends, still the grid's there (marked used), so the table does not scroll under the row instead. ←→ are left to the
// table (it scrolls sideways). Enter is the page's (it opens the row).

import { usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive";
import { useEffect, useState, type AllHTMLAttributes, type JSX, type ReactNode, type Ref } from "react";
import { gridRows as primitive } from "./grid.ts";

type Tag = keyof JSX.IntrinsicElements;

/** The page's own props for the element: its attributes and handlers, a ref, children, and data attributes. */
type ElementProps = Omit<AllHTMLAttributes<HTMLElement>, "children" | "as"> & {
  ref?: Ref<HTMLElement>;
  children?: ReactNode;
  [data: `data-${string}`]: string | number | boolean | undefined;
};

/** A handle on a grid's rows, to move its focus from code. */
export interface GridRowsHandle {
  /** Brings row `row` into sight and focuses it, once it is drawn, if the focus has not gone elsewhere meanwhile. */
  focus(row: number): void;
}

type Api = { focus(row: number): void };

class Handle implements GridRowsHandle {
  api: Api | null = null;
  waiting: number | null = null;
  attach(api: Api) {
    this.api = api;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting !== null) api.focus(waiting);
  }
  detach(api: Api) {
    if (this.api === api) this.api = null;
  }
  focus(row: number) {
    if (this.api) this.api.focus(row);
    else this.waiting = row;
  }
}

/** A handle for one grid's rows, kept for the component's life; give it to that grid's `handle`. */
export function useGridRows(): GridRowsHandle {
  const [handle] = useState(() => new Handle());
  return handle;
}

interface GridRowsProps extends ElementProps {
  as?: Tag;
  count: number;
  head?: number;
  entry?: number;
  page?: number;
  of?: string;
  reveal?: (row: number) => void;
  onRow?: (row: number | null) => void;
  handle?: GridRowsHandle;
}

/** A table whose rows are one Tab stop, drawn a window at a time. See the file's top. */
export function GridRows({ as = "table", count, head = 1, entry = 0, page, of, reveal, onRow, handle, ...props }: GridRowsProps): ReactNode {
  const grid = usePrimitive(primitive, { count, head, entry, page, of, reveal, onRow });
  const api = grid.api as Api;
  useEffect(() => {
    if (!(handle instanceof Handle)) return;
    handle.attach(api);
    return () => handle.detach(api);
  }, [handle, api]);
  return usePart(grid, "root", {}, props as PartProps<"table">, as as "table");
}

interface GridRowProps extends ElementProps {
  row: number;
  item?: string;
  as?: Tag;
}

/** One row of the grid around it. See the file's top. */
export function GridRow({ row, item, as = "tr", ...props }: GridRowProps): ReactNode {
  return usePart(primitive, "row", { value: String(row), item }, props as PartProps<"tr">, as as "tr");
}
