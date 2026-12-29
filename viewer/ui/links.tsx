// The seam's links (docs/skins.md): a group of links with one tab stop, the arrows along it, and (when the page asks)
// an order the person can change, by a drag or from the keyboard. The behaviour is the primitive's (links.ts, on UI
// SDK's behaviors and the reorder it shares with the sortable); this file draws it, places the slot a dragged link would
// land in, and makes every change of the drawn order slide, with the sortable's code (sortable.tsx's useSlide), by the
// transitions links.css gives the `data-sliding` state. Its props are this project's own (plain entries and
// callbacks), so another library can stand behind it and no page changes.

import { createParts } from "@ui-sdk/react/primitive";
import { useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";
import { feel, feelPress, hapticBy } from "./feel.ts";
import { links as primitive } from "./links.ts";
import { still, useSlide } from "./sortable.tsx";
import "./links.css";
import "./touch.ts";

/** What makes a checkbox a switch to Safari, which gives an iPhone its haptic as a tap flips one (React's types do not know it yet). */
const SWITCH = { switch: "" } as object;

const parts = createParts(primitive, { root: "div", item: "a", landing: "span", hint: "span" });

export interface LinkEntry {
  key: string;
  /** Its name, as a screen reader hears it moved ("Health"). */
  label: string;
  href: string;
  /** The page shown now. */
  current?: boolean;
  /** Its tooltip. */
  title?: string;
  /** Opens in a new tab (a view kept elsewhere): never opened in place. */
  out?: boolean;
  /** What is drawn in it. */
  content: ReactNode;
}

interface Props {
  links: readonly LinkEntry[];
  /** Which way they run: which arrows move along them, and which way a dragged one goes. */
  orientation?: "vertical" | "horizontal";
  /** The group's part name, in place of "links" (its links are each `link`, the slot `link-slot`). */
  part?: string;
  /** A plain click on one (no modifier key, the main button): the page opens it in place. Any other click is the link's own. */
  onOpen: (key: string) => void;
  /** Given, the links can be put in another order: called with every key in the new order. */
  onOrder?: (keys: string[]) => void;
  /**
   * Draws one mark for the current link (the `link-mark` part, under the links), which moves to another as the page
   * shown changes instead of one going out and another coming on: where it is and how big, the links' own (their
   * offsets); what it looks like and how it moves, the page's and links.css's.
   */
  mark?: boolean;
}

/** What a sortable group says of how a link moves, for a screen reader. */
export const HINT = "To move it: drag it, pick it up with Space and carry it with the arrow keys, or press Option (Alt) with an arrow key.";

/** How the slide finds the links and their slot, directly inside the group. */
const SLIDE = { items: ':scope > [data-part="link"][data-key]', slot: ':scope > [data-part="link-slot"]' };

/** A click that opens in place: the main button, no modifier (those open a new tab, as any link's do). */
const plain = (event: MouseEvent) => !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);

/** A group of links: one tab stop, the arrows along it, and an order the person can change when `onOrder` is given. */
export function Links({ links, orientation = "vertical", part = "links", onOpen, onOrder, mark = false }: Props): ReactNode {
  const root = useRef<HTMLDivElement>(null);
  // The library ends its instance (and a drag of it) a moment after the group leaves the page; a drop in that moment
  // is told to no one.
  const onPage = useRef(false);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  return (
    <parts.Root
      ref={root}
      data-part={part}
      order={links.map((link) => link.key)}
      current={links.find((link) => link.current)?.key}
      sortable={onOrder !== undefined}
      orientation={orientation}
      onOrderChange={(next: string[]) => onPage.current && onOrder?.(next)}
    >
      {(state: { order: string[]; dragging: string | null }) => <Drawn root={root} order={state.order} dragging={state.dragging} links={links} onOpen={onOpen} mark={mark} />}
    </parts.Root>
  );
}

/** The links in the order the primitive draws now (a drag's draft while one is on), drawn again each time it changes. */
function Drawn({ root, order, dragging, links, onOpen, mark }: { root: RefObject<HTMLElement | null>; order: readonly string[]; dragging: string | null; links: readonly LinkEntry[]; onOpen: (key: string) => void; mark: boolean }) {
  useSlide(root, order, dragging, SLIDE);
  const current = links.find((link) => link.current)?.key;
  const marked = useMark(mark, current, order);
  // An iPhone gives a haptic only when a person's own tap flips a switch: each link then carries an unseen one's
  // label over it (the `link-haptic` part).
  const switches = hapticBy() === "switch";
  const byKey = new Map(links.map((link) => [link.key, link]));
  return (
    <>
      {mark && <span ref={marked} data-part="link-mark" aria-hidden="true" />}
      <parts.Landing data-part="link-slot" />
      {order.map((key) => {
        const link = byKey.get(key);
        if (!link) return null;
        return (
          <parts.Item
            key={key}
            value={key}
            label={link.label}
            data-part="link"
            data-key={key}
            // Its name, for a page that keeps a link as wide as its name set bolder (so marking it current moves nothing).
            data-label={link.label}
            href={link.href}
            title={link.title}
            {...(link.out ? { target: "_blank", rel: "noopener", "data-out": "" } : {})}
            onPointerDown={feelPress}
            onClick={(event: MouseEvent) => {
              const haptic = event.target instanceof Element ? event.target.closest('[data-part="link-haptic"]') : null;
              // The unseen switch's own click, which its label sends on after a tap: that tap was answered already.
              if (haptic && event.target instanceof HTMLInputElement) return;
              if (link.out || !plain(event)) return;
              // A tap on the switch's label is left to flip the switch (that is what gives the haptic); it follows no link.
              if (!haptic) event.preventDefault();
              // A choice is a change of page: the one shown pressed again chooses nothing.
              if (!link.current) feel("choose", event.nativeEvent);
              onOpen(key);
            }}
          >
            {link.content}
            {switches && !link.out && (
              <label data-part="link-haptic" aria-hidden="true">
                <input data-part="link-haptic-switch" type="checkbox" tabIndex={-1} {...SWITCH} />
              </label>
            )}
          </parts.Item>
        );
      })}
      <parts.Hint data-part="links-hint">{HINT}</parts.Hint>
    </>
  );
}

/**
 * Keeps the mark (the `link-mark` part, when `on`) on the current link: its four edges are the link's own within the
 * group, each measured from the group's same edge (--mark-x, --mark-y, --mark-r, --mark-b on the mark, in px), set
 * again whenever the current link, the order or the group's size changes. It moves by links.css's transition only when the current link changed (`data-moving`, until it
 * arrives): the first placing, a new order and a resize put it there at once. No current link, no mark (`data-none`).
 */
function useMark(on: boolean, current: string | undefined, order: readonly string[]) {
  const mark = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | undefined>(undefined);
  const drawn = order.join("\n");

  useLayoutEffect(() => {
    const el = mark.current;
    // The group is the mark's own parent (the group's ref is not set yet the first time this runs).
    const box = el?.parentElement;
    if (!on || !box || !el) return;
    const place = () => {
      const link = current === undefined ? undefined : linksIn(box).find(([key]) => key === current)?.[1];
      if (!link) return void (el.dataset.none = "");
      delete el.dataset.none;
      const edges = { x: link.offsetLeft, y: link.offsetTop, r: box.offsetWidth - link.offsetLeft - link.offsetWidth, b: box.offsetHeight - link.offsetTop - link.offsetHeight };
      for (const [name, value] of Object.entries(edges)) el.style.setProperty(`--mark-${name}`, `${value}px`);
    };
    const was = shown.current;
    const moved = was !== undefined && current !== undefined && was !== current;
    shown.current = current;
    // Which way it goes, by the links' order: on (toward the end) or back.
    if (moved) el.dataset.moving = order.indexOf(current) > order.indexOf(was) ? "on" : "back";
    place();
    // Arrived once its last edge has (they may take different times): no transition of its own still runs.
    const arrived = (event: TransitionEvent) => event.target === el && el.getAnimations().length === 0 && delete el.dataset.moving;
    el.addEventListener("transitionend", arrived);
    el.addEventListener("transitioncancel", arrived);
    // Nothing will end where nothing moves (no motion asked for, or a skin that gives none).
    if (moved && still(el)) delete el.dataset.moving;
    const watch = new ResizeObserver(place);
    watch.observe(box);
    return () => {
      watch.disconnect();
      el.removeEventListener("transitionend", arrived);
      el.removeEventListener("transitioncancel", arrived);
    };
  }, [on, current, drawn]);
  return mark;
}

/** The group's links, each with its key. */
const linksIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(SLIDE.items)].map((el) => [el.dataset.key!, el] as const);
