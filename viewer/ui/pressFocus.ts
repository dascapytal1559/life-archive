// The focus a pointer's press gives a thing, in every browser (the seam's Button, and a Tip's thing, which is UI SDK's
// own button): Safari gives a pressed button none of its own (Chrome does, as the pointer goes down), so a layer the
// press opens (a drawer, a note) has nothing to give the focus back to as it closes, and the next Tab starts from the
// page's top. The thing takes the focus itself, at the click, before the press acts, so what the press then focuses (a
// drawer's first field) still has it. Only at the click: taken as the pointer goes down, Safari drops it again (the
// Safari lane, docs/browsers.md). And only for a pointer's click (a count of clicks, `detail`): Enter in a form's text
// box clicks its submit button too, with none, and the focus stays in the box. A page that keeps the focus where it is
// by preventing the pointer's going down (a text box a button must not leave) keeps it there.
//
//   const press = usePressFocus();
//   <button onPointerDown={press.pointerDown} onMouseDown={press.mouseDown} onClick={(event) => { press.click(event); …the press… }} />

import { useRef, type MouseEvent, type PointerEvent } from "react";

/** The three handlers of one thing a pointer presses; `click` first in the thing's own click handler. */
export interface PressFocus {
  /** The pointer going down: what the page may prevent, to keep the focus where it is. */
  pointerDown(event: PointerEvent<HTMLElement>): void;
  /** The mouse going down, for a browser that sends it without a pointer event (its own prevention counts too). */
  mouseDown(event: MouseEvent<HTMLElement>): void;
  /** The click: gives the thing the focus, unless a pointer was not what clicked or the page kept the focus where it was. */
  click(event: MouseEvent<HTMLElement>): void;
}

/** The handlers for one thing, kept for the component's life. */
export function usePressFocus(): PressFocus {
  const down = useRef<Event | null>(null);
  const handlers = useRef<PressFocus | null>(null);
  handlers.current ??= {
    pointerDown(event) {
      down.current = event.nativeEvent;
    },
    mouseDown(event) {
      if (down.current?.defaultPrevented !== true) down.current = event.nativeEvent;
    },
    click(event) {
      const kept = down.current?.defaultPrevented === true;
      down.current = null;
      const thing = event.currentTarget;
      if (event.detail > 0 && !kept && document.activeElement !== thing) thing.focus({ preventScroll: true });
    },
  };
  return handlers.current;
}
