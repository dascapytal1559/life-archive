// What the tide pool's two halves share: its id, its name, and a find. Made up, as the whole module is.

import { addDays } from "life-archive/sdk/wire.ts";

export const TIDE_POOL = "tide-pool";
export const TIDE_POOL_NAME = "Tide pool";

/** One thing found in the pool on a day (YYYY-MM-DD). */
export interface Find {
  readonly day: string;
  readonly what: string;
}

/** The day after `day`, when the next low tide is looked for. */
export const nextLook = (day: string): string => addDays(day, 1);
