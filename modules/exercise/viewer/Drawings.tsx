// The Fitness page's drawings: an activity's route as a line (its shape and size, north up, a scale bar on the large
// one; RouteMap.tsx lays it on a map where one is kept), its heart rate over time, its time in each heart-rate zone and
// its splits. Each is plain SVG or DOM in the console's tokens (exercise.css, activity.css, and chart.css for the heart
// rate's chart, whose scale and marks of time Chart.tsx shares with the copies compared), drawn at the width it is given.

import { useRef, useState, type PointerEvent } from "react";
import type { Family, Shape, Split, Zone } from "../wire.ts";
import { BPM_STEPS, ChartScale, ChartTimes, nearest, roundScale, timeTicks } from "./Chart.tsx";
import { clockText, scaleLength, scaleText, speedText, speedWay } from "./format.ts";
import { routeBox } from "./place.ts";

/** How much wider than tall the feed's thumbnail's box is; the page's is square. */
export const THUMB_WIDE = 2.2;

/** The route, fitted to its box with a margin, north up; start a filled dot, finish a ringed one; a scale bar on the large. */
export function RouteShape({ shape, large = false, label }: { shape: Shape; large?: boolean; label: string }) {
  // Wider than tall in the feed's thumbnail, square on the page: the box widens to fill it.
  const { x, y, width, height, side, pad } = routeBox(shape, large ? 1 : THUMB_WIDE);
  const [x0, y0, box] = [x + (width - height) / 2, y, height];
  const view = `${x} ${y} ${width} ${height}`;
  const points = shape.points.map(([x, y]) => `${x},${shape.height - y}`).join(" ");
  const [first, last] = [shape.points[0], shape.points.at(-1)!];
  const dot = side * (large ? 0.016 : 0.028);
  const bar = scaleLength(shape.width || side);
  return (
    <svg className={`route${large ? " route--large" : ""}`} viewBox={view} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label}>
      <polyline className="route__halo" points={points} vectorEffect="non-scaling-stroke" />
      <polyline className="route__line" points={points} vectorEffect="non-scaling-stroke" />
      <circle className="route__start" cx={first[0]} cy={shape.height - first[1]} r={dot} />
      <circle className="route__end" cx={last[0]} cy={shape.height - last[1]} r={dot} strokeWidth={dot * 0.6} />
      {large && (
        <g className="route__scale" transform={`translate(${x0 + pad * 0.5} ${y0 + box - pad * 0.45})`}>
          <line x1={0} x2={bar} y1={0} y2={0} vectorEffect="non-scaling-stroke" />
          <line x1={0} x2={0} y1={-side * 0.012} y2={side * 0.012} vectorEffect="non-scaling-stroke" />
          <line x1={bar} x2={bar} y1={-side * 0.012} y2={side * 0.012} vectorEffect="non-scaling-stroke" />
          <text x={bar + side * 0.02} y={side * 0.012} fontSize={side * 0.034}>
            {scaleText(bar)}
          </text>
        </g>
      )}
    </svg>
  );
}

/** A zone's band of heart rates: from its lower limit up to the next zone's (null: open that way). */
export interface ZoneBand {
  zone: number;
  from: number | null;
  to: number | null;
}

/** Each zone's band, lowest first, from the zones' lower limits; zone 1 of the archive's own count has none below. */
export function zoneBands(zones: readonly Zone[]): ZoneBand[] {
  const sorted = [...zones].sort((a, b) => a.zone - b.zone);
  return sorted.map((zone, i) => ({ zone: zone.zone, from: zone.from, to: sorted[i + 1]?.from ?? null })).filter((band) => band.from !== null || band.to !== null);
}

/** The zone a heart rate is in, by its bands; null under the lowest band's limit, or with no bands. */
export function zoneOf(bands: readonly ZoneBand[], bpm: number): number | null {
  let zone: number | null = null;
  for (const band of bands) if (band.from === null || bpm >= band.from) zone = band.zone;
  return zone;
}

/** How tall the plot is, in the chart's own units and on the page (chart.css's --chart-plot sets the page's). */
const [W, H] = [1000, 240];
/** The least room between two of the scale's numbers, in the plot's units, so none sits on another. */
const LABEL_ROOM = 14;

/**
 * Heart rate over time, on its zones' bands where it has zones: each zone a band of its colour across the plot, the
 * scale at the left at the zones' limits (the bpm each zone starts at, each number level with its line), the zones'
 * names at the right of their bands, round times under it, the average dashed across, and the reading under the
 * pointer with its zone. The plot always reaches the top zone's band, so a zone not reached shows as one. With no
 * zones, its scale is of round heart rates.
 */
export function HeartRateChart({ series, average, zones = [] }: { series: ReadonlyArray<[number, number]>; average: number; zones?: readonly Zone[] }) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const end = series.at(-1)![0] || 1;
  const values = series.map(([, v]) => v);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const bands = zoneBands(zones);
  const limits = bands.map((band) => band.from).filter((v): v is number => v !== null);
  const round = roundScale(min - 5, max + 5, BPM_STEPS);
  const low = limits.length > 0 ? Math.floor((min - 5) / 10) * 10 : round.low;
  const high = limits.length > 0 ? Math.ceil(Math.max(max + 5, limits.at(-1)! + 5) / 10) * 10 : round.high;
  const x = (t: number) => (t / end) * W;
  const y = (v: number) => H - ((v - low) / (high - low)) * H;
  const line = series.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
  // The lines across: the zones' limits inside the plot, else the round scale's marks. Their numbers, none closer to
  // the last kept than LABEL_ROOM.
  const lines = limits.length > 0 ? limits.filter((v) => v > low && v < high) : round.ticks;
  const ticks = lines.reduce<number[]>((kept, v) => (kept.length > 0 && Math.abs(y(v) - y(kept.at(-1)!)) < LABEL_ROOM ? kept : [...kept, v]), []);
  const shown = bands.map((band) => ({ ...band, top: y(Math.min(band.to ?? high, high)), bottom: y(Math.max(band.from ?? low, low)) })).filter((band) => band.bottom - band.top > 0);
  const times = timeTicks(end);
  const move = (event: PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    setAt(nearest(series, ((event.clientX - rect.left) / rect.width) * end));
  };
  const point = at === null ? null : series[at];
  const pointZone = point && zoneOf(bands, point[1]);
  return (
    <div className={`ex-chart${shown.length > 0 ? " ex-chart--zones" : ""}`}>
      <ChartScale ticks={ticks} top={(v) => (y(v) / H) * 100} />
      <div ref={box} className="ex-chart__plot" onPointerMove={move} onPointerLeave={() => setAt(null)}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Heart rate over ${clockText(end)}: average ${average} bpm, from ${min} to ${max} bpm${shown.length > 0 ? `, on the bands of zones ${shown[0].zone} to ${shown.at(-1)!.zone}` : ""}`}
        >
          {shown.map((band) => (
            <rect key={band.zone} className={`ex-chart__band zone--${band.zone}`} x={0} width={W} y={band.top} height={band.bottom - band.top} />
          ))}
          {times.map((t) => (
            <line key={t} className="ex-chart__grid" x1={x(t)} x2={x(t)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />
          ))}
          {lines.map((v) => (
            <line key={v} className={limits.length > 0 ? `ex-chart__limit zone--${zoneOf(bands, v)}` : "ex-chart__grid"} x1={0} x2={W} y1={y(v)} y2={y(v)} vectorEffect="non-scaling-stroke" />
          ))}
          <line className="ex-chart__floor" x1={0} x2={W} y1={H} y2={H} vectorEffect="non-scaling-stroke" />
          <path className="ex-chart__line" d={line} vectorEffect="non-scaling-stroke" />
          <line className="ex-chart__average" x1={0} x2={W} y1={y(average)} y2={y(average)} vectorEffect="non-scaling-stroke" />
          {point && <line className="ex-chart__cursor" x1={x(point[0])} x2={x(point[0])} y1={0} y2={H} vectorEffect="non-scaling-stroke" />}
        </svg>
        {point && (
          <div className="ex-chart__readout" style={{ left: `${(point[0] / end) * 100}%` }}>
            <b>{point[1]} bpm</b>
            {pointZone !== null && <span className={`ex-chart__readout-zone zone--${pointZone}`}>Z{pointZone}</span>}
            {clockText(point[0])}
          </div>
        )}
      </div>
      {shown.length > 0 && (
        <div className="ex-chart__names" aria-hidden="true">
          {shown
            .filter((band) => band.bottom - band.top >= LABEL_ROOM)
            .map((band) => (
              <span key={band.zone} className={`zone--${band.zone}`} style={{ top: `${((band.top + band.bottom) / 2 / H) * 100}%` }}>
                Z{band.zone}
              </span>
            ))}
        </div>
      )}
      <ChartTimes times={times} left={(t) => (t / end) * 100} format={clockText} />
    </div>
  );
}

/** Polar's names for its five heart-rate zones. */
export const ZONE_NAMES = ["Very light", "Light", "Moderate", "Hard", "Maximum"];

/** A zone's heart rates in words: "135–154 bpm", "<122 bpm" (zone 1 of the archive's own count), "163+ bpm". */
function bpmText(zone: Zone, next: Zone | undefined): string {
  if (zone.from === null) return next?.from != null ? `<${next.from} bpm` : "";
  return next?.from != null ? `${zone.from}–${next.from - 1} bpm` : `${zone.from}+ bpm`;
}

/**
 * Time in each zone, the hardest at the top as on the chart's bands: each zone its name and heart rates, its time, and
 * under them a bar as long as its share of the whole (a zone with none, faint).
 */
export function ZoneBars({ zones }: { zones: readonly Zone[] }) {
  const sorted = [...zones].sort((a, b) => a.zone - b.zone);
  return (
    <ul className="zones">
      {sorted.toReversed().map((zone) => (
        <li key={zone.zone} className={`zones__row zone--${zone.zone}${zone.share === 0 ? " zones__row--none" : ""}`}>
          <span className="zones__name">
            <b>Z{zone.zone}</b> {ZONE_NAMES[zone.zone - 1] ?? ""}
          </span>
          <span className="zones__bpm">{bpmText(zone, sorted.find((z) => z.zone === zone.zone + 1))}</span>
          <span className="zones__time">{zone.time ?? ""}</span>
          <span className="zones__track">
            <i style={{ width: `${zone.share}%` }} />
          </span>
          <span className="zones__share">{zone.share}%</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Time in zones as one line: zones 1 to 5 in order, each as wide as its share of the time, in the zones' colours (zone 2
 * blue), so what a workout aimed at reads at a glance; each zone's share, time and lower limit on hover. `logged`: the
 * split he stated in Rituals, drawn alike but labelled his estimate, not counted from heart rate.
 */
export function ZoneLine({ zones, logged = false }: { zones: readonly Zone[]; logged?: boolean }) {
  const sorted = [...zones].sort((a, b) => a.zone - b.zone).filter((z) => z.share > 0);
  const words = sorted.map((z) => `Z${z.zone} ${ZONE_NAMES[z.zone - 1] ?? ""}: ${z.share}%${z.time ? ` (${z.time})` : ""}${z.from !== null ? `, from ${z.from} bpm` : ""}`);
  return (
    <div className="zone-line" role="img" aria-label={`${logged ? "Time in zones as you logged it in Rituals (your estimate, not counted from heart rate)" : "Time in zones"}: ${words.join("; ")}`}>
      {sorted.map((z, i) => (
        <i key={z.zone} className={`zone--${z.zone}`} style={{ flexGrow: z.share }} title={logged ? `${words[i]}, as you logged it` : words[i]} />
      ))}
    </div>
  );
}

/**
 * Each kilometre: its pace (or speed) with a bar as long as how fast it was against the others (the slowest a third of
 * the fastest's, so the differences show), and its heart rate, marked with its zone's colour where it has zones.
 */
export function SplitsTable({ splits, family, zones = [] }: { splits: readonly Split[]; family: Family; zones?: readonly Zone[] }) {
  const bands = zoneBands(zones);
  const way = speedWay(family);
  const speeds = splits.map((s) => (s.seconds > 0 ? s.distanceM / s.seconds : 0));
  const fastest = Math.max(...speeds, 0.0001);
  const slowest = Math.min(...speeds.filter((v) => v > 0), fastest);
  const width = (v: number) => (fastest === slowest ? 100 : 33 + (67 * (v - slowest)) / (fastest - slowest));
  const withHr = splits.some((s) => s.heartRate !== null);
  return (
    <div className="splits" role="table" aria-label="Splits">
      <div className="splits__row splits__row--head" role="row">
        <span role="columnheader">Km</span>
        <span role="columnheader">{way === "speed" ? "km/h" : way === "pace" ? "/km" : "/100m"}</span>
        <span role="columnheader" aria-hidden="true" />
        <span role="columnheader">{withHr ? "HR" : ""}</span>
      </div>
      {splits.map((split, i) => (
        <div key={i} className="splits__row" role="row">
          <span role="cell">{split.distanceM >= 995 ? i + 1 : (split.distanceM / 1000).toFixed(2)}</span>
          <span role="cell">{speedText(family, split.seconds, split.distanceM).replace(/ (\/km|\/100m|km\/h)$/, "")}</span>
          <span role="cell" className="splits__track">
            <i style={{ width: `${speeds[i] > 0 ? width(speeds[i]) : 4}%` }} />
          </span>
          <span role="cell" className="splits__hr">
            {split.heartRate !== null && zoneOf(bands, split.heartRate) !== null && (
              <i className={`splits__zone zone--${zoneOf(bands, split.heartRate)}`} title={`Zone ${zoneOf(bands, split.heartRate)}`} />
            )}
            {split.heartRate ?? ""}
          </span>
        </div>
      ))}
    </div>
  );
}
