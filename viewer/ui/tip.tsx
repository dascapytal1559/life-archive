// The seam's tips (docs/skins.md): a short note shown beside a thing, on UI SDK's Tooltip. Its props are this project's
// own (what is said, what the thing shows, a callback-free handle), so another library can stand behind it and no page
// changes. Two kinds:
//
//   <Tip note="Failing since 3 Nov: the token expired" className={statusClass("out")}>Failing</Tip>
//
// A note on one thing, which the seam draws as a button (it must take the focus, and be named by what it shows): the
// note shows when the pointer rests on the thing, at once when the thing takes the focus, and on a press or a tap
// (where no pointer rests) until the next press, a press elsewhere or Escape. A screen reader hears it as the thing's
// description. A press gives it the focus in every browser, Safari too (pressFocus.ts), as the seam's Button has it.
// Pressing it does nothing else: a Tip is a thing whose only job is its note (an info button, the APG's
// tooltip on a toggle), never a control that acts.
//
//   const tip = usePointerTip<string>();
//   <div onPointerOver={(e) => day ? tip.show(day, square) : tip.hide()} onPointerLeave={() => tip.hide()}>…</div>
//   <PointerTip handle={tip} className="cal-ytip">{(day) => <>…what the day had…</>}</PointerTip>
//
// One note shared by many places a pointer rests on (the year's days), shown and hidden by the page's own pointer
// handlers, placed beside the element it is shown at, or at a point where there is no element (a photo drawn in a
// canvas: tip.show(photo, { x: e.clientX, y: e.clientY })). It is for the eye alone: hidden from a screen reader, and
// shown by nothing but the page, so what it says must be said elsewhere too (the year's day counts are the month's, a
// press away). A page whose keys move through such places shows it at the place the keyboard is on as well, and says
// the same in a line of its own for a screen reader (the Photos cloud's photos).
//
// The note's look is the skin's popup (tip.css), in the browser's top layer but still inside the page's elements, so
// the skin's tokens reach it; it comes and goes by the popup tokens. The thing a Tip draws is `tip-on` (or the page's
// part name), the note `tip`; a page's className on either gives it the page's look over the seam's.

import { createTooltipController, Tooltip, TooltipContent, TooltipTrigger, type TooltipController } from "@ui-sdk/react/tooltip";
import { useState, type MouseEvent, type ReactNode } from "react";
import "./tip.css";
import "./touch.ts";
import { usePressFocus } from "./pressFocus.ts";

interface TipProps {
  /** What the note says: plain words, a line or a few; no control in it (a note cannot take the focus). */
  note: ReactNode;
  /** What the thing shows (its name, too, unless `label` names it). */
  children: ReactNode;
  /** The thing's name, where what it shows does not say it (a legend of squares). */
  label?: string;
  /** The thing's look, the page's. */
  className?: string;
  /** The thing's part name, in place of "tip-on". */
  part?: string;
  /** The note's look, the page's, over the seam's. */
  noteClassName?: string;
  /** Which side of the thing the note opens on ("top" unless said); it flips when there is no room. */
  side?: "top" | "bottom";
}

/** A thing with a note: shown on the pointer resting on it, on its focus, and on a press or a tap. See the file's top. */
export function Tip({ note, children, label, className, part = "tip-on", noteClassName, side = "top" }: TipProps): ReactNode {
  const press = usePressFocus();
  const mouseDown = (event: MouseEvent<HTMLElement>) => {
    press.mouseDown(event);
    // Safari takes the focus off a pressed button that has it, which would hide a shown note just before the click that
    // is to hide it, and that click would show it again.
    if (document.activeElement === event.currentTarget) event.preventDefault();
  };
  return (
    <Tooltip toggleable type="description">
      <TooltipTrigger data-part={part} className={className} aria-label={label} onPointerDown={press.pointerDown} onMouseDown={mouseDown} onClick={press.click}>
        {children}
      </TooltipTrigger>
      <TooltipContent data-part="tip" className={noteClassName} side={side} sideOffset={6} collisionPadding={8}>
        {note}
      </TooltipContent>
    </Tooltip>
  );
}

/** A point on the page, in the window's pixels (a pointer's clientX and clientY): where a note is shown on a drawing. */
export interface TipPoint {
  x: number;
  y: number;
}

/** A handle on one PointerTip: the page shows it at an element or a point, with what it is about, and hides it. */
export interface PointerTipHandle<About> {
  /**
   * Shows the note about `about` beside `at` (moving it there when it is shown already): an element, or a point of the
   * page's where there is no element to be beside (a photo in a canvas, under the pointer: `{ x: e.clientX, y: e.clientY }`).
   */
  show(about: About, at: Element | TipPoint): void;
  /** Hides the note. */
  hide(): void;
}

/** The handle usePointerTip makes: the library's controller, and the element or point the note is placed beside now. */
class PointerHandle<About> implements PointerTipHandle<About> {
  readonly controller: TooltipController<About> = createTooltipController<About>();
  at: Element | TipPoint | null = null;
  /** Where the note is placed: beside the element it was last shown at (read again as the library places it), or the point. */
  readonly anchor = {
    getBoundingClientRect: () => {
      const at = this.at;
      if (at === null) return new DOMRect();
      return at instanceof Element ? at.getBoundingClientRect() : new DOMRect(at.x, at.y, 0, 0);
    },
  };
  show(about: About, at: Element | TipPoint) {
    this.at = at;
    void this.controller.open({ payload: about });
  }
  hide() {
    if (this.controller.isOpen()) this.controller.close();
  }
}

/** A handle for one PointerTip, kept for the component's life. */
export function usePointerTip<About>(): PointerTipHandle<About> {
  const [handle] = useState(() => new PointerHandle<About>());
  return handle;
}

interface PointerTipProps<About> {
  handle: PointerTipHandle<About>;
  /** What the note says about what it is shown for. */
  children: (about: About) => ReactNode;
  /** The note's look, the page's, over the seam's. */
  className?: string;
  /** Which side of the element the note opens on ("top" unless said; "right" beside a column of icons); it flips when there is no room. */
  side?: "top" | "bottom" | "right";
  /** The gap between the element and the note, in pixels (6 unless said). */
  gap?: number;
}

/** One note shared by many places a pointer rests on, for the eye alone. See the file's top. */
export function PointerTip<About>({ handle, children, className, side = "top", gap = 6 }: PointerTipProps<About>): ReactNode {
  const own = handle as PointerHandle<About>;
  return (
    <Tooltip controller={own.controller}>
      <TooltipContent<About> data-part="tip" className={className} aria-hidden="true" side={side} sideOffset={gap} collisionPadding={8} anchor={own.anchor}>
        {(state) => (state.payload === undefined ? null : children(state.payload))}
      </TooltipContent>
    </Tooltip>
  );
}
