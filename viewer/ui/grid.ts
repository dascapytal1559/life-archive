// The seam's grid of rows as a primitive (docs/skins.md): a long table, drawn a window of rows at a time, whose rows
// are its stops: ONE Tab stop for them all, ↑↓ along them, Home and End to the first and last of the whole table,
// Page Up and Page Down by a screenful, a row not drawn brought into sight first and given the focus once it is. UI SDK
// ships no such control, so it is written here from its grid focus (createGridFocus, one column wide: its rows,
// its Page keys, its `reveal` for rows not drawn, and the focus given as the row is drawn). What it adds: the roles
// (a `grid` whose `row`s take the focus, each saying where it is in the whole table), Home and End along the rows,
// where Tab lands before the rows have had the focus (a row the page names, the first in sight), and a fresh start when
// the rows are of something else. grid.tsx draws it; a page sees neither file's library.

import { createFocusRecovery, createGridFocus, definePrimitive, type GridCell } from "@ui-sdk/core";
import { firstTabbable, registerFocusBack, type FocusBackTarget } from "./focusBack.ts";

export type GridRowsOptions = {
  /** How many rows the table has in all (drawn or not), the head's not counted. */
  count?: number;
  /** How many rows of heads come before them (their aria-rowindex the page's): 1 unless said. */
  head?: number;
  /** The row Tab lands on before the rows have had the focus (or after the one they had is gone): the first in sight. */
  entry?: number;
  /** How many rows Page Up and Page Down move: a screenful. */
  page?: number;
  /** What the rows are of: a new one starts afresh (no row had the focus). */
  of?: string;
  /** Brings row `row` into sight (scrolls to it, so it is drawn) before the focus moves to it. */
  reveal?: (row: number) => void;
  /** The row the focus is on (and Tab comes back to) moved: the page keeps it drawn while it is. */
  onRow?: (row: number | null) => void;
};

/** A row's own props: where it is among all the rows, from 0 (its key), and optionally what item it represents. */
type RowProps = { value: string; item?: string };

const ROW_KEYS = ["ArrowUp", "ArrowDown", "Home", "End", "mod+Home", "mod+End", "PageUp", "PageDown"];

const gridRows = definePrimitive({
  name: "grid-rows",
  options: { count: "number", head: "number", entry: "number", page: "number", of: "string", reveal: "value", onRow: "callback" },
  state: (options: GridRowsOptions) => ({
    active: null as GridCell | null,
    count: options.count ?? 0,
    head: options.head ?? 1,
    entry: options.entry ?? 0,
  }),
  sync: (options) => ({ count: options.count ?? 0, head: options.head ?? 1, entry: options.entry ?? 0 }),
  api: (context) => {
    type State = ReturnType<typeof context.store.get>;
    const { store } = context;
    const grid = createGridFocus<State>(context, {
      key: "active",
      rows: () => store.get().count,
      cols: () => 1,
      pageSize: () => Math.max(1, context.options().page ?? 10),
      reveal: ({ row }) => context.options().reveal?.(row),
      onMove: ({ row }) => context.options().onRow?.(row),
    });

    // Rows of something else: none has had the focus.
    let of = context.options().of;
    context.onOptions((options) => {
      if (options.of === of) return;
      of = options.of;
      if (store.get().active !== null) {
        store.set({ active: null });
        options.onRow?.(null);
      }
    });

    const doc = () => (typeof document === "undefined" ? null : document);
    /** The row with the Tab stop: the one the focus is on (or was last), while it is still a row; else the page's. */
    const stop = (state: State): number => (state.active !== null && state.active.row < state.count ? state.active.row : state.entry);

    /** Each bound row element's latest index and item key, kept on bind and unbind so recovery knows what it was. */
    const meta = new WeakMap<HTMLElement, { row: number; item: string | undefined; of: string | undefined }>();

    /** Currently drawn row elements in row order, with each row's item key if given. */
    const drawn = (): Array<{ row: number; item: string | undefined; el: HTMLElement }> => {
      const rows: Array<{ row: number; item: string | undefined; el: HTMLElement }> = [];
      for (const part of context.parts()) {
        if (part.slot !== "row" || !part.el?.isConnected) continue;
        const props = part.props as RowProps;
        rows.push({ row: Number(props.value), item: props.item, el: part.el });
      }
      return rows.sort((a, b) => a.row - b.row);
    };

    /** The drawn row for the same logical item, if it is still in the table. */
    const sameRow = (item: string | undefined): HTMLElement | null => {
      if (item === undefined) return null;
      return drawn().find((r) => r.item === item)?.el ?? null;
    };

    /**
     * A sensible row inside the grid when a remembered row left: for the same rows (`of` unchanged), the nearest drawn
     * row to its old place (clamped to `count - 1`); for new rows (`of` changed), the grid's current Tab stop (the
     * entry row in sight), else the first drawn row. Null when no row is drawn.
     */
    const neighbourRow = (lostRow: number, lostOf: string | undefined): HTMLElement | null => {
      const rows = drawn();
      if (rows.length === 0) return null;
      const state = store.get();
      if (lostOf === of) {
        const target = Math.min(lostRow, Math.max(0, state.count - 1));
        let best = rows[0];
        let bestDist = Math.abs(best.row - target);
        for (const r of rows) {
          const dist = Math.abs(r.row - target);
          if (dist < bestDist) {
            best = r;
            bestDist = dist;
          }
        }
        return best.el;
      }
      const tabStop = stop(state);
      return rows.find((r) => r.row === tabStop)?.el ?? rows[0].el;
    };

    const recovery = createFocusRecovery<RowProps>({
      fallback: (lost) => {
        const active = doc()?.activeElement ?? null;
        if (lost.el.isConnected && active !== null && lost.el.contains(active)) return null;
        if (active !== null && active !== doc()?.body && active.isConnected) return null;
        if (!context.element("root")?.isConnected) return null;
        const info = meta.get(lost.el) ?? { row: Number(lost.props.value), item: lost.props.item, of };
        // If the grid is already moving focus to another valid row (e.g. End, PageDown, handle.focus scrolling this row
        // out of the window), let createGridFocus finish focusing that target rather than pulling focus to a neighbour.
        const state = store.get();
        if (state.active !== null && state.active.row !== info.row && state.active.row < state.count) return null;
        return sameRow(info.item) ?? neighbourRow(info.row, info.of);
      },
    });

    /** Captures a focused row (or control inside one) so a closing dialog/sheet reuses this grid's recovery. */
    const capture = (target: HTMLElement): FocusBackTarget | null => {
      let matched: { el: HTMLElement; row: number; item: string | undefined } | null = null;
      for (const part of context.parts()) {
        if (part.slot === "row" && part.el?.contains(target)) {
          const props = part.props as RowProps;
          matched = { el: part.el, row: Number(props.value), item: props.item };
          break;
        }
      }
      if (!matched) return null;
      const capturedOf = of;
      const { el: capturedEl, row: capturedRow, item: capturedItem } = matched;
      const itemNow = () => capturedItem ?? meta.get(capturedEl)?.item;
      return {
        same: () => (context.element("root")?.isConnected ? sameRow(itemNow()) : null),
        neighbour: () => {
          const table = context.element("root");
          if (!table?.isConnected) return null;
          return neighbourRow(capturedRow, capturedOf) ?? firstTabbable(table);
        },
      };
    };

    return {
      grid,
      recovery,
      watch(el: HTMLElement) {
        return registerFocusBack(el, capture);
      },
      bindRow(el: HTMLElement, part: { key: string; props: RowProps }) {
        const boundOf = of;
        meta.set(el, { row: Number(part.props.value), item: part.props.item, of: boundOf });
        return () => {
          const latest = context.props<RowProps>("row", part.key) ?? part.props;
          meta.set(el, { row: Number(latest.value), item: latest.item, of: boundOf });
        };
      },
      tabIndex: (state: State, row: number): "0" | "-1" => (row === stop(state) ? "0" : "-1"),
      /** A row took the focus (by Tab, a press, or from code): it is the grid's row now. */
      focused(event: FocusEvent, el: HTMLElement, row: number) {
        if (event.target !== el || store.get().active?.row === row) return;
        grid.focus({ row, col: 0 }, { reason: "imperative", event });
      },
      /** A key pressed on a row itself (not in a cell's editor or on a chip inside it). */
      keydown(event: KeyboardEvent, el: HTMLElement) {
        if (event.target !== el || event.altKey) return;
        const { count } = store.get();
        const mod = event.ctrlKey || event.metaKey;
        if ((event.key === "Home" || event.key === "End") && !mod && !event.shiftKey) {
          // Home and End go to the table's ends: a row is a single cell wide, so the row's own ends are nowhere.
          event.preventDefault();
          if (count > 0) grid.focus({ row: event.key === "Home" ? 0 : count - 1, col: 0 }, { reason: "list-navigation", event });
          return;
        }
        if (!["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)) return;
        if (mod && event.key !== "Home" && event.key !== "End") return;
        // The grid marks the press used, at an end too: the table does not scroll under the row instead.
        grid.keydown(event);
      },
      /** Focuses row `row` (bringing it into sight first): given once it is drawn, if the focus has not gone elsewhere. */
      focus(row: number) {
        const { count } = store.get();
        if (count === 0) return;
        grid.focus({ row: Math.min(Math.max(0, row), count - 1), col: 0 }, { reason: "imperative" });
      },
    };
  },
  slots: (slot) => ({
    root: slot({
      role: "grid",
      keys: { none: "The focus is on a row, whose keydown handles them." },
      attrs: (state) => ({ "aria-rowcount": String(state.count + state.head) }),
      bind: (el, { api }) => api.watch(el),
    }),
    // Each row the page draws (a `tr`), anywhere inside the root: the whole row is the stop.
    row: slot<RowProps>({
      role: "row",
      focus: "roving",
      // Its place, as a string: the `value` keys each row as a part of its own (UI SDK 0.1.0-beta.10 hands parts with
      // no `value` one shared context, the last drawn's props in every row's `bind` and handlers).
      props: { value: "string", item: "string" },
      keys: ROW_KEYS,
      attrs: (state, part) => ({
        tabindex: part.api.tabIndex(state, Number(part.props.value)),
        "aria-rowindex": String(Number(part.props.value) + state.head + 1),
      }),
      on: {
        keydown: (event, { el, api }) => {
          if (el) api.keydown(event, el);
        },
        focus: (event, { el, api, props }) => {
          if (el) api.focused(event, el, Number(props.value));
        },
      },
      bind: (el, part) => {
        const cleanups = [part.api.bindRow(el, part), part.api.grid.bind(el, { row: Number(part.props.value), col: 0 }), part.api.recovery.bind(el, part)];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
  }),
  agent: { actions: ["focus"] },
});

export { gridRows };
