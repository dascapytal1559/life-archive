// The seam's sortable as a primitive (docs/skins.md), and the reorder it shares with the links (links.ts).
//
// createSorting is the half both share: an order a person changes by a drag, by Space and the arrows, or a place at once
// with Option (Alt) and an arrow, with what a screen reader hears at each step. UI SDK ships no such control, so it is
// written from the library's behaviors alone: the drag, Space's pick-up, its keys, Escape and the words heard are
// createReorder's; the scrolling near the ends during a drag is createAutoScroll's; the order changes through the
// primitive's one change. Each primitive keeps its own tab stop and arrows (createRovingFocus), and its own keys.
//
// The sortable is the page's own elements (a name's chip, a row) in one Tab stop, the arrows among them, in an order
// the person changes; with room for the page's own keys on an item (Enter or F2 to write it again, Delete or Backspace
// to remove it) and for an item being written again in place (a field inside it, whose keys are its own). An item that
// leaves the page while it has the focus hands it to its nearest neighbour (createFocusRecovery). sortable.tsx draws it;
// a page sees neither file's library.

import {
  announce,
  createAutoScroll,
  createChange,
  createFocusRecovery,
  createReorder,
  createRovingFocus,
  definePrimitive,
  keepFocus,
  type ChangeDetails,
  type PrimitiveContext,
  type ReorderDraft,
  type ReorderReason,
  type RovingFocusMoveContext,
} from "@ui-sdk/core";
import { stepIndex } from "./stops.ts";
import { nearestByKey, registerRovingFocusBack } from "./focusBack.ts";

/** Which way the items run: down a column, along a row, or along a row that wraps onto more rows (chips). */
export type SortOrientation = "vertical" | "horizontal" | "rows";

/** The state the shared reorder reads: the order, the item moving (a draft), whether it can move, and which way. */
export type Sorting = { order: string[]; moving: ReorderDraft | null; sortable: boolean; orientation: SortOrientation };

/** An item's own props: its key, and the name a screen reader hears it moved by. */
type ItemProps = { value: string; label?: string };

/** Today's rail's scrolling during a drag: within 40 px of its ends, up to 14 px a frame. */
const AUTO_SCROLL = { edge: 40, speed: 14 };

/**
 * What a screen reader hears as an item moves a place at once to `to` (or would, past an end: `to` is then the place
 * past it, before the first or after the last): "Health moved to 2 of 9."
 */
export function movedWords(label: string, to: number, count: number, moved = true): string {
  if (moved) return `${label} moved to ${to + 1} of ${count}.`;
  return to < 0 ? `${label} is already first.` : `${label} is already last.`;
}

/** The arrows that step along the items, back and on; in rows, ←↑ go back and →↓ on, as reading does. */
const ARROWS: Record<SortOrientation, { back: readonly string[]; on: readonly string[] }> = {
  vertical: { back: ["ArrowUp"], on: ["ArrowDown"] },
  horizontal: { back: ["ArrowLeft"], on: ["ArrowRight"] },
  rows: { back: ["ArrowLeft", "ArrowUp"], on: ["ArrowRight", "ArrowDown"] },
};

/** -1 for an arrow that steps back, 1 for one that steps on, 0 for any other key; ←→ turned in right-to-left text. */
function stepOf(key: string, orientation: SortOrientation, rtl = false): -1 | 0 | 1 {
  const { back, on } = ARROWS[orientation];
  const by = back.includes(key) ? -1 : on.includes(key) ? 1 : 0;
  return rtl && (key === "ArrowLeft" || key === "ArrowRight") ? ((-by) as -1 | 0 | 1) : by;
}

/** The keys Option moves an item with, as `aria-keyshortcuts` names them. */
export const shortcutsOf = (orientation: SortOrientation): string => {
  const { back, on } = ARROWS[orientation];
  return back.flatMap((key, at) => [key, on[at]]).map((key) => `Alt+${key}`).join(" ");
};

/** `items` with the one at `from` moved to `to`. */
const moved = (items: readonly string[], from: number, to: number): string[] => {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** The root's attributes from the shared reorder: which way, whether it sorts, whether a pointer drags an item now. */
export const sortingRootAttrs = (state: Sorting) => ({
  "data-orientation": state.orientation,
  "data-sortable": state.sortable ? "" : undefined,
  "data-dragging": state.moving?.pointer ? "" : undefined,
});

type SortingContext<State extends Sorting> = Pick<PrimitiveContext<unknown, State, string>, "store" | "onDestroy" | "element" | "props">;

export type SortingOptions = {
  /** Asks for a new order (the primitive's change), and says whether it went through. */
  set: (order: string[], details: { reason: ReorderReason; event?: Event }) => boolean;
  /** Whether a touch drags an item (a chip), or leaves the page to scroll (the rail's links). */
  touch: boolean;
  /** An item that cannot be picked up now (one being written again): it still makes way for the others. */
  fixed?: (key: string) => boolean;
};

/**
 * The reorder the links and the sortable share, for the slot `item` of a primitive whose state is `Sorting`'s. Call it
 * once in `api`; its `keydown` goes before the primitive's roving focus, its `pointerdown` on the item, its
 * `autoScroll` from the root's bind, and its `itemAttrs` into the item's attributes.
 */
export function createSorting<State extends Sorting>(context: SortingContext<State>, options: SortingOptions) {
  type Draft = Pick<State, "order" | "moving">;
  const { store } = context;
  const labelOf = (key: string) => context.props<ItemProps>("item", key)?.label ?? key;
  const reorder = createReorder<State, ItemProps>(context, {
    slot: "item",
    key: "order",
    draft: "moving",
    set: options.set,
    // Chips that wrap are a grid to a pointer: the drop is found by rows and places along them.
    orientation: () => {
      const { orientation } = store.get();
      return orientation === "rows" ? "grid" : orientation;
    },
    // The item itself follows the pointer (by --drag-x and --drag-y), not a copy of it: the library puts its copy at the
    // document's end, outside the page's skin and its rules, where it would lose its look.
    disabled: (item) => !store.get().sortable || (options.fixed?.(item.key) ?? false),
    label: labelOf,
  });

  // A drag never outlives the group's being sortable (a window narrowed to a phone's mid-drag). The library ends one
  // itself as the group goes (links.test.ts holds it to that).
  context.onDestroy(
    store.subscribe(() => {
      const { moving, sortable } = store.get();
      if (moving && !sortable) reorder.cancel();
    }),
  );

  /** Moves the item `key` a place back or on at once (Option with an arrow), saying where it went, its focus kept. */
  const step = (key: string, by: -1 | 1, event?: Event) => {
    const { order } = store.get();
    const from = order.indexOf(key);
    if (from === -1) return;
    const to = from + by;
    if (to < 0 || to >= order.length) return void announce(movedWords(labelOf(key), to, order.length, false));
    if (!options.set(moved(order, from, to), { reason: "move-key", event })) return;
    keepFocus(() => context.element("item", key));
    announce(movedWords(labelOf(key), to, order.length));
  };

  return {
    reorder,
    /**
     * A key pressed on the item `key`: Option with an arrow moves it a place (no pattern of the APG's covers it; the
     * rail's own keys); while one is picked up, every key is the reorder's (in rows ↑↓ carry it a place, as ←→ do);
     * else `own` may take the key (the item's own Enter), and then Space (or Enter) picks the item up. Returns whether
     * the key was taken, so nothing else (the roving focus) acts on it.
     */
    keydown(event: KeyboardEvent, key: string, own?: (event: KeyboardEvent) => boolean): boolean {
      const { moving, sortable, orientation } = store.get();
      const by = stepOf(event.key, orientation, event.target instanceof Element && getComputedStyle(event.target).direction === "rtl");
      if (event.altKey && by !== 0 && !event.metaKey && !event.ctrlKey && !moving) {
        if (!sortable) return true;
        event.preventDefault();
        step(key, by, event);
        return true;
      }
      if (!moving && own?.(event)) return true;
      if (!sortable) return false;
      if (moving && orientation === "rows" && (event.key === "ArrowUp" || event.key === "ArrowDown") && !event.altKey && !event.metaKey && !event.ctrlKey) {
        // The library carries one a row up or down in a grid; chips in rows read as one line, so ↑↓ carry it a place.
        event.preventDefault();
        return reorder.keydown(new KeyboardEvent("keydown", { key: by < 0 ? "ArrowLeft" : "ArrowRight", shiftKey: event.shiftKey }), key);
      }
      return reorder.keydown(event, key);
    },
    /**
     * A press on the item `key` that may become a drag: a mouse's or a pen's main button (a touch's too when `touch`),
     * no modifier held (a modified press, or another button's, is the item's own: a link's new tab). A press the page
     * has handled itself (preventDefault: a remove mark inside the item) never comes here.
     */
    pointerdown(event: PointerEvent, key: string) {
      if (!store.get().sortable || event.button !== 0) return;
      if (event.pointerType === "touch" && !options.touch) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      reorder.pointerdown(event, key);
    },
    /** The root's state: the order drawn now (a drag's draft while one is on), and the item a pointer drags. */
    drawn(state: Draft) {
      return { order: reorder.order(state as State), dragging: state.moving?.pointer ? state.moving.key : null };
    },
    /** The shared attributes of the item `part` (its key and the primitive's id). */
    itemAttrs(state: State, part: { key: string; id: string }) {
      return {
        "aria-keyshortcuts": state.sortable ? shortcutsOf(state.orientation) : undefined,
        "aria-describedby": state.sortable ? `${part.id}-hint` : undefined,
        "data-grabbed": reorder.moving(state, part.key) ? "" : undefined,
        "data-dragging": reorder.dragging(state, part.key) ? "" : undefined,
        "data-sortable": state.sortable ? "" : undefined,
        "data-orientation": state.orientation,
        // The browser's own drag of the element (a link's address, a selection) is never this one.
        draggable: "false",
      };
    },
    /**
     * Scrolls the scrollers under the pointer near their ends while a pointer drags an item (the rail, the person
     * panel), and moves the item on with them as they scroll under a pointer held still. Returns its cleanup.
     */
    autoScroll(root: HTMLElement) {
      let scroll: ReturnType<typeof createAutoScroll> | null = null;
      let last: PointerEvent | null = null;
      const onMove = (event: PointerEvent) => {
        if (!event.isTrusted) return;
        last = event;
        scroll?.update(event.clientX, event.clientY);
      };
      // The drag finds its place again from the pointer, which has not moved while the list scrolled under it.
      const again = () => {
        const key = store.get().moving?.key;
        const el = key === undefined ? undefined : context.element("item", key);
        if (!last || !el) return;
        const { pointerId, pointerType, clientX, clientY, buttons } = last;
        el.dispatchEvent(new PointerEvent("pointermove", { pointerId, pointerType, clientX, clientY, buttons, bubbles: true, isPrimary: true }));
      };
      const stop = () => {
        scroll?.stop();
        scroll = null;
        last = null;
        root.ownerDocument.removeEventListener("pointermove", onMove, true);
      };
      const unsubscribe = store.subscribe(() => {
        const pointer = store.get().moving?.pointer === true;
        if (pointer && !scroll) {
          scroll = createAutoScroll({ ...AUTO_SCROLL, onScroll: again });
          root.ownerDocument.addEventListener("pointermove", onMove, true);
        } else if (!pointer && scroll) stop();
      });
      return () => (unsubscribe(), stop());
    },
  };
}

// ---- The sortable ----

export type SortableOptions = {
  /** The items' keys in the order shown (controlled). */
  order?: string[];
  defaultOrder?: string[];
  /** A new order: a pointer's drop (`drag`), a key's drop or Option with an arrow (`move-key`), a call from code (`imperative`). */
  onOrderChange?: (order: string[], details: ChangeDetails<ReorderReason>) => void;
  /** Whether the items can be put in another order. */
  sortable?: boolean;
  orientation?: SortOrientation;
  /** Whether the arrows carry on from the last item to the first, and back; they hold at the ends otherwise. */
  loop?: boolean;
  /** The key of the item being written again in place: its keys and presses are its field's, and it takes no Tab stop. */
  editing?: string;
  /** Enter or F2 on an item: the page writes it again in place. */
  onEdit?: (key: string) => void;
  /** Delete or Backspace on an item: the page removes it (the focus goes to its neighbour as it leaves). */
  onRemove?: (key: string) => void;
};

/** A focus moved from code: whether the browser scrolls the item into view. */
export type SortableFocusOptions = { preventScroll?: boolean };

type Item = { key: string; el: HTMLElement };

/** No key but Shift held: a key the sortable's own may be. */
const plain = (event: KeyboardEvent) => !(event.altKey || event.ctrlKey || event.metaKey);

const sortable = definePrimitive({
  name: "sortable",
  options: {
    order: "list",
    defaultOrder: "list",
    onOrderChange: "callback",
    sortable: "boolean",
    orientation: "string",
    loop: "boolean",
    editing: "string",
    onEdit: "callback",
    onRemove: "callback",
  },
  controlled: ["order"],
  state: (options: SortableOptions) => ({
    order: options.order ?? options.defaultOrder ?? [],
    moving: null as ReorderDraft | null,
    focused: null as string | null,
    sortable: options.sortable ?? false,
    orientation: (options.orientation ?? "vertical") as SortOrientation,
    loop: options.loop ?? false,
    editing: options.editing ?? null,
    edits: options.onEdit !== undefined,
    removes: options.onRemove !== undefined,
  }),
  sync: (options) => ({
    ...(options.order === undefined ? {} : { order: options.order }),
    sortable: options.sortable ?? false,
    orientation: (options.orientation ?? "vertical") as SortOrientation,
    loop: options.loop ?? false,
    editing: options.editing ?? null,
    edits: options.onEdit !== undefined,
    removes: options.onRemove !== undefined,
  }),
  api: (context) => {
    type State = ReturnType<typeof context.store.get>;
    const { store } = context;
    const change = createChange(context);
    const sorting = createSorting(context, {
      set: (value, details) => change("order", value, details),
      touch: true,
      fixed: (key) => store.get().editing === key,
    });

    /** A focus asked for before it could be given (its item not drawn yet), and where the focus was then. */
    let pending: { key: string | undefined; from: Element | null; options: SortableFocusOptions } | null = null;
    /** The items' keys in order when one last took the focus: where an item that leaves had its neighbours. */
    let seen: string[] = [];

    const roving = createRovingFocus<State, ItemProps>(context, {
      slot: "item",
      key: "focused",
      // The item focused last keeps the Tab stop, as a toolbar's does.
      remember: true,
      // The item being written again is its field's: the arrows pass over it.
      focusable: (item) => store.get().editing !== item.key,
      move: (event: KeyboardEvent, moving: RovingFocusMoveContext<ItemProps>) => {
        if (!plain(event)) return undefined;
        const keys = moving.items.map((item) => item.key);
        if (keys.length === 0) return undefined;
        if (event.key === "Home") return keys[0];
        if (event.key === "End") return keys[keys.length - 1];
        const { orientation, loop } = store.get();
        const by = stepOf(event.key, orientation, moving.rtl);
        if (by === 0) return undefined;
        return keys[stepIndex(Math.max(0, keys.indexOf(moving.from.key)), by, keys.length, loop)];
      },
      onItemsChange: () => give(true),
    });

    const doc = () => (typeof document === "undefined" ? null : document);
    const drawn = (): Item[] => roving.items();

    /**
     * Gives a focus asked for, once its item (or any) is drawn, and only while the focus is still where it was asked
     * from (or nowhere). An item not drawn when it is asked for (a name written again is a new key, asked for before the
     * page draws it) is waited for until the items next change; not among them then, the Tab stop's item has it.
     */
    function give(changed = false) {
      if (pending === null) return;
      const items = drawn();
      if (items.length === 0) return;
      const { key, from, options } = pending;
      const item = items.find((each) => each.key === key);
      if (key !== undefined && item === undefined && !changed) return;
      pending = null;
      const active = doc()?.activeElement ?? null;
      if (active !== from && active !== null && active !== doc()?.body) return;
      (item ?? items.find((each) => each.key === store.get().focused) ?? items[0])?.el.focus(options);
    }

    // An item that could not take the focus a moment ago may now (the one written again, back to a chip).
    context.onDestroy(store.subscribe(() => give()));

    const recovery = createFocusRecovery<ItemProps>({
      fallback: (lost) => {
        const active = doc()?.activeElement ?? null;
        // An item unbound and bound again at once (StrictMode runs every effect twice in development) still has it.
        if (lost.el.isConnected && active !== null && lost.el.contains(active)) return null;
        // The page has put the focus somewhere already (an item written again, focused under its new key).
        if (active !== null && active !== doc()?.body && active.isConnected) return null;
        if (pending !== null) return null;
        return nearestByKey(drawn(), lost.key, seen);
      },
    });

    return {
      roving,
      recovery,
      sorting,
      /** Registers focus-back recovery on the root element so a dialog/sheet closing over redrawn items reuses this recovery. */
      watch: (root: HTMLElement) => registerRovingFocusBack(root, drawn),
      /** Notes the items' order as one takes the focus. */
      focused() {
        seen = drawn().map((item) => item.key);
      },
      /**
       * Focuses the item `key` (the one with the Tab stop, when not given). One not drawn yet is given the focus once it
       * is, if the focus has not gone elsewhere since; one that is not in the order at all gives it to the Tab stop.
       */
      focus(key?: string, options: SortableFocusOptions = {}) {
        pending = { key, from: doc()?.activeElement ?? null, options };
        give();
      },
      /** Moves the item `key` to `index` at once, as a person's Option and arrow would a place at a time. */
      move: (key: string, index: number) => sorting.reorder.move(key, index),
      keydown(event: KeyboardEvent, el: HTMLElement, key: string) {
        // A key pressed on something inside the item (its field, a button) is that thing's.
        if (event.target !== el || store.get().editing === key) return;
        const { onEdit, onRemove } = context.options();
        const own = (pressed: KeyboardEvent) => {
          if (!plain(pressed) || pressed.shiftKey) return false;
          const edit = pressed.key === "Enter" || pressed.key === "F2";
          const remove = pressed.key === "Delete" || pressed.key === "Backspace";
          if (edit && onEdit) onEdit(key);
          else if (remove && onRemove) onRemove(key);
          else return false;
          pressed.preventDefault();
          return true;
        };
        if (sorting.keydown(event, key, own)) return;
        roving.keydown(event, el);
      },
    };
  },
  slots: (slot) => ({
    root: slot<{}, { order: string[]; dragging: string | null }>({
      attrs: (state) => ({
        role: "toolbar",
        "aria-orientation": state.orientation === "vertical" ? "vertical" : "horizontal",
        ...sortingRootAttrs(state),
      }),
      state: (state, { api }) => api.sorting.drawn(state),
      bind: (el, { api }) => {
        const cleanups = [api.sorting.autoScroll(el), api.watch(el)];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
    // Each item: an element the page draws, directly inside the root.
    item: slot<ItemProps>({
      props: { value: "string", label: "string" },
      attrs: (state, part) => {
        const editing = state.editing === part.key;
        const told = state.sortable || state.edits || state.removes;
        return {
          ...part.api.sorting.itemAttrs(state, part),
          // An item is pressed (written again, picked up); while it is written again it is only what holds its field.
          role: editing ? undefined : "button",
          tabindex: editing ? undefined : part.api.roving.tabIndex(state, part),
          "aria-describedby": told && !editing ? `${part.id}-hint` : undefined,
          "aria-keyshortcuts": state.sortable && !editing ? shortcutsOf(state.orientation) : undefined,
          "data-editing": editing ? "" : undefined,
        };
      },
      on: {
        keydown: (event, { el, api, key }) => {
          if (el) api.keydown(event, el, key);
        },
        pointerdown: (event, { api, key, store }) => {
          if (store.get().editing !== key) api.sorting.pointerdown(event, key);
        },
        focus: (_event, { api }) => api.focused(),
      },
      bind: (el, part) => {
        const cleanups = [part.api.roving.bind(el, part), part.api.sorting.reorder.bind(el, part), part.api.recovery.bind(el, part)];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
    // Where an item a pointer drags would land, drawn under the items (sortable.tsx places it).
    landing: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      present: (state) => state.moving?.pointer === true,
    }),
    // Says how an item moves and what its keys do, for a screen reader; each item is described by it.
    hint: slot({
      attrs: (_state, { id }) => ({ id: `${id}-hint`, hidden: "" }),
      present: (state) => state.sortable || state.edits || state.removes,
    }),
  }),
  agent: { actions: ["move", "focus"] },
});

export { sortable };
