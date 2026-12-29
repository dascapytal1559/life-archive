// The chart's notes (UsageChartNotes.tsx), placed and laid out as T3 Code's are (its packages/client-runtime/src/
// usageAnnotations.ts): a note shows when the chart has its day, as a chip hung under the dates on a line from its
// day's place on the zero line, centred under its day where that fits in the plot, in the first row where it clears
// the chips already there. Whether they show is kept on this device alone (localStorage, under NOTES_KEY), as T3 keeps
// it per browser; they show unless switched off.

import type { UsageAnnotation } from "../wire.ts";

/** A note on a day the chart has, by that day's place in it. */
export interface PlacedNote {
  readonly note: UsageAnnotation;
  readonly index: number;
}

/** The notes whose day the chart has, oldest first. */
export function placeNotes(notes: readonly UsageAnnotation[], days: readonly string[]): PlacedNote[] {
  return notes.flatMap((note) => {
    const index = days.indexOf(note.date);
    return index === -1 ? [] : [{ note, index }];
  });
}

/** Where a chip goes: its left edge and its row under the chart (from 0), and its day's centre, px across the plot. */
export interface ChipPlace {
  readonly left: number;
  readonly row: number;
  readonly x: number;
}

const CHIP_GAP = 6;

/** The chips laid out across a plot `plotWidth` wide of `dayCount` days, each `width` wide at its day `index` (see the top). */
export function layoutChips(chips: ReadonlyArray<{ index: number; width: number }>, dayCount: number, plotWidth: number): ChipPlace[] {
  const step = plotWidth / Math.max(1, dayCount);
  const rows: Array<Array<{ left: number; right: number }>> = [];
  return chips.map(({ index, width }) => {
    const x = (index + 0.5) * step;
    const left = Math.min(Math.max(0, x - width / 2), Math.max(0, plotWidth - width));
    const clear = (row: ReadonlyArray<{ left: number; right: number }>) => row.every((other) => left >= other.right + CHIP_GAP || left + width + CHIP_GAP <= other.left);
    let row = rows.findIndex(clear);
    if (row === -1) row = rows.push([]) - 1;
    rows[row]!.push({ left, right: left + width });
    return { left, row, x };
  });
}

/** The localStorage key that holds whether the chart's notes are switched off. */
export const NOTES_KEY = "life-archive.ai-usage.notes";

/** Whether the notes show, as kept on this device: unless switched off. */
export function notesShownKept(): boolean {
  try {
    return localStorage.getItem(NOTES_KEY) !== "hidden";
  } catch {
    return true;
  }
}

/** Keeps on this device whether the notes show; where it cannot, the page still switches them. */
export function keepNotesShown(shown: boolean): void {
  try {
    if (shown) localStorage.removeItem(NOTES_KEY);
    else localStorage.setItem(NOTES_KEY, "hidden");
  } catch {
    // Not kept.
  }
}
