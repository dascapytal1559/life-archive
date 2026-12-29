// The plans module's part of a demo (sdk/demo.ts's defineDemo; docs/demo.md): its table, the same list as module.ts's
// (it reads the calendar, so it needs no connection of its own), its answers for its calendar rows, and whether he says
// he went to a plan (its drawer's two buttons, which the demo shows and never saves), over the made-up plans the build
// copied from the testing data.
//
// Its rows are reckoned by the made-up archive's settings, never by settings.ts's planRowsOf, which reads this process's:
// in the page there is no process, no archive's folder and no settings.json to read (`process` is not even defined
// there). What the made-up archive's say of plans (testing-data/settings.json) is said here again.

import { defineDemo, type DemoContext } from "life-archive/sdk/demo.ts";
import { PLANS_DATABASE } from "./server/db.ts";
import { plansEvents } from "./server/plans.ts";
import { PLANS_TAB } from "./server/table.ts";
import { wentOf } from "./server/went.ts";
import { unprovenFromOf } from "./settings.ts";
import { PLANS, PLANS_API, type WentAnswer } from "./wire.ts";

/** The made-up archive's plans.backedOnly (testing-data/settings.json). */
const BACKED_ONLY = [{ calendar: "Riley and Ada" }];

const plansDb = async (context: DemoContext) => (await context.database(`modules/${PLANS}/${PLANS_DATABASE.file}`)).sync;

export default defineDemo({
  tabs: [PLANS_TAB],
  owner: async (context) => {
    const db = await plansDb(context);
    return plansEvents({ db, unprovenFrom: unprovenFromOf(db, {}), backedOnly: BACKED_ONLY });
  },
  routes: [
    {
      matches: (url) => url.pathname === `${PLANS_API}/went`,
      answer: async (url, context): Promise<WentAnswer> => wentOf(await plansDb(context), Number(url.searchParams.get("plan")), Date.now()),
    },
  ],
});
