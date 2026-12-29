// A day on a live map (MapLibre, the core's: sdk/viewer.ts's loadMapLibre), drawn from this server alone: the map kept
// on this Mac that holds the day, or a plain ground saying none does (dayStyle.ts). A press on a visit or a trip's end
// selects it, a press on a path point picks it; the pointer resting on one says what it is. A selected visit shows its
// pin with its name, a selected trip its Start and End, labelled, and only its own path points; the iPhone recorder's
// layer (its points and visits, and its rough fixes as faded circles when the page shows them) is drawn beside Google's, either alone when the page asks, and a recorder visit
// selected shows its pin too, in the recorder's colour, a recorder trip its Start and End (its Start alone while open)
// and its own points on the day. The map is framed on
// what is shown when the page asks (`frame`, a new number each time), never on its own, so a selection from the map
// keeps the view as it was. It follows a change of look or skin in place, as the Fitness page's map does.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MapLibreMap, MapMouseEvent, Marker } from "maplibre-gl";
import { loadMapLibre, PointerTip, timeText, useColours, useMapPalette, usePointerTip } from "life-archive/sdk/viewer.ts";
import type { DayAnswer, LatLng, MapRegionInfo, PathPoint, RecorderPoint, RecorderVisit, TimelineEntry } from "../wire.ts";
import { DAY_COLOURS, dayStyle, groundStyle, POINTS_LAYER, pressed, PRESSED_LAYERS, RECORDER_LAYER, type DayOverlay } from "./dayStyle.ts";
import { framed, layerOf, selectedEntry, shownPoints, shownRecorder, showsGoogle, type Layers, type Selection } from "./model.ts";

interface Props {
  day: DayAnswer;
  /** The map kept on this Mac that holds the day, or null for the plain ground. */
  region: MapRegionInfo | null;
  selection: Selection;
  /** Which layers it draws. */
  layers: Layers;
  /** Whether it draws the recorder's rough fixes (as faded circles); hidden by default. */
  rough: boolean;
  /** A new number asks the map to frame what is shown now. */
  frame: number;
  onEntry: (entry: TimelineEntry) => void;
  onPoint: (point: PathPoint) => void;
  onRecorder: (picked: { kind: "recorder-visit"; visit: RecorderVisit } | { kind: "recorder-point"; point: RecorderPoint }) => void;
}

/** What the pointer rests on, said beside it. */
type Resting =
  | { kind: "entry"; entry: TimelineEntry; end: string }
  | { kind: "point"; point: PathPoint }
  | { kind: "recorder-visit"; visit: RecorderVisit }
  | { kind: "recorder-point"; point: RecorderPoint };

const restingText = (resting: Resting): string => {
  if (resting.kind === "point") return `Path point · ${timeText(resting.point[0])}`;
  if (resting.kind === "recorder-point") return `Recorder point · ${timeText(resting.point.at)}`;
  if (resting.kind === "recorder-visit") return `Recorder visit · ${resting.visit.arrivedAt === null ? "arrival not known" : `arrived ${timeText(resting.visit.arrivedAt)}`}`;
  if (resting.entry.kind === "visit") return resting.entry.label;
  return `${resting.end === "start" ? "Trip start" : "Trip end"} · ${resting.entry.label}`;
};

export function DayMap({ day, region, selection, layers, rough, frame, onEntry, onPoint, onRecorder }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const basemap = useMapPalette(box);
  const colours = useColours(box, DAY_COLOURS);
  const tip = usePointerTip<Resting>();

  const entry = selectedEntry(selection);
  const overlay = useMemo<DayOverlay>(
    () => ({
      points: shownPoints(day, selection, layers),
      places: entry || layerOf(selection) === "recorder" || !showsGoogle(layers) ? [] : day.entries,
      focused: entry?.kind === "trip",
      picked: selection?.kind === "point" ? selection.point : null,
      recorder: {
        ...shownRecorder(day, selection, layers, rough),
        picked: selection?.kind === "recorder-point" ? selection.point.id : selection?.kind === "recorder-visit" ? selection.visit.id : null,
      },
    }),
    [day, selection, entry, layers, rough],
  );
  const style = useMemo(() => (basemap && colours ? dayStyle(groundStyle(region, basemap), overlay, colours) : null), [basemap, colours, region, overlay]);

  // What a press or the pointer finds, as it is now.
  const latest = useRef({ overlay, day, onEntry, onPoint, onRecorder });
  latest.current = { overlay, day, onEntry, onPoint, onRecorder };

  // The map, made once its colours are read.
  const canDraw = style !== null;
  useEffect(() => {
    if (!canDraw) return;
    let gone = false;
    loadMapLibre()
      .then((maplibre) => {
        const element = box.current;
        if (gone || !element || !style) return;
        const live = new maplibre.Map({
          container: element,
          style,
          center: [0, 0],
          zoom: 1,
          maxZoom: 18,
          dragRotate: false,
          touchPitch: false,
          cooperativeGestures: true,
          // The basemap's source carries OpenStreetMap's credit, shown while a map kept here is drawn; the plain ground has none.
          attributionControl: { compact: false },
        });
        live.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        live.addControl(new maplibre.ScaleControl({ unit: "metric", maxWidth: 110 }), "bottom-left");
        live.on("error", (event) => console.warn("the map:", event.error?.message));
        const found = ({ point: at }: MapMouseEvent): Resting | null => {
          const feature = pressed(live.queryRenderedFeatures(at, { layers: PRESSED_LAYERS.filter((id) => live.getLayer(id)) }));
          if (!feature) return null;
          const props = feature.properties;
          if (feature.layer.id === POINTS_LAYER) {
            const point = latest.current.overlay.points[Number(props.n)];
            return point ? { kind: "point", point } : null;
          }
          if (feature.layer.id === RECORDER_LAYER) {
            const { points, visits } = latest.current.overlay.recorder;
            const visit = props.kind === "visit" ? visits.find((v) => v.id === props.id) : undefined;
            if (visit) return { kind: "recorder-visit", visit };
            const point = points.find((p) => p.id === props.id);
            return point ? { kind: "recorder-point", point } : null;
          }
          const hit = latest.current.day.entries.find((e) => e.id === props.id);
          return hit ? { kind: "entry", entry: hit, end: String(props.end) } : null;
        };
        live.on("click", (event) => {
          const hit = found(event);
          if (hit?.kind === "point") latest.current.onPoint(hit.point);
          else if (hit?.kind === "recorder-point" || hit?.kind === "recorder-visit") latest.current.onRecorder(hit);
          else if (hit) latest.current.onEntry(hit.entry);
        });
        const rest = (hit: Resting | null, { clientX: x, clientY: y }: MouseEvent) => {
          live.getCanvas().style.cursor = hit ? "pointer" : "";
          if (hit) tip.show(hit, { x, y });
          else tip.hide();
        };
        live.on("mousemove", (event) => rest(found(event), event.originalEvent));
        live.on("mouseout", (event) => rest(null, event.originalEvent));
        map.current = live;
        setReady(true);
      })
      .catch((error: Error) => gone || setFailed(error.message));
    return () => {
      gone = true;
      for (const marker of markers.current) marker.remove();
      markers.current = [];
      map.current?.remove();
      map.current = null;
      setReady(false);
    };
    // Made once; every change of what it shows or how it looks is the style's, below.
  }, [canDraw]);

  // What it shows and how it looks: the whole style again, MapLibre changing only what differs.
  useEffect(() => {
    if (ready && map.current && style) map.current.setStyle(style);
  }, [ready, style]);

  // The selected visit's pin, the selected trip's Start and End, or the selected recorder visit's pin or trip's ends, as labelled markers.
  const recorderVisit = selection?.kind === "recorder-visit" ? selection.visit : null;
  const recorderTrip = selection?.kind === "recorder-trip" ? selection.trip : null;
  useEffect(() => {
    const live = map.current;
    if (!ready || !live) return;
    let gone = false;
    void loadMapLibre().then((maplibre) => {
      if (gone) return;
      for (const marker of markers.current) marker.remove();
      const pin = (place: LatLng, caption: string, side: "before" | "after", finish = false, recorder = false) => {
        const element = document.createElement("div");
        element.className = recorder ? "loc-pin loc-pin--recorder" : "loc-pin";
        element.appendChild(document.createElement("span")).className = `loc-pin__mark${finish ? " loc-pin__mark--finish" : ""}`;
        const label = element.appendChild(document.createElement("span"));
        label.className = `loc-pin__caption loc-pin__caption--${side}`;
        label.textContent = caption;
        return new maplibre.Marker({ element }).setLngLat([place[1], place[0]]).addTo(live);
      };
      if (entry?.kind === "trip") {
        const startSide = entry.from[1] <= entry.to[1] ? "before" : "after";
        markers.current = [pin(entry.from, "Start", startSide), pin(entry.to, "End", startSide === "before" ? "after" : "before", true)];
      } else if (entry) markers.current = [pin(entry.place, entry.label, "after")];
      else if (recorderVisit) markers.current = [pin(recorderVisit.place, "Recorder visit", "after", false, true)];
      else if (recorderTrip) {
        const startSide = recorderTrip.to === null || recorderTrip.from[1] <= recorderTrip.to[1] ? "before" : "after";
        markers.current = [pin(recorderTrip.from, "Start", startSide, false, true), ...(recorderTrip.to ? [pin(recorderTrip.to, "End", startSide === "before" ? "after" : "before", true, true)] : [])];
      } else markers.current = [];
    });
    return () => {
      gone = true;
    };
  }, [ready, entry, recorderVisit, recorderTrip]);

  // Framed when the page asks: on what is shown, closer for a selection than for the whole day.
  useEffect(() => {
    const live = map.current;
    if (!ready || !live) return;
    const places = framed(day, selection, layers, rough);
    if (places.length === 0) return;
    const lats = places.map(([lat]) => lat);
    const lngs = places.map(([, lng]) => lng);
    const width = box.current?.clientWidth ?? 600;
    const side = selection ? Math.min(95, Math.round(width * 0.23)) : 32;
    live.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { padding: { top: 34, bottom: 34, left: side, right: side }, maxZoom: 15, animate: false });
    // Only when asked: a selection made on the map keeps the view.
  }, [ready, frame]);

  if (failed) return <p className="loc-map__failed">The map could not be drawn: {failed}</p>;
  return (
    <div className="loc-map-wrap">
      {/* A group, not an image: MapLibre puts its own controls in it, which an image's role would hide from a screen reader. */}
      <div ref={box} className="loc-map" role="group" aria-label="Map of the day's visits, trip ends and path points, Google's and the recorder's" />
      <PointerTip handle={tip}>{restingText}</PointerTip>
    </div>
  );
}
