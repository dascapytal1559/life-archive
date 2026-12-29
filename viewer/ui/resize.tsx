// The seam's resize handle (docs/skins.md): the edge a pane is made wider or narrower by, in pixels (the console's
// rail). A drag moves it, the cursor showing it can; the focus on it, → and ← step it (Shift a large step), Home and
// End take it to its ends and Enter folds a pane that folds (to the rail's icons) and opens it again; a double click
// puts it back to the page's own size; Escape during a drag puts back the size it started from. A screen reader hears
// a separator with its size as its value, the APG's window splitter.
//
// UI SDK ships a resizable, but as a flex row of panes each a percentage of the row, kept and restored in percent, a
// double click folding a pane: a rail sized in pixels, a grid's column that keeps its width as the window changes and a
// double click that puts the page's size back are none of it. So this is written here, on the browser's own pointer
// capture and keys, with no library under it (the rules where a size lands are resize.ts's, tested alone). The page
// keeps the size: it is told each step as it moves (`onResize`, to draw it at once without drawing itself again) and
// once as the move ends (`onCommit`, to keep it), and gives it back as `size`. The handle's look is the page's (its
// class); its sheet (resize.css) gives it only what makes it a handle.
//
//   <ResizeHandle label="Resize the rail" controls="console-rail" size={width} bounds={{ min: 184, max: 400, folded: 69 }}
//     reset={256} onResize={draw} onCommit={keep} className="console__rail-edge" />

import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { fitSize, keySize, type ResizeBounds } from "./resize.ts";
import "./resize.css";

export type { ResizeBounds, ResizeSteps } from "./resize.ts";

interface ResizeHandleProps {
  /** Its name, what a screen reader says ("Resize the rail"). */
  label: string;
  /** The id of the pane it sizes. */
  controls: string;
  /** The pane's size now, in pixels, as the page keeps it. */
  size: number;
  bounds: ResizeBounds;
  /** The page's own size, which a double click puts back (and Enter opens a pane at that folded before it was ever opened). */
  reset: number;
  /** What a screen reader says of a size, in place of its number ("Icons only", "256 pixels"). */
  valueText?: (size: number) => string;
  /** Each step of a move: draw the pane at this size. */
  onResize: (size: number) => void;
  /** A move ended at a new size: keep it (and draw it). */
  onCommit: (size: number) => void;
  /** Its look, the page's. */
  className?: string;
}

/** A drag on: the pointer, where it went down, the size then and the size now, and how to stop hearing Escape. */
interface Drag {
  pointer: number;
  from: number;
  start: number;
  now: number;
  unlisten: () => void;
}

/** The edge a pane is resized by. See the file's top. */
export function ResizeHandle({ label, controls, size, bounds, reset, valueText, onResize, onCommit, className }: ResizeHandleProps): ReactNode {
  const drag = useRef<Drag | null>(null);
  // The size the pane had open, which Enter gives back to it folded.
  const open = useRef(size === bounds.folded ? reset : size);
  useEffect(() => {
    if (size !== bounds.folded) open.current = size;
  }, [size, bounds.folded]);
  // A handle gone mid-drag (the window narrowed to a phone's) stops hearing Escape.
  useEffect(() => () => drag.current?.unlisten(), []);

  /** Ends a drag: kept at the size it reached (`keep`), or put back to the size it started from. */
  const end = (handle: HTMLElement, keep: boolean) => {
    const was = drag.current;
    if (!was) return;
    drag.current = null;
    was.unlisten();
    handle.removeAttribute("data-dragging");
    if (handle.hasPointerCapture(was.pointer)) handle.releasePointerCapture(was.pointer);
    if (!keep) {
      if (was.now !== was.start) onResize(was.start);
      return;
    }
    if (was.now !== was.start) onCommit(was.now);
  };

  const set = (next: number) => {
    if (next === size) return;
    onResize(next);
    onCommit(next);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={size}
      aria-valuemin={bounds.folded ?? bounds.min}
      aria-valuemax={bounds.max}
      aria-valuetext={valueText?.(size)}
      data-part="resize-handle"
      className={className}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || drag.current) return;
        // No text is selected as it moves, and the pointer stays the handle's over the page and any frame in it.
        event.preventDefault();
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        handle.setAttribute("data-dragging", "");
        // Escape puts the size back wherever the focus is (a drag gives the handle none), and goes no further.
        const escape = (key: globalThis.KeyboardEvent) => {
          if (key.key !== "Escape") return;
          key.preventDefault();
          key.stopPropagation();
          end(handle, false);
        };
        addEventListener("keydown", escape, true);
        drag.current = { pointer: event.pointerId, from: event.clientX, start: size, now: size, unlisten: () => removeEventListener("keydown", escape, true) };
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        const on = drag.current;
        if (!on || on.pointer !== event.pointerId) return;
        const next = fitSize(on.start + event.clientX - on.from, bounds);
        if (next === on.now) return;
        on.now = next;
        onResize(next);
      }}
      onPointerUp={(event) => drag.current?.pointer === event.pointerId && end(event.currentTarget, true)}
      onPointerCancel={(event) => drag.current?.pointer === event.pointerId && end(event.currentTarget, false)}
      onLostPointerCapture={(event) => drag.current?.pointer === event.pointerId && end(event.currentTarget, true)}
      onDoubleClick={() => set(reset)}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (drag.current) return;
        const next = keySize(event, size, open.current, bounds);
        if (next === undefined) return;
        event.preventDefault();
        set(next);
      }}
    />
  );
}
