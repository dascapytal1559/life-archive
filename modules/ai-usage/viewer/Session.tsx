// The session behind an LLM row, drawn only when the captain asks for it from the row's drawer ("Show the
// conversation": viewer.tsx's `content` for the llm table): the LLM session the event is in, his prompts and the model's
// replies in order, each run of tool calls folded to its tools' names and opening to what each was given; from its
// start for a session, a couple of turns before the turn for a prompt or reply. Older and newer pages load as he scrolls
// to either end (the module's route, ../wire.ts's SESSIONS_API, each page kept in the trail of content reads), a page
// of CONVERSATION_PAGE turns. Nothing of it is kept in the address, so a page opened again reads nothing until asked.
// Pictures are counted, never loaded. Drawn in the core's frame (sdk/viewer.ts's ContentDialog and useContentPages), in
// its look (session.css), as the core drew it until the module took it.

import { Fragment, useState } from "react";
import { CONVERSATION_PAGE, ContentDialog, dateText, getUrl, timeText, useContentPages } from "life-archive/sdk/viewer.ts";
import { dayKey } from "life-archive/sdk/wire.ts";
import { sessionUrl, type SessionPage, type SessionTurn, type TurnPart } from "../wire.ts";
import "./session.css";

/** A page of the LLM session event `id` is in: around it at first, or from `offset`. */
export const fetchSession = (id: number, offset: number | null, signal?: AbortSignal): Promise<SessionPage> => getUrl(sessionUrl(id, offset), signal);

/** The LLM session an event is in, opened at event `id` (the llm table's content: viewer.tsx). */
export function Session({ id, onClose }: { id: number; onClose: () => void }) {
  const [head, setHead] = useState<SessionPage["session"] | null>(null);
  const [turns, setTurns] = useState<SessionTurn[]>([]);
  const [first, setFirst] = useState(0);
  const [total, setTotal] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const { busy, error, more } = useContentPages(async (signal) => {
    const page = await fetchSession(id, null, signal);
    setHead(page.session);
    setTurns(page.turns);
    setFirst(page.offset);
    setTotal(page.total);
    setFocus(page.focus);
  });
  const earlier = () =>
    more("earlier", async (signal) => {
      const offset = Math.max(0, first - CONVERSATION_PAGE);
      const page = await fetchSession(id, offset, signal);
      // A page from the start may reach turns already shown.
      setTurns((shown) => [...page.turns.slice(0, first - offset), ...shown]);
      setFirst(offset);
    });
  const later = () =>
    more("later", async (signal) => {
      const page = await fetchSession(id, first + turns.length, signal);
      setTurns((shown) => [...shown, ...page.turns]);
      setTotal(page.total);
    });

  return (
    <ContentDialog
      title={head ? folderName(head.project) : "Conversation"}
      subtitle={head ? `${head.app} · ${total} ${total === 1 ? "turn" : "turns"}` : ""}
      busy={busy}
      error={error}
      earlier={first > 0 ? { label: "Earlier turns", load: earlier } : null}
      later={first + turns.length < total ? { label: "Later turns", load: later } : null}
      firstKey={turns[0]?.event ?? null}
      onClose={onClose}
    >
      {turns.map((turn, i) => {
        const newDay = i === 0 || dayKey(turns[i - 1].at) !== dayKey(turn.at);
        return (
          <Fragment key={turn.event}>
            {newDay && <p className="conversation__day">{dateText(turn.at)}</p>}
            <div className={`turn turn--${turn.role}${turn.event === focus ? " turn--focus" : ""}`} data-focus={turn.event === focus || undefined}>
              <span className="turn__who">
                {turn.role === "prompt" ? "You" : (turn.model ?? "The model")} · {timeText(turn.at)}
              </span>
              <div className="turn__body">
                <TurnParts parts={turn.parts} />
                {turn.images > 0 && <span className="turn__chip">{turn.images === 1 ? "a picture" : `${turn.images} pictures`}</span>}
              </div>
            </div>
          </Fragment>
        );
      })}
    </ContentDialog>
  );
}

/** A turn's words, each run of tool calls between them folded into one line that opens to list them. */
function TurnParts({ parts }: { parts: TurnPart[] }) {
  const runs: Array<{ text: string } | { tools: Array<{ name: string; input: string }> }> = [];
  for (const part of parts) {
    const last = runs.at(-1);
    if (part.type === "text") runs.push({ text: part.text });
    else if (last && "tools" in last) last.tools.push(part);
    else runs.push({ tools: [part] });
  }
  return runs.map((run, i) =>
    "text" in run ? (
      <Prose key={i} text={run.text} />
    ) : (
      <details key={i} className="turn__tools">
        <summary>
          {run.tools.length === 1 ? "1 tool call" : `${run.tools.length} tool calls`}: {[...new Set(run.tools.map((t) => t.name))].join(", ")}
        </summary>
        <ol>
          {run.tools.map((tool, j) => (
            <li key={j}>
              <strong>{tool.name}</strong> <code>{tool.input}</code>
            </li>
          ))}
        </ol>
      </details>
    ),
  );
}

/** Words as written, their fenced code (```) set apart; never HTML. */
function Prose({ text }: { text: string }) {
  return text.split(/^```.*$/m).map((piece, i) => {
    const trimmed = piece.replace(/^\n+|\n+$/g, "");
    if (!trimmed) return null;
    return i % 2 ? (
      // A block of code scrolls sideways: it takes the focus, so the keyboard can scroll it (the arrow keys).
      <pre key={i} className="turn__code" tabIndex={0}>
        <code>{trimmed}</code>
      </pre>
    ) : (
      <p key={i} className="turn__text">{trimmed}</p>
    );
  });
}

/** A folder's last part: /home/sample/Projects/garden-planner is garden-planner. */
function folderName(path: string): string {
  return path.replace(/\/+$/, "").split("/").at(-1) || path;
}
