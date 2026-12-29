// What every tab of the Sleep page draws before its nights: "Loading…" while the answer is on its way, why it could not
// be had, and what to do when the archive keeps no nights yet; then the tab itself, from the answer. The console titles
// the page ("Nights · Sleep · Life archive").

import type { ReactNode } from "react";
import type { SleepAnswer } from "../wire.ts";
import { useSleep } from "./answer.ts";

export function WithNights({ children }: { children: (answer: SleepAnswer) => ReactNode }) {
  const { answer, problem } = useSleep();
  if (problem) return <p className="viewer__message">The nights are unavailable: {problem}</p>;
  if (!answer) return <p className="viewer__message">Loading…</p>;
  if (answer.nights.length === 0) {
    return <p className="viewer__message">No nights yet: import a sleep tracker's export (`npm run archive -- import eight-sleep-export &lt;its folder&gt;`).</p>;
  }
  return children(answer);
}
