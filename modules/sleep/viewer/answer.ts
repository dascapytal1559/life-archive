// The Sleep page's one answer (../wire.ts's SLEEP_API), fetched by the tab that is open: the nights, or why they could
// not be had. Each tab draws from it alone.

import { useEffect, useState } from "react";
import { SLEEP_API, type SleepAnswer } from "../wire.ts";

/** The answer once it came, or the problem that stopped it; both null while it is on its way. */
export function useSleep(): { answer: SleepAnswer | null; problem: string | null } {
  const [answer, setAnswer] = useState<SleepAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch(SLEEP_API, { signal: abort.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as SleepAnswer & { error?: string };
        if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
        setAnswer(body);
      })
      .catch((error: Error) => abort.signal.aborted || setProblem(error.message));
    return () => abort.abort();
  }, []);
  return { answer, problem };
}
