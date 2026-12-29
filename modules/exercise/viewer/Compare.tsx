// An activity's Garmin and Polar copies side by side, on its page (ExerciseSection.tsx), when it has both: the captain's
// ask of 13 Nov 2026, to compare the watch's heart rate and pace with the strap's. Fetched only when shown, from GET
// .../activities/<id>/compare (../server/compare.ts). It draws the watch's heart rate, which the rest of the page shows
// only when no Polar copy holds a trusted heart rate, and says by which sensor: the strap's line in the text's colour, as
// the page's heart rate chart draws it, the watch's in violet (no zone's colour), dashed where it read the wrist (or a
// sensor not known) and solid where a strap paired with the watch. Its charts are the heart rate chart's (Chart.tsx):
// a scale of round values, each number level with its line, and round marks of time. Each chart's facts stand beside
// it on a wide page, as the page's other facts do (activity.css), and under it on a phone.

import { Fragment, useEffect, useRef, useState, type PointerEvent } from "react";
import { Card, Facts } from "life-archive/sdk/viewer.ts";
import { ACTIVITIES_API, COMPARE_PATH, type Comparison, type HeartRateDiff, type HeartRateSensor } from "../wire.ts";
import { BPM_STEPS, ChartScale, ChartTimes, nearest, PACE_STEPS, roundScale, timeTicks } from "./Chart.tsx";
import { clockText } from "./format.ts";
import "./compare.css";

/** Whether an activity's copies include Garmin's and Polar's: its sources, as the page names them. */
export function hasGarminAndPolar(sources: readonly string[]): boolean {
  return sources.includes("Garmin Connect") && sources.some((s) => s.startsWith("Polar Flow"));
}

const SENSOR_WORDS: Record<HeartRateSensor, string> = { external: "strap paired with the watch", wrist: "the watch's wrist", unknown: "sensor not known" };

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
const diffClauses = (d: HeartRateDiff) => [`${signed(d.mean)} bpm on average`, `${d.meanAbsolute} bpm apart`, `within 5 bpm ${d.within5}% of the time`];
const pace = (s: number | null) => (s === null ? "—" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const km = (m: number | null) => (m === null ? "—" : `${(m / 1000).toFixed(2)} km`);
/** The two copies' recorders, as the card names them: Garmin's, then Polar's. */
const recorders = (c: Comparison) => [c.garmin.recorder ?? "Garmin", c.polar.recorder ?? "Polar"] as const;

/**
 * A fact of the comparison: its name, and its value as its clauses, a line each. The facts stand beside their chart in
 * the page's four columns of what the record says, as narrow as Where it came from, so a value goes on short lines,
 * broken only where its words already part (a "·", a ";", a comma, a colon, before a parenthesis).
 */
export interface ClauseFact {
  key: string;
  clauses: string[];
}

/** What the heart rates come to: Garmin's against the strap's, by the watch's sensor, shifted, where most apart, averages. */
export function heartRateFacts(c: Comparison): ClauseFact[] {
  const hr = c.heartRate;
  const [gWord, pWord] = recorders(c);
  /** The minutes that differ most, worth naming: 5 bpm apart or more. */
  const apart = hr.worstMinutes.filter((m) => m.meanAbsolute >= 5).slice(0, 3);
  const [first, ...rest] = hr.all ? diffClauses(hr.all) : [];
  return [
    { key: "Heart rate", clauses: hr.all ? [`Garmin ${first}`, ...rest] : ["no second where both read one"] },
    ...Object.entries(hr.bySensor).map(([sensor, d]) => ({
      key: `· ${SENSOR_WORDS[sensor as HeartRateSensor]}`,
      clauses: [...diffClauses(d), `(${Math.round(d.seconds / 60)} min)`],
    })),
    ...(hr.bestShift && hr.bestShift.seconds !== 0
      ? [{ key: "· shifted", clauses: [`closest with the strap ${Math.abs(hr.bestShift.seconds)} s ${hr.bestShift.seconds < 0 ? "earlier" : "later"}:`, `${hr.bestShift.diff.meanAbsolute} bpm apart (a wrist sensor lags)`] }]
      : []),
    ...(apart.length > 0 ? [{ key: "· apart most", clauses: apart.map((m) => `minute ${m.minute}: ${m.garmin} against ${m.polar}`) }] : []),
    {
      key: "Averages",
      clauses: [`${gWord} ${c.garmin.averageHeartRate ?? "—"} (max ${c.garmin.maxHeartRate ?? "—"})`, `${pWord} ${c.polar.averageHeartRate ?? "—"} (max ${c.polar.maxHeartRate ?? "—"})`],
    },
  ];
}

/** What the paces and positions come to: the distances, the pace against the strap's copy, GPS apart, the clocks. */
export function paceFacts(c: Comparison): ClauseFact[] {
  const [gWord, pWord] = recorders(c);
  return [
    { key: "Distance", clauses: [`${gWord} ${km(c.garmin.distanceM)}`, `${pWord} ${km(c.polar.distanceM)}`] },
    {
      key: "Pace",
      clauses: c.pace.meanSPerKm === null
        ? ["no stretch where both were moving"]
        : [`Garmin ${Math.abs(c.pace.meanSPerKm)} s/km ${c.pace.meanSPerKm > 0 ? "slower" : "faster"} on average`, `${c.pace.meanAbsoluteSPerKm} s/km apart`],
    },
    { key: "GPS", clauses: c.gps ? [`${c.gps.medianM} m apart at the same second (median)`, `${c.gps.p90M} m at the 90th percentile`, `${c.gps.maxM} m at most`] : ["no second where both had a position"] },
    { key: "Clocks", clauses: [`Garmin started ${Math.abs(c.startGapS)} s ${c.startGapS >= 0 ? "after" : "before"} Polar`] },
  ];
}

/** The console's facts, each value a clause a line (a space between them, so they read apart as text too). */
export function ClauseFacts({ facts }: { facts: readonly ClauseFact[] }) {
  return (
    <Facts
      facts={facts.map((fact) => ({
        key: fact.key,
        value: fact.clauses.map((clause, i) => (
          <Fragment key={i}>
            {i > 0 && " "}
            <span className="cmp__clause">{clause}</span>
          </Fragment>
        )),
      }))}
    />
  );
}

export function CompareCard({ id }: { id: string }) {
  const [answer, setAnswer] = useState<Comparison | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    setAnswer(null);
    setFailed(null);
    fetch(`${ACTIVITIES_API}/${encodeURIComponent(id)}${COMPARE_PATH}`, { signal: abort.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as Comparison & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
        setAnswer(body);
      })
      .catch((error: Error) => abort.signal.aborted || setFailed(error.message));
    return () => abort.abort();
  }, [id]);

  const aside = "the watch against the strap, second by second";
  if (failed) return <Card title="Garmin and Polar compared" aside={aside}><p className="ex__message">Not compared: {failed}</p></Card>;
  if (!answer) return <Card title="Garmin and Polar compared" aside={aside}><p className="ex__message">Comparing…</p></Card>;
  const c = answer;
  const [gWord, pWord] = recorders(c);
  const used = c.garmin.sensors ?? {};
  return (
    <Card title="Garmin and Polar compared" aside={aside} className="cmp">
      <div className="cmp__legend" aria-hidden="true">
        <span className="cmp__key cmp__key--polar">{pWord}</span>
        {(used.external ?? 0) > 0 && <span className="cmp__key cmp__key--garmin">{gWord}, strap paired with it</span>}
        {(used.wrist ?? 0) > 0 && <span className="cmp__key cmp__key--garmin-wrist">{gWord}, wrist</span>}
        {(used.unknown ?? 0) > 0 && <span className="cmp__key cmp__key--garmin-wrist">{gWord}, sensor not known</span>}
      </div>
      <div className="cmp__row">
        <TwoLines
          label={`Heart rate: ${gWord} against ${pWord}`}
          unit="bpm"
          series={c.series.map(([t, g, p, s]) => [t, g, p, s])}
          steps={BPM_STEPS}
          format={(v) => `${Math.round(v)}`}
        />
        <ClauseFacts facts={heartRateFacts(c)} />
      </div>
      <div className="cmp__row">
        <TwoLines label={`Pace: ${gWord} against ${pWord}, minutes a kilometre`} unit="/km" series={c.series.map(([t, , , s, g, p]) => [t, g, p, s])} steps={PACE_STEPS} format={pace} invert />
        <ClauseFacts facts={paceFacts(c)} />
      </div>
      {c.pace.splits.length > 0 && (
        <table className="cmp__splits">
          <thead>
            <tr><th>km</th><th>{gWord}</th><th>{pWord}</th></tr>
          </thead>
          <tbody>
            {c.pace.splits.map((s) => (
              <tr key={s.km}>
                <td>{s.km}</td>
                <td>{s.garmin ? `${pace(s.garmin.seconds)}${s.garmin.distanceM < 1000 ? ` · ${s.garmin.distanceM} m` : ""}` : "—"}</td>
                <td>{s.polar ? `${pace(s.polar.seconds)}${s.polar.distanceM < 1000 ? ` · ${s.polar.distanceM} m` : ""}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/**
 * Two lines over the activity's time, Garmin's (by sensor) and Polar's, on a scale of round values (of `steps`) and
 * round marks of time, with a readout of both under the pointer.
 */
export function TwoLines({ label, unit, series, steps, format, invert = false }: {
  label: string;
  unit: string;
  series: ReadonlyArray<readonly [number, number | null, number | null, HeartRateSensor | null]>;
  steps: readonly number[];
  format: (v: number) => string;
  /** Lower values drawn higher (a pace: faster is up). */
  invert?: boolean;
}) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const values = series.flatMap(([, g, p]) => [g, p]).filter((v): v is number => v !== null);
  if (values.length < 2 || series.length < 2) return <p className="ex__message">Not enough of it in both copies to draw.</p>;
  const sorted = [...values].sort((a, b) => a - b);
  // A pace has outliers (a stop): the scale holds the 2nd to 98th percentile, a reading past it drawn at its edge.
  const low = invert ? sorted[Math.floor(sorted.length * 0.02)] : sorted[0];
  const high = invert ? sorted[Math.ceil(sorted.length * 0.98) - 1] : sorted.at(-1)!;
  const room = (high - low) * 0.04;
  const scale = roundScale(low - room, high + room, steps);
  const start = series[0][0];
  const end = series.at(-1)![0];
  const [W, H] = [1000, 200];
  const x = (t: number) => ((t - start) / Math.max(1, end - start)) * W;
  const y = (v: number) => {
    const u = (Math.min(scale.high, Math.max(scale.low, v)) - scale.low) / (scale.high - scale.low);
    return invert ? u * H : H - u * H;
  };
  const times = timeTicks(end, start);
  /** The path of one line, broken where it has no reading, and (for Garmin's) kept to readings of one kind. */
  const path = (pick: (row: (typeof series)[number]) => number | null, keep: (row: (typeof series)[number]) => boolean = () => true) => {
    let d = "";
    let pen = false;
    for (const row of series) {
      const v = pick(row);
      if (v === null || !keep(row)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(row[0]).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const rect = box.current!.getBoundingClientRect();
    setAt(nearest(series, start + ((event.clientX - rect.left) / rect.width) * (end - start)));
  };
  const point = at === null ? null : series[at];
  return (
    <div className="ex-chart cmp__chart">
      <ChartScale ticks={scale.ticks} top={(v) => (y(v) / H) * 100} format={format} />
      <div ref={box} className="ex-chart__plot" onPointerMove={move} onPointerLeave={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {times.map((t) => (
            <line key={`t${t}`} className="ex-chart__grid" x1={x(t)} x2={x(t)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />
          ))}
          {scale.ticks.map((v) => (
            <line key={`v${v}`} className="ex-chart__grid" x1={0} x2={W} y1={y(v)} y2={y(v)} vectorEffect="non-scaling-stroke" />
          ))}
          <path className="ex-chart__line" d={path((r) => r[2])} vectorEffect="non-scaling-stroke" />
          <path className="ex-chart__line cmp__line--watch cmp__line--wrist" d={path((r) => r[1], (r) => r[3] !== "external")} vectorEffect="non-scaling-stroke" />
          <path className="ex-chart__line cmp__line--watch" d={path((r) => r[1], (r) => r[3] === "external")} vectorEffect="non-scaling-stroke" />
          {point && <line className="ex-chart__cursor" x1={x(point[0])} x2={x(point[0])} y1={0} y2={H} vectorEffect="non-scaling-stroke" />}
        </svg>
        {point && (
          <div className="ex-chart__readout" style={{ left: `${(x(point[0]) / W) * 100}%` }}>
            <span>Garmin <b>{point[1] === null ? "—" : format(point[1])}</b></span>
            <span>Polar <b>{point[2] === null ? "—" : format(point[2])}</b> {unit}</span>
            {clockText(point[0])}
          </div>
        )}
      </div>
      <ChartTimes times={times} left={(t) => (x(t) / W) * 100} format={clockText} />
    </div>
  );
}
