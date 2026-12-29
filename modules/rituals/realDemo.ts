// Rituals' real data in a demo built for the captain's Mac alone (module.ts's `demo.real`; sdk/server.ts's
// DemoRealData; docs/demo.md's "Real data, for this Mac only"): "let me explicitly allow my actual data to be
// snapshotted today and use for daily rituals tab". Its store (data/ritual.sqlite3 of its folder) is what a snapshot
// copies and a build puts in place of the made-up one; what that reaches of its own is its route's answers, its
// Rituals and Ritual days tables and its rows in the calendar; and it hands its data on through the two services it
// offers (services.ts), whose askers say what of theirs it reaches (the exercise module's realDemo.ts).

import type { DemoRealData } from "life-archive/sdk/server.ts";
import { STORE_FILE } from "./server/view.ts";
import { RitualHabits, RitualWorkouts } from "./services.ts";
import { RITUALS_API } from "./wire.ts";

export const RITUALS_REAL: DemoRealData = {
  store: STORE_FILE,
  reaches: { questions: [RITUALS_API], tables: true, calendar: true },
  services: [RitualWorkouts, RitualHabits],
};
