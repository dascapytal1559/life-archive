// The attached links' server half (sdk/server.ts's defineModule): web links the owner's agents attach to his days and
// to the entries of his calendar (the video he watched, the article he read), each with his words for it and the page's
// own title when the agent knew it, kept by the same keys as the attached photos (modules/entry-photos/): a day, or an
// entry by its key in the calendar, read for where the entry is now (ModuleCalendar's rowsAt, and the SDK's
// calendarPlace). Its database (server/store.ts); its tools at the archive's MCP door (server/agents.ts:
// entry_links_attach, entry_links_list, entry_links_remove); its routes for the archive's own pages (server/http.ts: a
// day's or an entry's links); its made-up links for the testing data (fixtures/links.ts), which are the public demo's too
// (server/demoRecord.ts, and demo.ts in the page); and its lines of the privacy policy (server/privacy.ts: open, but his words for a link, held back from anything public). It
// pushes nothing into the calendar and fetches no page. Its page half (viewer.tsx) draws them beside an entry's fields in
// its drawer, and beside a day on the Events calendar and the Journal page. When an entry is erased for good (`rowsErased`)
// its links go with it, so a later entry given that key shows none of them. README.md says what it is.

import { defineModule } from "life-archive/sdk/server.ts";
import { writeMadeUpLinks } from "./fixtures/links.ts";
import { entryLinksAgents } from "./server/agents.ts";
import { recordEntryLinks } from "./server/demoRecord.ts";
import { entryLinksRoute } from "./server/http.ts";
import { ENTRY_LINKS_PRIVACY } from "./server/privacy.ts";
import { ENTRY_LINKS_DATABASE, LinkStore } from "./server/store.ts";
import { ENTRY_LINKS } from "./wire.ts";

export default defineModule({
  id: ENTRY_LINKS,
  database: ENTRY_LINKS_DATABASE,
  routes: ({ db, calendar }) => entryLinksRoute(new LinkStore(db, calendar)),
  agents: (context) => entryLinksAgents(context),
  rowsErased: ({ db, calendar }) => (keys) => void new LinkStore(db, calendar).entriesErased(keys),
  fixtures: {
    what: "two made-up links (example.com and example.org pages) attached to the made-up journal's day",
    write: async (_dataDir, { db }) => writeMadeUpLinks(db),
  },
  // The static demo keeps the made-up links (docs/demo.md).
  demo: { record: recordEntryLinks },
  privacy: ENTRY_LINKS_PRIVACY,
});
