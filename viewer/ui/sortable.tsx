// The seam's sortable (docs/skins.md): the page's own elements (a person's names as chips, rows of its own) as ONE Tab
// stop, the arrows among them, in an order the person changes, by a drag (a mouse's, a pen's or a touch's) or from the
// keyboard. The behaviour is the primitive's (sortable.ts, on UI SDK's behaviors, the reorder shared with the links);
// this file draws it, places the slot a dragged item would land in, and makes every change of the drawn order slide
// (FLIP: each item measured where it was, drawn back there, and let slide to its new place, by the transitions
// sortable.css gives the `data-sliding` state). The links draw theirs with the same code (useSlide). Its props are this
// project's own (plain keys and callbacks), so another library can stand behind it and no page changes.
//
// What a page writes:
//
//   const names = useSortable();                        // a handle, kept for the component's life
//   <Sortable as="span" className="name-chips" aria-label="Names" orientation="rows" order={keys}
//     onOrder={(keys) => save(keys)} editing={editingKey} onEdit={(key) => setEditing(key)}
//     onRemove={(key) => remove(key)} handle={names}>
//     {(order) => order.map((key) => (
//       <SortableItem key={key} item={key} label={key} as="span" className="name-chip" onClick={() => setEditing(key)}>
//         {editingKey === key ? <input autoFocus … /> : key}
//       </SortableItem>
//     ))}
//   </Sortable>
//   names.focus("Ana");                                 // after a name is written again, onto its chip
//
// <Sortable> (the set: a toolbar, to a screen reader, of items each pressed):
//   order      the items' keys in the order shown (the page keeps it: each change comes to onOrder)
//   onOrder    given, the items can be put in another order: called with every key in the new order, on a drop or on
//              Option (Alt) with an arrow. Not given, they stay as they are and nothing says they move.
//   children   (order) => the items, drawn in that order (a drag's draft while one is on), each directly inside
//   orientation "vertical" (the default: ↑↓), "horizontal" (←→, turned in right-to-left text) or "rows" (a row that wraps
//              onto more, as chips do: ←↑ back and →↓ on, one place at a time; a pointer's drop found by rows)
//   loop       the arrows carry on from the last item to the first, and back; without it they hold at the ends
//   editing    the key of the item being written again in place: a field inside it has the focus and its keys (the
//              arrows, Space, the letters, Enter, Escape); the item takes no Tab stop, no role and no drag meanwhile
//   onEdit     Enter or F2 on an item: the page writes it again (sets `editing`)
//   onRemove   Delete or Backspace on an item: the page removes it from `order`; the focus goes to its neighbour (after
//              it first, then before) as it leaves
//   hint       what a screen reader is told of the items' keys, in place of the words made from what is given
//   part       the set's part name, in place of "sortable" (its items are each `sortable-item`, the slot `sortable-slot`)
//   as         the set's element ("div" unless said); every other prop is that element's own (className, aria-label,
//              title, style, ref, data-*), passed through untouched
//   handle     a handle from useSortable(): handle.focus(key?, { preventScroll }) focuses the item `key` (the one with
//              the Tab stop when not given), once it is drawn if it is not yet, and only if the focus has not gone
//              elsewhere since it was asked for. A name written again is a new key: ask for the new one.
//
// <SortableItem> (each item, directly inside its <Sortable>):
//   item       its key, unique in the set
//   label      its name as a screen reader hears it moved ("Ana moved to 2 of 4."), its text when not given
//   as         its element ("div" unless said). Every other prop is that element's own (className, title, aria-label,
//              onClick, onContextMenu, style, children, data-*), passed through untouched; its handlers run first, and
//              one that calls preventDefault() skips the sortable's own (a press on a remove mark that must not drag).
//
// Keys on an item: the arrows (and Home, End) move the focus among them; Space picks one up, the arrows carry it, Space
// or Enter drops it, Escape puts it back, Tab puts it back and moves on; Option with an arrow moves it a place at once;
// Enter or F2 and Delete or Backspace are the page's (onEdit, onRemove) when given (Enter picks up when no onEdit is).
// A key pressed on something inside an item (its field, a button) is never the set's.
//
// What an item holds: an item is pressed as a whole (role button), so nothing inside it may take the focus (axe's
// nested-interactive): a mark a pointer presses to remove it is a plain element, hidden from a screen reader, whose
// keyboard way is Delete (onRemove). A field to write it again is the exception: while `editing`, the item is only what
// holds it.

import { usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type AllHTMLAttributes, type JSX, type PointerEvent, type ReactNode, type Ref, type RefObject } from "react";
import { feel, feelPress } from "./feel.ts";
import { sortable as primitive, type SortableFocusOptions, type SortOrientation } from "./sortable.ts";
import "./sortable.css";

/** An element a page names by its tag. */
type Tag = keyof JSX.IntrinsicElements;

/** The page's own props for an element: its attributes and handlers, a ref, and data attributes. */
type ElementProps = Omit<AllHTMLAttributes<HTMLElement>, "children" | "as" | "wrap"> & {
  ref?: Ref<HTMLElement>;
  [data: `data-${string}`]: string | number | boolean | undefined;
};

/** What a sortable set says of how an item moves, for a screen reader. */
export const MOVE_HINT = "To move it: drag it, pick it up with Space and carry it with the arrow keys, or press Option (Alt) with an arrow key.";
export const EDIT_HINT = "Enter or F2 writes it again.";
export const REMOVE_HINT = "Delete removes it.";

/** The words a set's hint says, from what it is given. */
export const hintOf = ({ sortable, edits, removes }: { sortable: boolean; edits: boolean; removes: boolean }): string =>
  [sortable && MOVE_HINT, edits && EDIT_HINT, removes && REMOVE_HINT].filter(Boolean).join(" ");

/** A handle on a sortable set, to move its focus from code. */
export interface SortableHandle {
  /** Focuses the item `key` (the Tab stop's when not given); see the file's top. */
  focus(key?: string, options?: SortableFocusOptions): void;
}

type Api = { focus(key?: string, options?: SortableFocusOptions): void };

/** The handle useSortable makes: forwards to its set's api once the set is drawn, and keeps a focus asked of it before. */
class Handle implements SortableHandle {
  api: Api | null = null;
  waiting: { key?: string; options?: SortableFocusOptions } | null = null;
  attach(api: Api) {
    this.api = api;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting) api.focus(waiting.key, waiting.options);
  }
  detach(api: Api) {
    if (this.api === api) this.api = null;
  }
  focus(key?: string, options?: SortableFocusOptions) {
    if (this.api) this.api.focus(key, options);
    else this.waiting = { key, options };
  }
}

/** A handle for one sortable set, kept for the component's life; give it to that set's `handle`. */
export function useSortable(): SortableHandle {
  const [handle] = useState(() => new Handle());
  return handle;
}

export interface SortableProps extends ElementProps {
  order: readonly string[];
  onOrder?: (keys: string[]) => void;
  children: (order: readonly string[]) => ReactNode;
  orientation?: SortOrientation;
  loop?: boolean;
  editing?: string | null;
  onEdit?: (key: string) => void;
  onRemove?: (key: string) => void;
  hint?: string;
  part?: string;
  as?: Tag;
  handle?: SortableHandle;
}

/** The parts' names inside a set: how the slide finds its items and its slot. */
const ITEMS = ':scope > [data-part="sortable-item"][data-key]';
const SLOT = ':scope > [data-part="sortable-slot"]';

/** The page's own elements as one Tab stop, in an order the person changes when `onOrder` is given. See the file's top. */
export function Sortable({ order, onOrder, children, orientation = "vertical", loop = false, editing = null, onEdit, onRemove, hint, part = "sortable", as = "div", handle, ref, ...props }: SortableProps): ReactNode {
  const root = useRef<HTMLElement>(null);
  // The set's element is the slide's and the page's both.
  const both = useCallback(
    (el: HTMLElement | null) => {
      root.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) (ref as { current: HTMLElement | null }).current = el;
    },
    [ref],
  );
  // The library ends its instance (and a drag of it) a moment after the set leaves the page; a drop in that moment is
  // told to no one.
  const onPage = useRef(false);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  const set = usePrimitive(primitive, {
    order: [...order],
    sortable: onOrder !== undefined,
    orientation,
    loop,
    editing: editing ?? undefined,
    onEdit,
    onRemove,
    onOrderChange: (next: string[]) => {
      if (!onPage.current || !onOrder) return;
      onOrder(next);
      feel("choose");
    },
  });
  const api = set.api as Api;
  useEffect(() => {
    if (!(handle instanceof Handle)) return;
    handle.attach(api);
    return () => handle.detach(api);
  }, [handle, api]);
  const words = hint ?? hintOf({ sortable: onOrder !== undefined, edits: onEdit !== undefined, removes: onRemove !== undefined });
  const own = {
    ...props,
    ref: both,
    "data-part": part,
    children: (state: { order: string[]; dragging: string | null }) => <Drawn root={root} order={state.order} dragging={state.dragging} hint={words} render={children} />,
  };
  return usePart(set, "root", {}, own as PartProps<"div", { order: string[]; dragging: string | null }>, as as "div");
}

export interface SortableItemProps extends ElementProps {
  item: string;
  label?: string;
  as?: Tag;
  children?: ReactNode;
}

/** One item of the sortable set around it. See the file's top. */
export function SortableItem({ item, label, as = "div", onPointerDown, ...props }: SortableItemProps): ReactNode {
  const pressed = (event: PointerEvent<HTMLElement>) => {
    onPointerDown?.(event);
    if (!event.defaultPrevented) feelPress(event);
  };
  return usePart(primitive, "item", { value: item, label }, { ...props, onPointerDown: pressed, "data-part": "sortable-item", "data-key": item } as PartProps<"div">, as as "div");
}

/** The items in the order the primitive draws now, drawn again each time it changes, with the slot and the hint. */
function Drawn({ root, order, dragging, hint, render }: { root: RefObject<HTMLElement | null>; order: readonly string[]; dragging: string | null; hint: string; render: (order: readonly string[]) => ReactNode }) {
  useSlide(root, order, dragging, { items: ITEMS, slot: SLOT });
  return (
    <>
      {usePart(primitive, "landing", {}, { "data-part": "sortable-slot" } as PartProps<"span">, "span")}
      {render(order)}
      {usePart(primitive, "hint", {}, { "data-part": "sortable-hint", children: hint } as PartProps<"span">, "span")}
    </>
  );
}

// ---- The slide, shared with the links (links.tsx) ----

/** How a set's slide finds its parts, directly inside its element: its items (each with `data-key`), and its slot. */
export type SlideParts = { items: string; slot: string };

/** The set's items, each with its key. */
const itemsIn = (root: HTMLElement, parts: SlideParts) => [...root.querySelectorAll<HTMLElement>(parts.items)].map((el) => [el.dataset.key!, el] as const);

/**
 * Makes each change of the drawn order slide, and places the slot under a dragged item. Called as the items render,
 * with the order about to be drawn and the item a pointer drags: when either changes, every item's place on the screen
 * is taken then (the page still showing the old order, an item mid-slide where it is now, the dragged one under the
 * pointer), and once the new order is on the page each item that moved is drawn back there and let slide home. The one
 * a pointer drags is the library's (it follows the pointer); the one just let go settles from the pointer to its place,
 * `data-dropping` while it does.
 */
export function useSlide(root: RefObject<HTMLElement | null>, order: readonly string[], dragging: string | null, parts: SlideParts) {
  const shown = useRef<{ order: string; dragging: string | null }>({ order: "", dragging: null });
  const pending = useRef<{ before: Map<string, DOMRect>; dropped: string | null; dragging: string | null } | null>(null);

  // As it renders (the page still showing what was drawn before): where each item is on the screen.
  const next = { order: order.join("\n"), dragging };
  const was = shown.current;
  if (next.order !== was.order || next.dragging !== was.dragging) {
    shown.current = next;
    const box = root.current;
    // The first drawing has nothing to slide from.
    if (box && was.order !== "") {
      const before = pending.current?.before ?? new Map(itemsIn(box, parts).map(([key, el]) => [key, el.getBoundingClientRect()]));
      pending.current = { before, dragging, dropped: was.dragging !== null && was.dragging !== dragging ? was.dragging : null };
    }
  }

  useLayoutEffect(() => {
    const box = root.current;
    const change = pending.current;
    pending.current = null;
    if (!box) return;
    if (change) slide(itemsIn(box, parts), change.before, change.dragging, change.dropped);
    place(box, parts, shown.current.dragging);
  });
}

/** Draws each item that moved back where it was on the screen (`before`), and lets it slide to where it is now. */
function slide(items: (readonly [string, HTMLElement])[], before: Map<string, DOMRect>, dragging: string | null, dropped: string | null) {
  const all = items.filter(([key]) => key !== dragging);
  for (const [, el] of all) {
    el.style.translate = "";
    delete el.dataset.sliding;
    delete el.dataset.dropping;
  }
  const moved = all.flatMap(([key, el]) => {
    const was = before.get(key);
    if (!was) return [];
    const now = el.getBoundingClientRect();
    const [dx, dy] = [was.left - now.left, was.top - now.top];
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return [];
    el.style.translate = `${dx}px ${dy}px`;
    return [[key, el] as const];
  });
  if (moved.length === 0) return;
  void moved[0][1].offsetHeight;
  for (const [key, el] of moved) {
    el.dataset.sliding = "";
    if (key === dropped) el.dataset.dropping = "";
    el.style.translate = "";
    const done = (event: TransitionEvent) => {
      if (event.target !== el || event.propertyName !== "translate" || sliding(el)) return;
      el.removeEventListener("transitionend", done);
      el.removeEventListener("transitioncancel", done);
      delete el.dataset.sliding;
      delete el.dataset.dropping;
    };
    el.addEventListener("transitionend", done);
    el.addEventListener("transitioncancel", done);
    // No motion (the device asks for none, or a skin gives none): nothing will end, so it is home already.
    if (still(el)) {
      delete el.dataset.sliding;
      delete el.dataset.dropping;
    }
  }
}

/**
 * Whether `el` is sliding now: a slide of its translate still running. An event of a slide that a later one cut short
 * (its transitioncancel, which comes after the later slide has begun) then belongs to that earlier slide, not this one.
 */
const sliding = (el: HTMLElement) =>
  el.getAnimations?.().some((animation) => (animation as CSSTransition).transitionProperty === "translate" && animation.playState === "running") ?? false;

/** Whether `el`'s transitions take no time. */
export const still = (el: HTMLElement) => getComputedStyle(el).transitionDuration.split(",").every((duration) => !(parseFloat(duration) > 0));

/** Where each slot was put last (its left, top, width and height), so it shows again only when it moves. */
const placedAt = new WeakMap<HTMLElement, string>();

/**
 * Puts the slot (shown while a pointer drags an item) over the dragged item's own place in the order, which the item
 * has left to follow the pointer; each time it moves it shows again, fading in as the others make way (`data-placed`).
 */
function place(box: HTMLElement, parts: SlideParts, dragging: string | null) {
  const slot = box.querySelector<HTMLElement>(parts.slot);
  const item = dragging === null ? undefined : itemsIn(box, parts).find(([key]) => key === dragging)?.[1];
  if (!slot || !item) return;
  const at = `${item.offsetLeft},${item.offsetTop},${item.offsetWidth},${item.offsetHeight}`;
  if (placedAt.get(slot) === at) return;
  placedAt.set(slot, at);
  Object.assign(slot.style, { left: `${item.offsetLeft}px`, top: `${item.offsetTop}px`, width: `${item.offsetWidth}px`, height: `${item.offsetHeight}px` });
  delete slot.dataset.placed;
  void slot.offsetHeight;
  slot.dataset.placed = "";
}
