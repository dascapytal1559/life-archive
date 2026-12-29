// Whether he went to a plan (../viewer.tsx's `alongside`), under its fields in its drawer, at a desk and on a phone: two
// buttons, the one he said last on, with where he said it when it was not here, and Undo for what he pressed here. A
// plan left out of the calendar for want of anything to back it is brought back by "I went", from his whole Google
// calendar, and one he did not go to is taken off it by the other. The demo shows them and saves nothing.

import { useEffect, useRef, useState } from "react";
import { Button, dateText, getUrl, IN_DEMO, useRefocus, type AlongsideEntryAt } from "life-archive/sdk/viewer.ts";
import { dayStart } from "life-archive/sdk/wire.ts";
import { PLANS, PLANS_API, planOfRow, wentUrl, type WentAnswer, type WentFacts } from "../wire.ts";
import "./went.css";

/** Sends his press to the route `step`, answering what he says of the plan now, or why not. */
async function post(step: string, body: unknown): Promise<WentAnswer> {
  const res = await fetch(`${PLANS_API}/${step}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json()) as WentAnswer & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? `the archive answered ${res.status}`);
  return answer;
}

/** Where he said it, when it was not by these buttons. */
const elsewhereText = ({ by, journalDay }: WentFacts): string | null => (by === "journal" ? `From your journal of ${dateText(dayStart(journalDay!))}` : by === "agent" ? "As you told an agent" : null);

const CHOICES = [
  { went: "yes", words: "I went" },
  { went: "no", words: "Did not go" },
] as const;

function Went({ plan, reread }: { plan: number; reread: (() => void) | undefined }) {
  const [said, setSaid] = useState<WentFacts | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const refocus = useRefocus();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    getUrl<WentAnswer>(wentUrl(plan), abort.signal).then(
      (answer) => setSaid(answer.said),
      // The module off, or the archive away: nothing is drawn.
      () => {},
    );
    return () => abort.abort();
  }, [plan]);
  if (said === null) return null;
  const send = (step: string, body: object) =>
    void post(step, { plan, ...body }).then(
      (answer) => {
        setSaid(answer.said);
        setProblem(null);
        reread?.();
      },
      (error: Error) => setProblem(`Not saved: ${error.message}`),
    );
  const elsewhere = elsewhereText(said);
  return (
    <section className="plnw" aria-label="Did you go?">
      <h3 className="plnw__title c-label">Did you go?</h3>
      <div className="plnw__actions">
        {CHOICES.map(({ went, words }, at) => (
          <Button key={went} part="plnw-went" ref={at === 0 ? first : undefined} pressed={said.went === went} disabled={IN_DEMO} onPress={() => send("went", { went })}>
            {words}
          </Button>
        ))}
        {said.by === "page" && !IN_DEMO && (
          <Button
            part="plnw-undo"
            onPress={(event) => {
              refocus.after(() => first.current, event.currentTarget);
              send("went/undo", {});
            }}
          >
            Undo
          </Button>
        )}
      </div>
      {elsewhere !== null && <div className="plnw__said">{elsewhere}</div>}
      {problem !== null && <div className="plnw__problem">{problem}</div>}
    </section>
  );
}

/** The two buttons under a plan's row; nothing under any other. */
export function PlanWent({ entry, reread }: AlongsideEntryAt) {
  const plan = entry.module === PLANS ? planOfRow(entry.nativeId) : null;
  return plan === null ? null : <Went key={plan} plan={plan} reread={reread} />;
}
