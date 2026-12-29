// The Calendar's day (day.ts has its arithmetic), the calendar's building block: "it should almost feel like a time
// machine where I can go through moment by moment and I can see some summaries up top". Its summaries are the counts in
// the calendar's kind chips over it (CalendarView.tsx, day.ts's spanTally: "we can just combine the count. Into the
// filter chips"). Here the day event by event (DayList.tsx), with no
// hour grid and no empty hours ("I feel like the day view used to be like event by event as opposed to a fixed time
// grid ... on the days that I have a lot of spacing, I don't need to see that"): each card its kind draws on the day
// in time order, then what has no time apart under it, its time, its kind's icon on the day's line as its dot (as the week's),
// then what happened in the lines every row has (day.ts's rowWords): its title, a detail of one part beside it, and
// two parts or more on a line under it, with no card behind it, no length at its right and no time again (the captain:
// "We're not gonna show an event as taking up a whole row And we're not going to show duration on the right"), each as
// tall as its words, never as long as it ran (the list draws no hours to measure it against), a kind drawn as a line (a
// ritual) quieter still; the present a line on today. At the side the panel a kind brings beside the
// day (kindView.ts's dayPanel: friend map's everyone on the day, each opening that day's chat with them), the calendar
// drawing its box and the kind what is in it; with none, the list takes the room. Over the list + Hangout and + Call
// add one of the captain's own on the day (viewer/AddRow.tsx, the date filled in). ↑ and ↓ (or J and K) step
// from row to row; a click or Enter opens its row's drawer. A kind with no cards, or whose cards are never drawn, is
// never a row: the day counts it. Under the list, what the loaded modules draw beside the day (alongside.tsx: the photos
// attached to it and its entries). The week lists its days the same way (WeekList.tsx).
// The rows are one Tab stop (the seam's stops, DayList.tsx): ↑ ↓, Home and End among them, and the calendar's ↑ ↓ and
// K J from anywhere through the handle it gives (`moments`); a row the keyboard or a step reaches is brought to the
// middle. Opened from inside the calendar (`takeFocus`), the day puts the focus on its first row, or, with none, on itself.
// An event a kind draws as several cards (calendar.ts's eventOf) is one event: pointing at one marks them all as the
// pointer marks a card (is-hover, day.css), and opening one lights them all, as the week's (WeekList.tsx); another
// event of the same row (a night's In bed, beside its sleep) is neither.

import { useEffect, useMemo, useRef, useState } from "react";
import { countText, timeText } from "../../format.ts";
import { Stop, type StopsHandle } from "../../ui/stops.tsx";
import { Icon, type IconDrawing, type IconName } from "../icons.tsx";
import { addTitle } from "../../AddRow.tsx";
import type { DayRow, KindSpec } from "../../wire.ts";
import { eventOf, type CalendarEvent } from "./calendar.ts";
import { EVENTS_DAY_BEGINS, zoneText } from "./dates.ts";
import { isLineRow, momentsOf, noMomentsText, rowWords, type DayItem } from "./day.ts";
import { useTouch } from "./narrow.ts";
import { DayList } from "./DayList.tsx";
import { eventIcon, lookClass, type CalendarKind, type DayNames } from "./kind.ts";
import type { KindDayPanel, PersonLinkOf } from "./kindView.ts";
import "./day.css";
import { zonePlace } from "../../../src/time.ts";
import { Button } from "../../ui/button.tsx";
import { DayAlongside } from "../../alongside.tsx";

export function DayView({
  day, from, isToday, isFuture, now, events, rows, names, people, hidden, showHidden, kinds, hiding, panel, personLink, loading, openKey, adds, onShowHidden, onOpen, onAdd, moments, takeFocus = 0,
}: {
  day: string;
  /** The day's start, ms. */
  from: number;
  isToday: boolean;
  /** A day still to come: no "Nothing" on it. */
  isFuture: boolean;
  now: number;
  /** Every card of the day, of every kind (the kinds narrow them here). */
  events: readonly CalendarEvent[];
  /** The day's rows in the calendar, and the names of the people they name. */
  rows: readonly DayRow[];
  names: DayNames;
  /** The names of the people the cards name. */
  people: Record<number, string>;
  /** Who each module hides, of everyone on the day; left out of a panel's lists of people unless `showHidden`. */
  hidden: Readonly<Record<string, ReadonlySet<number>>>;
  showHidden: boolean;
  /** The kinds on. */
  kinds: readonly CalendarKind[];
  /** Whether a kind drawn on the day is off (day.ts's hidesMoments): an empty day then says nothing is shown, not that nothing happened. */
  hiding: boolean;
  /** The panel beside the list, and its kind's key (its box's class); none, and the list takes the room. */
  panel: { kind: string; panel: KindDayPanel } | null;
  /** Where a person a day row names leads, by its module. */
  personLink: PersonLinkOf;
  loading: boolean;
  /** The block whose drawer is open. */
  openKey: string | null;
  /** The tables a row of the captain's own can be added to on the day (hangouts, calls): an Add each. */
  adds: readonly KindSpec[];
  onShowHidden: (show: boolean) => void;
  onOpen: (event: CalendarEvent) => void;
  onAdd: (spec: KindSpec) => void;
  /** The handle on the day's rows (the calendar's: it steps them from anywhere). */
  moments: StopsHandle;
  /** Opened from inside the calendar (a day stepped to, a day's head pressed): as it is drawn with one, and at each new one, a number other than 0 puts the focus on the day. */
  takeFocus?: number;
}) {
  const items = useMemo(() => momentsOf(events, day, EVENTS_DAY_BEGINS, kinds), [events, day, kinds]);
  const kindOf = useMemo(() => new Map(kinds.map((kind) => [kind.kind, kind])), [kinds]);

  // The row stepped to, by its place in the list; none at first. A row takes it as it takes the focus.
  const [cursor, setCursor] = useState<number | null>(null);
  // The event pointed at (eventOf), whose every card is marked; none at first.
  const [pointed, setPointed] = useState<string | null>(null);
  const at = cursor !== null && cursor < items.length ? cursor : null;
  const step = (by: number) => moments.step(by, { preventScroll: true });

  // Opened from inside the calendar: the focus on the day's row (the first, as it is drawn), or, on a day with no row,
  // on the day itself, not on nothing, unless it has gone somewhere since.
  const main = useRef<HTMLElement>(null);
  const bare = !loading && items.length === 0;
  const waiting = useRef(false);
  useEffect(() => {
    if (takeFocus === 0) return;
    waiting.current = true;
    moments.focus();
  }, [takeFocus]);
  useEffect(() => {
    if (!waiting.current || loading) return;
    waiting.current = false;
    const active = document.activeElement;
    if (bare && (active === null || active === document.body)) main.current?.focus();
  }, [loading, bare, takeFocus]);

  const timed = items.filter((item) => !item.event.allDay).length;
  // The keys that step (↑ ↓) are said on the two buttons that step (their titles), not in the bar, where they were
  // cut short. On a touch screen, with no keys, the count is the moments' alone ("13 moments").
  const touch = useTouch();
  return (
    <div className="cal-dayv">
      <div className={panel ? "cal-dayv__body" : "cal-dayv__body is-alone"}>
        <section className="cal-dayv__main" ref={main} tabIndex={bare ? -1 : undefined} aria-label="The day, event by event" aria-busy={loading}>
          <div className="cal-dayv__steps">
            <span className="cal-zone" title={`${zonePlace()}'s clock`}>{zoneText(from)}</span>
            <span className="cal-dayv__where">
              {loading
                ? "loading…"
                : items.length === 0
                  ? ""
                  : at === null
                    ? touch
                      ? `${countText(items.length)} ${items.length === 1 ? "moment" : "moments"}`
                      : `${countText(timed)} at a time${items.length > timed ? ` · ${countText(items.length - timed)} with no time` : ""}`
                    : `${at + 1} of ${countText(items.length)} · ${items[at].event.allDay ? "No time" : timeText(items[at].event.at)}`}
            </span>
            <span className="cal-dayv__step-buttons">
              {adds.map((spec) => (
                <Button key={spec.kind} className="cal-dayv__add" title={`${addTitle(spec)} on this day: it goes in the record of edits, and Undo takes it away again`} onPress={() => onAdd(spec)}>
                  <span aria-hidden="true">+</span> {spec.noun[0][0].toUpperCase() + spec.noun[0].slice(1)}
                </Button>
              ))}
              <Button label="The moment before" title="The moment before (↑)" disabled={items.length === 0 || at === 0} onPress={() => step(-1)}>
                <Icon name="prev" className="cal-icon--up" />
              </Button>
              <Button label="The moment after" title="The moment after (↓)" disabled={items.length === 0 || at === items.length - 1} onPress={() => step(1)}>
                <Icon name="next" className="cal-icon--down" />
              </Button>
            </span>
          </div>
          <DayList
            items={loading ? [] : items}
            now={isToday ? now : null}
            label="The day's events"
            empty={loading || isFuture ? null : noMomentsText(hiding || events.some((event) => event.offTimeline))}
            current={at === null ? undefined : items[at].event.key}
            handle={moments}
            line={(event) => isLineRow(event, kinds)}
            icon={(event) => eventIcon(event, kindOf.get(event.kind)!)}
            row={(item, index) => (
              <Moment
                item={item}
                kind={kindOf.get(item.event.kind)!}
                index={index}
                on={index === at}
                lit={openKey === eventOf(item.event)}
                marked={pointed === eventOf(item.event)}
                partIcon={(kind) => kindOf.get(kind)?.icon ?? "events"}
                onPoint={setPointed}
                onFocus={setCursor}
                onOpen={onOpen}
              />
            )}
          />
          {!loading && (
            <div className="cal-dayv__alongside">
              <DayAlongside day={day} on="events" />
            </div>
          )}
        </section>
        {panel && (
          <aside className={`cal-dayv__side cal-dayv__side--${panel.kind}`} aria-label={panel.panel.label}>
            {panel.panel.content({ day, loading, isFuture, cards: events, people, rows, names, hidden, showHidden, onShowHidden, personLink })}
          </aside>
        )}
      </div>
    </div>
  );
}

/**
 * A row (its kind's icon is its dot, and its time down the left, on the day's line beside it: DayList.tsx), in the
 * lines every row has (rowWords): its title, with a detail of one part beside it, a detail of two parts or more on
 * a line under it, and each card drawn inside it (a plan that was this hangout) on a line of its own with its kind's
 * icon, as tall as those words, with no card behind it until it is pointed at, stepped to or opened; a kind
 * drawn as a line (a ritual) quieter. A stop of the day's rows; reached by the keyboard or a step, not a press, it is
 * brought to the middle. Named by its row's words (rowWords' `words`). Each piece after its title begins with a space
 * of its own, so its words stay apart as text (axe's label-in-name check and a copy read them so); a space at the start
 * of a flex item's line is never drawn, so its look is as it was.
 */
function Moment({
  item, kind, index, on, lit, marked, partIcon, onPoint, onFocus, onOpen,
}: {
  item: DayItem;
  kind: CalendarKind;
  /** The icon of a card drawn inside it, by its kind. */
  partIcon: (kind: string) => IconName | IconDrawing;
  index: number;
  on: boolean;
  /** Its event's drawer is open: every card of it is lit. */
  lit: boolean;
  /** Its event is pointed at, here or at another of its cards: every card of it is marked. */
  marked: boolean;
  onPoint: (event: string | null) => void;
  onFocus: (index: number) => void;
  onOpen: (event: CalendarEvent) => void;
}) {
  /** Whether a press is putting the focus here (the row is where it was pressed: it stays there). */
  const pressing = useRef(false);
  const { event } = item;
  const line = kind.cards?.line === true;
  const { title, aside, under, foldedIn, words } = rowWords(item);
  return (
    <Stop
      stop={event.key}
      className={`cal-moment cal-card--${event.kind}${lookClass(event)}${line ? " is-line" : ""}${on ? " is-on" : ""}${lit ? " is-lit" : ""}${marked ? " is-hover" : ""}`}
      data-key={event.key}
      data-touch="common"
      aria-label={words}
      title={words}
      onPointerEnter={() => onPoint(eventOf(event))}
      onPointerLeave={() => onPoint(null)}
      onPointerDown={() => void (pressing.current = true)}
      onFocus={(focus) => {
        if (!pressing.current) focus.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" });
        pressing.current = false;
        onFocus(index);
      }}
      onBlur={() => void (pressing.current = false)}
      onClick={() => onOpen(event)}
    >
      <span className="cal-moment__head">
        <span className="cal-moment__title">{title}</span>
        {aside && <span className="cal-moment__aside">{" "}{aside}</span>}
      </span>
      {under && <span className="cal-moment__meta">{" "}{under}</span>}
      {foldedIn.map((part) => (
        <span key={part.key} className={`cal-moment__part cal-card--${part.kind}`}>
          {" "}
          <Icon name={partIcon(part.kind)} />
          {part.title}
        </span>
      ))}
    </Stop>
  );
}
