// The Nights tab's chart of the newest nights (the answer's staged ones), newest at the top: each night a line from the
// evening to the next morning on one scale, its stages in colour as they came (out of bed, awake in bed, light, deep
// and REM sleep), so when he went to bed, fell asleep, woke and got up reads down the nights at a glance, a trip out of
// bed in the night as a gap, and what he did in sleep, on a flagged night, a tick at its time. The hours are marked above, every two, the last one ending on the chart's edge where it
// is the scale's end (so it never runs past the card); a key of the stages below. Each night says its
// times and its hours asleep to a screen reader and in its tooltip. Its colours are the module's tokens
// (sleep.tokens.css), its look sleep.css.

import type { ActivityInSleep, SleepNight, SleepStage } from "../wire.ts";
import { hourText, hoursText, inSleepText, nightTime, weekdayText } from "./format.ts";
import { hoursOn, minutesIntoNight, nightScale, placeOn, stageSpans, type NightScale } from "./summary.ts";

/** The stages as the key says them, in the order it shows them: sleep, deepest last, then awake and out of bed. */
export const STAGE_WORDS: ReadonlyArray<[SleepStage, string]> = [
  ["light", "Light"],
  ["deep", "Deep"],
  ["rem", "REM"],
  ["awake", "Awake in bed"],
  ["out", "Out of bed"],
];

/** What a night says of itself: its day, its four times and its hours asleep, and what he did in that sleep, where it is flagged. */
export function nightWords(n: SleepNight, did?: readonly ActivityInSleep[]): string {
  const flagged = did ? `; ${inSleepText(did)}` : "";
  return `${weekdayText(n.day)}: in bed ${nightTime(n.bedAt)}, asleep ${nightTime(n.asleepAt)}, woke ${nightTime(n.wokeAt)}, up ${nightTime(n.upAt)}; ${hoursText(n.sleep)} asleep${flagged}`;
}

/** The scale that holds every one of `nights` from its session's start to its end. */
export function scaleOf(nights: readonly SleepNight[]): NightScale {
  return nightScale(nights.flatMap((n) => [minutesIntoNight(n.day, n.at), minutesIntoNight(n.day, n.endAt)]));
}

const percent = (share: number) => `${(share * 100).toFixed(3)}%`;

export function NightsChart({ nights, activity }: { nights: readonly SleepNight[]; activity: ReadonlyMap<number, readonly ActivityInSleep[]> }) {
  const scale = scaleOf(nights);
  const hours = hoursOn(scale, 2);
  return (
    <div className="sleep-nights">
      <div className="sleep-nights__hours c-axis" aria-hidden="true">
        {hours.map((at) => (
          <span key={at} data-at={at === scale.to ? "end" : undefined} style={{ left: percent(placeOn(scale, at)) }}>
            {hourText(at)}
          </span>
        ))}
      </div>
      <ol className="sleep-nights__list" aria-label="The newest nights, newest first, each from the evening to the next morning">
        {nights.map((n) => (
          <li key={n.id} className="sleep-nights__night" title={nightWords(n, activity.get(n.id))} aria-label={nightWords(n, activity.get(n.id))}>
            <span className="sleep-nights__day c-axis">{weekdayText(n.day)}</span>
            <span className="sleep-nights__track" aria-hidden="true">
              {hours.map((at) => (
                <i key={`h${at}`} className="sleep-nights__hour" style={{ left: percent(placeOn(scale, at)) }} />
              ))}
              {stageSpans(n).map((span, at) => (
                <i
                  // By its place in the night: a stage may last no time, so two can start at one minute.
                  key={at}
                  className={`sleep-nights__stage sleep-stage--${span.stage}`}
                  style={{ left: percent(placeOn(scale, span.from)), width: percent(placeOn(scale, span.to) - placeOn(scale, span.from)) }}
                />
              ))}
              {(activity.get(n.id) ?? []).flatMap(({ kind, times }) =>
                times.map(([from, to], at) => {
                  // A workout may begin before the night or end after it: drawn as far as the night's own ends.
                  const [start, end] = [Math.max(from, n.at), Math.min(to, n.endAt)].map((ms) => placeOn(scale, minutesIntoNight(n.day, ms)));
                  return <i key={`${kind}${at}`} className={`sleep-nights__did${kind === "workout" ? " sleep-nights__did--lasting" : ""}`} style={{ left: percent(start), width: percent(Math.max(0, end - start)) }} />;
                }),
              )}
            </span>
          </li>
        ))}
      </ol>
      <ul className="sleep-key" aria-label="The stages">
        {STAGE_WORDS.map(([stage, words]) => (
          <li key={stage}>
            <i className={`sleep-stage--${stage}`} />
            {words}
          </li>
        ))}
        {nights.some((n) => activity.has(n.id)) && (
          <li>
            <i className="sleep-nights__did" />
            A message, prompt or workout of yours in sleep
          </li>
        )}
      </ul>
    </div>
  );
}
