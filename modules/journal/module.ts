// The journal's server half (sdk/server.ts's defineModule): the captain's journals, which he keeps in his Obsidian
// vault, and the voice journals transcribed into it overnight from Voice Memos (jobs/voice-journal/), whose command
// is cli.ts's, `npm run module -- journal`, with the launchd agent and its launcher it installs. It has no database:
// its store is the vault, the captain's own, which its job writes into in one place (the vault's Journals/), and its ledger of
// recordings done (modules/journal/ledger.json in the archive's folder). Its routes (server/http.ts) are the Journal
// page's, which only read the vault's Journals/ (the days, and a day, its transcripts and its recordings as the captain
// opens them, each read kept in the trail of content reads); Obsidian edits it. Its tool at the archive's MCP door
// (server/agents.ts: journal_save, an entry the owner wrote or dictated to an agent, saved verbatim as a raw source of
// his day, as rituals' journal contract has it); its re-file of a day whose close moved (server/refile.ts: the sources
// begun between the old close and the new one moved to the raw folder of the day they are in); its service for the other modules (services.ts's JournalDays,
// server/days.ts: a day's journal, which the day reconcile has the archive's AI read for his meals and plans).
// It declares its made-up data for the
// testing data (fixtures/voiceJournal.ts, and with the crowd fixtures/crowdJournal.ts's weeks of days), its part of the
// static demo (server/demoRecord.ts) and its lines of the privacy policy (server/privacy.ts). It declares nothing to
// the NAS backup: the vault is a folder of the archive's folder, or a link at its top to where it lives (iCloud Drive,
// say), which the backup follows (server/archive/nasLinks.ts; a link deeper in it does not), so the vault goes in each night's snapshot. The core finds this
// file by its place (server/modules/loader.ts) and loads it while the module is on; its page half is viewer.tsx, and
// README.md says what the module is.

import { defineModule, notifierLayer } from "life-archive/sdk/server.ts";
import { writeMadeUpVoiceJournal } from "./fixtures/voiceJournal.ts";
import { journalAgents } from "./server/agents.ts";
import { journalDaysLayer } from "./server/days.ts";
import { recordJournal } from "./server/demoRecord.ts";
import { journalRoute } from "./server/http.ts";
import { JOURNAL_PRIVACY } from "./server/privacy.ts";
import { journalRefile } from "./server/refile.ts";

export default defineModule({
  id: "journal",
  routes: ({ folder, contentLog }) => journalRoute(folder, contentLog),
  services: ({ folder, contentLog }) => journalDaysLayer(folder, contentLog),
  agents: (context) => journalAgents(context),
  // A day whose close moved: its sources begun between the old close and the new one moved to the day they are in.
  refileDay: ({ folder }) => journalRefile(folder, notifierLayer((line) => console.log(`[journal] ${line}`), "Life archive: journal")),
  fixtures: {
    what: "a made-up voice journal (a vault with one recording transcribed into its Journals/ and that day's clean journal and edit list, an older day written by hand, with the crowd six weeks of days written by hand, and the module's ledger)",
    write: (dataDir, _store, options) => writeMadeUpVoiceJournal(dataDir, options),
  },
  privacy: JOURNAL_PRIVACY,
  // The static demo keeps every answer the Journal page can ask of the made-up vault (docs/demo.md).
  demo: { record: recordJournal },
});
