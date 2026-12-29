// Events' Sources tab, the captain's ("a status table ... what each Source, how it synced, how often it synced and when
// was it last synced"): every connector the archive has, in a card for each way it syncs (live in the server, a
// scheduled job on this Mac, export rounds, by hand), each with how often, when it last synced well, how it
// stands (overdue, failing and since when, its live state, what still waits for its module's work) and what it has brought. KPIs above count the sources, the
// overdue and the failing. Everything is the server's (GET /life-archive/api/sources, viewer/sourcesWire.ts), read on
// opening and on coming back into view; the page keeps no schedule of its own.

import { useEffect, useState } from "react";
import { SOURCES_API, SYNC_WAY_NAMES, SYNC_WAYS, type SourceRow, type SourcesAnswer } from "../sourcesWire.ts";
import { agoText, broughtParts, cadenceText, instantText, standing, waitingParts } from "../sources/format.ts";
import { Tip } from "../ui/tip.tsx";
import { Card, Kpi, Kpis, statusClass, Table, type Column, type TableRow } from "./blocks.tsx";
import "./sources.css";

const COLUMNS: readonly Column[] = [
  { label: "Source", width: "minmax(200px, 2.2fr)" },
  { label: "How often", width: "minmax(120px, 1fr)" },
  { label: "Last synced", width: "minmax(110px, 0.9fr)" },
  { label: "Status", width: "minmax(150px, 1.2fr)" },
  { label: "Brought", width: "minmax(130px, 1.3fr)", phone: "hide" },
];

/** The latest answer, asked on opening and again on coming back into view. */
function useSources() {
  const [answer, setAnswer] = useState<SourcesAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let asked = 0;
    let live = true;
    const ask = () => {
      const mine = ++asked;
      const latest = () => live && mine === asked;
      fetch(SOURCES_API, { cache: "no-store" })
        .then(async (res) => {
          const body = (await res.json().catch(() => ({}))) as Partial<SourcesAnswer> & { error?: string };
          if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
          if (!Array.isArray(body.rows)) throw new Error("the answer was not the list of sources");
          if (!latest()) return;
          setAnswer(body as SourcesAnswer);
          setProblem(null);
        })
        .catch((error: Error) => latest() && setProblem(error.message));
    };
    ask();
    const back = () => document.hidden || ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  return { answer, problem };
}

export function SourcesView() {
  const { answer, problem } = useSources();
  if (!answer) return <p className="viewer__message">{problem ? `The archive is unavailable: ${problem}` : "Loading…"}</p>;
  const { rows, at } = answer;
  const overdue = rows.filter((r) => r.overdue);
  const failing = rows.filter((r) => r.failing);
  const scheduled = rows.filter((r) => r.overdueAfterMs !== null);
  const latest = Math.max(0, ...rows.map((r) => r.lastOkAt ?? 0));
  return (
    <div className="sources">
      {problem && <p className="sources__problem">Could not refresh: {problem}</p>}
      <Kpis label="Sources">
        <Kpi label="Sources" value={rows.length} note={`${scheduled.length} on a schedule`} />
        <Kpi label="Overdue" value={overdue.length} tone={overdue.length > 0 ? "out" : "muted"} note={overdue.map((r) => r.label).join(", ") || "none late"} />
        <Kpi label="Failing" value={failing.length} tone={failing.length > 0 ? "out" : "muted"} note={failing.map((r) => r.label).join(", ") || "no failures"} />
        <Kpi label="Last sync" value={latest ? agoText(latest, at) : "never"} note={latest ? instantText(latest) : undefined} />
      </Kpis>
      {SYNC_WAYS.map((way) => {
        const these = rows.filter((r) => r.way === way);
        if (these.length === 0) return null;
        return (
          <Card key={way} title={SYNC_WAY_NAMES[way]} aside={`${these.length}`} flush>
            <Table label={SYNC_WAY_NAMES[way]} columns={COLUMNS} rows={these.map((row) => sourceRow(row, at))} />
          </Card>
        );
      })}
    </div>
  );
}

/**
 * A source's row. What the page does not say as text is each a Tip (the seam's: shown on the pointer resting on it, on
 * its focus and on a tap, and a screen reader's description of it): a source's description on its name, the exact time
 * on how long ago it synced, why it fails (and since when) or its live state on its status, and the whole of what it
 * brought, which the cell writes on one line and cuts where its column ends (a list of one is never long enough to cut).
 * Why a source is switched off is under its name, where there is room for the command that switches it on.
 */
function sourceRow(row: SourceRow, now: number): TableRow {
  const stand = standing(row, now);
  const brought = broughtParts(row.brought);
  const why = statusWhy(row);
  const waiting = waitingParts(row.waitingWork);
  return {
    key: row.connector,
    tone: stand.tone === "out" ? "out" : undefined,
    cells: [
      <span className="sources__what">
        {row.description ? (
          <Tip note={row.description} className="sources__name">
            {row.label}
          </Tip>
        ) : (
          <span>{row.label}</span>
        )}
        <small className="sources__id">{row.connector}{row.runner && row.runner !== "the archive's server" ? ` · ${row.runner}` : ""}</small>
        {row.note && <small className="sources__note">{row.note}</small>}
        {row.cadence.kind === "off" && <small className="sources__note">{row.cadence.why}</small>}
      </span>,
      <span>{cadenceText(row.cadence)}</span>,
      row.lastOkAt === null ? <span>never</span> : <Tip note={instantText(row.lastOkAt)}>{agoText(row.lastOkAt, now)}</Tip>,
      <span className="sources__what">
        {why ? (
          <Tip note={why} className={statusClass(stand.tone)} noteClassName="sources__why">
            {stand.text}
          </Tip>
        ) : (
          <span className={statusClass(stand.tone)}>{stand.text}</span>
        )}
        {waiting.map((part) => (
          <small key={part} className="sources__note">
            {part}
          </small>
        ))}
      </span>,
      brought.length > 1 ? (
        <Tip note={brought.join(", ")} className="sources__brought">
          {brought.join(", ")}
        </Tip>
      ) : (
        <span className="sources__brought">{brought[0]}</span>
      ),
    ],
  };
}

/** What the status's note says, a line each: the failure's time and why, the live state's detail. */
function statusWhy(row: SourceRow): string | undefined {
  const lines: string[] = [];
  if (row.failing) lines.push(`Failing since ${instantText(row.failing.since)}${row.failing.error ? `: ${row.failing.error}` : ""}`);
  if (row.live) lines.push(`${row.live.state} since ${instantText(row.live.since)}${row.live.detail ? `: ${row.live.detail}` : ""}`);
  return lines.length > 0 ? lines.join("\n") : undefined;
}
