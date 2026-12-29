// The Modules page, the archive owner's pick from the board ("a page at the foot of the menu, with a dot", option A):
// every installed module as the running server has it (on, off, broken, or not loaded in a start without modules),
// joined with what is on disk now and what this browser knows of each page half (joined.ts). Top to bottom: a banner when
// the server was started without modules (the server's words); the KPIs (On, Off, Needs attention); "Needs attention",
// only when something does, a row a thing (what is no one module's first, as "This archive"), red for something broken or
// stopped and amber for a restart waiting, with what happened (and when, for work that stopped) and what to do in plain
// words and the technical reason behind a "Detail" (the seam's disclosure); "Modules", a row each, those
// that need him first; and a quiet line on how to add one.
//
// In the static demo the list is the modules it holds, each on or off as its visitor switched it in Settings, which the
// foot says in place of how to add one (../demo/switches.ts).
//
// Everything said of a module is the server's (GET /life-archive/api/modules, modulesWire.ts), read on opening and on
// coming back into view, as Sources reads its route; the page writes only its own labels. A first read that fails is the
// console's failed page (ViewFailed.tsx); a later one keeps what was read and says it could not refresh.

import { useEffect, useState } from "react";
import { Card, Kpi, Kpis, Status, statusClass, Table, type Column, type StatusTone, type TableRow } from "../console/blocks.tsx";
import { ViewFailed } from "../console/ViewFailed.tsx";
import { dateText, timeText } from "../format.ts";
import { pageHalfOutcomes } from "../modules.ts";
import { IN_DEMO } from "../workspace.ts";
import { MODULE_LIST_API, type ModuleRow, type ModulesAnswer, type ModuleState } from "../modulesWire.ts";
import { Disclosure } from "../ui/disclosure.tsx";
import { Tip } from "../ui/tip.tsx";
import { attentionRows, attentionTone, fromWords, joinModules, type AttentionRow, type Joined } from "./joined.ts";
import "./modules.css";

const ATTENTION_COLUMNS: readonly Column[] = [
  { label: "Module", width: "minmax(150px, 0.9fr)" },
  { label: "What happened", width: "minmax(0, 2.2fr)" },
  { label: "What to do", width: "minmax(170px, 1.1fr)" },
];

// What a module keeps is a sentence or two and takes what room the frame has; the other columns hold a few words each.
const MODULE_COLUMNS: readonly Column[] = [
  { label: "Module", width: "minmax(150px, 0.9fr)" },
  { label: "What it keeps", width: "minmax(0, 3.6fr)" },
  { label: "State", width: "minmax(110px, 0.6fr)" },
  { label: "Version", width: "minmax(64px, 0.4fr)", phone: "hide" },
  { label: "From", width: "minmax(170px, 1.5fr)", phone: "hide" },
];

/** Who what is no one module's is about, where a module's name would be. */
const ARCHIVE = "This archive";

/** An instant in the archive's zone and words: "19 Nov 2026, 7:41 am". */
const instantText = (at: number) => `${dateText(at)}, ${timeText(at)}`;

/** A module's state as a word, and its tone. */
const STATES: Record<ModuleState, { word: string; tone: StatusTone }> = {
  on: { word: "On", tone: "in" },
  off: { word: "Off", tone: "muted" },
  broken: { word: "Broken", tone: "out" },
  "not-loaded": { word: "Not loaded", tone: "muted" },
};

/**
 * The latest answer, asked on opening and again on coming back into view; why the last ask failed, if it did. Only the
 * latest ask's answer is kept (one asked before it that lands after is dropped), and none once the page has gone. An
 * answer that is not the list's shape (a proxy's page with a 200) is a failed ask.
 */
function useModules() {
  const [answer, setAnswer] = useState<ModulesAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let asked = 0;
    let live = true;
    const ask = () => {
      const mine = ++asked;
      const latest = () => live && mine === asked;
      fetch(MODULE_LIST_API, { cache: "no-store" })
        .then(async (res) => {
          const body = (await res.json().catch(() => ({}))) as Partial<ModulesAnswer> & { error?: string };
          if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
          if (!Array.isArray(body.modules) || !Array.isArray(body.problems)) throw new Error("the answer was not the list of modules");
          if (!latest()) return;
          setAnswer(body as ModulesAnswer);
          setProblem(null);
        })
        .catch((error: Error) => {
          console.error("The list of modules could not be read:", error);
          if (latest()) setProblem(error.message);
        });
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

export function ModulesView() {
  const { answer, problem } = useModules();
  if (!answer) return problem ? <ViewFailed what="The list of modules" why={problem} /> : <p className="viewer__message">Loading…</p>;
  const joined = joinModules(answer, pageHalfOutcomes());
  const attention = attentionRows(joined, answer.problems);
  return (
    <div className="modules">
      {problem && <p className="modules__problem">Could not refresh: {problem}</p>}
      {answer.coreOnly && <CoreOnlyBanner {...answer.coreOnly} />}
      <ModulesKpis joined={joined} attention={attention} problems={answer.problems} coreOnly={answer.coreOnly !== null} />
      {attention.length > 0 && (
        <Card title="Needs attention" aside={`${attention.length}`} flush>
          <Table label="Needs attention" columns={ATTENTION_COLUMNS} rows={attention.map(attentionRow)} />
        </Card>
      )}
      <Card title="Modules" aside={`${joined.length}`} flush>
        <Table label="Modules" columns={MODULE_COLUMNS} rows={joined.map(moduleRow)} empty="No modules are installed." />
      </Card>
      <p className="modules__foot">
        {IN_DEMO ? (
          <>Switch this demo's modules on and off in Settings, the gear at the foot of the menu. What you choose is kept in this browser alone.</>
        ) : (
          <>
            For a module of your own, ask your agent or run <code>npm run modules</code>.
          </>
        )}
      </p>
    </div>
  );
}

/** Said across the top when the server was started without modules: the server's sentences (what this is, how to end it), and why beneath when that was said. */
function CoreOnlyBanner({ since, why, says, todo }: NonNullable<ModulesAnswer["coreOnly"]>) {
  return (
    <p className="modules__banner" role="status">
      <strong>{says}</strong> {todo}
      {why && <span className="modules__why">{`Asked for on ${dateText(Date.parse(since))}: ${why}`}</span>}
    </p>
  );
}

/** On, Off and Needs attention, each with the names behind its number (in the order of the card's rows; "This archive" for what is no one module's). */
function ModulesKpis({ joined, attention, problems, coreOnly }: { joined: readonly Joined[]; attention: readonly AttentionRow[]; problems: ModulesAnswer["problems"]; coreOnly: boolean }) {
  const on = joined.filter(({ module }) => module.state === "on");
  const off = joined.filter(({ module }) => module.state === "off");
  // In a start without modules, those switched on are the ones not loaded: one switched off is off, as on any day.
  const notLoaded = joined.filter(({ module }) => module.state === "not-loaded");
  const waiting = on.filter(({ module }) => module.pending).map(({ module }) => `${module.name} ${module.pending}`);
  const needing = [...new Set(attention.map(({ module }) => module?.name ?? ARCHIVE))];
  const tone = attentionTone(joined, problems);
  return (
    <Kpis label="Modules">
      <Kpi
        label="On"
        value={on.length}
        tone={coreOnly ? "muted" : "text"}
        note={coreOnly ? `${notLoaded.length} switched on, none loaded` : waiting.length > 0 ? waiting.join(", ") : "running now"}
      />
      <Kpi label="Off" value={off.length} tone={off.length > 0 ? "text" : "muted"} note={off.map(({ module }) => module.name).join(", ") || "none"} />
      <Kpi label="Needs attention" value={needing.length} tone={tone ?? "muted"} note={needing.join(", ") || "nothing"} />
    </Kpis>
  );
}

/** A module's name with its id beneath (once, where its name is its id: one that states none). */
function NameCell({ name, id }: { name: string; id: string }) {
  return (
    <span className="modules__name">
      <span>{name}</span>
      {name !== id && <small className="modules__id">{id}</small>}
    </span>
  );
}

/**
 * Where a module's code is, in a few words; a folder of its own has its path as those words' note (the seam's Tip: under
 * the pointer, on its focus, on a tap), a path being long and wanted seldom.
 */
function From({ from }: { from: ModuleRow["from"] }) {
  const { words, path } = fromWords(from);
  return path === null ? (
    words
  ) : (
    <Tip note={path} className="modules__folder" noteClassName="modules__path">
      {words}
    </Tip>
  );
}

/** A row of "Needs attention": the module (or the archive), what happened and when, with its Detail when there is one, and what to do. */
function attentionRow({ module, need }: AttentionRow, i: number): TableRow {
  return {
    key: `${module?.id ?? ""}:${i}`,
    tone: need.tone,
    cells: [
      module ? <NameCell name={module.name} id={module.id} /> : <span>{ARCHIVE}</span>,
      <>
        <span className="modules__said">
          {need.says}
          {need.at && <time className="modules__at" dateTime={need.at}>{instantText(Date.parse(need.at))}</time>}
        </span>
        {need.detail && (
          <Disclosure touch="rare" label="Detail" className="modules__detail">
            <code className="modules__reason">{need.detail}</code>
          </Disclosure>
        )}
      </>,
      <span className="modules__todo">{need.todo}</span>,
    ],
  };
}

/** What a module's state cell says under its word: a change waiting on a restart (the server's words), work stopped, its page not shown. */
function stateNotes({ module, needs }: Joined): Array<{ text: string; tone: StatusTone }> {
  return [
    ...(module.pending ? [{ text: module.pending, tone: "mild" as const }] : []),
    ...(needs.some((need) => need.kind === "stopped") ? [{ text: "work stopped", tone: "out" as const }] : []),
    ...(needs.some((need) => need.page) ? [{ text: "page not shown", tone: "out" as const }] : []),
  ];
}

/** A row of "Modules": its name and id, what it keeps, its state and what waits on it, its version and where its code is. */
function moduleRow(joined: Joined): TableRow {
  const { module } = joined;
  const state = STATES[module.state];
  return {
    key: module.id,
    cells: [
      <NameCell name={module.name} id={module.id} />,
      // Two lines at most on a desk, by the room its column has (modules.css), the whole of it on its title; a screen
      // reader has it all either way.
      module.tracks ? (
        <span className="modules__keeps-room">
          <span className="modules__keeps" title={module.tracks}>
            {module.tracks}
          </span>
        </span>
      ) : (
        ""
      ),
      <span className="modules__state">
        <Status tone={state.tone}>{state.word}</Status>
        {stateNotes(joined).map((note) => (
          <small key={note.text} className={`modules__note ${statusClass(note.tone)}`}>
            {note.text}
          </small>
        ))}
      </span>,
      module.version ?? "—",
      <From from={module.from} />,
    ],
  };
}
