// The seam's strip (docs/skins.md): a row that scrolls sideways when it is longer than its box (a page's tabs on a
// phone, a row of chips), without a scrollbar and without hiding that there is more. Its edge fades where more lies
// that way; with a mouse, a button there scrolls on a page of it; and the keyboard's focus is never left under either.
// It is behaviour and the three things it draws (the fades and the two buttons): what is in the row, its keys and its
// roles are the row's own (the seam's Links, a toolbar).
//
// Parts: the group (`strip`, or the name the page gives it; data-slot marks it whatever its name), the scroller in it
// (`strip-view`), and a `strip-step` at each end (data-side="start" | "end"), each holding its `strip-step-face`.
// States are attributes: data-more-start and data-more-end on the group (more lies that way), data-more on a step
// (it can scroll on). The look is strip.css's, over the skin's feel tokens.
//
// The buttons are a pointer's alone. They take no focus and say nothing to a screen reader: a key moves along the row
// itself, which scrolls with the focus. One that has scrolled as far as it goes stays under the pointer, faint and
// spent, until the pointer leaves it, so a press meant for it never lands on what lies beneath (strip.css).

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { feel } from "./feel.ts";
import "./strip.css";

interface Props {
  /** The row: one element, as long as it likes. */
  children: ReactNode;
  /** The group's part name, in place of "strip". */
  part?: string;
  /**
   * What is current in the row (a page's key). The row's current element (the one saying so: aria-current,
   * aria-selected or aria-checked) is put at the middle of the box as the row is first drawn, and brought into sight,
   * clear of the fades and the buttons, each time this changes.
   */
  reveal?: string;
}

/** The row's current element, by what it says of itself. */
const CURRENT = '[aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-checked="true"]';
/** How close to an end still counts as at it (a scroll position is a fraction on some screens). */
const AT_END = 1;
/** The least a button scrolls, however narrow the box. */
const LEAST_STEP = 64;

/** Whether the device asks for no motion. */
const still = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** A length a stylesheet gave `el` (scroll-padding), in px; 0 when it is not a length. */
const px = (text: string) => (Number.isFinite(parseFloat(text)) ? parseFloat(text) : 0);

/** How far a button scrolls a box `width` wide that keeps `clear` free at each end: what shows, so the last one seen leads. */
export const stepOf = (width: number, clear: number) => Math.max(LEAST_STEP, width - 2 * clear);

/** Which ways more lies, for a box scrolled `along` from its row's start (px, whichever way the text runs), `width` wide, over a row `length` long. */
export const moreOf = (along: number, width: number, length: number) => ({ start: along > AT_END, end: along < length - width - AT_END });

/** Whether the row runs right to left: its start is then on the right, and scrolling towards its end goes left. */
const rtl = (box: HTMLElement) => getComputedStyle(box).direction === "rtl";

/** How far `box` is scrolled from its row's start: its scrollLeft, which runs from 0 down to negative in right-to-left text. */
const alongOf = (box: HTMLElement) => (rtl(box) ? -box.scrollLeft : box.scrollLeft);

/**
 * How far a box spanning `box` must scroll (px, signed) for a thing spanning `el` to sit `clear` of both its ends:
 * nothing when it already does, and the nearer end when it cannot fit.
 */
export function shiftOf(box: { left: number; right: number }, el: { left: number; right: number }, clear: number): number {
  if (el.left < box.left + clear) return el.left - (box.left + clear);
  if (el.right > box.right - clear) return el.right - (box.right - clear);
  return 0;
}

/**
 * Scrolls `box` sideways, and only sideways, as far as it takes for `el` to sit clear of the fades and the buttons
 * (the box's scroll-padding says how far that is); not at all when it already does. The page is never scrolled.
 */
function bring(box: HTMLElement, el: HTMLElement) {
  const shift = shiftOf(box.getBoundingClientRect(), el.getBoundingClientRect(), px(getComputedStyle(box).scrollPaddingInlineStart));
  if (Math.abs(shift) >= 1) box.scrollBy({ left: shift, behavior: still() ? "instant" : "smooth" });
}

/** A row that scrolls sideways when it outgrows its box: its edges fade where there is more, and a mouse gets a button there. */
export function Strip({ children, part = "strip", reveal }: Props): ReactNode {
  const view = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ start: false, end: false, rtl: false });

  const measure = useCallback(() => {
    const box = view.current;
    if (!box) return;
    const next = { ...moreOf(alongOf(box), box.clientWidth, box.scrollWidth), rtl: rtl(box) };
    setMore((was) => (was.start === next.start && was.end === next.end && was.rtl === next.rtl ? was : next));
  }, []);

  // As the box or the row changes size, and as it scrolls.
  useLayoutEffect(() => {
    const box = view.current;
    if (!box) return;
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    for (const child of box.children) watch.observe(child);
    box.addEventListener("scroll", measure, { passive: true });
    return () => {
      watch.disconnect();
      box.removeEventListener("scroll", measure);
    };
  }, [measure]);

  // The current one in sight: at the middle of the box as the row is first drawn; after that, when it changes, moved
  // only as far as it takes to clear the fades and the buttons, so a tab just pressed stays under the pointer.
  const revealed = useRef<string | undefined>(undefined);
  useEffect(() => {
    const box = view.current;
    const current = box?.querySelector<HTMLElement>(CURRENT);
    const first = revealed.current === undefined;
    revealed.current = reveal ?? "";
    if (!box || !current) return;
    if (!first) return bring(box, current);
    const left = current.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
    box.scrollTo({ left: left - (box.clientWidth - current.offsetWidth) / 2, behavior: "instant" });
  }, [reveal]);

  // The focus brought clear of the fades and the buttons.
  const focused = (target: EventTarget) => {
    if (view.current && target instanceof HTMLElement && target !== view.current) bring(view.current, target);
  };

  const step = (side: "start" | "end", event: MouseEvent) => {
    const box = view.current;
    if (!box) return;
    if (!more[side]) return void feel("edge", event.nativeEvent);
    feel("step", event.nativeEvent);
    const clear = px(getComputedStyle(box).scrollPaddingInlineStart);
    const on = (side === "start" ? -1 : 1) * (rtl(box) ? -1 : 1);
    box.scrollBy({ left: on * stepOf(box.clientWidth, clear), behavior: still() ? "instant" : "smooth" });
  };

  const button = (side: "start" | "end") => (
    <div
      data-part="strip-step"
      data-side={side}
      data-more={more[side] ? "" : undefined}
      aria-hidden="true"
      // A press on it takes no focus from the row.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => step(side, event)}
    >
      <span data-part="strip-step-face">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d={(side === "start") !== more.rtl ? "M10 3.5 5.5 8l4.5 4.5" : "M6 3.5 10.5 8 6 12.5"} />
        </svg>
      </span>
    </div>
  );

  return (
    <div data-part={part} data-slot="strip" data-more-start={more.start ? "" : undefined} data-more-end={more.end ? "" : undefined}>
      <div ref={view} data-part="strip-view" onFocus={(event) => focused(event.target)}>
        {children}
      </div>
      {button("start")}
      {button("end")}
    </div>
  );
}
