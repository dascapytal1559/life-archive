// The Sleep page's Nights tab, at the page's own address: the nights as he would read them, newest first, drawn from
// the one answer (useSleep), a night he went back to bed in one night (../server/sleeps.ts). Above, the newest
// fortnight's averages (how long asleep, when he went to bed and woke, the share of his time in bed asleep, his lowest
// heart rate and HRV, or Eight Sleep's own nightly figures where most of those nights have only them); then the newest nights each on a line from evening to morning, its stages in colour
// (NightsChart.tsx); the hours asleep each night beside the fortnight's times on average; and a row for each night and
// each nap (marked a nap), under the rituals day it belongs to (the evening he went to bed): its four times, how long
// in bed and asleep, in deep and REM sleep (each the console's one length of time, "7 h 5 min"), its score where the
// tracker gave any, and its vitals. On a phone a row keeps the night, its bedtime, when he woke and how long he slept.
// A night (or nap) he was doing something in while the tracker had him asleep (the answer's `activity`) is flagged: its row tinted,
// what he did and when under its day, and a tick at each on its line of the chart.
// A nap is no night: the table alone shows it, and every figure and chart is over the nights (summary.ts's nightsOnly).
// The arithmetic is summary.ts's, the words format.ts's; this only draws them.

import { BarChart, Card, Facts, Kpi, Kpis, LOCALE, Table, type Bar, type Column } from "life-archive/sdk/viewer.ts";
import { STAGED_NIGHTS, type ActivityInSleep, type SleepAnswer, type SleepNight } from "../wire.ts";
import { clockOrDash, dayText, hoursText, inSleepText, nightTime, numberText, readingText, shareText } from "./format.ts";
import { ActivityNote, TableNote } from "./NightlyNote.tsx";
import { NightsChart } from "./NightsChart.tsx";
import { heartRateOf, hrvOf, inBedSeconds, nightsOnly, recent, type Reading } from "./summary.ts";
import { WithNights } from "./WithNights.tsx";

/** How many nights the bar chart of hours asleep shows. */
const CHART_NIGHTS = 30;

const TIME = "minmax(4.25rem, 1fr)";
const LENGTH = "minmax(3.75rem, 0.9fr)";
const FIGURE = "minmax(2.5rem, 0.7fr)";

interface NightColumn extends Column {
  cell: (n: SleepNight) => string;
}

const COLUMNS: readonly NightColumn[] = [
  { label: "Night of", width: "minmax(6.5rem, 1.3fr)", phone: "keep", cell: (n) => (n.nap ? `${dayText(n.day)} · nap` : dayText(n.day)) },
  { label: "In bed", width: TIME, mono: true, phone: "keep", cell: (n) => nightTime(n.bedAt) },
  { label: "Asleep", width: TIME, mono: true, phone: "hide", cell: (n) => nightTime(n.asleepAt) },
  { label: "Woke", width: TIME, mono: true, phone: "keep", cell: (n) => nightTime(n.wokeAt) },
  { label: "Up", width: TIME, mono: true, phone: "hide", cell: (n) => nightTime(n.upAt) },
  { label: "In bed for", width: LENGTH, mono: true, numeric: true, phone: "hide", cell: (n) => hoursText(inBedSeconds(n)) },
  { label: "Slept", width: LENGTH, mono: true, numeric: true, phone: "keep", cell: (n) => hoursText(n.sleep) },
  { label: "Deep", width: LENGTH, mono: true, numeric: true, phone: "hide", cell: (n) => hoursText(n.deep) },
  { label: "REM", width: LENGTH, mono: true, numeric: true, phone: "hide", cell: (n) => hoursText(n.rem) },
  { label: "Low HR", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (n) => readingText(heartRateOf(n)) },
  { label: "HRV", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (n) => readingText(hrvOf(n)) },
  { label: "Breath", width: "minmax(3.5rem, 0.8fr)", mono: true, numeric: true, phone: "hide", cell: (n) => numberText(n.breathingRate, 1) },
  { label: "Room °C", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (n) => numberText(n.roomCelsius, 1) },
];

/** The tracker's score, after REM: only when some night has one (Eight Sleep's export often gives none). */
const SCORE: NightColumn = { label: "Score", width: FIGURE, mono: true, numeric: true, phone: "hide", cell: (n) => numberText(n.score) };

/** The table's columns for `nights`: the score among them only when one of them has a score. */
export function nightColumns(nights: readonly SleepNight[]): readonly NightColumn[] {
  if (!nights.some((n) => n.score !== null)) return COLUMNS;
  const rem = COLUMNS.findIndex((c) => c.label === "REM");
  return COLUMNS.toSpliced(rem + 1, 0, SCORE);
}

const rowOf = (columns: readonly NightColumn[], activity: ReadonlyMap<number, readonly ActivityInSleep[]>) => (n: SleepNight) => {
  const [day, ...cells] = columns.map((c) => c.cell(n));
  const did = activity.get(n.id);
  if (!did) return { key: String(n.id), cells: [day, ...cells] };
  return {
    key: String(n.id),
    tone: "mild" as const,
    cells: [
      <>
        {day} <span className="sleep-flag">{inSleepText(did)}</span>
      </>,
      ...cells,
    ],
  };
};

/** An average's figure, which its note, not a star, says the kind of. */
const figureText = (reading: Reading | null): string => numberText(reading?.value ?? null);
const NIGHTLY = "Eight Sleep's figure";

/** The hours asleep each of the latest `count` nights of `sleeps` (newest first; its naps left out), oldest first. */
export function asleepBars(sleeps: readonly SleepNight[], count = CHART_NIGHTS): Bar[] {
  return nightsOnly(sleeps)
    .slice(0, count)
    .toReversed()
    .map((n) => ({ label: dayText(n.day), value: Math.round((n.sleep / 3600) * 10) / 10, title: `${dayText(n.day)}: ${hoursText(n.sleep)} asleep` }));
}

export function NightsView() {
  return <WithNights>{(answer) => <Nights answer={answer} />}</WithNights>;
}

function Nights({ answer: { nights: sleeps, activity } }: { answer: SleepAnswer }) {
  const byNight = new Map(activity.map(({ night }) => [night, activity.filter((one) => one.night === night)]));
  const nights = nightsOnly(sleeps);
  const naps = sleeps.length - nights.length;
  const latest = recent(nights);
  const first = nights.at(-1);
  const columns = nightColumns(sleeps);
  const staged = nights.filter((n) => n.stages !== null);
  return (
    <>
      <Kpis label={`The last ${latest.nights} nights on average`}>
        <Kpi label="Asleep" value={hoursText(latest.asleep)} note={`last ${latest.nights} nights`} />
        <Kpi label="In bed" value={clockOrDash(latest.bed)} note="on average" />
        <Kpi label="Woke" value={clockOrDash(latest.woke)} note="on average" />
        <Kpi label="Asleep in bed" value={shareText(latest.efficiency)} note={`of ${hoursText(latest.inBed)} in bed`} />
        <Kpi label={latest.heartRate?.nightly ? "Heart rate" : "Lowest heart rate"} value={figureText(latest.heartRate)} unit="bpm" note={latest.heartRate?.nightly ? NIGHTLY : "on average"} />
        <Kpi label="HRV" value={figureText(latest.hrv)} unit="ms" note={latest.hrv?.nightly ? NIGHTLY : "RMSSD, on average"} />
      </Kpis>
      {staged.length > 0 && (
        <Card title="Night by night" aside={`last ${Math.min(STAGED_NIGHTS, staged.length)} nights, newest first`}>
          <NightsChart nights={staged} activity={byNight} />
        </Card>
      )}
      <div className="c-grid">
        <Card className="c-span-8" title="Asleep each night" aside={`last ${Math.min(CHART_NIGHTS, nights.length)} nights, hours`}>
          <BarChart bars={asleepBars(nights)} label="Hours asleep each night" />
        </Card>
        <Card className="c-span-4" title={`The last ${latest.nights} nights`} aside="on average">
          <Facts
            facts={[
              { key: "Went to bed", value: clockOrDash(latest.bed) },
              { key: "Fell asleep", value: clockOrDash(latest.fellAsleep) },
              { key: "Woke", value: clockOrDash(latest.woke) },
              { key: "Got up", value: clockOrDash(latest.up) },
              { key: "Deep · REM", value: `${hoursText(latest.deep)} · ${hoursText(latest.rem)}` },
              { key: "Breathing", value: latest.breathing === null ? "—" : `${numberText(latest.breathing, 1)} a minute` },
              ...(latest.score === null ? [] : [{ key: "Score", value: numberText(latest.score) }]),
              { key: "Nights kept", value: `${nights.length.toLocaleString(LOCALE)}${first ? ` since ${dayText(first.day)}` : ""}${naps > 0 ? `, and ${naps.toLocaleString(LOCALE)} ${naps === 1 ? "nap" : "naps"}` : ""}` },
            ]}
          />
        </Card>
      </div>
      <Card title="Every night" aside={naps > 0 ? "and every nap, newest first" : "newest first"} flush>
        {sleeps.some((n) => heartRateOf(n)?.nightly || hrvOf(n)?.nightly) && <TableNote />}
        {activity.length > 0 && <ActivityNote />}
        <Table columns={columns} rows={sleeps.map(rowOf(columns, byNight))} label="Every night and nap, newest first" />
      </Card>
    </>
  );
}
