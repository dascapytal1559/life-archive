// The AI usage module's server half (sdk/server.ts's defineModule): the captain's conversations with AI agents on this
// computer, which were the core's until 18 November 2026. Its database (server/db.ts: ai-usage.sqlite, the event index,
// the LLM warehouse's tags and bookmarks, the causes and T3's usage and limits); its two connectors (connectors/llm-sessions for Claude Code, connectors/grok-bot for Grok Bot), which the
// core's host runs, writing kinds of event of its own (events.ts: device, llm-session, llm-turn), each checked by its
// own check, their imports applied to that database (server/write.ts) and the calendar pushed after, keeping
// their copies in its llm/ folder (server/folders.ts); its rows in the calendar and its answers for them
// (server/calendar.ts), pushed again whenever the labels of whose prompts are his change (server/agentsWatch.ts, its
// `work`), and the AI usage kind on the Events calendar (calendarKind.ts, `calendar`: what the agents'
// door's calendar_day says a day's AI usage by, fourth among the kinds); its four tables (server/tabs/: LLM,
// Prompts, Agent sessions, LLM tags), which the Events page's Tables lists; its route at the core's old addresses
// (server/http.ts: Usage's answer, server/usage.ts, and a session's pages from a row's drawer); its commands of `npm run archive` (server/commands.ts: events, event-content);
// its nightly work before the NAS backup's snapshot (server/nightly.ts: the transcripts, other computers' among them, the warehouse's pass, T3's
// filing) and the folders it keeps for ever; its made-up data for the testing data (fixtures/); and its lines of the
// privacy policy (server/privacy.ts); and its two tools at the agents' door, ai_usage_transcripts_search and ai_usage_transcripts_read,
// over the word index of what was said (server/words/). `npm run module -- ai-usage` is its own command (cli.ts), and demo.ts its half of the static
// demo. Its page half is viewer.tsx: its own page, AI usage, holding Usage, and on the Events page the AI usage kind's
// drawing and a session's. The core finds this file by its place (server/modules/loader.ts); README.md says what the
// module is.

import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { defineModule, type ModuleConnectors } from "life-archive/sdk/server.ts";
import { AGENTS } from "./calendarKind.ts";
import { manifest as grokBot } from "./connectors/grok-bot/manifest.ts";
import { manifest as llmSessions } from "./connectors/llm-sessions/manifest.ts";
import { AI_USAGE_KINDS, type AiUsageEvent } from "./events.ts";
import { MADE_UP, writeMadeUpAgents } from "./fixtures/testingData.ts";
import { agentsWatch } from "./server/agentsWatch.ts";
import { aiUsageEvents } from "./server/calendar.ts";
import { AI_USAGE_COMMANDS, AI_USAGE_OPTIONS, aiUsageCommand, aiUsageHelp } from "./server/commands.ts";
import { AI_USAGE_DATABASE } from "./server/db.ts";
import { watchedInfinitary } from "./server/infinitary.ts";
import { recordAgents } from "./server/demoRecord.ts";
import { AI_USAGE, copiesFolder, LLM_FOLDER, RECORDS_FOLDER, STAGING, TRANSCRIPTS_FOLDER } from "./server/folders.ts";
import { AI_USAGE_MOUNTS, aiUsageRoute } from "./server/http.ts";
import { aiUsageNightly } from "./server/nightly.ts";
import { AI_USAGE_PRIVACY } from "./server/privacy.ts";
import { AI_USAGE_TABS } from "./server/tabs/tabs.ts";
import { applyAgents } from "./server/write.ts";
import { transcriptsAgents } from "./server/words/agents.ts";
import { CALLS_DB } from "./server/words/calls.ts";
import { WORDS_DB } from "./server/words/db.ts";

const main = (connector: string) => fileURLToPath(new URL(`./connectors/${connector}/main.ts`, import.meta.url));

/** What the event index holds that each connector first brought (its sessions, prompts and replies), for the Sources tab. */
const brought = (db: DatabaseSync) =>
  db.prepare("SELECT s.connector, e.kind, count(*) AS count FROM event e JOIN source s ON s.id = e.first_source_id GROUP BY s.connector, e.kind").all() as
    Array<{ connector: string; kind: string; count: number }>;

/** The words the Sources tab says what they brought with. */
const broughtNouns = {
  llm_session: { one: "session", many: "sessions" },
  llm_prompt: { one: "prompt", many: "prompts" },
  llm_reply: { one: "reply", many: "replies" },
} as const;

/** Its two connectors, the kinds of event they write with their checks, and how an import of them is applied and kept. */
const connectors: ModuleConnectors<AiUsageEvent> = {
  connectors: [{ manifest: llmSessions, main: main("llm-sessions") }, { manifest: grokBot, main: main("grok-bot") }],
  kinds: AI_USAGE_KINDS,
  apply: applyAgents,
  brought,
  broughtNouns,
  copies: copiesFolder,
};

export default defineModule({
  id: AI_USAGE,
  database: AI_USAGE_DATABASE,
  connectors,
  events: ({ db, calendar }) => aiUsageEvents(db, calendar),
  // The labels change outside the server (the night's retag, a tag by hand): its rows in the calendar follow them, and
  // Infinitary's ledger and what he sent it are filed every 15 minutes (none over a testing folder).
  work: ({ db, calendar, folder }) => agentsWatch({ db, calendar, data: watchedInfinitary(folder) }),
  calendar: [AGENTS],
  tabs: AI_USAGE_TABS,
  routes: (context) => aiUsageRoute(context),
  // Looking back over what was said (server/words/: the word index and its two tools).
  agents: ({ folder, contentLog }) => transcriptsAgents({ folder, contentLog }),
  mounts: AI_USAGE_MOUNTS,
  commands: {
    names: AI_USAGE_COMMANDS,
    options: AI_USAGE_OPTIONS,
    help: aiUsageHelp(),
    run: (command, args, values, context) => aiUsageCommand(command, args, values, context),
  },
  nightly: (context, run) => aiUsageNightly(context, run),
  // Beside the database the core opens it keeps the calls' words (server/words/calls.ts), a deleted call's only place
  // to be found; its passes' locks and copies are left out, and so is the word index, which is made again from the
  // copies and those (server/words/db.ts); the transcripts, the agents' conversations' copies and
  // the saved records of T3 Code and FirstMate, each the only copy of what its tool deletes, are kept for ever.
  backup: { databases: [CALLS_DB], exclude: [STAGING, `${WORDS_DB}*`], forever: [TRANSCRIPTS_FOLDER, LLM_FOLDER, RECORDS_FOLDER] },
  fixtures: { what: MADE_UP, write: writeMadeUpAgents },
  privacy: AI_USAGE_PRIVACY,
  // An event-content read's event, as the trail says it (the rest of its scope as the core says any).
  describeScope: (_db, key, value) => (key === "event" ? `event ${value}` : null),
  demo: { record: recordAgents },
});
