// The day event by event (day.ts's dayListOf orders it), the frame the archive's day (DayView.tsx) draws its rows in: down the left each row's time (day.ts's rowWords:
// its start alone, never how long it ran; until when for one begun the day before), a line through the day with each row's kind's icon on it as its dot (in its kind's colour, the
// week's dot: calendar.css's .cal-tldot), and the row itself beside it, as its page draws it. No hours are drawn and no empty stretch is said: the rows follow each other however far apart they are
// ("on the days that I have a lot of spacing, I don't need to see that"). On today the present is a line where it falls.
// Those with no time come after the day, a section of their own (day.ts's untimedFrom): the line stops at the last row at a
// time, a dotted rule saying "No time" parts them from it, and their dots stand on no line, so they never read as having
// come later (the captain: "remove the connecting line and then add like a horizontal ... dotted line").
// The list is one Tab stop (the seam's stops): its page draws each row's card as a <Stop> keyed by its event, and ↑ ↓,
// Home and End move among them; Tab lands on the row the page names (`current`), else the first.

import { Fragment, type ReactNode } from "react";
import { timeText } from "../../format.ts";
import { Stops, type StopsHandle } from "../../ui/stops.tsx";
import { Icon, type IconDrawing, type IconName } from "../icons.tsx";
import type { CalendarEvent, Timed } from "./calendar.ts";
import { idleNow, idleRows, idleStyle, nowIndex, rowWords, untimedFrom, type DayItem } from "./day.ts";
import { lookClass } from "./kind.ts";

/** What the day's list draws of a row beside its card: its time, its kind, its words (rowWords) and its own look (its dot's, as its card's). */
type DayListEvent = Timed & Pick<CalendarEvent, "kind" | "title" | "detail" | "details" | "cardLook">;

export function DayList<E extends DayListEvent>({
  items, now, empty, label, current, handle, row, icon, line = () => false,
}: {
  items: readonly DayItem<E>[];
  /** The present, on today alone; null on another day. */
  now: number | null;
  /** What a day with no row says, or null to say nothing (the page says it). */
  empty: ReactNode;
  label: string;
  /** The key of the row the page is on (its event's): Tab lands on it. */
  current?: string;
  /** A handle on the rows, to step them from code (the page's ↑ and ↓ from anywhere). */
  handle?: StopsHandle;
  /** A row's card, beside its time and its dot: a <Stop> keyed by its event's key. */
  row: (item: DayItem<E>, index: number) => ReactNode;
  /** A row's icon, its dot on the line: its event's own, else its kind's (kind.ts's eventIcon). */
  icon: (event: E) => IconName | IconDrawing;
  /** Whether a row's card is one short line (a ritual), so its time and its dot sit level with that line and it packs close to its neighbours. */
  line?: (event: E) => boolean;
}) {
  const present = nowIndex(items, now);
  const apart = untimedFrom(items);
  const idle = idleRows(items, now);
  const nowLine =
    now === null ? null : (
      <li key="now" className="cal-tl__now" style={idleStyle(idleNow(items, now))}>
        <span className="cal-tl__time">{timeText(now)}</span>
        <span>Now</span>
      </li>
    );
  return (
    <Stops as="ol" className="cal-tl" aria-label={label} arrows="column" current={current} handle={handle}>
      {items.map((item, i) => (
        <Fragment key={item.event.key}>
          {present === i && nowLine}
          {apart === i && (
            <li className="cal-tl__apart">
              <span className="cal-tl__time">No time</span>
            </li>
          )}
          <DayListRow item={item} icon={icon(item.event)} idle={idle[i]} line={line(item.event)}>
            {row(item, i)}
          </DayListRow>
        </Fragment>
      ))}
      {present === items.length && nowLine}
      {items.length === 0 && empty !== null && <li className="cal-tl__none">{empty}</li>}
    </Stops>
  );
}

/** A row (apart from the one before by how long the day was quiet, day.ts's idleRows): its time (none for one with no time), its kind's icon as its dot in its own look, and its card. */
function DayListRow({ item, icon, idle, line, children }: { item: DayItem<DayListEvent>; icon: IconName | IconDrawing; idle: number; line: boolean; children: ReactNode }) {
  const { event, before } = item;
  return (
    <li className={`cal-tl__row${event.allDay ? " is-allday" : ""}${line ? " is-line" : ""}`} style={idleStyle(idle)}>
      <span className="cal-tl__time" title={before ? "Begun the day before" : undefined}>
        {rowWords(item).when ?? ""}
      </span>
      <span className={`cal-tl__dot cal-tldot cal-card--${event.kind}${lookClass(event)}`} aria-hidden="true">
        <Icon name={icon} />
      </span>
      <div className="cal-tl__card">{children}</div>
    </li>
  );
}
