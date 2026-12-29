// A habit's time of day, in the sheet a habit's name opens on the Daily tab (HabitViews.tsx): take B of the takes, the
// captain's pick ("B, T2", 25 November 2026). A line of words (when it is usually done, how many done days have a
// time: those from the plot's first day, or all of them when it shows all, to the newest, today's untimed tick among
// them), then the plot: every day a line, newest at the top, each known time a dot at its time of the ritual day, which
// runs from 06:00 to 06:00 (after midnight shaded), on to the next whole hour for a doing kept past the next 06:00 on a
// day that morning's sleep closed later, or back to the hour for one before 06:00 on a day that opened earlier, the
// clock's mark at an edge then said in place of a 06:00 too near it to read; the middle half of the times a band, half-hour bins over it, and a
// due-by time a dashed line. A time he stated and his message's arrival are drawn alike (his T2); a dot's words say
// which it was. A habit whose times span more than twelve weeks opens on the latest twelve, with all of them a switch
// away. Pointing at a dot, or tapping it on a phone, shows its day and time (pointing.tsx). The arithmetic is
// timeOfDay.ts's; the look timeOfDay.css's, in the skin's tokens.

import { useState, type ReactNode } from "react";
import { Figures, LOCALE, Segmented } from "life-archive/sdk/viewer.ts";
import { isMonday, tickOf } from "./dots.ts";
import { usePointing } from "./pointing.tsx";
import {
  afterMidnight,
  BASIS_WORDS,
  binsOf,
  clockText,
  coverageText,
  DAY_MINUTES,
  daysBetween,
  dueMinuteOf,
  MIDNIGHT,
  nextMorning,
  plotDays,
  plotSpanOf,
  spansMore,
  spreadOf,
  timedDays,
  usuallyText,
  type HabitTime,
} from "./timeOfDay.ts";
import "./timeOfDay.css";

/** The plot's drawing units: as wide as a desk's sheet; it scales to the sheet's width, a phone's too. */
const WIDTH = 400;
/** The dates' column at its left, and the bins' strip over it. */
const LEFT = 46;
const BINS = 26;
/** A day's line: taller when there are few of them. */
const lineOf = (days: number) => (days <= 30 ? 10 : 6);
/** The clock's marks along the foot, each 06:00, 12:00, 18:00, 00:00 and 06:00 of the day. */
const MARKS = [0, 360, 720, MIDNIGHT, DAY_MINUTES];
/** How near, in drawing units, a mark may come to a labelled edge and keep its own label: a clock's width and a gap. */
const LABEL_ROOM = 34;

const dayWords = new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayText = (day: string) => dayWords.format(new Date(`${day}T00:00:00Z`));

/** A dot's words: its day, its time and how that time is known ("Tue 24 Nov · 01:31, after midnight · time told"). */
export const timeWords = (time: HabitTime): string =>
  `${dayText(time.date)} · ${clockText(time.minute)}${nextMorning(time.minute) ? ", the next morning" : afterMidnight(time.minute) ? ", after midnight" : ""} · ${BASIS_WORDS[time.basis]}`;

export function TimeOfDay({ name, times, doneDays, dueBy }: { name: string; times: readonly HabitTime[]; doneDays: readonly string[]; dueBy: string | null }): ReactNode {
  const [all, setAll] = useState(false);
  const { block, handlers, tip } = usePointing();
  const more = spansMore(times);
  const recent = more && !all;
  const days = plotDays(times, recent);
  const shown = times.filter((time) => days.length > 0 && time.date >= days.at(-1)!);
  const shownDone = recent ? doneDays.filter((day) => day >= days.at(-1)!) : doneDays;
  const spread = spreadOf(shown);
  if (!spread || days.length === 0) return null;

  const line = lineOf(days.length);
  const top = BINS + 6;
  const height = days.length * line;
  const across = WIDTH - LEFT;
  const span = plotSpanOf(shown);
  const x = (minute: number) => LEFT + ((minute - span.from) / (span.to - span.from)) * across;
  const marks = [...new Set([span.from, ...MARKS, span.to])];
  const labelled = marks.filter((minute) => minute === span.from || minute === span.to || (x(minute) - x(span.from) >= LABEL_ROOM && x(span.to) - x(minute) >= LABEL_ROOM));
  const y = (day: string) => top + daysBetween(day, days[0]!) * line + line / 2;
  const bins = binsOf(shown, span);
  const most = Math.max(1, ...bins);
  const due = dueMinuteOf(dueBy);
  const binWidth = across / bins.length;

  return (
    <div className="tod" ref={block}>
      <p className="tod__usually">{usuallyText(spread)}</p>
      <p className="tod__count">
        <Figures>{`${coverageText(shown, shownDone.length)} · median ${clockText(spread.median)}`}</Figures>
      </p>
      {more && (
        <Segmented
          label="Days shown"
          touch="rare"
          segments={[
            { key: "recent", label: "12 weeks" },
            { key: "all", label: "All" },
          ]}
          chosen={all ? "all" : "recent"}
          onChoose={(key) => setAll(key === "all")}
        />
      )}
      <div className="tod__plot" {...handlers}>
        <svg
          viewBox={`0 0 ${WIDTH} ${top + height + 20}`}
          role="img"
          aria-label={`${name}: ${usuallyText(spread).toLowerCase()}, from ${timedDays(shown)} ${timedDays(shown) === 1 ? "day" : "days"} with a time; earliest ${clockText(spread.earliest)}, latest ${clockText(spread.latest)}`}
        >
          {bins.map((count, at) =>
            count === 0 ? null : (
              <rect key={`bin${at}`} className="tod__bin" x={LEFT + at * binWidth + 0.5} y={BINS - (count / most) * BINS} width={binWidth - 1} height={(count / most) * BINS} rx={1} />
            ),
          )}
          <rect className="tod__night" x={x(MIDNIGHT)} y={top} width={x(span.to) - x(MIDNIGHT)} height={height} />
          <rect className="tod__band" x={x(spread.from)} y={top} width={Math.max(1, x(spread.to) - x(spread.from))} height={height} />
          {marks.map((minute) => (
            <line key={`mark${minute}`} className="tod__grid" x1={x(minute)} x2={x(minute)} y1={top} y2={top + height} />
          ))}
          {days.map((day, at) =>
            isMonday(day) || (at === 0 && !days.slice(1, 4).some(isMonday)) ? (
              <g key={`day${day}`}>
                <line className="tod__week" x1={LEFT} x2={WIDTH} y1={top + at * line} y2={top + at * line} />
                <text className="c-axis" x={LEFT - 6} y={top + at * line + line / 2 + 3} textAnchor="end">
                  {tickOf(day)}
                </text>
              </g>
            ) : null,
          )}
          {due !== null && <line className="tod__due" x1={x(due)} x2={x(due)} y1={top} y2={top + height} />}
          {shown.map((time, at) => (
            <circle key={`${time.date}/${time.minute}/${at}`} className="tod__dot" cx={x(time.minute)} cy={y(time.date)} r={line > 6 ? 3.4 : 2.7} data-dot={`${time.date}/${time.minute}/${at}`} aria-label={timeWords(time)} />
          ))}
          {labelled.map((minute) => (
            <text key={`clock${minute}`} className="c-axis" x={x(minute)} y={top + height + 15} textAnchor={minute === span.from ? "start" : minute === span.to ? "end" : "middle"}>
              {clockText(minute)}
            </text>
          ))}
        </svg>
      </div>
      {due !== null && (
        <p className="tod__key">
          <Figures>{`Dashed: due by ${dueBy}`}</Figures>
        </p>
      )}
      {tip}
    </div>
  );
}
