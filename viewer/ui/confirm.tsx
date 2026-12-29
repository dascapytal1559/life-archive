// The seam's confirmation (docs/skins.md): a question over the page that must be answered before anything else, for a
// deed that cannot be undone (an activity deleted for good), on UI SDK's AlertDialog. Its props are this project's
// own, so another library can stand behind it and no page changes.
//
//   <Confirm
//     open={asking}
//     title={`Delete ${activity.title}?`}
//     text={<p>Every copy of it goes for good. It cannot be undone.</p>}
//     confirm="Delete for good"
//     working="Deleting…"
//     failure={(error) => `Not deleted: ${error.message}`}
//     onConfirm={() => deleteIt()}          // may return a Promise; a rejection is shown, the question stays
//     onClose={() => setAsking(false)}
//     focusAfter={() => document.querySelector<HTMLElement>(".ex-feed [tabindex='0']")}
//   />
//
// It is the WAI-ARIA alert dialog: named by its title, described by its text, the page behind inert. The focus starts
// on the way out (Cancel, the first of its two buttons), never on the deed, so Enter alone does nothing for good;
// Tab stays among its controls. Escape and Cancel ask to close; a press on the dimmed page does nothing. The deed's
// button runs `onConfirm`: while a Promise it returned is pending, that button says `working` and is aria-busy and
// aria-disabled (still focusable, so the focus is never dropped), Cancel is aria-disabled, and nothing but the page can
// close it (Escape, Cancel and a second press of the deed do nothing). Fulfilled, it asks to close; rejected, what went
// wrong is said in the dialog (an alert, so a screen reader hears it) and it stays open for another try or Cancel.
// When it closes, the focus goes back where it was before it opened; when that is gone (the deed took the page it was
// on away), to where the page says (`focusAfter`, read then). Taken off the page while open (the deed's page replaced),
// the same, once the page has settled.
//
// Parts: the panel `confirm` (or the page's name, and its className; data-confirm marks it whatever its name), its `confirm-title`, `confirm-text`, the page's
// own content under them, `confirm-failed`, `confirm-actions` holding `confirm-cancel` and `confirm-do` (the deed,
// `data-pending` while it runs); the dimmed page behind is the dialog's own `dialog-scrim`. Its look (confirm.css) is
// the seam's dialog and buttons over the tokens, the deed's button in `--c-out`; a page lays it out for its place.

import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@ui-sdk/react/alert-dialog";
import { useRef, useState, type ReactNode } from "react";
import { useFocusBack } from "./dialog.tsx";
import { feel, feelPress } from "./feel.ts";
import "./dialog.css";
import "./confirm.css";
import "./touch.ts";

interface Props {
  open: boolean;
  /** The question, which names it ("Delete Morning run?"). */
  title: ReactNode;
  /** What agreeing does, said under the title, which describes it: plain words, or blocks (paragraphs, a box naming the thing). */
  text: ReactNode;
  /** More of the page's own under the text (a note), not part of its description. */
  children?: ReactNode;
  /** The words on the deed's button ("Delete for good"). */
  confirm: string;
  /** The words on the way out ("Cancel" unless said). */
  cancel?: string;
  /** The words on the deed's button while it runs, which a screen reader also hears after a second ("Deleting…"). */
  working?: string;
  /** What is said when the deed fails, from what it was rejected with (its message unless said). */
  failure?: (error: Error) => ReactNode;
  /** The deed: run on a press of its button. A Promise it returns keeps the question open until it settles. */
  onConfirm: () => unknown;
  /** Asked to close: Cancel, Escape, or the deed done. */
  onClose: () => void;
  /** Where the focus goes when it closes and what had the focus before it opened is gone, read then. */
  focusAfter?: () => HTMLElement | null;
  /** The panel's part name, in place of "confirm". */
  part?: string;
  /** The panel's look, the page's, over the seam's. */
  className?: string;
}

/** What a deed was rejected with, as an Error. */
const asError = (reason: unknown): Error => (reason instanceof Error ? reason : new Error(String(reason)));

/** A question that must be answered before anything else, for a deed that cannot be undone. See the file's top. */
export function Confirm({ open, title, text, children, confirm, cancel = "Cancel", working, failure, onConfirm, onClose, focusAfter, part = "confirm", className }: Props): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  // Its own focus back (useFocusBack), first: the page's place when what opened it is gone (after same-item recovery).
  const finalFocus = useFocusBack(panel, focusAfter);
  const deed = async () => {
    feel("choose");
    setFailed(null);
    try {
      await onConfirm();
    } catch (error) {
      setFailed(asError(error));
      throw error;
    }
  };
  return (
    <AlertDialog
      open={open}
      pendingAnnouncement={working}
      onOpenChange={(next) => {
        if (next) return;
        setFailed(null);
        onClose();
      }}
    >
      <AlertDialogBackdrop data-part="dialog-scrim" />
      <AlertDialogContent ref={panel} data-part={part} data-confirm="" className={className} finalFocus={finalFocus}>
        {(state: { pending: boolean }) => (
          <>
            <AlertDialogTitle data-part="confirm-title">{title}</AlertDialogTitle>
            <AlertDialogDescription data-part="confirm-text" render={<div />}>
              {text}
            </AlertDialogDescription>
            {children}
            {failed && (
              <p data-part="confirm-failed" role="alert">
                {failure ? failure(failed) : failed.message}
              </p>
            )}
            <div data-part="confirm-actions">
              {/* First, so the focus starts here. Pending, the library refuses it; it says so and keeps the focus. */}
              <AlertDialogClose data-part="confirm-cancel" aria-disabled={state.pending || undefined} onPointerDown={state.pending ? undefined : feelPress}>
                {cancel}
              </AlertDialogClose>
              <AlertDialogClose data-part="confirm-do" value="confirm" action={deed} onPointerDown={state.pending ? undefined : feelPress}>
                {state.pending && working ? working : confirm}
              </AlertDialogClose>
            </div>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
