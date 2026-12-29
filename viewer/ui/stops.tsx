// The seam's stops (docs/skins.md): a set of things a page draws itself, buttons at any depth inside an element of its
// own, with ONE Tab stop and the arrows among them. Behaviour, not a look: the page keeps its markup, its classes and
// its sheet; this adds a tabindex to each stop and listens to its keys, and adds no element, role or look. The
// behaviour is the primitive's (stops.ts, on UI SDK's roving focus, spatial focus and focus recovery). Its props are
// this project's own, so another library can stand behind it and no page changes.
//
// What a page writes:
//
//   const moments = useStops();                       // a handle, kept for the component's life
//   <Stops as="ol" className="cal-tl" aria-label="The day's events" arrows="column" current={key} handle={moments}>
//     …the page's own markup, at any depth…
//       <Stop as="button" stop={event.key} className="cal-moment" aria-label={words} onClick={open}>…</Stop>
//   </Stops>
//   moments.step(1);                                  // the page's own ↓ or j, from anywhere: the next moment
//   moments.focus("2026-11-17");                      // a view opened from inside the calendar takes the focus
//
// <Stops> (the set):
//   as         the element it draws ("div" unless said: "ol", "section", …); every other prop is that element's own
//              (className, style, aria-label, aria-busy, ref, onKeyDown, children, data-*), passed through untouched.
//   arrows     how the arrows move: "column" (↑↓, the default), "row" (←→, turned in right-to-left text) or "layout"
//              (all four, to the nearest stop that way on the page, as it is laid out now: uneven columns, a grid
//              whose columns change with the width, a stack on a phone). Home and End go to the first and last in the
//              page's order. Keys with Alt, Control or Command are never the set's.
//   wrap       the arrows carry on from the last stop to the first and back (in a column or a row); without it they
//              hold at the ends. A press that finds nothing that way is still the set's (the page's own handler sees
//              it marked used: event.defaultPrevented), so a page-wide key never also acts on it.
//   current    the key of the stop the page names (the day picked, today, the moment the day is on): Tab lands on
//              it, whichever stop the arrows were on last. While the focus is in the set, the stop with the focus
//              holds the Tab stop (so Tab and Shift+Tab from it leave the set); once the focus leaves, the page's stop
//              takes it back, and a new `current` takes it at once while the focus is elsewhere. Before the focus has
//              been in the set, a set naming none (or one not drawn) has it on its first stop in the page's order;
//              after, a set naming none keeps it where the focus was last, as a toolbar does.
//   autoFocus  on its first drawing, takes the focus onto `current` (onto the first, as above), as soon as a stop is
//              drawn, if the focus is not elsewhere by then: for a view opened from inside another.
//   handle     a handle from useStops(), to move the focus from code:
//                handle.step(by, { preventScroll })  the focus `by` stops along in the page's order, from the stop
//                    with the focus, else from `current`, else forward to the first or back to the last; held at the
//                    ends unless `wrap`. Returns the key it landed on (undefined while none is drawn).
//                handle.focus(key?, { preventScroll })  the stop `key` (`current` when not given); one not drawn
//                    while others are gives the focus to the one Tab would land on; none drawn yet, it is given once
//                    one is, if the focus has not gone elsewhere since.
//              A handle used before its set is drawn keeps the last focus asked of it and gives it then.
//
// <Stop> (each stop, anywhere inside its <Stops>):
//   stop       its key, unique in the set (a day "2026-11-17", a row's key)
//   as         the element it draws ("button" unless said; a button's type is "button" unless the page says).
//              Every other prop is that element's own (className, title, aria-label, aria-pressed, onClick, onFocus,
//              style, ref, children, data-*), passed through untouched. Its tabindex is the set's.
//
// The focus kept: a stop that leaves the page while it has the focus hands it to the stop drawn again under its key, else
// to its nearest neighbour that is still there (after it first, then before), else to whichever stop is now in its place.
// A stop unbound and bound again while its element stays on the page, the focus still in it (React's StrictMode runs
// every effect twice as it mounts, in development), has not left, and keeps the focus.
// Stops may come and go as data loads, hundreds of them: a move of the Tab stop reaches only the two stops it moves
// between. Roles are the page's markup (a list, a region); this adds none.

import { usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive";
import { useEffect, useState, type AllHTMLAttributes, type JSX, type ReactNode, type Ref } from "react";
import { stops as primitive, type StopsArrows, type StopsFocusOptions } from "./stops.ts";

/** An element a page names by its tag. */
type Tag = keyof JSX.IntrinsicElements;

/** The page's own props for the element: its attributes and handlers, a ref, children, and data attributes. */
type ElementProps = Omit<AllHTMLAttributes<HTMLElement>, "children" | "as" | "wrap"> & {
  ref?: Ref<HTMLElement>;
  children?: ReactNode;
  [data: `data-${string}`]: string | number | boolean | undefined;
};

/** A handle on a set of stops, to move its focus from code. */
export interface StopsHandle {
  /** Moves the focus `by` stops along in the page's order; returns the key it landed on, undefined while none is drawn. */
  step(by: number, options?: StopsFocusOptions): string | undefined;
  /** Focuses the stop `key` (the one the set names, when not given); see the file's top. */
  focus(key?: string, options?: StopsFocusOptions): void;
}

type Api = { step(by: number, options?: StopsFocusOptions): string | undefined; focus(key?: string, options?: StopsFocusOptions): void };

/** The handle useStops makes: forwards to its set's api once the set is drawn, and keeps a focus asked of it before. */
class Handle implements StopsHandle {
  api: Api | null = null;
  waiting: { key?: string; options?: StopsFocusOptions } | null = null;
  attach(api: Api) {
    this.api = api;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting) api.focus(waiting.key, waiting.options);
  }
  detach(api: Api) {
    if (this.api === api) this.api = null;
  }
  step(by: number, options?: StopsFocusOptions) {
    return this.api?.step(by, options);
  }
  focus(key?: string, options?: StopsFocusOptions) {
    if (this.api) this.api.focus(key, options);
    else this.waiting = { key, options };
  }
}

/** A handle for one set of stops, kept for the component's life; give it to that set's `handle`. */
export function useStops(): StopsHandle {
  const [handle] = useState(() => new Handle());
  return handle;
}

interface StopsProps extends ElementProps {
  as?: Tag;
  arrows?: StopsArrows;
  wrap?: boolean;
  current?: string;
  autoFocus?: boolean;
  handle?: StopsHandle;
}

/** A set of stops the page draws: one Tab stop, the arrows among them. See the file's top. */
export function Stops({ as = "div", arrows = "column", wrap = false, current, autoFocus = false, handle, ...props }: StopsProps): ReactNode {
  const set = usePrimitive(primitive, { arrows, wrap, current });
  const api = set.api as Api;
  useEffect(() => {
    if (!(handle instanceof Handle)) return;
    handle.attach(api);
    return () => handle.detach(api);
  }, [handle, api]);
  // On its first drawing alone: `autoFocus` and `current` read then.
  useEffect(() => {
    if (autoFocus) api.focus(current);
  }, []);
  return usePart(set, "root", {}, props as PartProps<"div">, as as "div");
}

interface StopProps extends ElementProps {
  stop: string;
  as?: Tag;
}

/** One stop of the set around it. See the file's top. */
export function Stop({ stop, as = "button", ...props }: StopProps): ReactNode {
  const own = as === "button" && props.type === undefined ? { ...props, type: "button" } : props;
  return usePart(primitive, "stop", { value: stop }, own as PartProps<"button">, as as "button");
}
