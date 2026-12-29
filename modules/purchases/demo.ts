// The purchases' part of a demo (sdk/demo.ts's defineDemo; docs/demo.md): its table, the same as module.ts's (it reads
// the calendar, so it needs no connection of its own), and its answers for its calendar rows, over the made-up purchases
// the build copied from the testing data. A module with a table needs this file, or `npm test` fails.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { PURCHASES_TAB, purchasesEvents } from "./server/calendar.ts";
import { PURCHASES_DATABASE } from "./server/store.ts";
import { PURCHASES } from "./wire.ts";

export default defineDemo({
  tabs: [PURCHASES_TAB],
  owner: async (context) => purchasesEvents((await context.database(`modules/${PURCHASES}/${PURCHASES_DATABASE.file}`)).sync),
});
