// The stop's page and the process that holds the browser, over the link the page was opened by (../stopWire.ts): what
// the stop says is asked for again as soon as it is answered (a request waits until something changes), and what is
// done on the page is sent in the order it was, one request at a time, all that has gathered meanwhile in the next, but
// what was done at one site never with what was done at another.

import { useEffect, useMemo, useState } from "react";
import { type ActAnswer, type ActsSent, MOST_ACTS, MOST_TEXT, STOP_PATH, type StopAct, type StopState } from "../stopWire.ts";

/** How long before a request that failed is made again. */
const AGAIN_MS = 1000;
const LOST = "The archive does not answer. Trying again.";

/** The address the page was opened by, without a step of its own. */
export const stopLink = (path: string): string => `${STOP_PATH}/${path.slice(STOP_PATH.length + 1).split("/")[0] ?? ""}`;

/** `queue` with `act` after it: a drag's step takes the place of the one before it, and a scroll or typing is added to it, so a slow line falls behind by one request alone. */
export function joined(queue: readonly StopAct[], act: StopAct): StopAct[] {
  const before = queue.at(-1);
  const rest = queue.slice(0, -1);
  if (before?.do === "move" && act.do === "move") return [...rest, act];
  if (before?.do === "scroll" && act.do === "scroll") {
    const within = (by: number) => Math.min(5, Math.max(-5, by));
    return [...rest, { ...before, dx: within(before.dx + act.dx), dy: within(before.dy + act.dy) }];
  }
  if (before?.do === "type" && act.do === "type" && before.text.length + act.text.length <= MOST_TEXT) return [...rest, { do: "type", text: before.text + act.text }];
  return [...queue, act];
}

/** What the page knows: `over`, its link is dead; `lost`, the archive does not answer now. */
export interface StopView {
  readonly state: Omit<StopState, "picture"> | null;
  /** The tab as it is now, at the state's host; null until it is drawn, and while it is held. */
  readonly picture: string | null;
  readonly over: boolean;
  readonly lost: string | null;
}

/** The stop at `link`, kept up to date. */
export function useStop(link: string): StopView {
  const [view, setView] = useState<StopView>({ state: null, picture: null, over: false, lost: null });
  useEffect(() => {
    const gone = new AbortController();
    void (async () => {
      let version = 0;
      while (!gone.signal.aborted) {
        try {
          const answer = await fetch(`${link}/state?after=${version}`, { signal: gone.signal, cache: "no-store" });
          if (answer.status === 404) return setView((now) => ({ ...now, over: true, picture: null }));
          if (!answer.ok) throw new Error(String(answer.status));
          const { picture, ...state } = (await answer.json()) as StopState;
          version = state.version;
          const drawn = picture === null ? null : `data:image/jpeg;base64,${picture}`;
          // Decoded before it is shown, so the picture never goes blank between two.
          if (drawn !== null) await Object.assign(new Image(), { src: drawn }).decode().catch(() => {});
          setView((now) => ({ state, picture: state.phase === "waiting" && state.held === null && state.at !== null ? (drawn ?? now.picture) : null, over: false, lost: null }));
          if (state.phase !== "waiting") return;
        } catch {
          if (gone.signal.aborted) return;
          setView((now) => ({ ...now, lost: LOST }));
          await new Promise((next) => setTimeout(next, AGAIN_MS));
        }
      }
    })();
    return () => gone.abort();
  }, [link]);
  return view;
}

export interface StopHand {
  /** The tab laid out for this shape: whether it was, as it is not while the archive or the browser does not answer. */
  readonly begin: (width: number, height: number) => Promise<boolean>;
  /** Done in its turn, by an owner who was shown `site`: why it was not, or null. */
  readonly act: (act: StopAct, site: string) => Promise<string | null>;
}

/** What was done at one site and is not sent yet, and who waits to hear of it. */
interface Batch {
  readonly site: string;
  acts: StopAct[];
  readonly heard: Array<(problem: string | null) => void>;
}

/** The page's hand on the stop at `link`: `trouble` is told what was wrong with each request, null when nothing was. */
export function useHand(link: string, trouble: (problem: string | null) => void): StopHand {
  return useMemo(() => {
    const queue: Batch[] = [];
    let sending = false;
    const post = async (step: "begin" | "act", body: unknown): Promise<string | null> => {
      try {
        const answer = await fetch(`${link}/${step}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        // The stop is over: the page says so from its state.
        if (answer.status === 404) return null;
        return answer.ok ? ((await answer.json()) as ActAnswer).problem : "That was not sent. Try again.";
      } catch {
        return "That was not sent. Try again.";
      }
    };
    const send = async () => {
      if (sending) return;
      sending = true;
      for (let next = queue.shift(); next; next = queue.shift()) {
        const { site, acts, heard } = next;
        let problem: string | null = null;
        for (let from = 0; from < acts.length && problem === null; from += MOST_ACTS) problem = await post("act", { site, acts: acts.slice(from, from + MOST_ACTS) } satisfies ActsSent);
        trouble(problem);
        for (const hear of heard) hear(problem);
      }
      sending = false;
    };
    return {
      begin: async (width, height) => {
        const problem = await post("begin", { width, height });
        trouble(problem);
        return problem === null;
      },
      act: (act, site) =>
        new Promise((hear) => {
          const last = queue.at(-1);
          if (last?.site === site) {
            last.acts = joined(last.acts, act);
            last.heard.push(hear);
          } else queue.push({ site, acts: [act], heard: [hear] });
          void send();
        }),
    };
  }, [link, trouble]);
}
