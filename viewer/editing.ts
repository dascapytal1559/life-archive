// An editor open inside a place that closes on Escape (the row drawer): Escape is the editor's first (it puts the
// value back), and the place stays open on it. The place provides EditorsContext around what it holds and asks
// `held()` when it hears an Escape; each open editor reports itself (useEditorOpen). None marks the key as used, and
// by the time the place hears the Escape the editor has heard it and gone, so whether one was open is noted as the key
// comes down, before anything inside the page hears it.

import { createContext, use, useCallback, useEffect, useRef } from "react";

/** How an open editor tells the place it is in: the provider's value, a place's `report`. */
export const EditorsContext = createContext<((open: boolean) => void) | null>(null);

/**
 * For the place: `report` is the value to provide around what it holds, and `held()` says whether an editor was open
 * inside it when the key now being handled came down.
 */
export function useEditors(): { report: (open: boolean) => void; held: () => boolean } {
  const open = useRef(0);
  const atKeyDown = useRef(false);
  const report = useCallback((isOpen: boolean) => {
    open.current = Math.max(0, open.current + (isOpen ? 1 : -1));
  }, []);
  useEffect(() => {
    const note = () => {
      atKeyDown.current = open.current > 0;
    };
    window.addEventListener("keydown", note, true);
    return () => window.removeEventListener("keydown", note, true);
  }, []);
  const held = useCallback(() => atKeyDown.current, []);
  return { report, held };
}

/** For an editor: it is open for as long as it is drawn. Outside any such place, it tells no one. */
export function useEditorOpen(): void {
  const report = use(EditorsContext);
  useEffect(() => {
    if (!report) return;
    report(true);
    return () => report(false);
  }, [report]);
}
