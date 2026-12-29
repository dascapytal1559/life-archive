// Sample's part of a demo (sdk/demo.ts's defineDemo; docs/demo.md): its table, the same list as module.ts's (it reads
// the calendar, so it needs no connection of its own), and its answers for its calendar rows, over the made-up entries
// the build copied from the testing data. A module with a table needs this file, or `npm test` fails.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { SAMPLE_DATABASE, SAMPLE_TAB, sampleEvents } from "./server/entries.ts";
import { SAMPLE } from "./wire.ts";

export default defineDemo({
  tabs: [SAMPLE_TAB],
  owner: async (context) => sampleEvents((await context.database(`modules/${SAMPLE}/${SAMPLE_DATABASE.file}`)).sync),
});
