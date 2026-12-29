// The week event by event (day.ts's weekListOf orders it): the captain's "Explore if weekly calendar could also look like
// day calendar with the events event by event layout", and then "this is a backwards looking calendar, so we don't
// actually need the grid", so it is the week's only layout, its hours grid gone.
// The same seven columns, Monday to Sunday, under the same heads and summary rows (the page gives them: the days' heads,
// and a row for each kind on that has one, in the kinds' order, each stacked under those before it: its boxes here,
// what is in them the kind's), but each column lists its day's events one by one in the order they began, as the day
// does (DayList.tsx): each at its time, on a timeline down the column (the captain's "the
// time series dot format. But just put time and icon in the first line an icon is the dot essentially and then the
// second line is the action"): in the lines every row has, the day's too (day.ts's rowWords): its time alone beside its
// kind's icon, the icon the timeline's dot; then its title, with a detail of one part beside it ("Plank 1:14"); then a
// detail of two parts or more on a third line ("5.8 km · 56 min", "Phone · 3 min"). Then what has no time, a section of
// its own under the timeline as the day's (day.ts's untimedFrom): the line stops at the last event at a time, a dotted
// rule saying "No time" parts them, and their dots stand on no line. A kind drawn as a line (a ritual) is
// quieter. No hours are
// drawn, so a quiet day is short and the columns end where their days do; the present is a dot on the same timeline,
// on today where it falls. A desk's: a phone's week is its days in a row and the day picked under them (PhoneWeek.tsx),
// that day drawn as its column is here (DayColumn).
// The whole week is one Tab stop (the seam's stops): the days' heads, the summary rows' faces and sums (the page and
// the kinds draw them, each a <Stop> keyed under its day: headStop, WeekSum.tsx) and the cards; Tab lands on the
// picked day's head, and the arrows go to the nearest stop that way as the week is laid out. A card the keyboard
// reaches is never left under the sticky rows (week.css's scroll margins).
// An event drawn in several places (one over a day's end, on each day it touches; calendar.ts's eventOf) is one event:
// pointing at one of its cards marks every one of them as the pointer marks a card (is-hover, week.css), and opening one
// lights them all (the captain: "Even when you highlight over one of them in the week view, the other one should also
// show because they're the same event"); another event of the same row (a night's In bed, beside its sleep) is neither.

import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { timeText } from "../../format.ts";
import { Stop, Stops, useStops } from "../../ui/stops.tsx";
import { Icon, type IconDrawing, type IconName } from "../icons.tsx";
import { eventOf, type CalendarEvent, type ListEvent } from "./calendar.ts";
import { longDateText } from "./dates.ts";
import { idleNow, idleRows, idleStyle, isFutureDay, nowIndex, rowWords, untimedFrom, type DayItem, type WeekDay } from "./day.ts";
import { lookClass } from "./kind.ts";
import "./week.css";

/**
 * A summary row over the lists (a kind's week row: Messaged, Agents): its key (its boxes' classes, `cal-wrow--<key>`),
 * what its label at the left says and its title, its height on a desk, and what its cell on each day holds. Its boxes
 * are drawn here, each sticky under the heads and the rows before it.
 */
export interface WeekRow {
  key: string;
  label: ReactNode;
  title: string;
  height: number;
  cell: (day: string, index: number) => ReactNode;
}

/** Where each of `rows` sits under the heads, px (the rows before it, stacked), and how tall they are together. */
function stackOf(rows: readonly WeekRow[]): { tops: number[]; all: number } {
  const tops: number[] = [];
  let all = 0;
  for (const row of rows) {
    tops.push(all);
    all += row.height;
  }
  return { tops, all };
}

/** A row's box's place in the stack: its top under the heads and its height, as custom properties week.css reads. */
const rowPlace = (top: number, height: number) => ({ "--cal-row-top": `${top}px`, "--cal-row-h": `${height}px` }) as CSSProperties;

/** A day's head's key among the week's stops: the one Tab lands on is the picked day's. */
export const headStop = (day: string): string => `${day}:head`;

/** A card's key among the week's stops: under its day, since a card over several days is in each of their columns. */
const cardStop = (day: string, key: string): string => `${day}:card:${key}`;

export function WeekList<E extends ListEvent = CalendarEvent>({
  week, now, nowDay, picked, openKey, loading, label, corner, head, rows = [], iconOf, partIcon, isLine = () => false, takeFocus = 0, onOpen,
}: {
  week: readonly WeekDay<E>[];
  now: number;
  nowDay: string;
  /** The day picked: Tab lands on its head. */
  picked: string;
  openKey: string | null;
  loading: boolean;
  /** The region's name: "The week's calendar". */
  label: string;
  /** The corner over the labels (the zone). */
  corner?: ReactNode;
  /** A day's head, the cell over its column. */
  head: (day: string, index: number) => ReactNode;
  /** The summary rows under the heads, in order. */
  rows?: readonly WeekRow[];
  /** A card's icon: its event's own, else its kind's (kind.ts's eventIcon). */
  iconOf: (event: E) => IconName | IconDrawing;
  /** The icon of a card drawn inside another (a plan that was a hangout: calendar.ts's foldParts), by its kind; with none, its line has no icon. */
  partIcon?: (kind: string) => IconName | IconDrawing;
  /** Whether a card's kind draws it as one quiet line (a ritual: "Wall sit 1:15"). */
  isLine?: (event: E) => boolean;
  /** Opened from inside the calendar: as it is drawn with one, and at each new one, a number other than 0 puts the focus on the picked day's head. */
  takeFocus?: number;
  onOpen: (event: E) => void;
}) {
  const stops = useStops();
  useEffect(() => {
    if (takeFocus !== 0) stops.focus(headStop(picked));
  }, [takeFocus]);

  // The event pointed at (eventOf), whose every card is marked; none at first.
  const [pointed, setPointed] = useState<string | null>(null);
  const stack = stackOf(rows);
  return (
    <div className="cal-grid-box cal-wlist-box">
      <Stops
        className="cal-scroll"
        role="region"
        aria-label={label}
        aria-busy={loading}
        arrows="layout"
        current={headStop(picked)}
        handle={stops}
      >
        <div
          className="cal-grid cal-wlist"
          style={{ gridTemplateColumns: `var(--cal-gutter) repeat(${week.length}, minmax(var(--cal-wcol), 1fr))`, gridTemplateRows: `repeat(${rows.length + 1}, auto) 1fr`, "--cal-rows": `${stack.all}px` } as CSSProperties}
        >
          <div className="cal-wlist__gutter">
            {corner}
            {rows.map((row, r) => (
              <div key={row.key} className={`cal-wrow-label cal-wrow-label--${row.key}`} title={row.title} style={rowPlace(stack.tops[r], row.height)}>
                {row.label}
              </div>
            ))}
            <div className="cal-wlist__rail" aria-hidden="true" />
          </div>
          {week.map(({ day, items }, i) => (
            <section key={day} className="cal-wlist__day" data-day={day} aria-label={longDateText(day)}>
              {head(day, i)}
              {rows.map((row, r) => (
                <div key={row.key} className={`cal-wrow cal-wrow--${row.key}${i === week.length - 1 ? " is-last" : ""}`} style={rowPlace(stack.tops[r], row.height)}>
                  {row.cell(day, i)}
                </div>
              ))}
              <DayColumn
                day={day}
                items={loading ? [] : items}
                now={day === nowDay ? now : null}
                last={i === week.length - 1}
                today={day === nowDay}
                empty={!loading && !isFutureDay(day, nowDay)}
                openKey={openKey}
                pointed={pointed}
                onPoint={setPointed}
                iconOf={iconOf}
                {...(partIcon ? { partIcon } : {})}
                isLine={isLine}
                onOpen={onOpen}
              />
            </section>
          ))}
        </div>
      </Stops>
    </div>
  );
}

/** A day's column: its events one by one, the present among them on today, or a quiet word for a day with none. The week's, and the phone's day under its week (PhoneWeek.tsx). */
export function DayColumn<E extends ListEvent>({
  day, items, now, last, today, empty, openKey, pointed, onPoint, iconOf, partIcon, isLine, onOpen,
}: {
  day: string;
  items: readonly DayItem<E>[];
  now: number | null;
  last: boolean;
  today: boolean;
  /** Whether a day with nothing says so (not while loading). */
  empty: boolean;
  openKey: string | null;
  /** The event pointed at (eventOf), and the pointer coming to one or leaving it. */
  pointed: string | null;
  onPoint: (event: string | null) => void;
  iconOf: (event: E) => IconName | IconDrawing;
  /** The icon of a card drawn inside another, by its kind. */
  partIcon?: (kind: string) => IconName | IconDrawing;
  isLine: (event: E) => boolean;
  onOpen: (event: E) => void;
}) {
  const present = nowIndex(items, now);
  const apart = untimedFrom(items);
  const idle = idleRows(items, now);
  const nowLine =
    now === null ? null : (
      <li key="now" className="cal-wnow" style={idleStyle(idleNow(items, now))} aria-label={`Now, ${timeText(now)}`}>
        <span>{timeText(now)}</span>
      </li>
    );
  return (
    <ol className={`cal-wcol${today ? " is-today" : ""}${last ? " is-last" : ""}`}>
      {items.map((item, i) => (
        <Fragment key={item.event.key}>
          {present === i && nowLine}
          {apart === i && (
            <li className="cal-wcol__apart">
              <span>No time</span>
            </li>
          )}
          <WeekRowItem
            stop={cardStop(day, item.event.key)}
            item={item}
            idle={idle[i]}
            lit={openKey === eventOf(item.event)}
            marked={pointed === eventOf(item.event)}
            onPoint={onPoint}
            icon={iconOf(item.event)}
            {...(partIcon ? { partIcon } : {})}
            line={isLine(item.event)}
            onOpen={onOpen}
          />
        </Fragment>
      ))}
      {present === items.length && nowLine}
      {items.length === 0 && empty && <li className="cal-wcol__none">Nothing</li>}
    </ol>
  );
}

/**
 * An event in its day's column, on the column's timeline (week.css), in the lines every row has (rowWords): its time
 * alone beside its icon, which sits on the timeline as its dot; then its title, with a detail of one part beside it;
 * then a detail of two parts or more on a line of its own. One with no time (all day, or a time not known) has its title
 * beside its icon instead (in a box of its own, `cal-wev__named`, which a desk's head lays out as its own and a phone's
 * wraps). Every card is as tall as its words, never as long as it ran: the week reads as a list of
 * moments.
 * Each piece after its first begins with a space of its own, so its words stay apart as text (axe's label-in-name
 * check and a copy read them so): a space at the start of a line is never drawn, and every piece starts one (a flex
 * item, a block or, a phone's detail beside its title, an inline block), so its look is as it was.
 */
function WeekRowItem<E extends ListEvent>({
  stop, item, idle, lit, marked, onPoint, icon, partIcon, line, onOpen,
}: {
  /** Its key among the week's stops. */
  stop: string;
  item: DayItem<E>;
  /** Apart from the event before, px, by how long the day was quiet (day.ts's idleRows). */
  idle: number;
  /** Its event's drawer is open: every card of it is lit. */
  lit: boolean;
  /** Its event is pointed at, here or at another of its cards: every card of it is marked. */
  marked: boolean;
  onPoint: (event: string | null) => void;
  icon: IconName | IconDrawing;
  /** The icon of a card drawn inside it, by its kind. */
  partIcon?: (kind: string) => IconName | IconDrawing;
  /** Its kind draws it as one quiet line. */
  line: boolean;
  onOpen: (event: E) => void;
}) {
  const { event } = item;
  const { when, title, aside, under, foldedIn, words } = rowWords(item);
  const named = (
    <>
      <span className="cal-wev__title">{title}</span>
      {aside && <span className="cal-wev__meta">{" "}{aside}</span>}
    </>
  );
  return (
    <li className={event.allDay ? "is-allday" : undefined} style={idleStyle(idle)}>
      <Stop
        stop={stop}
        className={`cal-wev cal-card--${event.kind}${lookClass(event)}${lit ? " is-lit" : ""}${marked ? " is-hover" : ""}${event.allDay ? " is-allday" : ""}${line ? " is-line" : ""}`}
        data-key={event.key}
        data-touch="common"
        title={words}
        aria-label={words}
        onPointerEnter={() => onPoint(eventOf(event))}
        onPointerLeave={() => onPoint(null)}
        onClick={() => onOpen(event)}
      >
        <span className="cal-wev__head">
          <span className="cal-tldot">
            <Icon name={icon} />
          </span>
          {when ? <span className="cal-wev__when">{when}</span> : <span className="cal-wev__named">{named}</span>}
        </span>
        {when && <span className="cal-wev__what">{" "}{named}</span>}
        {under && <span className="cal-wev__under">{" "}{under}</span>}
        {foldedIn.map((part) => (
          <span key={part.key} className={`cal-wev__part cal-card--${part.kind}`}>
            {" "}
            {partIcon && <Icon name={partIcon(part.kind)} />}
            {part.title}
          </span>
        ))}
      </Stop>
    </li>
  );
}
