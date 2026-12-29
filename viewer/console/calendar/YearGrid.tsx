// The Calendar's year (year.ts has its arithmetic): its totals are the counts in the calendar's kind chips over it (how
// many, on how many days, and its active days after them: CalendarView.tsx, year.ts's yearTally); here twelve small months, Monday first, each day a square shaded by how much happened on it, from
// none to four steps of the accent, today ringed, a day still to come blank. A month is what the year picks ("year
// where we can only select month"): the whole small month is one button that opens it. Hovering a day shows its
// counts above it; a day opens nothing of its own.
//
// Its keys: the months are one Tab stop (the seam's stops), landing on the calendar's month; the arrows go to the
// nearest month that way as they are laid out (two, three, four or six a row, by the box's width), held at the edges
// and marked used, so the calendar's own ←→ (the year before or after) never also act on them; Home and End go to
// January and December; Enter, Space or a press opens the month. Opened from inside the calendar (`takeFocus`), it puts
// the focus on the calendar's month. A day's counts are the pointer's alone (the seam's PointerTip): they are the
// month's, a press away. The legend's note on how a day is shaded is a Tip, reached by the pointer, the focus and a tap.
//
// The legend and each month are named by what they show, with words for a screen reader alone (`console__sr`) around
// it, never by an aria-label: a month's squares, though hidden from a screen reader, are words on the screen, so no
// label could hold every word the button shows, as WCAG 2.5.3 (label in name, axe's label-content-name-mismatch) asks
// of a labelled control. The spaces between those words are text of their own, outside every span: a flex box draws
// none of them, and a name keeps them where it would drop a space at a span's edge.

import { useEffect, useMemo, type PointerEvent as ReactPointerEvent } from "react";
import { TIME_ZONE, dayStart, LOCALE } from "../../../src/time.ts";
import { Stop, Stops, useStops } from "../../ui/stops.tsx";
import { PointerTip, Tip, usePointerTip } from "../../ui/tip.tsx";
import { Icon } from "../icons.tsx";
import { countLabel, countValue, countWords } from "./calendar.ts";
import { dayNumber, longDateText, monthOf, weekdayOf, weekdayText, weekOf } from "./dates.ts";
import { monthTally, type MonthCount, type YearDay, type YearPlan } from "./year.ts";
import { isFutureDay } from "./day.ts";
import type { CalendarKind } from "./kind.ts";
import "./year.css";

const MONTH_NAME = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, month: "long" });

/** The cells a month takes at most: six weeks of seven days. Every month keeps the room of all of them. */
const MONTH_CELLS = 42;

/** What a shade means, for the legend's note. */
const MEASURE =
  "Each kind on gives a day up to a point: its count against its busy day of the year (the 90th percentile of its days with any), " +
  "so a busy day's messages and a hangout weigh alike. A day's points add up; each shade is a quarter of the year's fullest day.";

export function YearGrid({
  months, plan, kinds, today, picked, loading, takeFocus = 0, onMonth,
}: {
  /** The first day of each of the year's months. */
  months: readonly string[];
  /** The year counted and shaded; null while it is read. */
  plan: YearPlan | null;
  /** The kinds on, in their order: the plan's kinds' words and icons. */
  kinds: readonly CalendarKind[];
  today: string;
  /**
   * The day the calendar is on: its month is the one Tab lands on. Left out, today's month when it is in this year,
   * else the year's first.
   */
  picked?: string;
  loading: boolean;
  /** Opened from inside the calendar: as it is drawn with one, and at each new one, a number other than 0 puts the focus on the calendar's month. */
  takeFocus?: number;
  onMonth: (first: string) => void;
}) {
  const byDay = useMemo(() => new Map((plan?.days ?? []).map((d) => [d.day, d])), [plan]);
  const tip = usePointerTip<string>();
  const stops = useStops();
  const on = (picked ?? today).slice(0, 7);
  const current = months.find((first) => first.startsWith(on)) ?? months[0];
  useEffect(() => {
    if (takeFocus !== 0) stops.focus(current);
    // The month as the focus is asked for: a month picked later is the Tab stop's business, not a new focus.
  }, [takeFocus]);

  // A day's counts over it, while a mouse or a pen rests on its square (a touch has no resting pointer).
  const onPointer = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    const square = (event.target as HTMLElement).closest<HTMLElement>(".cal-yday");
    const day = square?.dataset.day;
    if (square && day) tip.show(day, square);
    else tip.hide();
  };

  const kindOf = useMemo(() => new Map(kinds.map((kind) => [kind.kind, kind])), [kinds]);
  const shown = kinds.filter((kind) => plan?.kinds.some((k) => k.kind === kind.kind));
  return (
    <div className="cal-year-col">
      <div className="cal-year-box">
        <div className="cal-year" role="region" aria-label="The year's calendar" aria-busy={loading}>
          <div className="cal-year__head">
            <span className="cal-year__note">
              {loading || !plan ? "loading…" : `Shaded by ${shown.length === 0 ? "nothing on" : listText(shown.map((kind) => countLabel(kind).toLowerCase()))}`}
            </span>
            <Tip note={MEASURE} className="cal-year__legend" side="bottom">
              <span className="console__sr">How a day is shaded, from</span> Less
              {[0, 1, 2, 3, 4].map((shade) => (
                <i key={shade} className="cal-yday cal-yday--key" data-shade={shade} aria-hidden="true" />
              ))}{" "}
              <span className="console__sr">to</span> More
            </Tip>
          </div>
          <Stops className="cal-year__months" arrows="layout" current={current} handle={stops} onPointerOver={onPointer} onPointerLeave={() => tip.hide()}>
            {months.map((first) => {
              const name = MONTH_NAME.format(dayStart(first));
              const tally = loading || !plan ? [] : monthTally(plan, first, today);
              const said = tally.map((c) => countWords(kindOf.get(c.kind)!, c.total)).join(", ");
              return (
                <Stop
                  key={first}
                  stop={first}
                  className={`cal-ymonth${first.slice(0, 7) === today.slice(0, 7) ? " is-now" : ""}`}
                  onClick={() => onMonth(first)}
                >
                  <span className="cal-ymonth__name">{name}</span>{" "}
                  <span className="console__sr">{`${first.slice(0, 4)}${said ? `, ${said}` : ""}: open the month`}</span>
                  <span className="cal-ymonth__grid" aria-hidden="true">
                    {weekOf(first).map((day) => (
                      <span key={day} className="cal-ymonth__head">
                        {weekdayText(day).slice(0, 1)}
                      </span>
                    ))}
                    {weekdayOf(first) > 0 && <span style={{ gridColumn: `span ${weekdayOf(first)}` }} />}
                    {monthOf(first).map((day) => {
                      const future = isFutureDay(day, today);
                      const of = byDay.get(day);
                      return (
                        <span
                          key={day}
                          className={`cal-yday${day === today ? " is-today" : ""}${future ? " is-future" : ""}`}
                          data-day={day}
                          data-shade={loading || future || !of ? 0 : of.shade}
                        >
                          {dayNumber(day)}
                        </span>
                      );
                    })}
                    {/* Six weeks of room in every month, so a month of four or five ends where one of six does. */}
                    {Array.from({ length: MONTH_CELLS - weekdayOf(first) - monthOf(first).length }, (_, i) => (
                      <span key={i} className="cal-yblank" />
                    ))}
                  </span>
                  <MonthTally counts={tally} kindOf={kindOf} />
                </Stop>
              );
            })}
          </Stops>
          <PointerTip handle={tip} className="cal-ytip" gap={8}>
            {(day) => <DayTip day={day} of={byDay.get(day)} kinds={kinds} future={isFutureDay(day, today)} loading={loading} />}
          </PointerTip>
        </div>
      </div>
    </div>
  );
}

/** A small month's own tally under its days: each kind's icon and count, as the chips number them, quiet; with nothing to count, its room alone, so the months of a row end level. */
function MonthTally({ counts, kindOf }: { counts: readonly MonthCount[]; kindOf: ReadonlyMap<string, CalendarKind> }) {
  return (
    <span className="cal-ymonth__tally" aria-hidden="true">
      {counts.map((c) => (
        <span key={c.kind} className={`cal-ymonth__count cal-card--${c.kind}`} title={countWords(kindOf.get(c.kind)!, c.total)}>
          <Icon name={kindOf.get(c.kind)!.icon} />
          {countValue(kindOf.get(c.kind)!, c.total)}
        </span>
      ))}
    </span>
  );
}

/** "messages, calls and workouts". */
function listText(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** What the tip over a day says: its date, then each kind's count with its icon, or that it had nothing. */
function DayTip({ day, of, kinds, future, loading }: { day: string; of: YearDay | undefined; kinds: readonly CalendarKind[]; future: boolean; loading: boolean }) {
  const counts = of ? kinds.filter((kind) => (of.counts[kind.kind] ?? 0) > 0) : [];
  return (
    <>
      <strong>{longDateText(day)}</strong>
      {future ? (
        <span className="cal-ytip__none">Still to come</span>
      ) : loading || !of ? (
        <span className="cal-ytip__none">Loading…</span>
      ) : counts.length === 0 ? (
        <span className="cal-ytip__none">Nothing</span>
      ) : (
        <span className="cal-ytip__counts">
          {counts.map((kind) => (
            <span key={kind.kind} className={`cal-ytip__count cal-card--${kind.kind}`}>
              <Icon name={kind.icon} />
              {countWords(kind, of.counts[kind.kind]!)}
            </span>
          ))}
        </span>
      )}
    </>
  );
}
