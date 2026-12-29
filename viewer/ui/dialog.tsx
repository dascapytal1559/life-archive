// The seam's dialog (docs/skins.md): a panel over the page, which cannot be used until it closes, on UI SDK's Dialog
// (modal). The library keeps the focus inside, closes it on Escape (the topmost layer first), on a press on the dimmed
// page only when a page asks for that, and puts the focus back.
// Its props are this project's own, so another library can stand behind it and no page changes. The page draws what is
// in it (its header, its ✕); the dimmed page behind is the `dialog-scrim` part. useFocusBack is the sheet's too.

import { Dialog as UiDialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { rememberFocusBack, resolveFocusBack, type RememberedFocus } from "./focusBack.ts";
import "./dialog.css";

/** The element with the focus now, unless that is no element (the page's body). */
const focusedNow = (): HTMLElement | null => {
  if (typeof document === "undefined") return null; // drawn on a server: no page, so no focus
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
};

/**
 * Where the focus goes back to when a dialog of the seam closes (`content` is its panel): what had the focus before it
 * opened, or the last thing on the page the focus went to since (beside a sheet: another row clicked), a popup that is
 * not the dialog's own aside. When that element was redrawn or removed while the layer was open, falls back through
 * its seam container's recovery (same logical item first, else a sensible neighbour), `fallback` (Confirm's
 * `focusAfter`), and then a tabbable control in its closest still-connected ancestor, so focus is never left on
 * nothing. UI SDK puts it back there itself, whether the dialog closes or the page takes it off the page while it is
 * open (a drawer drawn only while a row is open), as finalFocus says.
 */
export function useFocusBack(content: RefObject<HTMLElement | null>, fallback?: () => HTMLElement | null): () => HTMLElement | null {
  const [first] = useState<RememberedFocus | null>(() => rememberFocusBack(focusedNow()));
  const back = useRef(first);
  const after = useRef(fallback);
  after.current = fallback;
  useLayoutEffect(() => {
    const moved = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const panel = content.current;
      if (panel?.contains(target)) return;
      // A popup's option is no place to come back to, unless the popup holds this dialog (a sheet holding a conversation).
      const popup = target.closest("[popover]");
      if (popup && !(panel && popup.contains(panel))) return;
      back.current = rememberFocusBack(target);
    };
    document.addEventListener("focusin", moved);
    return () => document.removeEventListener("focusin", moved);
  }, [content]);
  return () => resolveFocusBack(back.current, content.current, () => after.current?.() ?? null);
}

/** A dialog over the page: the page behind it cannot be used until it closes; the focus is kept inside it, and put back where it was when it closes. Escape and its ✕ ask to close, and a press on the dimmed page when asked for. */
export function Dialog({
  open,
  label,
  onClose,
  closeOnOutsidePress = false,
  part = "dialog",
  children,
}: {
  open: boolean;
  /** Names it for a screen reader (a conversation's title). */
  label: string;
  /** Asked to close: Escape, a press on the dimmed page when closeOnOutsidePress (the page's own ✕ calls it too). */
  onClose: () => void;
  /**
   * Whether a press on the dimmed page asks it to close, as a quick pick does (Jump to). Off by default: a long read
   * (a conversation) is not lost to a stray tap.
   */
  closeOnOutsidePress?: boolean;
  /** Its part's name, in place of "dialog". */
  part?: string;
  /** Its own header and body: the page draws them (and its ✕, which calls onClose). */
  children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  const back = useFocusBack(panel);
  return (
    <UiDialog open={open} modal closeOnOutsidePress={closeOnOutsidePress} onOpenChange={(next) => next || onClose()}>
      <DialogBackdrop data-part="dialog-scrim" />
      {/* The focus goes to its first control (the page's ✕). */}
      <DialogContent ref={panel} data-part={part} data-dialog="" aria-label={label} initialFocus="auto" finalFocus={back}>
        {children}
      </DialogContent>
    </UiDialog>
  );
}
