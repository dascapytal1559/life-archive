// The seam's measure of a wait (docs/skins.md's "Waiting"): whether one has outlasted an instant, so a page shows what
// it is waiting for (its view held and faint, the control pressed at work: atWork.css) only when it is slow. A read that
// answers within the instant shows nothing at all, so quick steps never flicker; one that takes longer shows its waiting
// state from then until it answers, and goes straight to what it brought, with no wait shown after it. The captain
// (5 December 2026): "good designs give immediate feedback. Upon user action, if it's gonna take longer than an instant,
// then we should serve them in intermediary state."

import { useEffect, useState } from "react";

/**
 * How long a wait is an instant, ms: 100, the limit under which a response feels instantaneous (Jakob Nielsen's 0.1 s,
 * "Response Times: The 3 Important Limits"). Past it a person notices the wait, so it is shown; under it, a
 * waiting state would only flash. What it shows comes in over the skin's `--c-dur`, so one that answers a little after
 * the instant has barely begun to show.
 */
export const INSTANT_MS = 100;

/**
 * Whether `waiting` has been true for longer than an instant: false while it is not, and false again at once when it
 * ends. One wait running into another (a second step pressed before the first answered) is one wait, still slow.
 *
 *   const slow = useSlow(held);
 *   <Button atWork={slow && pressed === "next"} …>
 */
export function useSlow(waiting: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const instant = setTimeout(() => setLate(true), INSTANT_MS);
    return () => {
      clearTimeout(instant);
      setLate(false);
    };
  }, [waiting]);
  return waiting && late;
}
