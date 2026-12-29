// The Trends tab's chart of when he went to bed and woke: every night two particles, one at the time he went to bed and
// one at the time he woke, placed along the weeks or months shown and down a scale from the evening to the next morning;
// over them each period's average, a short line across its span. So a habit reads as a band of particles and its
// drift as the band's slope, the way the archive's particles show the rest (the captain's artistic direction). The
// scale holds the usual night, not every night: a stray (a night slept into the afternoon) is drawn on the chart's
// edge as a small arrow pointing the way it lies, saying its time, so it does not squeeze the rest (summary.ts's
// timesScale). The periods' averages, its tooltip and the words for a screen reader are summary.ts's; its colours are
// the module's tokens (sleep.tokens.css), its look sleep.css.

import type { SleepNight } from "../wire.ts";
import { clockOrDash, dayText, hourText, monthText, nightTime } from "./format.ts";
import { hoursOn, minutesIntoNight, onTheTurnOf, periodOf, placeOn, timesScale, type Grouping, type Period } from "./summary.ts";

const percent = (share: number) => `${(share * 100).toFixed(3)}%`;

/** A period's name as the chart and the table say it: a week by its Monday ("Week of 24 Nov 2026"), a month by its month ("Nov 2026"). */
export const periodText = (key: string, grouping: Grouping): string => (grouping === "week" ? `Week of ${dayText(key)}` : monthText(key));

/** Each night's two particles, the period each is in, its day and the time it marks, and where on the chart they fall: across (from 0 to 1, by its period and its day in it) and down (minutes from the night's noon). */
export function particles(nights: readonly SleepNight[], shown: readonly Period[], grouping: Grouping) {
  const index = new Map(shown.map((p, i) => [p.key, i]));
  const across = (n: SleepNight) => {
    const at = index.get(periodOf(n.day, grouping));
    if (at === undefined) return null;
    // Within its period, by its day: spread across the period's width so a week's nights sit side by side.
    const [, , d] = n.day.split("-").map(Number);
    const within = grouping === "week" ? ((new Date(`${n.day}T12:00:00Z`).getUTCDay() + 6) % 7) / 7 : (d - 1) / 31;
    return (at + 0.1 + within * 0.8) / shown.length;
  };
  return nights.flatMap((n) => {
    const x = across(n);
    const period = periodOf(n.day, grouping);
    if (x === null) return [];
    return [
      ...(n.bedAt === null ? [] : [{ key: `${n.id}b`, period, kind: "bed" as const, x, day: n.day, at: n.bedAt, minutes: minutesIntoNight(n.day, n.bedAt) }]),
      ...(n.wokeAt === null ? [] : [{ key: `${n.id}w`, period, kind: "woke" as const, x, day: n.day, at: n.wokeAt, minutes: minutesIntoNight(n.day, n.wokeAt) }]),
    ];
  });
}

export function TimesChart({ nights, shown, grouping }: { nights: readonly SleepNight[]; shown: readonly Period[]; grouping: Grouping }) {
  const dots = particles(nights, shown, grouping);
  const of = (kind: "bed" | "woke") => dots.filter((d) => d.kind === kind).map((d) => d.minutes);
  const scale = timesScale(of("bed"), of("woke"));
  const top = (minutes: number) => percent(Math.min(1, Math.max(0, placeOn(scale, minutes))));
  /** Which edge a time past the scale is drawn on; null for one on it. */
  const stray = (minutes: number) => (minutes < scale.from ? "early" : minutes > scale.to ? "late" : null);
  const width = 1 / Math.max(1, shown.length);
  const said = shown
    .filter((p) => p.nights > 0)
    .map((p) => `${periodText(p.key, grouping)}: to bed ${clockOrDash(p.bed)}, woke ${clockOrDash(p.woke)}`)
    .join("; ");
  return (
    <div className="sleep-times">
      <div className="sleep-times__plot" role="img" aria-label={`When he went to bed and woke, each ${grouping} on average. ${said}.`}>
        {hoursOn(scale, scale.step).map((at) => (
          <span key={at} className="sleep-times__hour" style={{ top: top(at) }}>
            <span className="c-axis">{hourText(at)}</span>
          </span>
        ))}
        {dots.map((d) => {
          const past = stray(d.minutes);
          return (
            <i
              key={d.key}
              className={`sleep-times__dot sleep-times__dot--${d.kind}${past ? ` sleep-times__dot--stray sleep-times__dot--${past}` : ""}`}
              title={past ? `${dayText(d.day)}: ${d.kind === "bed" ? "to bed" : "woke"} ${nightTime(d.at)}, past the chart's ${past === "early" ? "first" : "last"} hour` : undefined}
              style={{ left: percent(d.x), top: top(d.minutes) }}
            />
          );
        })}
        {shown.map((p, i) =>
          (["bed", "woke"] as const).map((kind) => {
            // A period's average is a time of day (0 to 1,440 minutes from noon): put on the turn its own particles are on.
            const at = p[kind];
            return at === null ? null : (
              <b
                key={`${p.key}${kind}`}
                className={`sleep-times__mean sleep-times__mean--${kind}`}
                title={`${periodText(p.key, grouping)}: ${kind === "bed" ? "to bed" : "woke"} ${clockOrDash(at)} on average, ${p.nights} ${p.nights === 1 ? "night" : "nights"}`}
                style={{ left: percent((i + 0.1) * width), width: percent(0.8 * width), top: top(onTheTurnOf(at, dots.filter((d) => d.kind === kind && d.period === p.key).map((d) => d.minutes))) }}
              />
            );
          }),
        )}
      </div>
      <div className="sleep-times__ends c-axis" aria-hidden="true">
        <span>{periodText(shown[0].key, grouping)}</span>
        <span>{periodText(shown.at(-1)!.key, grouping)}</span>
      </div>
      <ul className="sleep-key" aria-hidden="true">
        <li>
          <i className="sleep-times__dot--bed" />
          To bed
        </li>
        <li>
          <i className="sleep-times__dot--woke" />
          Woke
        </li>
        <li>
          <b className="sleep-key__mean" />
          The {grouping}'s average
        </li>
      </ul>
    </div>
  );
}
