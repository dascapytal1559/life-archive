// The seam's stops as a primitive (docs/skins.md): a set of things a page draws itself (buttons, at any depth in an
// element of the page's own) with one tab stop and the arrows among them, by a column, a row, or where they are on the
// page. UI SDK ships no such control, so it is written here from the library's behaviors alone: the tab stop and the
// keys are createRovingFocus's, the arrows by place spatialMove's, the focus kept when a stop leaves createFocusRecovery's.
// What it adds: the moves along a column or a row written out (so a press at an end is still the set's, held there),
// stepping by a number of stops from code, and a focus asked for before its stop is drawn, given once it is. stops.tsx
// draws it; a page sees neither file's library.

import { createFocusRecovery, createRovingFocus, definePrimitive, selects, spatialMove, type RovingFocusMoveContext } from "@ui-sdk/core";
import { nearestByKey, registerRovingFocusBack } from "./focusBack.ts";

/** How the arrows move among the stops: ↑↓ along a column, ←→ along a row, or all four to the nearest stop that way on the page. */
export type StopsArrows = "column" | "row" | "layout";

export type StopsOptions = {
  /**
   * The key of the stop the page names (the day picked, the moment the day is on): Tab lands on it once the focus has
   * left the set (the stop with the focus holds it till then); naming none, the first at first, then the last focused.
   */
  current?: string;
  arrows?: StopsArrows;
  /** Whether the arrows (and a step from code) carry on from the last stop to the first, and back; they hold at the ends otherwise. */
  wrap?: boolean;
};

/** A focus moved from code: whether the browser scrolls the stop into view (the page may bring it into view its own way). */
export type StopsFocusOptions = { preventScroll?: boolean };

/** A stop's own prop: its key. */
type StopProps = { value: string };
type Item = { key: string; el: HTMLElement };

const BACK_ON = { column: ["ArrowUp", "ArrowDown"], row: ["ArrowLeft", "ArrowRight"] } as const;

/**
 * The key a press moves to along a column or a row (Home and End to the ends), or undefined for a key not the set's
 * (another arrow, any key with Alt, Control or Command). At an end it is the stop itself, unless the set wraps: the
 * press is still the set's, so nothing around it takes it too.
 */
export function lineMove(event: KeyboardEvent, from: string, keys: readonly string[], arrows: "column" | "row", wrap: boolean, rtl = false): string | undefined {
  if (event.altKey || event.ctrlKey || event.metaKey || keys.length === 0) return undefined;
  const at = Math.max(0, keys.indexOf(from));
  if (event.key === "Home") return keys[0];
  if (event.key === "End") return keys[keys.length - 1];
  const [back, on] = BACK_ON[arrows];
  const by = event.key === on ? 1 : event.key === back ? -1 : 0;
  if (by === 0) return undefined;
  return keys[stepIndex(at, rtl && arrows === "row" ? -by : by, keys.length, wrap)];
}

/** The index `by` along from `at` among `count`: wrapping round when asked, else held at the ends. */
export const stepIndex = (at: number, by: number, count: number, wrap: boolean): number =>
  wrap ? (((at + by) % count) + count) % count : Math.min(count - 1, Math.max(0, at + by));

const byPlace = spatialMove();

const stops = definePrimitive({
  name: "stops",
  options: { current: "string", arrows: "string", wrap: "boolean" },
  state: (options: StopsOptions) => ({
    focused: null as string | null,
    current: options.current ?? null,
    arrows: (options.arrows ?? "column") as StopsArrows,
    wrap: options.wrap ?? false,
  }),
  sync: (options) => ({ current: options.current ?? null, arrows: (options.arrows ?? "column") as StopsArrows, wrap: options.wrap ?? false }),
  api: (context) => {
    type State = ReturnType<typeof context.store.get>;
    const { store } = context;

    /** A focus asked for before it could be given (its stop, or any, not drawn yet), and where the focus was then. */
    let pending: { key: string | undefined; from: Element | null; options: StopsFocusOptions } | null = null;
    /** The stops' keys in order when one last took the focus: where a stop that leaves had its neighbours. */
    let seen: string[] = [];

    const roving = createRovingFocus<State, StopProps>(context, {
      slot: "stop",
      key: "focused",
      // The stop with the focus holds the Tab stop while it has it (so Shift+Tab from it leaves the set, and does not
      // land on the page's stop before it); once the focus leaves the set, the page's stop takes it back (home()).
      remember: true,
      preferred: (item) => item.key === store.get().current,
      claims: (state, item) => state.current === null || item.key === state.current,
      move: (event: KeyboardEvent, moving: RovingFocusMoveContext<StopProps>) => {
        const { arrows, wrap } = store.get();
        if (arrows !== "layout") return lineMove(event, moving.from.key, moving.items.map((item) => item.key), arrows, wrap, moving.rtl);
        if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
        const to = byPlace(event, moving);
        // Nothing lies that way: the press is still the set's, held where it is.
        return to ?? (event.key.startsWith("Arrow") ? moving.from.key : undefined);
      },
      onItemsChange: () => give(),
    });

    const doc = () => (typeof document === "undefined" ? null : document);
    const drawn = (): Item[] => roving.items();
    /** The stop Tab would land on now: the page's, else the first. */
    const tabStop = (items: readonly Item[]) => items.find((item) => item.key === store.get().current) ?? items[0];

    /** Gives a focus asked for, once there is a stop to give it to, and only while the focus is still where it was asked from (or nowhere). */
    function give() {
      if (pending === null) return;
      const items = drawn();
      if (items.length === 0) return;
      const { key, from, options } = pending;
      pending = null;
      const active = doc()?.activeElement ?? null;
      if (active !== from && active !== null && active !== doc()?.body) return;
      (items.find((item) => item.key === key) ?? tabStop(items))?.el.focus(options);
    }

    const recovery = createFocusRecovery<StopProps>({
      fallback: (lost) => {
        // A stop unbound and bound again at once (React's StrictMode runs every effect twice in development; a page may
        // move one) still holds the focus on the page: it has not left, and the focus stays on it.
        const active = doc()?.activeElement ?? null;
        if (lost.el.isConnected && active !== null && lost.el.contains(active)) return null;
        // (A stop drawn again under its key, a new element for the same thing, is not drawn yet when this runs: the
        // roving focus gives it the focus back itself as it joins, the Tab stop being its key.)
        return nearestByKey(drawn(), lost.key, seen);
      },
    });

    /** The set's own element, while it is drawn. */
    let root: HTMLElement | null = null;
    /** Puts the Tab stop back on the stop the page names, while the focus is outside the set (a set naming none keeps the last). */
    function home() {
      const { current } = store.get();
      const active = doc()?.activeElement ?? null;
      if (current === null || (root !== null && active !== null && root.contains(active))) return;
      if (drawn().some((item) => item.key === current)) roving.remember(current);
    }

    return {
      roving,
      recovery,
      /** Follows the set's element: the focus leaving it, the page naming another stop, and focus back after a redraw. Returns its cleanup. */
      watch(el: HTMLElement) {
        root = el;
        const left = (event: FocusEvent) => {
          if (!(event.relatedTarget instanceof Node && el.contains(event.relatedTarget))) home();
        };
        el.addEventListener("focusout", left);
        let named = store.get().current;
        const unsubscribe = store.subscribe(() => {
          if (store.get().current === named) return;
          named = store.get().current;
          home();
        });
        const unback = registerRovingFocusBack(el, drawn);
        return () => {
          el.removeEventListener("focusout", left);
          unsubscribe();
          unback();
          if (root === el) root = null;
        };
      },
      /** Notes the stops' order as one takes the focus. */
      focused() {
        seen = drawn().map((item) => item.key);
      },
      /**
       * Moves the focus `by` stops along, in the page's order: from the stop with the focus, else from the one the page
       * names; from neither, forward to the first and back to the last. Held at the ends unless the set wraps. Returns
       * the key it moved to, or undefined while no stop is drawn.
       */
      step(by: number, options: StopsFocusOptions = {}): string | undefined {
        const items = drawn();
        if (items.length === 0) return undefined;
        const active = doc()?.activeElement ?? null;
        let at = items.findIndex((item) => active !== null && item.el.contains(active));
        if (at === -1) at = items.findIndex((item) => item.key === store.get().current);
        const to = at === -1 ? (by > 0 ? 0 : items.length - 1) : stepIndex(at, by, items.length, store.get().wrap);
        items[to].el.focus(options);
        return items[to].key;
      },
      /**
       * Focuses the stop `key` (the one the page names, when not given). Not drawn while others are, the focus goes to
       * the one Tab would land on; none drawn yet, it is given once one is, if the focus has not gone elsewhere since.
       */
      focus(key: string | undefined = store.get().current ?? undefined, options: StopsFocusOptions = {}) {
        pending = { key, from: doc()?.activeElement ?? null, options };
        give();
      },
      keydown(event: KeyboardEvent, el: HTMLElement) {
        roving.keydown(event, el);
      },
    };
  },
  slots: (slot) => ({
    root: slot({
      attrs: (state) => ({ "data-arrows": state.arrows }),
      bind: (el, { api }) => api.watch(el),
    }),
    // Each stop: an element the page draws (a button), anywhere inside the root.
    stop: slot<StopProps>({
      props: { value: "string" },
      // A stop hears a move of the Tab stop only when it takes it or leaves it, so hundreds of them stay quick.
      selects: selects({ focused: ({ key }) => [key, null] }),
      attrs: (state, part) => ({ tabindex: part.api.roving.tabIndex(state, part) }),
      on: {
        keydown: (event, { el, api }) => {
          if (el) api.keydown(event, el);
        },
        focus: (_event, { api }) => api.focused(),
      },
      bind: (el, part) => {
        const cleanups = [part.api.roving.bind(el, part), part.api.recovery.bind(el, part)];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
  }),
  agent: { actions: ["step", "focus"] },
});

export { stops };
