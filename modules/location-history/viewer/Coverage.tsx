// The Location page's path coverage, across every day the kept exports cover: a bar a day, as tall as its path points
// (a press on one opens that day), the first and last days, the gaps with no path point of over a day (a press opens the
// day in its middle with the gap selected), and the exports kept, each with what it covers and how many days are read
// from it (the precedence rule: README.md's "Exports and precedence"). The iPhone recorder's events are counted apart:
// under each day's bar of Google's path points, a lower bar of the recorder's events, and a line of what it holds.

import type { CSSProperties } from "react";
import { Card, countText, dateText, Disclosure, longDateText, Stop, Stops } from "life-archive/sdk/viewer.ts";
import { ROUGH_FIX_M, type Gap, type TimelineAnswer } from "../wire.ts";
import { countOf, metresText, roughText, spanText, type Selection } from "./model.ts";

interface Props {
  answer: TimelineAnswer;
  current: string | null;
  selection: Selection;
  onDay: (index: number) => void;
  onGap: (gap: Gap) => void;
}

export function Coverage({ answer, current, selection, onDay, onGap }: Props) {
  const { days, gaps, totals, snapshots, recorder } = answer;
  const most = Math.max(1, ...days.map((day) => day.points));
  const recorderOf = (day: (typeof days)[number]) => day.recorder.points + day.recorder.visits;
  const mostRecorded = Math.max(1, ...days.map(recorderOf));
  const longest = gaps[0];
  return (
    <Card
      className="loc__coverage"
      title="Path coverage"
      aside={<span className="loc-head__note">{countOf(totals.days, "day")}</span>}
    >
      <div className="loc-body">
        <div className="loc-days-scroll">
          <Stops className="loc-days" arrows="row" aria-label="Path points and recorder events by day" current={current ?? undefined} style={{ gridTemplateColumns: `repeat(${days.length}, minmax(4px, 1fr))` }}>
            {days.map((day, index) => {
              const words = `${longDateText(day.day)}: ${countOf(day.points, "path point")} of Google's, ${countOf(recorderOf(day), "recorder event")}`;
              return (
                <Stop
                  key={day.day}
                  stop={day.day}
                  className="loc-day"
                  title={words}
                  aria-label={words}
                  aria-current={day.day === current ? "date" : undefined}
                  onClick={() => onDay(index)}
                  style={
                    {
                      "--loc-bar": `${day.points === 0 ? 0 : Math.ceil((day.points / most) * 20)}px`,
                      "--loc-recorder-bar": `${recorderOf(day) === 0 ? 0 : Math.ceil((recorderOf(day) / mostRecorded) * 10)}px`,
                    } as CSSProperties
                  }
                >
                  <span className="loc-day__bar" />
                  <span className="loc-day__bar loc-day__bar--recorder" />
                </Stop>
              );
            })}
          </Stops>
        </div>
        <div className="loc-range">
          <span>{days[0] && dateText(days[0].start)}</span>
          <span>{days.at(-1) && dateText(days.at(-1)!.start)}</span>
        </div>
        <div className="loc-range__keys">
          <span className="loc-key">
            <span className="loc-symbol loc-symbol--point" />
            Google's path points
          </span>
          <span className="loc-key">
            <span className="loc-symbol loc-symbol--recorder-bar" />
            Recorder events
          </span>
        </div>
        <p className="loc-muted">
          Google's exports: {countOf(totals.visits, "visit")}, {countOf(totals.trips, "trip")} and {countOf(totals.points, "path point")}, each day read from one export.
        </p>
        <p className="loc-muted">
          {recorder.firstAt === null || recorder.lastAt === null
            ? "The iPhone recorder has sent nothing yet."
            : `The iPhone recorder: ${countOf(recorder.points, "point")} and ${countOf(recorder.visits, "visit")}, ${dateText(recorder.firstAt)} to ${dateText(recorder.lastAt)}, from ${countOf(recorder.installations, "installation")}; kept apart from Google's exports.${recorder.rough > 0 ? ` Its ${roughText(recorder.rough)}, less precise than ${metresText(ROUGH_FIX_M)}, ${recorder.rough === 1 ? "is" : "are"} kept but left out of its points and bars.` : ""}`}
        </p>
        {longest ? (
          <Disclosure touch="rare" label={`Gaps in Google's path points over a day (${gaps.length}) · longest ${spanText(longest.to - longest.from)}`}>
            <Stops as="ul" className="loc-gaps" aria-label="Gaps over a day, longest first">
              {gaps.map((gap) => (
                <li key={gap.from}>
                  <Stop
                    as="button"
                    stop={String(gap.from)}
                    className="loc-gap"
                    aria-pressed={selection?.kind === "gap" && selection.gap.from === gap.from}
                    onClick={() => onGap(gap)}
                  >
                    {dateText(gap.from)} – {dateText(gap.to)} · {spanText(gap.to - gap.from)}
                  </Stop>
                </li>
              ))}
            </Stops>
          </Disclosure>
        ) : (
          <p className="loc-muted">No gap between Google's path points of over a day.</p>
        )}
        <Disclosure touch="rare" label={`Exports kept (${snapshots.length})`}>
          <ul className="loc-exports">
            {snapshots.map((snapshot) => (
              <li key={snapshot.id}>
                Imported {dateText(snapshot.importedAt)}: {dateText(snapshot.firstAt)} to {dateText(snapshot.lastAt)}, {countText(snapshot.visits)} visits, {countText(snapshot.trips)} trips,{" "}
                {countText(snapshot.points)} path points; read for {countOf(snapshot.days, "day")}
              </li>
            ))}
          </ul>
          <p className="loc-muted">Each day is read from one export: the newest that covers the whole day, else the newest with anything on it.</p>
        </Disclosure>
      </div>
    </Card>
  );
}
