// The Journal page's two folding panes on a desk: the days (the list beside the day) and the side pane (its outline,
// sources and edits). Each folds out of the way on its own, from its button in the day's bar, and the day takes the
// width. Which are folded is kept on this device alone (localStorage, under PANES_KEY, as the look is), not in the
// address; both start open. A phone keeps its own layout and folds neither.

import { useCallback, useState } from "react";

/** The localStorage key that holds which panes are folded. */
export const PANES_KEY = "life-archive.journal.folded";

export type Pane = "days" | "side";
export type Folded = Readonly<Record<Pane, boolean>>;

const OPEN: Folded = { days: false, side: false };

/** The folded panes `stored` says: none for nothing stored or anything else than what foldedText wrote. */
export function foldedOf(stored: string | null): Folded {
  try {
    const value: unknown = JSON.parse(stored ?? "{}");
    if (!value || typeof value !== "object") return OPEN;
    const { days, side } = value as Record<string, unknown>;
    return { days: days === true, side: side === true };
  } catch {
    return OPEN;
  }
}

/** What is stored for `folded`. */
export const foldedText = (folded: Folded): string => JSON.stringify(folded);

function stored(): string | null {
  try {
    return localStorage.getItem(PANES_KEY);
  } catch {
    return null;
  }
}

/** Which panes are folded, as kept on this device, and a fold or unfold of one (`to`, else the other way), kept there too. */
export function useFolded(): [Folded, (pane: Pane, to?: boolean) => void] {
  const [folded, setFolded] = useState(() => foldedOf(stored()));
  const toggle = useCallback((pane: Pane, to?: boolean) => {
    setFolded((was) => {
      if (to === was[pane]) return was;
      const next = { ...was, [pane]: to ?? !was[pane] };
      try {
        localStorage.setItem(PANES_KEY, foldedText(next));
      } catch {
        // Not kept; the page still folds.
      }
      return next;
    });
  }, []);
  return [folded, toggle];
}
