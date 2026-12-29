// The life archive's mark: a rounded square with a smaller rounded square cut out of its middle. This is its one
// drawing. The console draws it in the page (Console.tsx: the frame in the text's colour, the middle left open so the
// ground shows through, in either look), and tools/appIcon.ts draws the browser's and the home screen's icons from it
// (the frame black, the middle pure white, as those have no ground of their own to show).
// Plain data, no React, so the tool reads it as the console does.

/** The mark's box, its outer corners' radius, how far in from each edge its middle starts, and the middle's corners' radius. */
export const MARK = { size: 20, radius: 6, inset: 6, innerRadius: 2 } as const;

/** A rounded rectangle as one closed subpath, clockwise from the top edge's left end. */
function roundedRect(x: number, y: number, width: number, height: number, r: number): string {
  if (r === 0) return `M${x} ${y}h${width}v${height}h${-width}z`;
  const arc = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return `M${x + r} ${y}h${width - 2 * r}${arc(r, r)}v${height - 2 * r}${arc(-r, r)}h${-(width - 2 * r)}${arc(-r, -r)}v${-(height - 2 * r)}${arc(r, -r)}z`;
}

/** The frame's outline (outer square, square corners when `fullBleed`) and the middle's, in MARK's box. */
export function markPaths(fullBleed = false): { outer: string; inner: string } {
  const { size, radius, inset, innerRadius } = MARK;
  return {
    outer: roundedRect(0, 0, size, size, fullBleed ? 0 : radius),
    inner: roundedRect(inset, inset, size - 2 * inset, size - 2 * inset, innerRadius),
  };
}
