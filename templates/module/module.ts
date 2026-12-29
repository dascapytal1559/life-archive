// Sample's server half (sdk/server.ts's defineModule): what it declares to the core, which loads this file by its
// place while the module is on. Its database and its rows in the core's calendar (server/entries.ts), its table on the
// Events page's Tables, its kind on the Events calendar (calendarKind.ts), its made-up data for the testing data, and
// its lines of the privacy policy. docs/modules.md's "What a module declares" lists every other field.

import { defineModule } from "life-archive/sdk/server.ts";
import { SAMPLE_KIND } from "./calendarKind.ts";
import { writeMadeUpSample } from "./fixtures/entries.ts";
import { SAMPLE_DATABASE, SAMPLE_TAB, sampleEvents } from "./server/entries.ts";
import { SAMPLE } from "./wire.ts";

export default defineModule({
  id: SAMPLE,
  database: SAMPLE_DATABASE,
  events: ({ db }) => sampleEvents(db),
  tabs: [SAMPLE_TAB],
  calendar: [SAMPLE_KIND],
  fixtures: {
    what: "Sample's made-up entries",
    write: async (_dataDir, { db }) => writeMadeUpSample(db),
  },
  // Everything is open (agents may read it) unless it identifies a person (`personal`), is the owner's own writing or a
  // medical record (`heldBack`), or he named it sensitive here (`sensitive`); docs/privacy.md says the tiers.
  privacy: {
    open: [`Sample's entries: what each was in a few words, its day and time, and how many (the ${SAMPLE} module: \`modules/${SAMPLE}/${SAMPLE_DATABASE.file}\`)`],
  },
});
