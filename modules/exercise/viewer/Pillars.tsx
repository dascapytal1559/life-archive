// The Fitness page's Bryan Johnson tab (/life-archive/fitness/bryan-johnson): his five pillars of exercise (his
// "Everyone Is Wrong About Exercise"), each a bar chart of its weeks, so each pillar's progress reads at a glance. It
// was the Don't Die page, a spider graph of the week beside Fitness, until the captain folded it in ("the spider graph
// doesn't really show progression really well, whereas each pillar as bar chart is gonna show evolution really well");
// the Don't Die page's address opens this tab.
//
//   Each card carries its own stone from the captain's picture of the five pillars as standing stones under the night sky
//     ("make sure it's like aesthetically framed ... simple yet elegant"): the stone cut from the picture and laid on its
//     side, so its carved word reads across as the card's name ("the labels from those pillars just get directly built
//     into each card"). The cuts are pillar-stone-<key>.webp, one per pillar, made once from the whole picture (git
//     history has it as pillars-stones-1440.webp), each turned so its carved heading lies level, its centre line
//     measured from the letters, and cut one size with the heading at its centre ("get each pillar headings text and
//     it's center lined completely horizontal").
//   Five cards, in the captain's order (pillars.ts): Strength Training, Low Intensity Cardio, High Intensity Cardio,
//     Mobility & Flexibility, Balance. Each says this week's value against its weekly target beside its bars, and no
//     more ("if we just fold the descriptions out from each of the five pillars then the height should just work out"):
//     a bar a Monday-to-Sunday week from the first week anything was counted to this one, at the right, under a
//     dashed line at the target, its number on it where a bar is wide enough to hold one. Time ran the other way until
//     9 December 2026 ("start the latest day on the left"), when the captain had every chart run old to new, as
//     Activities' do. This week, still in progress, is hatched; a week met is stronger than one short; a week with no
//     ritual day to count has no mobility bar. The charts are the Fitness page's own (WeekChart.tsx, Zone2.tsx's
//     look); a history too long for the width scrolls, opened at this week. This week's figure is in its pillar's
//     colour once there is something to count, and in plain ink at nought.
//   Mobility counts the days stretched of the ritual days counted, a day over with no answer as not done (Daily
//     rituals' rule), and its tooltip says so rather than calling those days reported.
//   Balance counts the days with a single-legged exercise in a Rituals log ("single legged exercises count as
//     balance"); planks never stand in for it ("don't count plank as balance").
//
// Everything comes from two reads: the activities (GET /life-archive/api/m/exercise/activities, as Activities has
// them) and the pillars' targets and ritual days (GET /life-archive/api/m/exercise/pillars); pillars.ts works out the rest.

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { View } from "life-archive/sdk/viewer.ts";
import { ACTIVITIES_API, FITNESS_ASPECT, PILLARS_API, type ExerciseAnswer, type PillarsAnswer } from "../wire.ts";
import { columnValues, dayText } from "./format.ts";
import { countedText, emptyText, NO_VALUE_TEXT, PILLARS, pillarWeeks, readingText, targetOf, targetsOf, unitText, valueOf, weekName, type Pillar, type PillarKey, type PillarWeek, type Targets } from "./pillars.ts";
import stoneLift from "./pillar-stone-lift.webp";
import stoneZ2 from "./pillar-stone-z2.webp";
import stoneHiit from "./pillar-stone-hiit.webp";
import stoneMob from "./pillar-stone-mob.webp";
import stoneBal from "./pillar-stone-bal.webp";
import { VALUE_SHARE, valueClass, WeekChart } from "./WeekChart.tsx";
import "./exercise.tokens.css";
import "./pillars.css";

/** The tab's name, firstmate's reading of "fold Don't Die into Bryan Johnson as a tab inside fitness". */
export const BRYAN_JOHNSON_TAB = "Bryan Johnson";

/** The video the pillars are from. */
export const PILLARS_VIDEO = "https://www.youtube.com/watch?v=JNuORofHhrk";

/** Each pillar's stone, cut from the picture with its heading level and centred. */
const STONES: Record<PillarKey, string> = { lift: stoneLift, z2: stoneZ2, hiit: stoneHiit, mob: stoneMob, bal: stoneBal };

/** Every stone's size as cut (width by height): one size, so the five read as a set. */
const STONE_SIZE = { width: 560, height: 168 };

export function pillarsViews(): View[] {
  return [
    {
      key: "exercise-pillars",
      label: BRYAN_JOHNSON_TAB,
      aspects: [FITNESS_ASPECT],
      section: "bryan-johnson",
      blurb: "Bryan Johnson's five pillars of exercise, each a bar chart of its weeks against its weekly target.",
      component: () => <BryanJohnson />,
    },
  ];
}

/** What the tab has read: both answers, or why it has not. */
type Read = { state: "loading" } | { state: "failed"; why: string } | { state: "ok"; activities: ExerciseAnswer; pillars: PillarsAnswer };

async function ask<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, credentials: "same-origin" });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  return body;
}

function BryanJohnson() {
  const [read, setRead] = useState<Read>({ state: "loading" });
  useEffect(() => {
    const abort = new AbortController();
    Promise.all([ask<ExerciseAnswer>(ACTIVITIES_API, abort.signal), ask<PillarsAnswer>(PILLARS_API, abort.signal)])
      .then(([activities, pillars]) => setRead({ state: "ok", activities, pillars }))
      .catch((error: Error) => abort.signal.aborted || setRead({ state: "failed", why: error.message }));
    return () => abort.abort();
  }, []);
  return (
    <div className="ex pl">
      {read.state === "loading" && <p className="ex__message">Loading…</p>}
      {read.state === "failed" && <p className="ex__message">The pillars are unavailable: {read.why}</p>}
      {read.state === "ok" && <Pillars activities={read.activities} pillars={read.pillars} />}
    </div>
  );
}

function Pillars({ activities, pillars }: { activities: ExerciseAnswer; pillars: PillarsAnswer }) {
  const weeks = useMemo(() => pillarWeeks(activities.activities, pillars.habits, activities.today), [activities, pillars]);
  const targets = useMemo(() => targetsOf(pillars.targets), [pillars]);
  return (
    <>
      <header className="pl-head">
        <p className="pl-head__credit">
          Bryan Johnson's five pillars of exercise, from his{" "}
          <a href={PILLARS_VIDEO} target="_blank" rel="noopener noreferrer">
            Everyone Is Wrong About Exercise ↗
          </a>
          : a bar a week from {dayText(weeks[0].from)} to this week (still in progress, hatched) at the right; the dashed line the weekly target.
        </p>
      </header>
      {PILLARS.map((pillar) => (
        <PillarCard key={pillar.key} pillar={pillar} weeks={weeks} targets={targets} mobilityWhy={pillars.mobilityWhy} />
      ))}
    </>
  );
}

/** A value as its card says it: minutes and days whole. */
const shown = (n: number) => Math.round(n);

function PillarCard({ pillar, weeks, targets, mobilityWhy }: { pillar: Pillar; weeks: readonly PillarWeek[]; targets: Targets; mobilityWhy: string | null }) {
  const { key, name, unit } = pillar;
  const week = weeks[weeks.length - 1];
  const value = valueOf(week, key);
  const target = targetOf(targets, key);
  const values = weeks.map((w) => valueOf(w, key));
  const most = Math.max(target ?? 0, ...values.map((v) => v ?? 0), 1);
  const empty = emptyText(key, values, mobilityWhy);
  const describe = (w: PillarWeek) => {
    const { value: v, of } = readingText(w, key, targets);
    return `${weekName(w)} · ${v === null ? of : `${v} ${of}`}${countedText(w, key)}${w.current ? " · in progress" : ""}`;
  };
  return (
    <section className="z2 pl-card" data-pillar={key} aria-label={name}>
      <div className="z2__now">
        <h3 className="pl-card__name" title={name}>
          <img className="pl-card__stone" src={STONES[key]} width={STONE_SIZE.width} height={STONE_SIZE.height} alt={name} decoding="async" />
        </h3>
        <div>
          <div className={valueClass(value)}>
            {value === null ? "–" : shown(value)}
            <small>{value === null ? ` ${NO_VALUE_TEXT}` : ` ${target !== null ? `of ${target} ` : ""}${unitText(unit, target ?? value)}`}</small>
          </div>
          <div className="pl-card__when">This week, so far</div>
        </div>
      </div>
      <div className="pl-card__scroll" style={{ "--weeks": weeks.length } as CSSProperties}>
        <WeekChart
          weeks={weeks}
          label={target !== null ? `Each week, against ${target} ${unitText(unit, target)}` : "Each week"}
          chartClass="pl__chart"
          summary={`${name} each week, the last ${weeks.length}: ${weeks.map(describe).join("; ")}.`}
          describe={describe}
          values={columnValues(values, target, most, VALUE_SHARE)}
          overlay={
            empty !== null ? (
              <span className="pl__empty">{empty}</span>
            ) : (
              target !== null && <span className="z2__goal" style={{ bottom: `${(target / most) * 100}%` }} aria-hidden="true" />
            )
          }
          column={(w, i) => {
            const v = values[i];
            if (v === null) return null;
            const met = target !== null && v >= target;
            return <i className={`pl__bar${met ? " pl__bar--met" : ""}${w.current ? " pl__bar--now" : ""}`} style={{ height: `${Math.max(v > 0 ? 2 : 0, (v / most) * 100)}%` }} />;
          }}
        />
      </div>
    </section>
  );
}
