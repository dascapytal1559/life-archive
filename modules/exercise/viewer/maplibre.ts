// The painter that draws the feed's thumbnails: one map, off the page, that paints each thumbnail's view in turn and
// keeps it as a picture, since a page of live maps would need a WebGL context each and browsers allow only a handful.
// MapLibre itself is the core's (sdk/viewer.ts's loadMapLibre), loaded the first time a map is drawn.
//
// The painter's map sits off the page, outside the skin's root, so it reads no token: each thumbnail reads the
// basemap's palette at its own box and hands it in, and a still is remembered by that palette, so one painted for one
// look or skin is never shown in another.

import { loadMapLibre, mapPaletteKey, type MapPalette } from "life-archive/sdk/viewer.ts";
import { mapStyle } from "./mapStyle.ts";

/** A thumbnail to paint: which map in which colours, at what size in CSS pixels, centred where at what zoom. */
export interface Still {
  region: string;
  maxZoom: number;
  palette: MapPalette;
  width: number;
  height: number;
  center: [number, number];
  zoom: number;
}

/** Each still painted (an object URL of its picture), by what it shows; kept while the page is open. */
const painted = new Map<string, Promise<string>>();
/** Stills are painted one at a time, in the order asked. */
let queue: Promise<unknown> = Promise.resolve();
let painter: { map: import("maplibre-gl").Map; box: HTMLDivElement; style: string } | null = null;

/** How long a still may take to paint before it is given up on (its tiles not answering, say). */
const PAINT_MS = 10_000;

/** What a still is remembered by: the map, its palette, its size, its view and the screen's pixel ratio. */
export const stillKey = (still: Still, ratio: number): string =>
  JSON.stringify([still.region, mapPaletteKey(still.palette), Math.round(still.width), Math.round(still.height), still.center.map((v) => v.toFixed(6)), still.zoom.toFixed(3), ratio]);

/** `still`'s picture, painted once (and only if `signal` has not been aborted by the time its turn comes). */
export function paintStill(still: Still, signal: AbortSignal): Promise<string> {
  const ratio = window.devicePixelRatio || 1;
  const key = stillKey(still, ratio);
  const kept = painted.get(key);
  if (kept) return kept;
  const job = queue.then(() => {
    if (signal.aborted) throw new DOMException("no longer shown", "AbortError");
    return paint(still, ratio);
  });
  queue = job.catch(() => {});
  painted.set(key, job);
  job.catch(() => painted.delete(key));
  return job;
}

async function paint(still: Still, ratio: number): Promise<string> {
  const maplibre = await loadMapLibre();
  const style = `${still.region}:${still.maxZoom}:${mapPaletteKey(still.palette)}`;
  const width = Math.max(1, Math.round(still.width));
  const height = Math.max(1, Math.round(still.height));
  if (!painter) {
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    Object.assign(box.style, { position: "fixed", left: "-10000px", top: "0", width: `${width}px`, height: `${height}px`, pointerEvents: "none" });
    document.body.append(box);
    const map = new maplibre.Map({
      container: box,
      style: mapStyle(still.region, still.maxZoom, still.palette),
      center: still.center,
      zoom: still.zoom,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: ratio,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    painter = { map, box, style };
  } else {
    Object.assign(painter.box.style, { width: `${width}px`, height: `${height}px` });
    painter.map.resize();
    if (painter.style !== style) {
      painter.map.setStyle(mapStyle(still.region, still.maxZoom, still.palette));
      painter.style = style;
    }
    painter.map.jumpTo({ center: still.center, zoom: still.zoom });
  }
  const { map } = painter;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, PAINT_MS);
    map.once("idle", () => {
      clearTimeout(timer);
      resolve();
    });
    map.triggerRepaint();
  });
  const blob = await new Promise<Blob | null>((resolve) => map.getCanvas().toBlob(resolve, "image/webp", 0.9));
  if (!blob) throw new Error("the map could not be painted");
  return URL.createObjectURL(blob);
}
