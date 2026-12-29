// The logbook's server half (sdk/server.ts's defineModule): the home for what the owner reports by hand that no other
// module keeps, a one-off event or a note on a day (server/logbook.ts). Its database (logbook.sqlite, which the core
// opens and keeps), his medical reports in it too; its rows in the core's calendar, one for every entry but a medical
// report, pushed as an entry is added and forgotten as it is removed, with
// its answers for them and every row for the calendar's rebuild; the Logbook, Coffee and Meals tables (server/tab.ts), which the
// Events page's Tables lists, and their editors there (server/tableEditor.ts: Add, edit and delete by hand, through the same
// writes as its tools, server/writes.ts); its tools at the archive's MCP door (server/agents.ts: logbook_add, logbook_edit, logbook_undo,
// logbook_remove and logbook_read); its route for an entry's note, read in its drawer (server/http.ts); its made-up
// entries for the testing data (fixtures/logbook.ts); the Logbook, Coffee and Meal kinds on the Events calendar
// (calendarKind.ts, `calendar`: what the agents' door's calendar_day lists a day's entries by, seventh among the kinds
// and right after); its command,
// `npm run archive -- logbook-kept-aside`, for the entries a delete kept aside before erasing came
// (server/keptAside.ts); its one-time repair as it is composed (server/repair.ts); its service for the other modules
// (services.ts's LogbookEntries, server/entries.ts: a day's entries, and a new one, which the photos module's morning
// pass reads and writes its meals through); and its lines of the privacy policy (server/privacy.ts); its half of the
// static demo is demo.ts.
// It has no page of its own: the Events pages show it, its page half (viewer.tsx) bringing only its kinds' chips
// and look. The core finds this file by its place (server/modules/loader.ts) and loads it while the module is on;
// README.md says what the module is.

import { defineModule } from "life-archive/sdk/server.ts";
import { COFFEE, LOGBOOK as LOGBOOK_KIND, MEAL } from "./calendarKind.ts";
import { writeMadeUpLogbook } from "./fixtures/logbook.ts";
import { logbookAgents } from "./server/agents.ts";
import { logbookRoute } from "./server/http.ts";
import { KEPT_ASIDE_COMMAND, KEPT_ASIDE_HELP, keptAsideCommand } from "./server/keptAside.ts";
import { logbookEntriesLayer } from "./server/entries.ts";
import { LOGBOOK, LOGBOOK_DATABASE, Logbook, logbookEvents } from "./server/logbook.ts";
import { LOGBOOK_PRIVACY } from "./server/privacy.ts";
import { repairOnce } from "./server/repair.ts";
import { ENTRY_TABS } from "./server/tab.ts";
import { logbookTableEditor } from "./server/tableEditor.ts";
import { LogbookWrites } from "./server/writes.ts";

export default defineModule({
  id: LOGBOOK,
  database: LOGBOOK_DATABASE,
  // Its answers for its rows, asked of every start that opens the archive: the one-time repair runs first.
  events: (context) => {
    repairOnce(context);
    return logbookEvents(context.db);
  },
  routes: ({ db, contentLog }) => logbookRoute(db, contentLog),
  services: ({ db, calendar, contentLog }) => logbookEntriesLayer(db, calendar, contentLog),
  agents: (context) => logbookAgents(context),
  calendar: [LOGBOOK_KIND, COFFEE, MEAL],
  tabs: ENTRY_TABS.map(({ tab }) => tab),
  edits: (context) => ENTRY_TABS.map((table) => logbookTableEditor(context, table)),
  commands: {
    names: [KEPT_ASIDE_COMMAND],
    options: { apply: { type: "boolean" } },
    help: { structure: KEPT_ASIDE_HELP },
    run: async (_command, _args, values, { db, calendar }) => {
      const logbook = new Logbook(db);
      keptAsideCommand(logbook, new LogbookWrites(logbook, calendar), { apply: values.apply === true }, Date.now());
    },
  },
  fixtures: {
    what: "a few made-up logbook entries over the last weeks, a coffee and yesterday's dinner (a meal) among them",
    write: async (_dataDir, { db }) => writeMadeUpLogbook(db),
  },
  privacy: LOGBOOK_PRIVACY,
});
