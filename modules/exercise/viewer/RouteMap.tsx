// A route on the map of its area, where the archive keeps one on this Mac (server/maps/; the activity's `map`), drawn
// from this server alone; elsewhere its shape alone, saying its area's map is not downloaded yet.
//
//   RouteThumb: the feed's thumbnail, the route (RouteShape's SVG, unchanged) over a picture of the map painted to fit
//     the same box (maplibre.ts's paintStill), painted once the card comes near the screen.
//   RouteMapLarge: an activity's page, a live map to move and zoom, the route on it, a scale and the credit.
//
// Both take the skin's colours where they sit (the basemap's palette, sdk/viewer.ts; the route's from the console's
// tokens) and follow a change of look or skin while open: the thumbnail paints a still in the new colours and shows
// none of the old ones meanwhile, the live map takes the new style in place.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { css, loadMapLibre, MAP_CREDIT, MAP_CREDIT_URL, mapPaletteKey, useColours, useMapPalette, type MapPalette, type Palette } from "life-archive/sdk/viewer.ts";
import type { MapPlace, Shape } from "../wire.ts";
import { RouteShape, THUMB_WIDE } from "./Drawings.tsx";
import { paintStill } from "./maplibre.ts";
import { mapStyle } from "./mapStyle.ts";
import { shapeToLngLat, viewOf } from "./place.ts";

/** Said where a route's area has no map kept on this Mac. */
export const NO_MAP = "This area's map is not downloaded yet";

/** A region's name for a person: sample-city as Sample City. */
export const regionName = (region: string): string => region.replace(/(^|-)([a-z])/g, (_, dash: string, letter: string) => `${dash ? " " : ""}${letter.toUpperCase()}`);

/** The feed's thumbnail of a route: on its area's map where one is kept, else its shape alone, saying so. */
export function RouteThumb({ shape, place, label }: { shape: Shape; place: MapPlace | null; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const palette = useMapPalette(box);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [near, setNear] = useState(false);
  // The picture with the palette it was painted in: one of another look or skin is not shown.
  const [picture, setPicture] = useState<{ url: string; key: string } | null>(null);

  // Its size, and whether it is near the screen: a map is painted only for a card that may be seen.
  useEffect(() => {
    const element = box.current;
    if (!element || !place) return;
    const sized = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    const seen = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "600px 0px" });
    sized.observe(element);
    seen.observe(element);
    return () => {
      sized.disconnect();
      seen.disconnect();
    };
  }, [place]);

  useEffect(() => {
    if (!place || !palette || !size || !near || size.width < 1 || size.height < 1) return;
    const abort = new AbortController();
    const view = viewOf(place, shape, THUMB_WIDE, size.width, size.height);
    const key = mapPaletteKey(palette);
    paintStill({ region: place.region, maxZoom: place.maxZoom, palette, width: size.width, height: size.height, ...view }, abort.signal)
      .then((url) => abort.signal.aborted || setPicture({ url, key }))
      .catch(() => {});
    return () => abort.abort();
  }, [place, shape, size, near, palette]);

  const shown = picture && palette && picture.key === mapPaletteKey(palette) ? picture.url : null;
  return (
    <div ref={box} className={`route-box${place ? " route-box--map" : ""}`}>
      {shown && <img className="route-box__map" src={shown} alt="" />}
      <RouteShape shape={shape} label={label} />
      {place ? <span className="route-box__credit">{MAP_CREDIT}</span> : <span className="route-box__note">{NO_MAP}</span>}
    </div>
  );
}

/** The console's colours a route is drawn in on a live map: its line, the halo under it and the finish's ring. */
export const ROUTE_COLOURS = ["--c-accent", "--c-surface", "--c-text"] as const;

/** A live map's look: the basemap's palette and the route's colours. */
export interface RoutePalette {
  readonly map: MapPalette;
  readonly route: Palette<(typeof ROUTE_COLOURS)[number]>;
}

/** The map's style with the route on it: its line over a halo, a filled dot at the start and a ringed one at the finish. */
export function routeStyle(place: MapPlace, line: Array<[number, number]>, palette: RoutePalette, origin = window.location.origin): StyleSpecification {
  const base = mapStyle(place.region, place.maxZoom, palette.map, origin);
  const colours = { line: css(palette.route["--c-accent"]), halo: css(palette.route["--c-surface"]), finish: css(palette.route["--c-text"]) };
  base.sources.route = { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } } };
  base.sources.ends = {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: { end: "finish" }, geometry: { type: "Point", coordinates: line.at(-1)! } },
        { type: "Feature", properties: { end: "start" }, geometry: { type: "Point", coordinates: line[0] } },
      ],
    },
  };
  const round = { "line-cap": "round", "line-join": "round" } as const;
  base.layers.push(
    { id: "route-halo", type: "line", source: "route", layout: round, paint: { "line-color": colours.halo, "line-width": 7, "line-opacity": 0.9 } },
    { id: "route-line", type: "line", source: "route", layout: round, paint: { "line-color": colours.line, "line-width": 3.5 } },
    {
      id: "route-ends",
      type: "circle",
      source: "ends",
      paint: {
        "circle-radius": 5.5,
        "circle-color": ["match", ["get", "end"], "start", colours.line, colours.halo],
        "circle-stroke-color": ["match", ["get", "end"], "start", colours.halo, colours.finish],
        "circle-stroke-width": ["match", ["get", "end"], "start", 2, 3],
      },
    },
  );
  return base;
}

/** An activity's route on a live map of its area, fitted to it, to move and zoom (a modifier key with the wheel, two fingers by touch). */
function LiveRouteMap({ shape, place, label }: { shape: Shape; place: MapPlace; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const line = shape.points.map((point) => shapeToLngLat(place, shape, point));
  const basemap = useMapPalette(box);
  const route = useColours(box, ROUTE_COLOURS);
  const palette = useMemo<RoutePalette | null>(() => (basemap && route ? { map: basemap, route } : null), [basemap, route]);
  // The palette of the moment, for a map made once MapLibre has loaded, whatever changed meanwhile.
  const latest = useRef(palette);
  latest.current = palette;
  const ready = palette !== null;

  useEffect(() => {
    if (!ready) return;
    let gone = false;
    loadMapLibre()
      .then((maplibre) => {
        const element = box.current;
        if (gone || !element || !latest.current) return;
        const lngs = line.map(([lng]) => lng);
        const lats = line.map(([, lat]) => lat);
        const live = new maplibre.Map({
          container: element,
          style: routeStyle(place, line, latest.current),
          bounds: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
          fitBoundsOptions: { padding: 36 },
          maxZoom: 18,
          dragRotate: false,
          touchPitch: false,
          cooperativeGestures: true,
          attributionControl: { compact: false, customAttribution: `<a href="${MAP_CREDIT_URL}" target="_blank" rel="noreferrer">${MAP_CREDIT}</a>` },
        });
        live.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        live.addControl(new maplibre.ScaleControl({ unit: "metric", maxWidth: 110 }), "bottom-left");
        live.on("error", (event) => console.warn("the map:", event.error?.message));
        map.current = live;
      })
      .catch((error: Error) => gone || setFailed(error.message));
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
    // The map is made once for the route (once its palette is read); a change of look or skin restyles it below.
  }, [shape, place, ready]);

  // A change of look or skin: the same view, in the new colours.
  useEffect(() => {
    if (map.current && palette) map.current.setStyle(routeStyle(place, line, palette));
  }, [palette]);

  if (failed) return <RouteShape shape={shape} large label={label} />;
  // A group, not an image: MapLibre puts its own controls in it (the map's canvas with its keys, the zoom buttons, the
  // credits' link), which an image's role would hide from a screen reader while Tab still lands on them.
  return <div ref={box} className="route-live" role="group" aria-label={label} />;
}

/** An activity's route on its page: on a live map where its area's map is kept, else its shape alone. */
export function RouteMapLarge({ shape, place, label }: { shape: Shape; place: MapPlace | null; label: string }) {
  return place ? <LiveRouteMap shape={shape} place={place} label={label} /> : <RouteShape shape={shape} large label={label} />;
}
