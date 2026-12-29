// The location history's server half (sdk/server.ts's defineModule): where the owner was, as Google Maps' Timeline
// inferred it. Its database (server/db.ts: every export kept whole by its SHA-256, and its visits, trips and path
// points), which the core opens and keeps; its connector (connectors/google-timeline-export: the iPhone's Timeline
// export, read by its structure), which the core's host runs, its kinds of event and their checks (events.ts) and its
// imports applied in one transaction (server/apply.ts); its route (server/http.ts: the days, one day, and the maps kept
// on this Mac through the exercise module's LocalMaps service, which the Location page reads, viewer.tsx, its recorder
// trips' modes from its ExerciseSessions, server/workoutsOver.ts; and the iPhone recorder's door, server/recorderRoute.ts,
// docs/recorder-contract.md, whose Apple Health workouts it hands the exercise module's HealthWorkouts, after each batch
// and by its work, server/healthWorkouts.ts); its command for the recorder's device tokens and for whether it has gone quiet
// (server/recorderCommand.ts), which its work also asks hourly where INFINITARY_AXI is set, telling the installation's
// notifier (server/recorderWatch.ts); its made-up exports and recorder events for the testing data (fixtures/), which
// are the public demo's too (server/demoRecord.ts keeps every answer the page asks of them); its tool at the archive's
// MCP door (server/agents.ts: location_history_range, any span of both sources, the recorder's trips among them, and
// when he was near a place, server/range.ts, and what the phone's motion says he was doing, server/motionIntervals.ts;
// and his walks and rides, server/walksTools.ts);
// his walks and rides (server/walksAndRides.ts: each walk his phone's motion shows, server/outings.ts, and each trip he
// says he rode), written as workouts through the exercise module's TripWorkouts by its work while the server runs
// (server/writer.ts), and by its fixtures' `settle` on the testing data; the Walks and rides table (server/walksTab.ts, worked out as it is read) and its editor
// (server/walksEdits.ts: his word on one); the Walked? kind on the Events calendar (calendarKind.ts: the walks his phone
// is not sure of, drawn as questions); the services it offers the other modules (server/near.ts: LocationNear, when he
// was near a place, which the plans module reads; server/walksService.ts: WalksAndRides, his walks and his word on them,
// which the day reconcile and the exercise module read); and its lines of the privacy policy (server/privacy.ts). It
// pushes no rows into the calendar: what it writes is the exercise module's.

import { fileURLToPath } from "node:url";
import { defineModule, Effect, Layer, notifierLayer, type ModuleConnectors } from "life-archive/sdk/server.ts";
import { manifest as googleTimelineExport } from "./connectors/google-timeline-export/manifest.ts";
import { LOCATION_KINDS, type LocationEvent } from "./events.ts";
import { writeMadeUpTimeline } from "./fixtures/write.ts";
import { applyLocation, broughtLocation } from "./server/apply.ts";
import { LOCATION_DATABASE } from "./server/db.ts";
import { locationAgents } from "./server/agents.ts";
import { locationNearLayer } from "./server/near.ts";
import { recordLocation } from "./server/demoRecord.ts";
import { locationRoute } from "./server/http.ts";
import { LOCATION_PRIVACY } from "./server/privacy.ts";
import { recorderCommand, RECORDER_HELP } from "./server/recorderCommand.ts";
import { recorderWatch } from "./server/recorderWatch.ts";
import { LOCATION_HISTORY } from "./wire.ts";
import { ASKED } from "./calendarKind.ts";
import { walksEditor } from "./server/walksEdits.ts";
import { walksTab } from "./server/walksTab.ts";
import { walksLayer } from "./server/walksService.ts";
import { walksWriter, writeAll } from "./server/writer.ts";
import { workoutsWatch } from "./server/healthWorkouts.ts";

/** A connector's main.ts, which the host runs in a process of its own. */
const main = (connector: string) => fileURLToPath(new URL(`./connectors/${connector}/main.ts`, import.meta.url));

/** Its connector, its kinds of event with their checks, and how its imports land. */
const connectors: ModuleConnectors<LocationEvent> = {
  connectors: [{ manifest: googleTimelineExport, main: main("google-timeline-export") }],
  kinds: LOCATION_KINDS,
  apply: applyLocation,
  brought: broughtLocation,
  broughtNouns: {
    export: { one: "export", many: "exports" },
    visit: { one: "visit", many: "visits" },
    trip: { one: "trip", many: "trips" },
    "path-point": { one: "path point", many: "path points" },
  },
};

export default defineModule({
  id: LOCATION_HISTORY,
  database: LOCATION_DATABASE,
  connectors,
  routes: ({ db }) => locationRoute(db),
  services: ({ db }) => Layer.mergeAll(locationNearLayer(db), walksLayer(db)),
  agents: ({ db }) => locationAgents(db),
  calendar: [ASKED],
  tabs: [walksTab()],
  edits: ({ db, calendar }) => [walksEditor(db, { calendar })],
  work: ({ db }) =>
    Effect.all(
      [walksWriter(db), workoutsWatch(db), recorderWatch(db).pipe(Effect.provide(notifierLayer((line) => console.log(`[location-history] ${line}`), "Life archive recorder")))],
      { concurrency: "unbounded", discard: true },
    ),
  commands: {
    names: ["recorder"],
    help: { structure: RECORDER_HELP },
    run: async (_command, args, _values, { db }) => recorderCommand(db, args, Date.now()),
  },
  fixtures: {
    what: "two made-up Google Timeline exports of ten days around a made-up town, the newer overlapping the older and truncated, and the iPhone recorder's made-up events over the exports' last two days and today, which it alone holds",
    write: (dataDir, { db }) => writeMadeUpTimeline(dataDir, db),
    // Its walks and rides written as the exercise module's workouts, as its work writes them once the server runs.
    settle: ({ db }) => writeAll(db),
  },
  // The static demo keeps every answer the Location page can ask of the made-up data (docs/demo.md).
  demo: { record: recordLocation },
  privacy: LOCATION_PRIVACY,
});
