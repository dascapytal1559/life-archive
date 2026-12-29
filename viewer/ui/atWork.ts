// A control of the seam at work on what its press asked for (atWork.css has the look, slow.ts when a page says so):
// the attributes such a control carries, said once for every control that can be at work.

import "./atWork.css";

/** The state as attributes: `data-at-work` for the look, aria-busy for a screen reader; none while it is not. */
export const atWorkOf = (atWork: boolean | undefined): { "data-at-work"?: ""; "aria-busy"?: true } => (atWork ? { "data-at-work": "", "aria-busy": true } : {});
