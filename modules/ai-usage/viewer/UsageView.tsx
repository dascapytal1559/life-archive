// Usage, the AI usage page's one view, the captain's ("So we can kind of see how much we like what our usage pattern is and how close we
// get to the limit each week"), laid out as T3 Code's Usage page, by his word of 1 December 2026: "I spend so much time
// on T3 codes usage tab that I feel like I just want our AI usage page to look exactly like T three codes. Maybe not
// literally exactly but layout wise and in broad strokes." So, as T3's page (its apps/web/src/components/usage/):
// the period on the left and Cost, Tokens or Limits on the right; the chart of the period's days on the left, its
// title naming the period; to its right the period's figure, large, with "API estimate" beside it on Cost and the
// sessions under it (no share of cache reads: "lets remove X cache reads", 2 December 2026); then T3's breakdown
// cards, labelled as T3 labels them ("can we move our labelling inline with t3?", 3 December; usageBreakdowns.ts), one
// open, the bars stacked (or mirrored) by its rows and their opened children, the rest folded to their bars
// (UsageBoxes.tsx), a card opening and the chart's bars giving way as T3's do (usageMotion.ts); Limits a view of its
// own (UsageLimits.tsx).
//
// Everything is the module's server half's (GET /life-archive/api/usage, ../wire.ts's USAGE_API and UsageAnswer,
// ../server/usage.ts): T3 Code's own records where T3 has them, the archive's own count of the sessions on a day T3
// has nothing for a provider, drawn lighter, with a line saying so under the chart only in a period that has one. Read
// on opening, on a new period, and on coming back into view. The module's own page in the rail (viewer.tsx), drawn
// with the seam's controls through the SDK; loaded when first opened, so its look (usage.css, over its own palette,
// usage.tokens.css) comes after the console's.

import { useEffect, useMemo, useRef, useState } from "react";
import { LOCALE, Segmented, TIME_ZONE, useNarrow } from "life-archive/sdk/viewer.ts";
import { USAGE_API, USAGE_RANGES, type UsageAnswer } from "../wire.ts";
import { UsageBoxes } from "./UsageBoxes.tsx";
import { breakdowns, chartSeries, type BreakdownKind } from "./usageBreakdowns.ts";
import { UsageChart, type ChartTransition } from "./UsageChart.tsx";
import { chartTitle, dollarsText, RANGE_NAMES, RANGE_SHORT, tokensOf, tokensText } from "./usageFormat.ts";
import { UsageLimits } from "./UsageLimits.tsx";
import "./usage.tokens.css";
import "./usage.css";

type Measure = "tokens" | "cost" | "limits";

/**
 * The latest answer for `days`, asked on opening, on a new period and again on coming back into view; an answer to an ask
 * since replaced is dropped, and an answer or a problem for another period is never given for this one.
 */
function useUsage(days: number) {
  const [got, setGot] = useState<{ days: number; answer: UsageAnswer } | null>(null);
  const [failed, setFailed] = useState<{ days: number; problem: string } | null>(null);
  useEffect(() => {
    let asking = new AbortController();
    const ask = () => {
      asking.abort();
      asking = new AbortController();
      const { signal } = asking;
      fetch(`${USAGE_API}?days=${days}`, { cache: "no-store", signal })
        .then(async (res) => {
          const body = (await res.json().catch(() => ({}))) as UsageAnswer & { error?: string };
          if (signal.aborted) return;
          if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
          setGot({ days, answer: body });
          setFailed(null);
        })
        .catch((error: Error) => signal.aborted || setFailed({ days, problem: error.message }));
    };
    ask();
    const back = () => document.hidden || ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      asking.abort();
      document.removeEventListener("visibilitychange", back);
    };
  }, [days]);
  return { answer: got?.days === days ? got.answer : null, problem: failed?.days === days ? failed.problem : null };
}

/** The scale's steps in dollars: whole, as T3's axis writes them, cents only under a dollar. */
const scaleDollars = (n: number) => (n === 0 || n >= 1 ? `$${Math.round(n).toLocaleString(LOCALE)}` : dollarsText(n));

export function UsageView() {
  const [days, setDays] = useState<number>(USAGE_RANGES[1]);
  const [measure, setMeasure] = useState<Measure>("tokens");
  const [open, setOpen] = useState<BreakdownKind>("provider");
  // Each card's rows opened into their children, kept as the period or the measure changes, as T3 keeps them.
  const [opened, setOpened] = useState<ReadonlyMap<BreakdownKind, ReadonlySet<string>>>(new Map());
  const toggleRow = (kind: BreakdownKind, row: string) =>
    setOpened((now) => {
      const rows = new Set(now.get(kind));
      if (!rows.delete(row)) rows.add(row);
      return new Map(now).set(kind, rows);
    });
  const { answer, problem } = useUsage(days);
  const narrow = useNarrow();
  const controls = (
    <div className="usage__controls">
      {measure === "limits" ? (
        <span />
      ) : (
        <Segmented label="Period" touch="rare" segments={USAGE_RANGES.map((d) => ({ key: String(d), label: (narrow ? RANGE_SHORT[d] : RANGE_NAMES[d]) ?? `${d} days`, name: RANGE_NAMES[d] }))} chosen={String(days)} onChoose={(key) => setDays(Number(key))} />
      )}
      <Segmented
        label="Show"
        touch="rare"
        segments={[
          { key: "cost", label: "Cost" },
          { key: "tokens", label: "Tokens" },
          { key: "limits", label: "Limits" },
        ]}
        chosen={measure}
        onChoose={(key) => setMeasure(key as Measure)}
      />
    </div>
  );
  if (!answer) {
    return (
      <div className="usage">
        {controls}
        <p className="viewer__message">{problem ? `The archive is unavailable: ${problem}` : "Loading…"}</p>
      </div>
    );
  }
  if (measure === "limits") {
    return (
      <div className="usage">
        {problem && <p className="usage__problem">Could not refresh: {problem}</p>}
        {controls}
        <UsageLimits accounts={answer.limits} now={Date.now()} />
      </div>
    );
  }
  return (
    <div className="usage">
      {problem && <p className="usage__problem">Could not refresh: {problem}</p>}
      {controls}
      <Overview answer={answer} days={days} measure={measure} open={open} onOpen={setOpen} opened={opened} onToggleRow={toggleRow} />
    </div>
  );
}

interface OverviewProps {
  answer: UsageAnswer;
  days: number;
  measure: "tokens" | "cost";
  open: BreakdownKind;
  onOpen: (kind: BreakdownKind) => void;
  opened: ReadonlyMap<BreakdownKind, ReadonlySet<string>>;
  onToggleRow: (kind: BreakdownKind, row: string) => void;
}

const NONE: ReadonlySet<string> = new Set();

function Overview({ answer, days, measure, open, onOpen, opened, onToggleRow }: OverviewProps) {
  const byTokens = measure === "tokens";
  const figure = byTokens ? tokensText : dollarsText;
  const tokens = answer.providers.reduce((n, p) => n + tokensOf(p.tokens), 0);
  const cost = answer.providers.reduce((n, p) => n + (p.costUsd ?? 0), 0);
  const sessions = answer.providers.reduce((n, p) => n + p.sessions, 0);
  const sessionsText = `${sessions.toLocaleString(LOCALE)} ${sessions === 1 ? "session" : "sessions"}`;
  // Worked out again only when they change, not as the chart's change plays out: a year is 365 bars.
  const models = useMemo(() => breakdowns(answer, measure), [answer, measure]);
  const model = models.find((m) => m.kind === open) ?? models[0]!;
  const openedRows = opened.get(model.kind) ?? NONE;
  const series = useMemo(() => chartSeries(model, openedRows), [model, openedRows]);
  const dayKeys = useMemo(() => answer.days.map((d) => d.day), [answer]);
  // A card opening, or a row opening into its children: the bars as they are now give way to the new ones.
  const [transition, setTransition] = useState<ChartTransition | null>(null);
  const changes = useRef(0);
  const leaving = (kind: ChartTransition["kind"]): ChartTransition => ({ id: ++changes.current, kind, series, valueAt: model.valueAt, lighter: model.lighter });
  const openCard = (kind: BreakdownKind) => {
    if (kind !== model.kind) setTransition(leaving("switch"));
    onOpen(kind);
  };
  const toggleRow = (kind: BreakdownKind, row: string) => {
    if (kind === model.kind) setTransition(leaving("split"));
    onToggleRow(kind, row);
  };
  const anyArchive = model.kind === "provider" && answer.providers.some((p) => p.archiveDays > 0);
  return (
    <section className="usage__overview">
      <div className="usage__total">
        <p className="usage__figure">
          <b>{byTokens ? tokensText(tokens) : dollarsText(cost)}</b>
          {!byTokens && <small>API estimate</small>}
        </p>
        <p className="usage__sessions">{byTokens ? sessionsText : `${sessionsText} · ${tokensText(tokens)} tokens`}</p>
      </div>
      <UsageChart
        title={chartTitle(measure, days)}
        days={dayKeys}
        series={series}
        valueAt={model.valueAt}
        lighter={model.lighter}
        figure={figure}
        scaleFigure={byTokens ? tokensText : scaleDollars}
        minStep={byTokens ? 1 : 0.01}
        note={anyArchive ? "Lighter: usage neither T3 Code nor Infinitary recorded." : undefined}
        source={`${answer.infinitaryFiledAt === null ? "T3 Code's" : "T3 Code's and Infinitary's"} records${answer.t3.importedAt ? `, filed ${new Date(answer.t3.importedAt).toLocaleString(LOCALE, { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ", never filed"}`}
        annotations={answer.annotations}
        transition={transition}
        onTransitionEnd={(id) => setTransition((current) => (current?.id === id ? null : current))}
      />
      <UsageBoxes models={models} metric={measure} open={model.kind} onOpen={openCard} opened={opened} onToggleRow={toggleRow} figure={figure} />
    </section>
  );
}
