// What the field editors share (FieldEditor.tsx, FieldInputs.tsx, FieldPickers.tsx): their keys (Enter saves, Escape
// puts back), saving as the focus leaves, and the values a field offers as it is typed in.

import { useEffect, useState, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { fetchOptions } from "./api.ts";
import type { EditField, EditOption } from "./editWire.ts";

/**
 * A native control's keys: Escape cancels, Enter saves (but in a note with Shift), and neither goes further (a cell's
 * row, the drawer). The seam's controls with a list say which keys are theirs and call `onEnter` and `onEscape` only
 * for the rest.
 */
export function keys(onSave: (() => void) | undefined, onCancel: (() => void) | undefined, multiline = false) {
  return (event: KeyboardEvent) => {
    if (event.key === "Escape" && onCancel) {
      event.stopPropagation();
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && onSave && !(multiline && event.shiftKey)) {
      event.stopPropagation();
      event.preventDefault();
      onSave();
    }
  };
}

/** Saves when the focus leaves `box` for somewhere outside it (a click elsewhere), as Enter does. */
export function onLeave(box: RefObject<HTMLElement | null>, save: () => void) {
  return (event: FocusEvent) => {
    if (box.current && event.relatedTarget instanceof Node && box.current.contains(event.relatedTarget)) return;
    save();
  };
}

/** The values a `text` or `tags` field offers (the locations in use, the tags) holding `query`, as it is typed; none for a field that offers none. */
export function useOffered(kind: string, field: EditField, query: string): EditOption[] {
  const [options, setOptions] = useState<EditOption[]>([]);
  useEffect(() => {
    if (!field.suggests) return setOptions([]);
    const abort = new AbortController();
    fetchOptions(kind, field.key, query, abort.signal).then((answer) => setOptions(answer.options), () => undefined);
    return () => abort.abort();
  }, [kind, field.key, field.suggests, query]);
  return options;
}
