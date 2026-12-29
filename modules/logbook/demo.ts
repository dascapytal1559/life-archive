// The logbook's half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): its Logbook, Coffee and Meals tables, as the Events
// page's Tables opens it (the same list as module.ts's; it reads the calendar, so it needs no connection of its own),
// its answers for its calendar rows, and an entry's made-up note for its drawer's Show the note (server/http.ts's
// noteOf), over the made-up logbook the build copied from the testing data.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { LOGBOOK, LOGBOOK_DATABASE, Logbook, logbookEvents } from "./server/logbook.ts";
import { noNote, noteOf, notePath } from "./server/http.ts";
import { ENTRY_TABS } from "./server/tab.ts";

const DATABASE = `modules/${LOGBOOK}/${LOGBOOK_DATABASE.file}`;

export default defineDemo({
  tabs: ENTRY_TABS.map(({ tab }) => tab),
  owner: async (context) => logbookEvents((await context.database(DATABASE)).sync),
  routes: [
    {
      matches: (url) => notePath(url.pathname) !== null,
      answer: async (url, context) => {
        const id = notePath(url.pathname)!;
        const note = noteOf(new Logbook((await context.database(DATABASE)).sync), id);
        if (note === null) throw noNote(id);
        return note;
      },
    },
  ],
});
