// The sleep module's server half (sdk/server.ts's defineModule): the nights a sleep tracker recorded, for the Sleep page.
// Its database (server/db.ts, the nights), which the core opens and keeps; its connectors (connectors/eight-sleep-export,
// Eight Sleep's data export, and connectors/eight-sleep, its latest nights, each soon after he gets up), which the core's host runs, each night it writes checked by the module's own check
// (events.ts) and applied to the database (server/nights.ts), and each night pushed into the core's calendar as a row
// (from in bed to woke, with its four times): its answers for those rows and every row for the calendar's
// rebuild (server/calendar.ts), its nights for where the calendar's days part (each day closes at its morning's
// night, tentatively at 06:00: server/sleeps.ts's nightsSlept), the Sleep table over them (server/table.ts), which the Events page's Tables lists, and
// the Sleep kind on the Events calendar (calendarKind.ts, `calendar`: what the agents' door's calendar_day lists a
// day's nights by); its route (server/http.ts: the nights, and what he was
// doing while the tracker had him asleep, server/activity.ts, which the Sleep page reads, viewer.tsx); its tool at the archive's MCP door (server/agents.ts, `sleep_nights`); its made-up nights for
// the testing data and the demo (fixtures/nights.ts); and its lines of the privacy policy (server/privacy.ts). The
// nights were the health module's, a tab of its page, until the captain gave sleep a page of its own (30 November
// 2026). The core finds this file by its place (server/modules/loader.ts) and loads it while the module is on;
// README.md says what the module is.

import { fileURLToPath } from "node:url";
import { defineModule, type ModuleConnectors } from "life-archive/sdk/server.ts";
import { SLEEP_CALENDAR } from "./calendarKind.ts";
import { manifest as eightSleep } from "./connectors/eight-sleep/manifest.ts";
import { manifest as eightSleepExport } from "./connectors/eight-sleep-export/manifest.ts";
import { SLEEP_KINDS, type SleepEvent } from "./events.ts";
import { writeMadeUpNights } from "./fixtures/nights.ts";
import { LAUNCHD_LABEL as EIGHT_SLEEP_LABEL } from "./jobs/eight-sleep/state.ts";
import { sleepAgents } from "./server/agents.ts";
import { sleepEvents } from "./server/calendar.ts";
import { SLEEP_DATABASE } from "./server/db.ts";
import { sleepRoute } from "./server/http.ts";
import { nightsSlept } from "./server/sleeps.ts";
import { applySleep, BROUGHT_NOUNS, broughtSleep, sleepCountsSaid, type SleepCounts } from "./server/nights.ts";
import { SLEEP_PRIVACY } from "./server/privacy.ts";
import { SLEEP_TAB } from "./server/table.ts";
import { SLEEP, SLEEP_API } from "./wire.ts";

/** A connector's main.ts, which the host runs in a process of its own. */
const main = (connector: string) => fileURLToPath(new URL(`./connectors/${connector}/main.ts`, import.meta.url));

/** Its connectors, the kinds of event they write (events.ts's `sleep_night` and `sleep_night_held`, each with its check) and how their nights land. */
const connectors: ModuleConnectors<SleepEvent, SleepCounts> = {
  connectors: [
    { manifest: eightSleepExport, main: main("eight-sleep-export") },
    { manifest: eightSleep, main: main("eight-sleep") },
  ],
  kinds: SLEEP_KINDS,
  apply: applySleep,
  countsSaid: sleepCountsSaid,
  brought: broughtSleep,
  broughtNouns: BROUGHT_NOUNS,
};

export default defineModule({
  id: SLEEP,
  database: SLEEP_DATABASE,
  connectors,
  routes: ({ db, calendar }) => sleepRoute(db, calendar),
  agents: ({ db }) => sleepAgents(db),
  // Its answers for the rows of the nights' times, and every one for the calendar's rebuild.
  events: ({ db }) => sleepEvents(db),
  calendar: [SLEEP_CALENDAR],
  // Its nights, a nap never among them, for where the Events calendar's days part (sdk/server.ts's `nightsSlept`):
  // each the main sleep sleeps.ts reads, a doze at either end left out.
  nightsSlept: ({ db }) => () => nightsSlept(db),
  tabs: [SLEEP_TAB],
  fixtures: {
    what: "made-up nights in bed, half a year of them, with a made-up Eight Sleep export of them",
    write: (dataDir, { db }) => writeMadeUpNights(dataDir, db),
  },
  privacy: SLEEP_PRIVACY,
  // The Eight Sleep routine's launchd agent (jobs/eight-sleep/, `npm run module -- sleep eight-sleep install`).
  outside: [{ kind: "launchd", label: EIGHT_SLEEP_LABEL }],
  // The static demo keeps the page's one answer (docs/demo.md).
  demo: { record: (recorder) => recorder.json(SLEEP_API) },
});
