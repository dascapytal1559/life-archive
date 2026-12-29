// The AI usage page's chart (UsageView.tsx), drawn as T3 Code's Usage page draws its own (its UsageProviderChart.tsx,
// the maths in usageBreakdowns.ts): a bar a day, one element painted with its parts, stacked by the open card's rows
// (an opened row's children in its place), the largest part on top, or mirrored about a line where T3 mirrors (the
// process and direction cards, and the device and kind-of-work cards when they split in two); a scale on its right with a line across at each step, and at most five dates
// under it, the last day's always. A part of a day from the archive's own count, where T3 had none, is drawn lighter.
// A screen reader hears the chart as one picture: each day with a figure, and its parts. A pointer resting on the chart
// gets T3's tooltip (its UsageChartTooltip): the day under it shaded, and beside the pointer a note of that day, each part
// the chart draws with its figure (one from the archive's own count marked so) and the day's total, for the eye alone
// (the seam's PointerTip), since the screen reader hears it all already. Where its figures come from
// (T3's records, and when they were filed) sits at the title's right, the captain's place for it (3 December 2026:
// "Move this line to the top right corner"); T3's notes for the chart hang under its dates (UsageChartNotes.tsx), and
// the switch that shows and hides them sits right after the title (4 December 2026: "let's move the annotations button
// to after the graph title").
//
// When the open card changes, the bars as they were stay underneath for a moment while the new ones pour over them in
// a quick wave from the cards' side, or stretch from the old ones' shape when the chart turns mirrored or back; when a
// row opens into its children or closes, the bars cross-fade into the new split (usageMotion.ts, T3's).
//
// Each day's words are worked out once a draw, a date formatter shared by all of them (usageFormat.ts's dayText): a
// card's opening draws the chart twice, and a year of days is 365 bars.

import { memo, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { PointerTip, usePointerTip } from "life-archive/sdk/viewer.ts";
import type { UsageAnnotation } from "../wire.ts";
import { axisLabelIndices, barWidth, buildBars, chartScale, columnsOf, tickRows, type ChartBar, type ChartSeries, type DayColumn } from "./usageBreakdowns.ts";
import { dayText } from "./usageFormat.ts";
import { crossFade, morphBars, motionOff, pourOver } from "./usageMotion.ts";
import { ChartNotes, NotesSwitch } from "./UsageChartNotes.tsx";
import { keepNotesShown, notesShownKept, placeNotes } from "./usageNotes.ts";

/** How the bars were a moment ago, for the change to the bars now: `id` names it; a "switch" is another card, a "split" a row opened or closed. */
export interface ChartTransition {
  id: number;
  kind: "switch" | "split";
  series: readonly ChartSeries[];
  valueAt: (day: string, key: string) => number;
  lighter?: (day: string, key: string) => boolean;
}

interface ChartProps {
  title: string;
  /** The days across, oldest first (YYYY-MM-DD). */
  days: readonly string[];
  series: readonly ChartSeries[];
  valueAt: (day: string, key: string) => number;
  /** Whether a part of a day is the archive's own count. */
  lighter?: (day: string, key: string) => boolean;
  figure: (n: number) => string;
  /** How the scale writes its steps (the figure's way, unless said). */
  scaleFigure?: (n: number) => string;
  /** The finest step the scale takes: a token, a cent. */
  minStep: number;
  /** A short line under the title, when the chart says something of itself. */
  note?: string;
  /** Where its figures come from, at the title's right. */
  source?: string;
  /** Every note for the chart; those on its days hang under it while they are switched on. */
  annotations?: readonly UsageAnnotation[];
  transition?: ChartTransition | null;
  /** The change `id` has played out. */
  onTransitionEnd?: (id: number) => void;
}

const NO_NOTES: readonly UsageAnnotation[] = [];

export function UsageChart({ title, days, series, valueAt, lighter, figure, scaleFigure = figure, minStep, note, source, annotations = NO_NOTES, transition = null, onTransitionEnd }: ChartProps) {
  const [notesShown, setNotesShown] = useState(notesShownKept);
  const placed = useMemo(() => placeNotes(notesShown ? annotations : NO_NOTES, days), [notesShown, annotations, days]);
  // The bars and their words, worked out again only when they change: not when a change of bars ends.
  const { columns, scale, bars } = useMemo(() => {
    const columns = columnsOf(days, series, valueAt);
    const scale = chartScale(columns, series, minStep);
    return { columns, scale, bars: buildBars(days, columns, series, scale.max, lighter) };
  }, [days, series, valueAt, lighter, minStep]);
  const outgoing = useMemo(() => (transition === null ? null : buildBars(days, columnsOf(days, transition.series, transition.valueAt), transition.series, scale.max, transition.lighter)), [transition, days, scale.max]);
  const width = barWidth(days.length);
  const plotRef = useRef<HTMLDivElement | null>(null);
  const ended = useRef(onTransitionEnd);
  ended.current = onTransitionEnd;
  useLayoutEffect(() => {
    const plot = plotRef.current;
    if (transition === null || plot === null) return;
    const done = () => ended.current?.(transition.id);
    if (motionOff()) return done();
    const barsOf = (layer: string) => [...plot.querySelectorAll<HTMLElement>(`[data-chart-layer="${layer}"] [data-chart-bar]`)];
    const old = barsOf("outgoing");
    const fresh = barsOf("current");
    const mirrored = (list: readonly HTMLElement[]) => list.some((bar) => bar.dataset.pourFrom !== undefined);
    void (transition.kind === "split" ? crossFade(old, fresh) : mirrored(old) === mirrored(fresh) ? pourOver(old, fresh) : morphBars(old, fresh)).then(done);
  }, [transition]);

  const { dates, spoken } = useMemo(() => {
    const dates = days.map((day) => dayText(day));
    const spoken = days.flatMap((_, i) => {
      const total = columns[i]!.total;
      if (!(total > 0)) return [];
      const parts = series.length > 1 ? ` (${series.flatMap((s, slot) => (columns[i]!.values[slot]! > 0 ? [`${s.label} ${figure(columns[i]!.values[slot]!)}`] : [])).join(", ")})` : "";
      return [`${dates[i]}: ${figure(total)}${parts}`];
    });
    return { dates, spoken };
  }, [days, columns, series, figure]);
  // The day under the pointer: shaded, and its note beside the pointer. Neither redraws the chart.
  const tip = usePointerTip<number>();
  const bandRef = useRef<HTMLElement | null>(null);
  const hover = (event: PointerEvent<HTMLDivElement>) => {
    const plot = plotRef.current;
    const band = bandRef.current;
    if (plot === null || band === null || days.length === 0 || event.pointerType === "touch") return;
    const box = plot.getBoundingClientRect();
    if (box.width === 0) return;
    const index = Math.min(days.length - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * days.length)));
    band.style.left = `${(index / days.length) * 100}%`;
    band.style.width = `${100 / days.length}%`;
    band.hidden = false;
    tip.show(index, { x: event.clientX, y: event.clientY });
  };
  const unhover = () => {
    if (bandRef.current) bandRef.current.hidden = true;
    tip.hide();
  };
  const shown = new Set(axisLabelIndices(days.length));
  return (
    <div className="usage__chart">
      <div className="usage__chart-head">
        <div className="usage__chart-name">
          <h2 className="usage__chart-title">{title}</h2>
          {annotations.length > 0 && (
            <NotesSwitch
              shown={notesShown}
              onChange={(shown) => {
                keepNotesShown(shown);
                setNotesShown(shown);
              }}
            />
          )}
        </div>
        {source && <p className="usage__filed">{source}</p>}
      </div>
      {note && <p className="usage__chart-note">{note}</p>}
      <div className="usage__frame">
        <div ref={plotRef} className="usage__plot" role="img" aria-label={`${title}. ${spoken.join("; ") || "Nothing in this period"}.`} onPointerMove={hover} onPointerLeave={unhover}>
          <i ref={bandRef} className="usage__hover-day" hidden aria-hidden="true" />
          {tickRows(scale).map((row) => (
            <i key={row.key} className="usage__rule" style={{ top: `${row.y}%` }} />
          ))}
          {outgoing === null ? null : <Bars key={transition!.id} layer="outgoing" bars={outgoing} width={width} />}
          <Bars layer="current" bars={bars} width={width} />
        </div>
        <PointerTip handle={tip} className="usage__tip" side="right" gap={12}>
          {(index) => <DayTip day={dates[index] ?? ""} column={columns[index]} series={series} figure={figure} archive={(key) => lighter?.(days[index]!, key) === true} />}
        </PointerTip>
        <div className="usage__scale" aria-hidden="true">
          {tickRows(scale).map((row) => (
            <span key={row.key} style={{ top: `${row.y}%` }}>
              {row.tick === 0 ? "0" : scaleFigure(row.tick)}
            </span>
          ))}
        </div>
        <div className="usage__dates" aria-hidden="true">
          {days.map((day, i) =>
            shown.has(i) ? (
              <span key={day} className={i === days.length - 1 ? "usage__date--last" : i === 0 ? "usage__date--first" : undefined} style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
                {dates[i]}
              </span>
            ) : null,
          )}
        </div>
        {placed.length > 0 && <ChartNotes placed={placed} dayCount={days.length} plot={plotRef} mirrored={scale.mirrored} />}
      </div>
    </div>
  );
}

/**
 * A day's note under the pointer, T3's: the day, each part the chart draws with its figure that day in the chart's order
 * (one from the archive's own count marked so), and the day's total under a line.
 */
function DayTip({ day, column, series, figure, archive }: { day: string; column: DayColumn | undefined; series: readonly ChartSeries[]; figure: (n: number) => string; archive: (key: string) => boolean }) {
  return (
    <div className="usage__tip-body">
      <p className="usage__tip-head">{day}</p>
      {series.map((s, slot) => {
        const value = column?.values[slot] ?? 0;
        return (
          <p key={s.key} className="usage__tip-row">
            <span className="usage__tip-name">
              <i className="usage__tip-dot" style={{ background: s.colour }} />
              {s.label}
              {value > 0 && archive(s.key) ? <span className="usage__tip-aside"> · archive's count</span> : null}
            </span>
            <span className="usage__tip-figure">{figure(value)}</span>
          </p>
        );
      })}
      <p className="usage__tip-row usage__tip-total">
        <span className="usage__tip-name">Total</span>
        <span className="usage__tip-figure">{figure(column?.total ?? 0)}</span>
      </p>
    </div>
  );
}

/** A layer of bars, a day each. Drawn again only when its bars change. */
const Bars = memo(function Bars({ layer, bars, width }: { layer: "current" | "outgoing"; bars: readonly ChartBar[]; width: number }) {
  return (
    <div className="usage__bars" data-chart-layer={layer} aria-hidden={layer === "outgoing" ? true : undefined}>
      {bars.map((bar, i) => (
        <div key={i} className="usage__slot-day">
          <span
            data-chart-bar=""
            data-pour-from={bar.centre === undefined ? undefined : bar.centre.toFixed(2)}
            className="usage__bar"
            style={{ top: `${bar.top}%`, bottom: `${bar.bottom}%`, width: `${width}%`, background: bar.background }}
          />
        </div>
      ))}
    </div>
  );
});
