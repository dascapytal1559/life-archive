// The inventory's half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): its Inventory table, as the Events
// page's Tables opens it (the same list as module.ts's), read from the module's own database as the build copied it,
// over the made-up inventory the testing data writes. It has no calendar rows to answer for; the Inventory page's items
// and the made-up models' files are recorded as the demo is built (module.ts's `demo`).

import { defineDemo } from "life-archive/sdk/demo.ts";
import { INVENTORY, INVENTORY_DATABASE } from "./server/store.ts";
import { INVENTORY_TAB } from "./server/tab.ts";

const DATABASE = `modules/${INVENTORY}/${INVENTORY_DATABASE.file}`;

export default defineDemo({
  tabs: [INVENTORY_TAB],
  tablesRead: async (context) => (await context.database(DATABASE)).sync,
});
