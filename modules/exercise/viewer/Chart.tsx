// What the Fitness page's charts over time share: the heart rate chart (Drawings.tsx) and the Garmin and Polar copies
// compared (Compare.tsx). Their marks of time and their scales fall on round values, each number level with its line on
// the plot, and the reading under the pointer is the nearest in time. Their look is chart.css's.

import "./chart.css";

/** The steps a scale of heart rates takes, in bpm. */
export const BPM_STEPS = [5, 10, 20, 50];
/** The steps a scale of paces takes, in seconds a kilometre: half a minute, a minute and longer. */
export const PACE_STEPS = [15, 30, 60, 120, 300, 600];

/** The steps between marks of time, in seconds. */
const TIME_STEPS = [60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800];

/**
 * The marks of time between `start` and `end` (seconds into the activity): each multiple of the shortest round step
 * that leaves at most six.
 */
export function timeTicks(end: number, start = 0): number[] {
  const span = Math.max(0, end - start);
  const marks = (step: number) => Math.floor(end / step) - Math.ceil(start / step) + 1;
  const step = TIME_STEPS.find((s) => marks(s) <= 6) ?? Math.ceil(span / 5 / 3600) * 3600;
  const ticks: number[] = [];
  for (let t = Math.ceil(start / step) * step; t <= end; t += step) ticks.push(t);
  return ticks;
}

/** A scale of round values: from a mark at or under its lowest value to one at or over its highest, its marks between. */
export interface RoundScale {
  low: number;
  high: number;
  ticks: number[];
}

/**
 * The scale that holds `low` to `high` on the shortest of `steps` that leaves at most `most` marks (else the longest
 * step), its ends on marks. A scale of one value reaches a step above it, so it still has height.
 */
export function roundScale(low: number, high: number, steps: readonly number[], most = 6): RoundScale {
  const marks = (step: number) => Math.ceil(high / step) - Math.floor(low / step) + 1;
  const step = steps.find((s) => marks(s) <= most) ?? steps.at(-1)!;
  const from = Math.floor(low / step) * step;
  const to = Math.max(Math.ceil(high / step) * step, from + step);
  const ticks: number[] = [];
  for (let v = from; v <= to; v += step) ticks.push(v);
  return { low: from, high: to, ticks };
}

/** The index of the reading nearest a time, of readings in time order, each its time first. */
export function nearest(series: ReadonlyArray<readonly [number, ...unknown[]]>, t: number): number {
  let near = 0;
  for (let i = 1; i < series.length; i++) if (Math.abs(series[i][0] - t) < Math.abs(series[near][0] - t)) near = i;
  return near;
}

/** The scale's numbers beside a chart, each at its value's height (`top`: how far down the plot, in percent). */
export function ChartScale({ ticks, top, format = String }: { ticks: readonly number[]; top: (v: number) => number; format?: (v: number) => string }) {
  return (
    <div className="ex-chart__axis" aria-hidden="true">
      {ticks.map((tick) => (
        <span key={tick} style={{ top: `${top(tick)}%` }}>
          {format(tick)}
        </span>
      ))}
    </div>
  );
}

/** How near either end of the plot a mark of time sits, in percent, to be set inside the plot rather than centred. */
const TIME_EDGE = 6;

/**
 * The marks of time under a chart, each centred on its line (`left`: how far along the plot, in percent). One at the
 * plot's start is set inside it; one near its end keeps its line but not its number, which would run past the plot's
 * edge or, set inside it, into the number before.
 */
export function ChartTimes({ times, left, format }: { times: readonly number[]; left: (t: number) => number; format: (t: number) => string }) {
  return (
    <div className="ex-chart__times" aria-hidden="true">
      {times
        .filter((t) => left(t) <= 100 - TIME_EDGE)
        .map((t) => (
          <span key={t} style={{ left: `${left(t)}%` }} className={left(t) < TIME_EDGE ? "ex-chart__time--first" : undefined}>
            {format(t)}
          </span>
        ))}
    </div>
  );
}
