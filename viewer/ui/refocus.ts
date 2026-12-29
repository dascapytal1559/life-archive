// The seam's focus handed on (docs/skins.md): for a control that its own press takes off the page or disables (a ✕
// that removes its own row, a "next" that is disabled at the end, an Undo replaced by a note), so the focus is never
// dropped on nothing. The browser leaves it on the page's body when the focused control goes, and a screen reader or
// the keyboard starts again from the top.
//
//   const refocus = useRefocus();
//   <button onClick={(event) => {
//     refocus.after(() => list.current?.querySelector("button") ?? addButton.current, event.currentTarget);
//     remove(tag);
//   }}>✕</button>
//
// `after` is said just before the change: once the page has settled (each time the component holding the hook is drawn
// again, and the frame after the call), if the control pressed is gone, disabled or hidden and the focus is on
// nothing or still on it, the focus goes to what `where` returns then (read then, so it may name what the change drew).
// While the control can still hold the focus (a "next" not yet at the end), it waits, and should the change drop the
// focus it had (a row moved: the browser takes the focus off an element it moves), gives it back, unscrolled, and lets
// go; once the person moves the focus elsewhere, presses a key or the pointer anywhere but on the control, turns the
// wheel, or leaves the page (its window loses the focus, to a frame's parent too, or the page is hidden), it lets go.
// `where` finding nothing yet, or nothing that can hold the focus (an answer still awaited), is waited for too. The
// focus it gives never scrolls the page.
//
// `move` hands the reading on where a press has the focus go (Show older: the first of the older rows; Undo: its row's
// link): once `where` finds an element, the focus goes there, if it is still on the control pressed or on nothing.
//
// Pass the control pressed (event.currentTarget) as `from`: a pointer's press does not focus a button in every browser
// (Safari), so what has the focus then is no sign of it. Left out, it is what has the focus when the call is made.
// The hook is the library's focus recovery made the page's (UI SDK's core.md, "Focus Recovery", recovers a container's
// own items; these are any control's): it holds through React's StrictMode, its handle the same for the component's life.

import { useEffect, useLayoutEffect, useState } from "react";

/** Where the focus goes, read when it does: an element of the page's, or nothing yet. */
type Where = () => HTMLElement | null | undefined;

/** A handle on the focus for one component: what to do once a press has changed the page. See the file's top. */
export interface Refocus {
  /** Said before a change that may take `from` off the page or disable it: the focus goes to `where` if it would be left on nothing. */
  after(where: Where, from?: Element | null): void;
  /** Said before a change that hands the reading on: the focus goes to `where` once it is there, unless the person moved it. */
  move(where: Where, from?: Element | null): void;
}

/** A focus to hand on: where to, the control pressed, whether that had the focus then, and whether it is a `move`. */
type Wanted = { where: Where; from: Element | null; held: boolean; move: boolean };

/** The element with the focus now, unless that is no element (the page's body). */
const focusedNow = (): Element | null => {
  const active = document.activeElement;
  return active !== null && active !== document.body ? active : null;
};

/** Whether a control can still hold the focus: on the page, not disabled, and drawn. */
const canHold = (element: Element): boolean =>
  element.isConnected && !element.matches(":disabled") && (typeof element.checkVisibility !== "function" || element.checkVisibility());

class Handle implements Refocus {
  private wanted: Wanted | null = null;

  /** The person's own press, of a key or the pointer, anywhere but on the control pressed: the focus is theirs. */
  private readonly theirs = (event: Event) => {
    const from = this.wanted?.from;
    if (!(from && event.target instanceof Node && from.contains(event.target))) this.release();
  };

  /** The person turning the wheel, or the page losing the focus or being hidden: the focus is theirs. */
  private readonly away = (event: Event) => {
    if (event.type !== "blur" || event.target === event.currentTarget) this.release();
  };

  after(where: Where, from: Element | null = focusedNow()) {
    this.wait({ where, from, move: false });
  }

  move(where: Where, from: Element | null = focusedNow()) {
    this.wait({ where, from, move: true });
  }

  private wait(wanted: Omit<Wanted, "held">) {
    this.release();
    this.wanted = { ...wanted, held: wanted.from !== null && wanted.from === focusedNow() };
    document.addEventListener("pointerdown", this.theirs, true);
    document.addEventListener("keydown", this.theirs, true);
    document.addEventListener("wheel", this.away, { capture: true, passive: true });
    document.addEventListener("visibilitychange", this.away);
    window.addEventListener("blur", this.away);
    requestAnimationFrame(() => this.settle());
  }

  /** Lets go of what was waited for. */
  release() {
    this.wanted = null;
    document.removeEventListener("pointerdown", this.theirs, true);
    document.removeEventListener("keydown", this.theirs, true);
    document.removeEventListener("wheel", this.away, { capture: true });
    document.removeEventListener("visibilitychange", this.away);
    window.removeEventListener("blur", this.away);
  }

  /** Once the page has settled: hands the focus on if it is time, lets go if the person moved it. */
  settle() {
    const wanted = this.wanted;
    if (wanted === null || !document.hasFocus()) return;
    const active = focusedNow();
    // The person moved the focus elsewhere: it is theirs.
    if (active !== null && active !== wanted.from) {
      this.release();
      return;
    }
    // The control pressed can still hold the focus: given back to it if the change dropped it, else nothing was dropped (yet).
    if (!wanted.move && wanted.from !== null && canHold(wanted.from)) {
      if (active !== null || !wanted.held) return;
      this.release();
      (wanted.from as HTMLElement).focus({ preventScroll: true });
      return;
    }
    const target = wanted.where();
    if (!target || !canHold(target)) return;
    this.release();
    if (target !== active) target.focus({ preventScroll: true });
  }
}

/** A handle on the focus for this component, the same for its life. See the file's top. */
export function useRefocus(): Refocus {
  const [handle] = useState(() => new Handle());
  // Each time the component is drawn again, the page may have settled into what was waited for.
  useLayoutEffect(() => {
    handle.settle();
  });
  useEffect(() => () => handle.release(), [handle]);
  return handle;
}
