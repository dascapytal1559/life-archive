// The Daily tab's whole run (run.ts has its arithmetic, run.css its look): today carved out in a column of its own at
// the left, each row's today mark in it (done, not done, still going, or a grey dot when it is not asked today), then a
// gap, then every day before today as a thin tick, newest at the left (yesterday, beside today) and oldest at the right,
// fit to the card's width with no scrollbar. Each row is named at its newest end, the left, with how many of its counted
// days were done, today never among them until its day closes; a habit that began lately has its empty days before it
// at the right. A day it was not asked is a grey dot; a closed day with no answer is a not done, the red mark, counted
// ("On daily rituals no answer is considered not done"). When the days no longer
// fit at MIN_DAY_PX a day, the most recent that do are shown (a row's count says since when). There is no legend: the
// captain does not need one ("Don't need the legend"). A habit's days before its routine began have no cell. Pointing at a tick or
// today's mark, or tapping it on a phone, shows its date and what rituals says of it (pointing.tsx). A habit ticked by
// its owner (`tickable`: its tick habits asked today) has today's mark as a button: pressing it marks the habit done, or
// takes the tick back (`onTick`), and the mark says it is saving until rituals has it. A row with times to show
// (`openable`: a habit or check done at a known time at least once) has its name as a button (›) that opens its time of
// day (`onOpen`, the sheet HabitViews.tsx keeps; TimeOfDay.tsx), the captain's: "a time of day graph for any given habit
// when I click into it"; a row with none keeps its name as words ("if it doesn't have time of day, we don't need to
// show it").

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Button, Tip } from "life-archive/sdk/viewer.ts";
import { DONE_MARKS, isMonday, type DotRow, type Mark, type Slot } from "./dots.ts";
import { MARK_CLASS, usePointing } from "./pointing.tsx";
import { axisLabels, fitDays, runCount, runMark, runWords, type RunMark } from "./run.ts";
import "./run.css";

const RUN_CLASS: Record<RunMark, string> = { ...MARK_CLASS, not_asked: "not-asked", before: "before" };

export function RunRows({
  label,
  today,
  history,
  rows,
  tickable = new Set(),
  saving = null,
  onTick,
  openable = new Set(),
  opened = null,
  onOpen,
}: {
  label: string;
  today: Slot;
  history: readonly Slot[];
  rows: readonly DotRow[];
  /** The rows (habit ids) whose today can be ticked here. */
  tickable?: ReadonlySet<string>;
  /** The row being saved now, if any. */
  saving?: string | null;
  /** Today's mark of a tickable row pressed: done when it was not done, else taken back. */
  onTick?: (row: DotRow, done: boolean) => void;
  /** The rows (habit or check ids) with a time of day to open. */
  openable?: ReadonlySet<string>;
  /** The row whose time of day is open now, if any. */
  opened?: string | null;
  /** A row's name pressed: open its time of day. */
  onOpen?: (row: DotRow) => void;
}) {
  const axis = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { block, pointedKey, handlers, tip } = usePointing();

  // The width the days have, as the card is laid out and each time it changes (a window resized, a phone turned).
  useLayoutEffect(() => {
    const el = axis.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const { days } = fitDays(history, width);
  const oldest = days.at(-1);
  const labels = axisLabels(days, days.length > 0 ? width / days.length : 0);
  const columns = { "--n": Math.max(days.length, 1) } as CSSProperties;
  const pointed = (key: string) => (pointedKey === key ? " run__day--pointed" : "");

  return (
    <div className="run" ref={block}>
      <div className="run__rows" role="group" aria-label={label} {...handlers}>
        <div className="run__row run__row--axis" aria-hidden="true">
          <span className="run__today run__today--head c-axis">Today</span>
          <div className="run__axis" ref={axis}>
            {labels.map((tick) => (
              <i
                key={tick.at}
                className={`run__tick--${tick.edge} c-axis`}
                style={tick.edge === "start" ? { left: `${(tick.at / days.length) * 100}%` } : { right: `${((days.length - tick.at - 1) / days.length) * 100}%` }}
              >
                {tick.text}
              </i>
            ))}
          </div>
        </div>
        {rows.map((row) => {
          // Today is never an unanswered not done: its dot (done, not done, still going) or else a grey dot.
          const nowMark = row.dots.get(today.key)?.mark ?? "not_asked";
          const nowKey = `${row.key}/${today.key}`;
          const count = runCount(row, days);
          const from = oldest && oldest.key > row.since ? ` since ${oldest.label}` : "";
          return (
            <div key={row.key} className="run__row">
              <span className="run__today">
                {onTick && tickable.has(row.key) ? (
                  <Button
                    className={`run__now run__now--${RUN_CLASS[nowMark]} run__now--tick${pointed(nowKey)}`}
                    data-dot={nowKey}
                    pressed={DONE_MARKS.has(nowMark as Mark)}
                    aria-busy={saving === row.key}
                    disabled={saving !== null}
                    label={`${row.name}, today: ${row.dots.get(today.key)?.words ?? "not answered yet"}. ${DONE_MARKS.has(nowMark as Mark) ? "Press to take the tick back" : "Press to mark it done"}`}
                    onPress={() => onTick(row, !DONE_MARKS.has(nowMark as Mark))}
                  />
                ) : (
                  <i
                    className={`run__now run__now--${RUN_CLASS[nowMark]}${pointed(nowKey)}`}
                    role="img"
                    data-dot={nowKey}
                    aria-label={`${today.label}: ${row.dots.get(today.key)?.words ?? "Not asked today"}`}
                  />
                )}
              </span>
              <div className="run__history">
                <div className="run__label">
                  {onOpen && openable.has(row.key) ? (
                    <Button className="run__open" title={`When in the day ${row.name} is done`} aria-expanded={opened === row.key} aria-haspopup="dialog" onPress={() => onOpen(row)}>
                      <span className="run__open-name">{row.name}</span>
                    </Button>
                  ) : (
                    <span className="run__name" title={row.name}>
                      {row.name}
                    </span>
                  )}
                  {/* What the count means (since when, and today left out until 06:00), said nowhere else: on a hover, the focus or a tap. */}
                  <Tip
                    className="run__count"
                    note={`${count.done} of ${count.counted} counted ${count.counted === 1 ? "day" : "days"} done${from}, not counting today until its day closes at 06:00`}
                  >
                    {count.done}/{count.counted}
                  </Tip>
                </div>
                <div className="run__days" style={columns}>
                  {days.map((slot) => {
                    const mark = runMark(row, slot.key);
                    const key = `${row.key}/${slot.key}`;
                    const monday = isMonday(slot.key) ? " run__day--monday" : "";
                    if (mark === "before") return <span key={slot.key} className="run__day run__day--before" />;
                    return (
                      <span
                        key={slot.key}
                        className={`run__day run__day--${RUN_CLASS[mark]}${monday}${pointed(key)}`}
                        role="img"
                        data-dot={key}
                        aria-label={`${slot.label}: ${runWords(row, slot.key)}`}
                      >
                        <i />
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {tip}
    </div>
  );
}
