// The console's building blocks (blocks.css), which every view draws its surface with, so the console reads as one
// product: a strip of KPIs, a card with a head, a bar chart (plain DOM, one bar a bucket, on a value scale), a list of
// facts, a table that reflows on a phone, its rows tinted red or amber when one stands out, and a status word in a tone
// (Sources' "Overdue", the Modules page's "Broken"). Each is plain markup with the console's tokens; none knows what it
// shows. docs/skins.md's "The console's parts" says which part a page takes for what.

import type { ReactNode } from "react";
import { LOCALE } from "../../src/time.ts";
import { Figures } from "./figures.tsx";
import "./tables.css";

/** A row of KPIs in one bordered strip, however many fit on a line, with no line drawn between them. */
export function Kpis({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="kpis" role="list" aria-label={label}>
      {children}
    </div>
  );
}

/** How a KPI's value is coloured: the text, the accent, or a Health status. */
export type Tone = "text" | "accent" | "muted" | "out" | "mild" | "edge" | "in" | "treated" | "unjudged";

/**
 * One KPI: a label, a big number (or words), its unit beside it, and a line under it. A value given as text is written
 * as a figure at display size (figures.tsx): its digits in the number face, a unit inside it small ("7 h 53 min",
 * "2:42 am"), and words with no digit whole in the text face ("never").
 */
export function Kpi({ label, value, unit, note, tone = "text" }: { label: string; value: ReactNode; unit?: string; note?: ReactNode; tone?: Tone }) {
  return (
    <div className={`kpi kpi--${tone}`} role="listitem">
      <div className="kpi__label">{label}</div>
      <div className="kpi__value">
        <Figures display>{value}</Figures>
        {unit && <small>{unit}</small>}
      </div>
      {note !== undefined && note !== null && <div className="kpi__note">{note}</div>}
    </div>
  );
}

/** How a status word is coloured: out of order, waiting on something, fine, or nothing to say (off, not loaded). */
export type StatusTone = "out" | "mild" | "in" | "muted";

/** The classes of a status word in `tone`, for a part that draws its own element (a Tip's): "c-status c-status--out". */
export const statusClass = (tone: StatusTone) => `c-status c-status--${tone}`;

/** A status word ("Broken", "On", "Overdue: due daily"), coloured by its tone, as every page's tables say one. */
export function Status({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <span className={statusClass(tone)}>{children}</span>;
}

/** A card: its title, a word at the right (a count, a span; its digits in the number face), and what it holds; `flush` for a table that fills it. */
export function Card({ title, aside, icon, children, flush = false, className = "" }: { title: ReactNode; aside?: ReactNode; icon?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`card${flush ? " card--flush" : ""} ${className}`.trim()}>
      <div className="card__head">
        {icon}
        <h3>{title}</h3>
        {aside !== undefined && (
          <span className="card__aside">
            <Figures>{aside}</Figures>
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

export interface Bar {
  label: string;
  value: number;
  /** What the bar's tooltip says; the label and value when left out. */
  title?: string;
}

/** What a scale is marked in, times a power of ten: 2.5 only where the chart's values are not whole numbers. */
const STEPS = [1, 2, 2.5, 5];

/**
 * The marks of a bar chart's value scale: nought and one to three round values above it, a step apart, the last of
 * them the top of the scale and the first at or over `most` (46 is marked 0, 20, 40 and 60; 35 is 0, 20 and 40). The
 * step is the smallest round one that reaches `most` in three. A chart whose values are all whole numbers is marked
 * in whole numbers: one whose tallest bar is 1, or that has nothing in it, is marked 0 and 1, never 0.5.
 */
export function valueTicks(most: number, whole: boolean): number[] {
  const top = most > 0 ? most : 1;
  const least = 10 ** Math.floor(Math.log10(top / 3));
  for (let power = whole ? Math.max(1, least) : least; ; power *= 10) {
    for (const round of STEPS) {
      const step = round * power;
      if ((whole && !Number.isInteger(step)) || step * 3 < top) continue;
      const marks = step >= top ? 1 : step * 2 >= top ? 2 : 3;
      // Written to twelve figures: three steps of 0.2 are 0.6, not 0.6000000000000001.
      return Array.from({ length: marks + 1 }, (_, i) => Number((i * step).toPrecision(12)));
    }
  }
}

/** The room a label of the widest chart takes, per character and around it, and the width that chart is taken to have: a card across eight of the console's twelve columns on a laptop. */
const LABEL_CHARACTER = 6.2;
const LABEL_ROOM = 14;
const CHART_WIDTH = 560;

/**
 * Which bars are named under a chart of `labels`: every one where they fit side by side on a wide chart, else every
 * few, counted back from the last, so the latest bar is always named and the names run through the whole range. (A
 * narrow chart leaves out every second of these: blocks.css.)
 */
export function namedBars(labels: readonly string[]): number[] {
  const longest = Math.max(1, ...labels.map((label) => label.length));
  const fit = Math.max(2, Math.floor(CHART_WIDTH / (longest * LABEL_CHARACTER + LABEL_ROOM)));
  const step = Math.ceil(labels.length / fit);
  const named: number[] = [];
  for (let i = labels.length - 1; i >= 0; i -= step) named.unshift(i);
  return named;
}

/**
 * A bar chart of one series, in the console's chart frame: a value scale at the left (nought and up to three round
 * values, a light line across the chart at each), the bars on the scale's nought, each as tall as its value on that scale, the
 * last bar in the accent (the latest bucket), and under them the names of bars through the whole range. Its words for
 * a screen reader are `label`, with each bar's title; the scale and the names under it are for the eye alone.
 */
export function BarChart({ bars, label, height = 150 }: { bars: readonly Bar[]; label: string; height?: number }) {
  const ticks = valueTicks(Math.max(0, ...bars.map((bar) => bar.value)), bars.every((bar) => Number.isInteger(bar.value)));
  const top = ticks[ticks.length - 1];
  const titleOf = (bar: Bar) => bar.title ?? `${bar.label}: ${bar.value.toLocaleString(LOCALE)}`;
  const named = namedBars(bars.map((bar) => bar.label));
  const few = named.length === bars.length;
  return (
    <div className="c-chart" style={{ "--chart-height": `${height}px`, "--chart-bars": bars.length } as React.CSSProperties}>
      <div className="c-chart__scale c-axis" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick}>{tick.toLocaleString(LOCALE)}</span>
        ))}
      </div>
      <div className="c-chart__field">
        <div className="c-chart__lines" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} />
          ))}
        </div>
        <div className="c-chart__bars" role="img" aria-label={`${label}. ${bars.map(titleOf).join("; ")}.`}>
          {bars.map((bar) => (
            <i key={bar.label} title={titleOf(bar)} style={{ height: `${Math.max(bar.value > 0 ? 2 : 0, Math.round((bar.value / top) * 100))}%` }} />
          ))}
        </div>
      </div>
      {bars.length > 0 && (
        <div className={`c-chart__cap c-axis${few ? "" : " c-chart__cap--some"}`} aria-hidden="true">
          {named.map((i) => (
            <span key={bars[i].label} style={{ gridColumn: i + 1 }}>
              {bars[i].label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A list of facts, a key and a value a line, a value's digits in the number face and its words in the text face. */
export function Facts({ facts }: { facts: ReadonlyArray<{ key: string; value: ReactNode }> }) {
  return (
    <ul className="facts">
      {facts.map((fact) => (
        <li key={fact.key}>
          <span className="facts__key">{fact.key}</span>
          <span className="facts__value">
            <Figures>{fact.value}</Figures>
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface Column {
  label: string;
  /** Its track in the grid ("minmax(0, 1fr)" when left out). */
  width?: string;
  /** Figures (a number, a time, a length): a cell's digits in the number face, each as wide as the next, its words in the text face. */
  mono?: boolean;
  /** Right-aligned. */
  numeric?: boolean;
  /** On a phone: left out, or kept (the first column always leads the row there). */
  phone?: "hide" | "keep";
}

export interface TableRow {
  key: string;
  cells: ReactNode[];
  /** A link: the row is an anchor, and `onClick` opens it in place. */
  href?: string;
  onClick?: (event: React.MouseEvent) => void;
  /** Tints the row to stand out: `out` for something wrong (an overdue source, a broken module), `mild` for something waiting (a restart). */
  tone?: "out" | "mild";
}

/**
 * A table as the console draws one, the one table of every page that is not a table of thousands (those are
 * VirtualTable's, which has this one's header): a header of plain words on a band and rows on hairlines, a row of one
 * line 34px tall and a row that holds more as tall as that takes, columns as the grid tracks `columns` give, each row a
 * link when it has one. On a phone the header goes, the first column leads each row and the rest follow it, each with
 * its column's name (the cell's `data-label`, which the sheet writes): beside the name when what it holds fits there,
 * under it at the row's whole width when it does not (a paragraph), so each cell after the first holds its content in
 * a box of its own for the sheet to place. Those marked `hide` and those with nothing in them are left out. A row with
 * a link stays a row of the table, its first cell holding the link (heard as a link, named by that cell), which a
 * press anywhere on the row follows; with no rows, the `empty` words are a row of their own, one cell across every
 * column.
 */
export function Table({ columns, rows, empty = "Nothing yet.", label }: { columns: readonly Column[]; rows: readonly TableRow[]; empty?: ReactNode; label?: string }) {
  const style = { "--table-columns": columns.map((column) => column.width ?? "minmax(0, 1fr)").join(" ") } as React.CSSProperties;
  const cellClass = (column: Column, i: number) =>
    ["c-table__cell", column.mono && "c-table__cell--mono", column.numeric && "c-table__cell--numeric", column.phone === "hide" && "c-table__cell--phone-hide", i === 0 && "c-table__cell--lead"]
      .filter(Boolean)
      .join(" ");
  return (
    <div className="c-table" role="table" aria-label={label} style={style}>
      <div className="c-table__head" role="row">
        {columns.map((column, i) => (
          <span key={column.label} role="columnheader" className={cellClass(column, i)}>
            {column.label}
          </span>
        ))}
      </div>
      {rows.length === 0 && (
        <div className="c-table__empty" role="row">
          <span role="cell" aria-colspan={columns.length}>
            {empty}
          </span>
        </div>
      )}
      {rows.map((row) => {
        return (
          <div key={row.key} role="row" className={`c-table__row${row.href ? " c-table__row--link" : ""}${row.tone ? ` c-table__row--${row.tone}` : ""}`}>
            {row.cells.map((cell, i) => (
              <span key={i} role="cell" className={cellClass(columns[i], i)} data-label={i === 0 ? undefined : columns[i].label}>
                {i > 0 ? (
                  <span className="c-table__value">{columns[i].mono ? <Figures>{cell}</Figures> : cell}</span>
                ) : row.href ? (
                  <a className="c-table__link" href={row.href} onClick={row.onClick}>
                    {cell}
                  </a>
                ) : (
                  cell
                )}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}
