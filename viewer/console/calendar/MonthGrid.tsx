// The calendar's month (CalendarView.tsx shows it at ?view=month): a week a row, a day a cell, each day tinted by the
// total of the first kind on that asks (its `total.shades`: his messages) and its counts along its foot.
//
// Its keys: the month is one Tab stop (the seam's stops), landing on the day the calendar is on (always one of the
// month's own days); the arrows go by where things are, ←→ a day along its week (onto and off the week's number at the
// row's left), ↑↓ the same day a week before or after (a week's number to the next one), held at the month's edges;
// Home and End go to the week's Monday and Sunday; Enter, Space or a press opens the day (a week's number, its week).
// Every arrow and Home or End it takes is marked used, so the calendar's own ←→ (the month before or after) never
// also act on it. Opened from inside the calendar (`takeFocus`), it puts the focus on the day the calendar is on.

import { useEffect, type KeyboardEvent } from "react";
import { Stop, Stops, useStops } from "../../ui/stops.tsx";
import { Icon } from "../icons.tsx";
import { isFutureDay } from "./day.ts";
import { countOn, dayCounts, glanceText, shadeOf, type DayGlance } from "./calendar.ts";
import { dayNumber, longDateText, spanText, weekdayText, weekNumber } from "./dates.ts";
import type { CalendarKind } from "./kind.ts";
import "./month.css";

/** Home and End: the focus to the week's Monday or Sunday, the press the month's (the stops' own would go to the month's ends). */
function rowEnds(event: KeyboardEvent<HTMLElement>) {
  if ((event.key !== "Home" && event.key !== "End") || event.altKey || event.ctrlKey || event.metaKey) return;
  const days = event.currentTarget.closest(".cal-month__week")?.querySelectorAll<HTMLElement>(".cal-mday");
  if (!days || days.length === 0) return;
  event.preventDefault();
  days[event.key === "Home" ? 0 : days.length - 1].focus();
}

/**
 * The month at a glance: the weekdays' names, then a week a row, its number at the left opening the week, and a day a
 * cell, a day of another month dimmed; each its date (today underlined, the day picked in the accent), its tint (the
 * total of the first kind on that shades, a quarter of the month's busiest a step), and at its foot one line of each
 * kind on that it has, an icon and a count each (who was with it in its title: the hangouts'); on a phone a dot for
 * each kind of card. Of the kinds on alone, in their order. A cell opens its day.
 */
export function MonthGrid({
  days, month, today, picked, glances, kinds, loading, takeFocus = 0, onDay, onWeek,
}: {
  days: readonly string[];
  month: string;
  today: string;
  picked: string;
  glances: readonly DayGlance[];
  /** The kinds on, in their order. */
  kinds: readonly CalendarKind[];
  loading: boolean;
  /** Opened from inside the calendar: as it is drawn with one, and at each new one, a number other than 0 puts the focus on the day picked. */
  takeFocus?: number;
  onDay: (day: string) => void;
  onWeek: (monday: string) => void;
}) {
  const byDay = new Map(glances.map((glance) => [glance.day, glance]));
  const shading = kinds.find((kind) => kind.total?.shades);
  const carded = kinds.filter((kind) => kind.cards);
  const busiest = shading ? Math.max(0, ...glances.filter((glance) => glance.day.startsWith(month)).map((glance) => countOn(glance, shading))) : 0;
  const stops = useStops();
  useEffect(() => {
    if (takeFocus !== 0) stops.focus(picked);
    // The day picked as the focus is asked for: a day picked later is the Tab stop's business, not a new focus.
  }, [takeFocus]);
  return (
    <div className="cal-month-box">
      <Stops
        className="cal-month"
        role="region"
        aria-label="The month's calendar"
        aria-busy={loading}
        style={{ gridTemplateRows: `auto repeat(${days.length / 7}, minmax(var(--cal-mrow), 1fr))` }}
        arrows="layout"
        current={picked}
        handle={stops}
      >
        <div className="cal-month__heads" aria-hidden="true">
          <div className="cal-month__head cal-month__head--wk">Wk</div>
          {days.slice(0, 7).map((day) => (
            <div key={day} className="cal-month__head">
              {weekdayText(day)}
            </div>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, row) => {
          const week = days.slice(row * 7, row * 7 + 7);
          const n = weekNumber(week[0]);
          return (
            <div key={row} className={`cal-month__week${week.includes(today) ? " is-now" : ""}`}>
              <Stop
                stop={`week:${week[0]}`}
                className="cal-mweek"
                data-touch="rare"
                aria-label={`Week ${n}, ${spanText(week)}: open the week`}
                title={`Open the week of ${spanText(week)}`}
                onKeyDown={rowEnds}
                onClick={() => onWeek(week[0])}
              >
                <span className="cal-mweek__num">{n}</span>
                <Icon name="next" />
              </Stop>
              {week.map((day) => {
                const glance = byDay.get(day);
                const out = !day.startsWith(month);
                const shade = shading && glance && !out ? shadeOf(countOn(glance, shading), busiest) : 0;
                const label = `${longDateText(day)}: ${loading ? "loading" : glance ? glanceText(glance, kinds) : isFutureDay(day, today) ? "still to come" : "Nothing"}. Open the day.`;
                return (
                  <Stop
                    key={day}
                    stop={day}
                    className={`cal-mday${out ? " is-out" : ""}${day === today ? " is-today" : ""}${day === picked ? " is-picked" : ""}`}
                    data-day={day}
                    data-shade={shade}
                    aria-label={label}
                    title={label}
                    onKeyDown={rowEnds}
                    onClick={() => onDay(day)}
                  >
                    <span className="cal-mday__head">
                      <span className="cal-mday__num">{dayNumber(day)}</span>
                    </span>
                    {glance && (
                      <>
                        <span className="cal-mday__chips">
                          {dayCounts(glance, kinds).map((n) => (
                            <span key={n.kind} className={`cal-mchip cal-card--${n.kind}${n.look}`} title={n.title}>
                              <Icon name={n.icon} />
                              {n.short}
                            </span>
                          ))}
                        </span>
                        <span className="cal-mday__dots" aria-hidden="true">
                          {dayCounts(glance, carded).map((n) => <i key={n.kind} className={`cal-mdot cal-mdot--${n.kind}${n.look}`} />)}
                        </span>
                      </>
                    )}
                  </Stop>
                );
              })}
            </div>
          );
        })}
      </Stops>
    </div>
  );
}
