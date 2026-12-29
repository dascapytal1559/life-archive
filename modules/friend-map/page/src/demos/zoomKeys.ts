// The map views' zoom keys (Orbits.tsx, Orbits3D.tsx, City.tsx), one mapping for the three: + (or =) zooms in, - (or
// _) out, and 0 goes home, each only when the key is the page's (the seam's pageKey: never a key a field, a list, a
// layer over the page or a held modifier takes), the key then marked used.

import { pageKey } from "life-archive/sdk/page.ts";

/** What a zoom key does. */
type Zoom = "zoomIn" | "zoomOut" | "home";

const ZOOM_KEYS: Readonly<Record<string, Zoom>> = { "+": "zoomIn", "=": "zoomIn", "-": "zoomOut", _: "zoomOut", "0": "home" };

/** A `keydown` listener for the window: the view's own zoom for each of the zoom keys, when the key is the page's. */
export function zoomKeys(view: Readonly<Record<Zoom, () => void>>): (event: KeyboardEvent) => void {
  return (event) => {
    const key = pageKey(event);
    const zoom = key === null ? undefined : ZOOM_KEYS[key];
    if (zoom === undefined) return;
    view[zoom]();
    event.preventDefault();
  };
}
