// The seam's sheet (docs/skins.md): a panel at the page's side, or rising from its foot, with its heading and ✕, on UI
// SDK's Dialog set non-modal: the page beside it stays usable, the focus moves into it as it opens and back to where it
// was as it closes, and Escape (the focus inside it) asks it to close, after any popup opened from inside it has
// closed on its own. Not on UI SDK's Drawer, whose slide is a spring written in JavaScript that a skin cannot pace or
// still: the sheet's place, size and motion are its stylesheet's, `side` naming the edge as an attribute. Its props are
// this project's own, so another library can stand behind it and no page changes.

import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFocusBack } from "./dialog.tsx";
import "./sheet.css";
import "./touch.ts";

/**
 * The ✕, drawn rather than written, as the console's `close` icon is (viewer/console/icons.tsx's path; the seam imports
 * nothing of a page's, so it is drawn here): a written ✕ sits where the page's reset of its buttons puts text (the
 * calendar's sets them flush left), and its font's side bearings put it off centre even when centred, where a drawing
 * is a box the button centres. No text either, so a screen reader names the button by its label alone.
 */
const CROSS = (
  <svg data-part="sheet-close-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** The widths at which a sheet comes from the foot of the screen rather than its side: a phone's (viewer.css's, as it was). */
const FROM_THE_FOOT = "(max-width: 560px)";

/** The edge a sheet comes from at the screen's width now (FROM_THE_FOOT), following it as it changes. */
export function useSheetSide(): "right" | "bottom" {
  const query = typeof matchMedia === "function" ? matchMedia(FROM_THE_FOOT) : null;
  const [foot, setFoot] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const change = () => setFoot(query.matches);
    change();
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return foot ? "bottom" : "right";
}

/**
 * A sheet: a panel at the page's side, or rising from its foot, that the page stays usable beside (it is not modal: a
 * press on the page behind does not close it, and the page can be used while it is open).
 */
export function Sheet({
  open,
  title,
  side,
  onClose,
  holdEscape,
  closeLabel = "Close",
  part = "sheet",
  children,
}: {
  /** Whether it is open. It stays on the page while it leaves, for a skin that gives it motion. */
  open: boolean;
  /** Names it, and is its heading ("Call"). */
  title: string;
  /** Where it comes from: the page's right side, or its foot (a phone). */
  side: "right" | "bottom";
  /** Asked to close: its ✕, or Escape (unless held). */
  onClose: () => void;
  /**
   * Asked when the sheet hears an Escape: true, and the sheet stays open on it (the key was something inside's: an
   * open editor's, which put its value back). A function, not a flag, because by the time the sheet hears the key the
   * editor has heard it and gone; `viewer/editing.ts`'s `held` is one.
   */
  holdEscape?: () => boolean;
  /** The ✕'s words for a screen reader; "Close" without. */
  closeLabel?: string;
  /** Its part's name, in place of "sheet" (the drawer: "drawer"); its header, title, ✕ and body keep theirs. */
  part?: string;
  children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  const back = useFocusBack(panel);
  return (
    <Dialog
      open={open}
      modal={false}
      closeOnOutsidePress={false}
      onOpenChange={(next, details) => {
        if (next) return;
        if (details.reason === "escape-key" && holdEscape?.()) return details.cancel();
        onClose();
      }}
    >
      <DialogContent
        ref={panel}
        data-part={part}
        data-sheet=""
        data-side={side}
        // The sheet itself takes the focus as it opens, so a screen reader names it and reads on from its top, and Tab
        // goes on to its ✕ and its fields; unless what it holds has put the focus in it already (Add, on its first field).
        initialFocus={() => (panel.current?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : panel.current)}
        finalFocus={back}
      >
        <header data-part="sheet-header">
          <DialogTitle data-part="sheet-title">{title}</DialogTitle>
          <DialogClose data-part="sheet-close" aria-label={closeLabel}>
            {CROSS}
          </DialogClose>
        </header>
        <div data-part="sheet-body">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
