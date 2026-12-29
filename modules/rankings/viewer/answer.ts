// The Rankings page's one answer (../wire.ts's RANKINGS_API), fetched as the page opens, and its writes, each answered
// with the boards as they now stand, which the page draws in place of what it had. The board open is the address's
// `board` (the first board when it names none, or one there is not), followed as the address changes.

import { useCallback, useEffect, useState } from "react";
import { ApiError, getUrl } from "life-archive/sdk/viewer.ts";
import { RANKINGS_API, type RankingsAnswer } from "../wire.ts";

/** The answer once it came, or the problem that stopped it (both null while it is on its way), and how to draw a later one. */
export function useRankings(): { answer: RankingsAnswer | null; problem: string | null; replace: (answer: RankingsAnswer) => void } {
  const [answer, setAnswer] = useState<RankingsAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    getUrl<RankingsAnswer>(RANKINGS_API, abort.signal)
      .then(setAnswer)
      .catch((error: Error) => abort.signal.aborted || setProblem(error.message));
    return () => abort.abort();
  }, []);
  return { answer, problem, replace: useCallback((next: RankingsAnswer) => setAnswer(next), []) };
}

/** POSTs `body` to `url`, one of the page's writes; the boards as they now stand, or an ApiError with the server's words. */
export async function write(url: string, body: unknown): Promise<RankingsAnswer> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json().catch(() => ({}))) as RankingsAnswer & { error?: string };
  if (!res.ok) throw new ApiError(res.status, answer.error ?? `${res.status} ${res.statusText}`);
  return answer;
}

/** The address's `board`, followed as the address changes (a board chosen, Back). */
export function useBoardKey(): string | null {
  const read = () => new URLSearchParams(location.search).get("board");
  const [key, setKey] = useState(read);
  useEffect(() => {
    const follow = () => setKey(read());
    addEventListener("popstate", follow);
    return () => removeEventListener("popstate", follow);
  }, []);
  return key;
}
