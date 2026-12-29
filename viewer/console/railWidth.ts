// The rail's width on a desk (Console.tsx): the captain drags its edge (the seam's resize handle) between its icons
// alone and a wide rail, and this device keeps where he left it. The widths are pixels of the whole rail, its border
// included, which is what the console's grid gives its first column (console.css's --console-rail).

import { fitSize, type ResizeBounds } from "../ui/resize.ts";

/** Where this device keeps the rail's width (a number of pixels; nothing kept, the rail's own). */
export const RAIL_WIDTH_KEY = "life-archive.console.rail-width";

/**
 * The rail's own width (console.css's, before he moved it); its least with its words; its most; and its icons alone:
 * its two 14px sides, a row's 10px insets round the 20px icon column, and its 1px border, so every icon keeps its
 * centre where it is at any width.
 */
export const RAIL_WIDTH = { own: 256, min: 184, max: 400, icons: 14 + 10 + 20 + 10 + 14 + 1 } as const;

export const RAIL_BOUNDS: ResizeBounds = { min: RAIL_WIDTH.min, max: RAIL_WIDTH.max, folded: RAIL_WIDTH.icons };

/** Whether a rail this wide shows its icons alone. */
export const iconsOnly = (width: number) => width === RAIL_WIDTH.icons;

/** The width kept on this device (`kept`, as stored), held to the rail's bounds as a drag is (resize.ts's fitSize); its own when none is kept or it is not a width. */
export function railWidthOf(kept: string | null): number {
  if (kept === null || !/^\d+$/.test(kept.trim())) return RAIL_WIDTH.own;
  return fitSize(Number(kept), RAIL_BOUNDS);
}

/** What to keep for `width`: nothing for the rail's own width (so a later change to it reaches this device too). */
export const railWidthToStore = (width: number): string | null => (width === RAIL_WIDTH.own ? null : String(width));

/** What a screen reader says of the rail's width. */
export const railWidthText = (width: number) => (iconsOnly(width) ? "Icons only" : `${width} pixels`);
