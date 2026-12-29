// The phone's week (CalendarView.tsx shows it for the week on a phone, where it is the week and the day at once): the
// captain's "lets ditch the mobile day view. i want to combine day and week view, showing 7 boxes in one row as days of
// the week, then showing a day's timeline below. Use timeline from week view its better".
// Across the top the week's seven days, Monday first, a box each, one of them the day picked: the seam's segmented
// control (one of a few, all showing: one Tab stop, the arrows moving and choosing), drawn the calendar's way
// (`cal-pweek-days`, phoneWeek.css). A box is what the month's cell is on a phone, which already fits seven across a
// phone's width (402 px, an iPhone 17's: about 54 px a box): the weekday's short name, its date (today underlined, the
// day picked in the accent, its box raised as a chosen segment is), and a dot of each kind of card it has in its kind's
// colour (the month's .cal-mdot); its name for a screen reader says the day and what it holds (glanceText). No words of
// any event: seven boxes leave none room to be read.
// Under them the day picked, scrolling on its own under the boxes: the kinds' summary rows of that day (whom he
// messaged, the agents: the week's rows, WeekList.tsx's WeekRow), then its events one by one on its timeline as the week
// draws a day (WeekList.tsx's DayColumn: its look, its one line an event, a long one wrapping under itself rather than
// running past the screen's edge), then what the loaded modules draw beside the day (alongside.tsx: the photos attached
// to it). The panel a kind brings beside the day (friend map's everyone on the day) is no section here: it is a chip
// among the kinds' over the week (CalendarView.tsx, Kinds.tsx's PanelChip). The week is read whole, so a press on
// another box shows its day at once.
// The day's summaries and events are one Tab stop (the seam's stops: ↑ ↓ among them, and the calendar's ↑ ↓ and K J
// from anywhere through the handle it gives). Opened from inside the calendar (`takeFocus`), the focus goes on the
// picked day's box.

import { useEffect, useRef } from "react";
import { DayAlongside } from "../../alongside.tsx";
import { Segmented, type Segment } from "../../ui/segmented.tsx";
import { Stops, type StopsHandle } from "../../ui/stops.tsx";
import type { IconDrawing, IconName } from "../icons.tsx";
import { dayCounts, glanceText, type CalendarEvent, type DayGlance } from "./calendar.ts";
import { dayNumber, longDateText, weekdayText } from "./dates.ts";
import { isFutureDay, type WeekDay } from "./day.ts";
import type { CalendarKind } from "./kind.ts";
import { DayColumn, type WeekRow } from "./WeekList.tsx";
import "./phoneWeek.css";

/** What a day's box says to a screen reader: the day and what it holds of the kinds on ("Wednesday 2 December 2026: 3 calls · 1 hangout"). */
function boxName(day: string, glance: DayGlance | undefined, kinds: readonly CalendarKind[], loading: boolean, today: string): string {
  const holds = loading ? "loading" : glance ? glanceText(glance, kinds) : isFutureDay(day, today) ? "still to come" : "Nothing";
  return `${longDateText(day)}: ${holds}`;
}

export function PhoneWeek({
  days, picked, now, nowDay, glances, kinds, loading, week, rows, openKey, iconOf, partIcon, isLine, moments, takeFocus = 0, onPick, onOpen,
}: {
  /** The week's seven days, Monday first. */
  days: readonly string[];
  /** The day picked, one of `days`: its events under the boxes. */
  picked: string;
  now: number;
  nowDay: string;
  /** Each day at a glance (calendar.ts's glancesOf), for its box's dots and its name. */
  glances: readonly DayGlance[];
  /** The kinds on, in their order. */
  kinds: readonly CalendarKind[];
  loading: boolean;
  /** The week's lanes (day.ts's weekOf): the picked day's is drawn. */
  week: readonly WeekDay[];
  /** The kinds' summary rows, in order: each one's cell of the picked day over its events. */
  rows: readonly WeekRow[];
  openKey: string | null;
  iconOf: (event: CalendarEvent) => IconName | IconDrawing;
  /** The icon of a card drawn inside another (calendar.ts's foldParts), by its kind. */
  partIcon: (kind: string) => IconName | IconDrawing;
  isLine: (event: CalendarEvent) => boolean;
  /** The handle on the day's stops (the calendar's: it steps them from anywhere). */
  moments: StopsHandle;
  /** Opened from inside the calendar: as it is drawn with one, and at each new one, a number other than 0 puts the focus on the picked day's box. */
  takeFocus?: number;
  onPick: (day: string) => void;
  onOpen: (event: CalendarEvent) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takeFocus !== 0) box.current?.querySelector<HTMLElement>('[data-part="cal-pweek-days"] [data-checked]')?.focus();
  }, [takeFocus]);
  // Another day picked starts at its top.
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [picked]);

  const byDay = new Map(glances.map((glance) => [glance.day, glance]));
  const carded = kinds.filter((kind) => kind.cards);
  const segments: Segment[] = days.map((day) => {
    const glance = loading ? undefined : byDay.get(day);
    const name = boxName(day, glance, kinds, loading, nowDay);
    return {
      key: day,
      name,
      title: name,
      label: (
        <>
          <span className="cal-pweek__name">{weekdayText(day)}</span>
          <span className={`cal-pweek__num${day === nowDay ? " is-today" : ""}`}>{dayNumber(day)}</span>
          <span className="cal-pweek__dots" aria-hidden="true">
            {glance && dayCounts(glance, carded).map((n) => <i key={n.kind} className={`cal-mdot cal-mdot--${n.kind}${n.look}`} />)}
          </span>
        </>
      ),
    };
  });
  const index = days.indexOf(picked);
  const items = week.find((lane) => lane.day === picked)?.items ?? [];
  return (
    <div className="cal-pweek" ref={box}>
      <Segmented label="The week's days" part="cal-pweek-days" segments={segments} chosen={picked} onChoose={onPick} />
      <div className="cal-pweek__body" ref={body}>
        <Stops as="section" className="cal-pweek__day" aria-label={longDateText(picked)} aria-busy={loading} arrows="column" handle={moments}>
          {rows.map((row) => (
            <div key={row.key} className={`cal-wrow cal-wrow--${row.key}`}>
              {row.cell(picked, index)}
            </div>
          ))}
          <DayColumn
            day={picked}
            items={loading ? [] : items}
            now={picked === nowDay ? now : null}
            last
            today={picked === nowDay}
            empty={!loading && !isFutureDay(picked, nowDay)}
            openKey={openKey}
            pointed={null}
            onPoint={() => undefined}
            iconOf={iconOf}
            partIcon={partIcon}
            isLine={isLine}
            onOpen={onOpen}
          />
        </Stops>
        {!loading && (
          <div className="cal-pweek__alongside">
            <DayAlongside day={picked} on="events" />
          </div>
        )}
      </div>
    </div>
  );
}
