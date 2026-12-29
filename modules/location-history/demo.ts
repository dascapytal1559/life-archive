// The location history's half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): its Walks and rides
// table, as the Events page's Tables and the calendar's Walked? cards open it (the same list as module.ts's), worked out in
// the page over the made-up recorder events the build copied from the testing data, with the exercise module's made-up
// workouts in the calendar, and the walks and rides the testing data wrote as its workouts (module.ts's `settle`). The Location page's routes are answered from the server's recorded answers
// (server/demoRecord.ts).

import { defineDemo } from "life-archive/sdk/demo.ts";
import { LOCATION_DATABASE } from "./server/db.ts";
import { walksTab } from "./server/walksTab.ts";
import { LOCATION_HISTORY } from "./wire.ts";

export default defineDemo({
  tablesRead: async (context) => (await context.database(`modules/${LOCATION_HISTORY}/${LOCATION_DATABASE.file}`)).sync,
  tabs: [walksTab()],
});
