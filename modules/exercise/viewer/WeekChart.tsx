// The frame every weekly chart on the Fitness page shares (Zone2.tsx's bars, Gym.tsx's chips, Pillars.tsx's five
// pillars): a column a week, oldest first, this week the last, under a heading that names the week the pointer is on
// (or the one tapped, on a phone) and its total, over an x axis labelled by month at each month's first Monday (never
// forced at the ends; drawn from that week rightwards, over the month's later weeks). A chart may write each week's
// number over its column; a column too narrow to hold one shows none (weekchart.css), and the heading still says it.
// What each column draws, and how a week is said, is the card's.

import { useState, type ReactNode } from "react";
import { monthTicks, type ColumnValue } from "./format.ts";
import "./weekchart.css";

/** A column's number, 12px of a chart's 110 (.wk__value's line and padding over the chart's height). */
export const VALUE_SHARE = 12 / 110;

/**
 * The class of a card's big figure for this week: a nought is in plain ink, since a nought in its card's colour (the
 * accent's green, zone 2's blue) reads as a good week.
 */
export const valueClass = (value: number | null): string => (value === null || Math.round(value) === 0 ? "z2__value z2__value--none" : "z2__value");

export function WeekChart<W extends { from: string }>({
  weeks,
  label,
  chartClass,
  summary,
  describe,
  overlay,
  column,
  values,
}: {
  /** Oldest first, as they are drawn. */
  weeks: readonly W[];
  /** The heading when no week is pointed at ("Recent weeks"). */
  label: string;
  chartClass: string;
  /** Every week in words, for a screen reader. */
  summary: string;
  /** A week in words, shown in the heading while it is pointed at. */
  describe: (week: W) => string;
  /** Drawn over the columns (zone 2's target line). */
  overlay?: ReactNode;
  column: (week: W, i: number) => ReactNode;
  /** A number over each column (zone 2's minutes), one per week in `weeks`' order; null leaves a week bare. */
  values?: readonly (ColumnValue | null)[];
}) {
  const [on, setOn] = useState<number | null>(null);
  const ticks = monthTicks(weeks.map((w) => w.from));
  return (
    <div className="z2__weeks">
      <div className="wk__head">
        <div className={on === null ? "z2__label" : "z2__label wk__readout"}>
          {on === null ? label : describe(weeks[on])}
        </div>
      </div>
      <div className={`wk__chart ${chartClass}${values ? " wk__chart--values" : ""}`} role="img" aria-label={summary} onMouseLeave={() => setOn(null)}>
        {overlay}
        {weeks.map((week, i) => (
          <div
            key={week.from}
            className={`wk__col${i === weeks.length - 1 ? " wk__col--now" : ""}${on === i ? " wk__col--on" : ""}`}
            onMouseEnter={() => setOn(i)}
            onClick={() => setOn((was) => (was === i ? null : i))}
          >
            {column(week, i)}
            {values?.[i] && (
              <b className="wk__value" style={{ bottom: `${values[i].at * 100}%` }} aria-hidden="true">
                {values[i].text}
              </b>
            )}
          </div>
        ))}
      </div>
      <div className="wk__axis c-axis" aria-hidden="true">
        {weeks.map((week, i) => (
          <span key={week.from}>{ticks[i]}</span>
        ))}
      </div>
    </div>
  );
}
