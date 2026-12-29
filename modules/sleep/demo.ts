// The sleep module's half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): its Sleep table, as the Events
// page's Tables opens it (the same list as module.ts's; it reads the calendar, so it needs no connection of its own),
// and its answers for its calendar rows (a night's drawer), over the made-up nights the build copied
// from the testing data. The Sleep page's one answer (wire.ts's SLEEP_API) is recorded, as module.ts's `demo` says.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { sleepEvents } from "./server/calendar.ts";
import { SLEEP_DATABASE } from "./server/db.ts";
import { SLEEP_TAB } from "./server/table.ts";
import { SLEEP } from "./wire.ts";

const DATABASE = `modules/${SLEEP}/${SLEEP_DATABASE.file}`;

export default defineDemo({
  tabs: [SLEEP_TAB],
  owner: async (context) => sleepEvents((await context.database(DATABASE)).sync),
});
