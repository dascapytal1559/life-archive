// The seam's resize handle as rules (docs/skins.md; resize.tsx draws it): where a size lands, in pixels, from a drag
// and from a key. A size is held between a least and a most, and, for a pane that may fold down to a strip (the rail's
// icons), may drop below its least to a size of its own: a drag past half the way there lands on it, and the keys
// step down to it from the least and back up from it to the least.

/** The sizes a pane may take, in pixels: `min` to `max`, and `folded` below them when it may fold. */
export interface ResizeBounds {
  min: number;
  max: number;
  /** The size it folds to, below `min` (the rail's icons alone); left out, it never folds. */
  folded?: number;
}

/** How far the arrow keys move a handle, in pixels: alone, and with Shift. Retiring from the SDK (5.2.0): nothing passes steps. */
export interface ResizeSteps {
  step: number;
  large: number;
}

const STEPS: ResizeSteps = { step: 16, large: 64 };

const clamp = (size: number, bounds: ResizeBounds) => Math.min(bounds.max, Math.max(bounds.min, size));

/** Where a drag that would make the pane `raw` pixels wide lands: folded past half the way to its fold, else held to its bounds. */
export function fitSize(raw: number, bounds: ResizeBounds): number {
  if (bounds.folded !== undefined && raw < (bounds.folded + bounds.min) / 2) return bounds.folded;
  return Math.round(clamp(raw, bounds));
}

/**
 * Where a key moves a pane of `size` on a handle at its trailing edge (→ wider, ← narrower; Shift a large step), Home
 * to its least (folded, when it folds), End to its most, and Enter folding it or giving back `open`, the size it had
 * before it folded. Undefined for a key that is not the handle's; the size itself where the key is the handle's but
 * moves nothing (→ at the most).
 */
export function keySize(event: Pick<KeyboardEvent, "key" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">, size: number, open: number, bounds: ResizeBounds): number | undefined {
  if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
  const folded = bounds.folded;
  const by = event.shiftKey ? STEPS.large : STEPS.step;
  switch (event.key) {
    case "ArrowRight":
      return size === folded ? bounds.min : clamp(size + by, bounds);
    case "ArrowLeft":
      return size === folded ? size : size > bounds.min ? clamp(size - by, bounds) : (folded ?? size);
    case "Home":
      return folded ?? bounds.min;
    case "End":
      return bounds.max;
    case "Enter":
      return folded === undefined ? undefined : size === folded ? clamp(open, bounds) : folded;
    default:
      return undefined;
  }
}
