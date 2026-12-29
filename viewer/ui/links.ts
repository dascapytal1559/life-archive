// The seam's links as a primitive (docs/skins.md): a group of links with one tab stop and the arrows along it, which,
// when it is sortable, can be put in another order by a drag, by Space and the arrows, or a place at once with Option
// (Alt) and an arrow. UI SDK ships no such control, so it is written here from the library's behaviors alone: the tab
// stop and the arrows are createRovingFocus's; the reorder (the drag, Space's pick-up, its keys, Escape, what a screen
// reader hears, the scrolling near the ends during a drag) is createSorting's (sortable.ts), which the seam's sortable
// shares; the order changes through one change. links.tsx draws it; a page sees neither file's library.

import { createChange, createRovingFocus, definePrimitive, type ChangeDetails, type ReorderDraft, type ReorderReason } from "@ui-sdk/core";
import { createSorting, sortingRootAttrs } from "./sortable.ts";
import { registerRovingFocusBack } from "./focusBack.ts";

export { movedWords, shortcutsOf } from "./sortable.ts";

/** Which way the links run, and so which arrows move along them. */
export type LinksOrientation = "vertical" | "horizontal";

export type LinksOptions = {
  /** The links' keys in the order shown (controlled). */
  order?: string[];
  defaultOrder?: string[];
  /** A new order: a pointer's drop (`drag`), a key's drop or Option with an arrow (`move-key`), a call from code (`imperative`). */
  onOrderChange?: (order: string[], details: ChangeDetails<ReorderReason>) => void;
  /** The key of the page shown now, which holds the tab stop. */
  current?: string;
  /** Whether the links can be put in another order. */
  sortable?: boolean;
  orientation?: LinksOrientation;
};

/** A link's own props: its key, and the name a screen reader hears it moved by. */
type LinkProps = { value: string; label?: string };

const links = definePrimitive({
  name: "links",
  options: { order: "list", defaultOrder: "list", onOrderChange: "callback", current: "string", sortable: "boolean", orientation: "string" },
  controlled: ["order"],
  state: (options: LinksOptions) => ({
    order: options.order ?? options.defaultOrder ?? [],
    moving: null as ReorderDraft | null,
    focused: null as string | null,
    current: options.current ?? null,
    sortable: options.sortable ?? false,
    orientation: (options.orientation ?? "vertical") as LinksOrientation,
  }),
  sync: (options) => ({
    ...(options.order === undefined ? {} : { order: options.order }),
    current: options.current ?? null,
    sortable: options.sortable ?? false,
    orientation: (options.orientation ?? "vertical") as LinksOrientation,
  }),
  api: (context) => {
    type State = ReturnType<typeof context.store.get>;
    const { store } = context;
    const change = createChange(context);
    const roving = createRovingFocus<State, LinkProps>(context, {
      slot: "item",
      key: "focused",
      orientation: () => store.get().orientation,
      loop: () => true,
      // Tab lands on the page shown, wherever the arrows were last, as a set of tabs does. The link with the focus holds
      // the tab stop while it has it (so Tab and Shift+Tab from it leave the links, not landing on the page shown, as
      // `remember: false` would: it leaves the page shown's tabindex at 0 throughout); once the focus leaves, the page
      // shown takes it back (home()).
      remember: true,
      preferred: (item) => item.key === store.get().current,
      claims: (state, item) => (state.current !== null && state.order.includes(state.current) ? item.key === state.current : item.key === state.order[0]),
    });
    // A touch on a link scrolls the rail, never drags it.
    const sorting = createSorting(context, { set: (value, details) => change("order", value, details), touch: false });

    /** Puts the tab stop back on the page shown (the first link, none shown), unless the focus is in the links. */
    function home(root: HTMLElement) {
      const { current, order } = store.get();
      const active = root.ownerDocument.activeElement;
      if (active !== null && root.contains(active)) return;
      const key = current !== null && order.includes(current) ? current : order[0];
      if (key !== undefined && roving.items().some((item) => item.key === key)) roving.remember(key);
    }

    return {
      roving,
      sorting,
      /** Follows the group's element: the focus leaving it, another page shown, and focus back after a redraw. Returns its cleanup. */
      watch(root: HTMLElement) {
        const left = (event: FocusEvent) => {
          if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) home(root);
        };
        root.addEventListener("focusout", left);
        let shown = store.get().current;
        const unsubscribe = store.subscribe(() => {
          if (store.get().current === shown) return;
          shown = store.get().current;
          home(root);
        });
        const unback = registerRovingFocusBack(root, () => roving.items());
        return () => {
          root.removeEventListener("focusout", left);
          unsubscribe();
          unback();
        };
      },
      /** Moves the link `key` to `index` at once, as a person's Option and arrow would a place at a time. */
      move: (key: string, index: number) => sorting.reorder.move(key, index),
      keydown(event: KeyboardEvent, el: HTMLElement, key: string) {
        // Enter is the link's own (it opens it), unless a link is picked up, when it drops it.
        if (sorting.keydown(event, key, (pressed) => pressed.key === "Enter")) return;
        roving.keydown(event, el);
      },
    };
  },
  slots: (slot) => ({
    root: slot<{}, { order: string[]; dragging: string | null }>({
      attrs: sortingRootAttrs,
      state: (state, { api }) => api.sorting.drawn(state),
      bind: (el, { api }) => {
        const cleanups = [api.sorting.autoScroll(el), api.watch(el)];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
    // Each link (an `a href` the page draws in): `item`, as `link` is an HTML element's own name.
    item: slot<LinkProps>({
      props: { value: "string", label: "string" },
      attrs: (state, part) => ({
        tabindex: part.api.roving.tabIndex(state, part),
        "aria-current": state.current === part.key ? "page" : undefined,
        "data-current": state.current === part.key ? "" : undefined,
        ...part.api.sorting.itemAttrs(state, part),
      }),
      on: {
        keydown: (event, { el, api, key }) => {
          if (el) api.keydown(event, el, key);
        },
        pointerdown: (event, { api, key }) => api.sorting.pointerdown(event, key),
      },
      bind: (el, part) => {
        const cleanups = [part.api.roving.bind(el, part), part.api.sorting.reorder.bind(el, part)];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
    // Where a link a pointer drags would land, drawn under the links (links.tsx places it).
    landing: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      present: (state) => state.moving?.pointer === true,
    }),
    // Says how a link moves, for a screen reader; each sortable link is described by it.
    hint: slot({
      attrs: (_state, { id }) => ({ id: `${id}-hint`, hidden: "" }),
      present: (state) => state.sortable,
    }),
  }),
  agent: { actions: ["move"] },
});

export { links };
