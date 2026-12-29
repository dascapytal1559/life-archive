// The Sleep page's Trends tab: the nights over weeks or months (the Segmented choice, weeks first), drawn from the one
// answer (useSleep), its naps left out (summary.ts's nightsOnly): a nap is no night, and with naps alone it says so. Above, the hours asleep a night on
// average each period; then when he went to bed and woke, every night a particle and each period's average across it
// (TimesChart.tsx); his lowest heart rate and HRV each period side by side, a period of mostly Eight Sleep's own
// nightly figures averaged over those alone and starred; and a row for each period with nights,
// newest first: how many nights, how long asleep and in bed, the share of it asleep, when he went to bed and woke on
// average, deep and REM sleep, and the vitals. The charts show the latest 26 weeks or 24 months; the table every one.
// The arithmetic is summary.ts's; this only draws it.

import { useState } from "react";
import { BarChart, Card, Segmented, Table, type Bar, type Column } from "life-archive/sdk/viewer.ts";
import type { SleepNight } from "../wire.ts";
import { clockOrDash, dayText, hoursText, monthText, numberText, readingText, shareText } from "./format.ts";
import { ChartNote, TableNote } from "./NightlyNote.tsx";
import { nightsOnly, periods, type Grouping, type Period, type Reading } from "./summary.ts";
import { periodText, TimesChart } from "./TimesChart.tsx";
import { WithNights } from "./WithNights.tsx";

/** How many of the latest periods the charts show, by grouping. */
export const CHARTED: Record<Grouping, number> = { week: 26, month: 24 };

const GROUPINGS = [
  { key: "week", label: "Weeks" },
  { key: "month", label: "Months" },
] as const;

const TIME = "minmax(4.25rem, 1fr)";
const LENGTH = "minmax(3.75rem, 0.9fr)";
const FIGURE = "minmax(2.5rem, 0.7fr)";

interface PeriodColumn extends Column {
  cell: (p: Period, grouping: Grouping) => string;
}

const COLUMNS: readonly PeriodColumn[] = [
  { label: "Period", width: "minmax(7rem, 1.4fr)", phone: "keep", cell: (p, grouping) => periodText(p.key, grouping) },
  { label: "Nights", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (p) => numberText(p.nights) },
  { label: "Slept", width: LENGTH, mono: true, numeric: true, phone: "keep", cell: (p) => hoursText(p.asleep) },
  { label: "In bed for", width: LENGTH, mono: true, numeric: true, phone: "hide", cell: (p) => hoursText(p.inBed) },
  { label: "Asleep in bed", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (p) => shareText(p.efficiency) },
  { label: "To bed", width: TIME, mono: true, phone: "keep", cell: (p) => clockOrDash(p.bed) },
  { label: "Woke", width: TIME, mono: true, phone: "keep", cell: (p) => clockOrDash(p.woke) },
  { label: "Deep", width: LENGTH, mono: true, numeric: true, phone: "hide", cell: (p) => hoursText(p.deep) },
  { label: "REM", width: LENGTH, mono: true, numeric: true, phone: "hide", cell: (p) => hoursText(p.rem) },
  { label: "Low HR", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (p) => readingText(p.heartRate) },
  { label: "HRV", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (p) => readingText(p.hrv) },
  { label: "Breath", width: "minmax(3.5rem, 0.8fr)", mono: true, numeric: true, phone: "hide", cell: (p) => numberText(p.breathing, 1) },
];

/** Each of `shown` as a bar of `value` (none for a period without nights, or without the figure), said as `words`. */
export function periodBars(shown: readonly Period[], grouping: Grouping, value: (p: Period) => number | null, words: (v: number) => string): Bar[] {
  return shown.map((p) => {
    const v = p.nights === 0 ? null : value(p);
    const label = periodText(p.key, grouping);
    return { label, value: v ?? 0, title: v === null ? `${label}: ${p.nights === 0 ? "no nights" : "not recorded"}` : `${label}: ${words(v)}` };
  });
}

/** Each of `shown` as a bar of its heart rate or HRV, its name starred where that is the tracker's own figure. */
function readingBars(shown: readonly Period[], grouping: Grouping, pick: (p: Period) => Reading | null, unit: string): Bar[] {
  return periodBars(shown, grouping, (p) => { const r = pick(p); return r === null ? null : Math.round(r.value); }, (v) => `${v} ${unit}`).map((bar, i) =>
    pick(shown[i])?.nightly ? { ...bar, label: `${bar.label}*`, title: `${bar.title}, Eight Sleep's own figure` } : bar,
  );
}

/** The first day or month from which every one of `shown` with the figure has the tracker's own; null when the two kinds alternate. */
function starredSince(shown: readonly Period[], grouping: Grouping, pick: (p: Period) => Reading | null): string | null {
  const having = shown.filter((p) => pick(p) !== null);
  const first = having.findIndex((p) => pick(p)!.nightly);
  if (first < 0 || having.slice(first).some((p) => !pick(p)!.nightly)) return null;
  return grouping === "week" ? dayText(having[first].key) : monthText(having[first].key);
}

export function TrendsView() {
  return <WithNights>{(answer) => <Trends nights={answer.nights} />}</WithNights>;
}

function Trends({ nights }: { nights: readonly SleepNight[] }) {
  const [grouping, setGrouping] = useState<Grouping>("week");
  const all = periods(nights, grouping);
  if (all.length === 0) return <p className="viewer__message">No nights yet, only naps: a nap is no night.</p>;
  const shown = all.slice(-CHARTED[grouping]);
  const word = grouping === "week" ? "weeks" : "months";
  const aside = `last ${shown.length} ${shown.length === 1 ? grouping : word}`;
  const rows = all
    .filter((p) => p.nights > 0)
    .toReversed()
    .map((p) => ({ key: p.key, cells: COLUMNS.map((c) => c.cell(p, grouping)) }));
  return (
    <>
      <div className="sleep-controls">
        <Segmented label="Group the nights by" touch="rare" segments={GROUPINGS} chosen={grouping} onChoose={(key) => setGrouping(key as Grouping)} />
      </div>
      <Card title="Asleep a night" aside={`${aside}, hours on average`}>
        <BarChart bars={periodBars(shown, grouping, (p) => (p.asleep === null ? null : Math.round((p.asleep / 3600) * 10) / 10), (h) => `${hoursText(h * 3600)} asleep a night`)} label={`Hours asleep a night, each ${grouping} on average`} />
      </Card>
      <Card title="To bed and awake" aside={`${aside}, every night`}>
        <TimesChart nights={nightsOnly(nights)} shown={shown} grouping={grouping} />
      </Card>
      <div className="c-grid">
        <Card className="c-span-6" title="Lowest heart rate" aside={`${aside}, bpm on average`}>
          <BarChart bars={readingBars(shown, grouping, (p) => p.heartRate, "bpm")} label={`Lowest heart rate of the night, each ${grouping} on average`} />
          {shown.some((p) => p.heartRate?.nightly) && <ChartNote differs="a little above the lowest" since={starredSince(shown, grouping, (p) => p.heartRate)} />}
        </Card>
        <Card className="c-span-6" title="HRV" aside={`${aside}, RMSSD ms on average`}>
          <BarChart bars={readingBars(shown, grouping, (p) => p.hrv, "ms")} label={`Heart rate variability, RMSSD, each ${grouping} on average`} />
          {shown.some((p) => p.hrv?.nightly) && <ChartNote differs="a little below RMSSD" since={starredSince(shown, grouping, (p) => p.hrv)} />}
        </Card>
      </div>
      <Card title={grouping === "week" ? "Every week" : "Every month"} aside="newest first, a night on average" flush>
        {all.some((p) => p.heartRate?.nightly || p.hrv?.nightly) && <TableNote />}
        <Table columns={COLUMNS} rows={rows} label={`Every ${grouping} with nights, newest first`} />
      </Card>
    </>
  );
}
