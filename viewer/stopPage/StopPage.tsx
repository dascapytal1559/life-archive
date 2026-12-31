// The page of a stop of the export browser's, on its owner's phone (docs/data.md's "A stop on your phone"): which site
// asks what, a box for a code, the site's tab live, and a field whose typing goes into the tab. It is made for this stop
// alone, and says so once the stop is over. Nothing typed here is kept: each field is emptied as what it held is sent,
// and the code's is given back one that was not. Every control waits, its text left in it, while nothing can be sent and
// until the tab is shown as it is now with the host it is at: nobody answers a page they do not see.

import { type InputEvent, type KeyboardEvent, type SubmitEvent, useCallback, useRef, useState } from "react";
import { ASKS, type OwnersAsk } from "../stopWire.ts";
import { Button } from "../ui/button.tsx";
import { useSlow } from "../ui/slow.ts";
import { useHand, useStop } from "./link.ts";
import { type Act, Picture } from "./Picture.tsx";
import "./stopPage.css";

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** What may be answered by a code: a page that asks "was this you?", or something nobody read, may take one. */
const CODES: readonly (OwnersAsk | null)[] = ["code", "check", "other", null];

/** What the page says once the stop is over, in the place of everything else. */
const OVER = {
  finished: { title: "All done", words: "The job carries on by itself. You can close this page." },
  ended: { title: "The wait is over", words: "Nothing you typed was kept. If you are still needed, a new link is sent." },
  dead: { title: "This link is over", words: "A link works only while its sign-in waits for you. If you are still needed, a new one is sent." },
};

export function StopPage({ link }: { link: string }) {
  const { state, picture, over, lost } = useStop(link);
  const [problem, setProblem] = useState<string | null>(null);
  const { begin, act: actAt } = useHand(link, setProblem);
  const site = state?.site ?? "";
  // Each thing done goes with the site its owner was shown as they did it: the tab may have gone on to another by the time it arrives.
  const act = useCallback<Act>((one) => actAt(one, site), [actAt, site]);
  const ended = state && state.phase !== "waiting" ? OVER[state.phase] : over ? OVER.dead : null;
  const said = lost ?? state?.held ?? problem;
  const usable = picture !== null && lost === null;

  return (
    <div className="stop">
      {ended ? (
        <main className="stop__over" role="status">
          <h1>{ended.title}</h1>
          <p>{ended.words}</p>
        </main>
      ) : (
        <main className="stop__page">
          <header className="stop__head">
            <h1>{state ? (state.asks ? `${state.site} ${ASKS[state.asks]}` : `${state.site}'s page`) : "\u00a0"}</h1>
            <p>{state ? `${state.at ? `${state.at} · ` : ""}Waits until ${clock.format(state.until)}` : "\u00a0"}</p>
          </header>
          {state && CODES.includes(state.asks) && <CodeBox act={act} usable={usable} />}
          <Picture picture={picture} name={state ? `${state.site}'s page, live` : "The site's page"} begin={begin} act={act} usable={usable} />
          {said ? <p className="stop__said" role="alert">{said}</p> : state?.asks === "puzzle" && <p className="stop__hint">To drag a piece, hold it first.</p>}
          <div className="stop__foot">
            {/* Another site's is another field: what a phone's keyboard still puts together in this one was meant for this site. */}
            <TypeInto key={site} act={act} usable={usable} />
            <Done act={act} usable={usable} filled={state !== null && state.asks !== "code"} />
          </div>
        </main>
      )}
    </div>
  );
}

function CodeBox({ act, usable }: { act: Act; usable: boolean }) {
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(0);
  const slow = useSlow(sending > 0);
  const send = async (event: SubmitEvent) => {
    event.preventDefault();
    const given = code.trim();
    if (given === "" || !usable) return;
    setCode("");
    setSending((now) => now + 1);
    if (await act({ do: "code", code: given })) setCode((now) => now || given);
    setSending((now) => now - 1);
  };
  return (
    <form className="stop__code" onSubmit={(event) => void send(event)}>
      <input aria-label="Code" placeholder="Code" autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="send" maxLength={100} disabled={!usable} value={code} onChange={(event) => setCode(event.target.value)} />
      <Button type="submit" className="stop__button stop__button--filled" disabled={!usable || (code.trim() === "" && sending === 0)} atWork={slow}>Send</Button>
    </form>
  );
}

const KEYS = { Enter: "Enter", Backspace: "Backspace", Tab: "Tab" } as const;

/** A field that keeps nothing: each letter goes into the tab's own field, the one last tapped, as it is typed. */
function TypeInto({ act, usable }: { act: Act; usable: boolean }) {
  const composing = useRef(false);
  const pass = (field: HTMLInputElement) => {
    const text = field.value;
    field.value = "";
    if (text !== "") void act({ do: "type", text });
  };
  return (
    <input
      className="stop__type"
      aria-label="Type into the page"
      placeholder="Type into the page"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      disabled={!usable}
      maxLength={500}
      onCompositionStart={() => void (composing.current = true)}
      onCompositionEnd={(event) => {
        composing.current = false;
        pass(event.currentTarget);
      }}
      onInput={(event: InputEvent<HTMLInputElement>) => {
        if (!composing.current) pass(event.currentTarget);
      }}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        const key = KEYS[event.key as keyof typeof KEYS];
        // Tab still leaves the field with a keyboard's Shift, so nobody is caught in it.
        if (!key || composing.current || event.shiftKey || event.currentTarget.value !== "") return;
        event.preventDefault();
        void act({ do: "key", key });
      }}
    />
  );
}

function Done({ act, usable, filled }: { act: Act; usable: boolean; filled: boolean }) {
  const [asking, setAsking] = useState(false);
  const slow = useSlow(asking);
  const ask = async () => {
    setAsking(true);
    await act({ do: "done" });
    setAsking(false);
  };
  return <Button className={filled ? "stop__button stop__button--filled" : "stop__button"} disabled={!usable} onPress={() => void ask()} atWork={slow}>Done</Button>;
}
