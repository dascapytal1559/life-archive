// Exercise's server half (sdk/server.ts's defineModule): the first module with a store of its own. Its database
// (server/db.ts), which the core opens and keeps; its three connectors (connectors/polar, connectors/polar-export,
// connectors/garmin), which the core's host runs, each workout they write checked by the module's own check
// (events.ts, its kind of event), their imports applied to that database (server/apply.ts) and the rows of what
// changed pushed into the core's calendar; its route (server/http.ts: the activities, a delete, the maps); the Exercise service the
// health module asks for (server/service.ts), ExerciseSessions, its workouts start to end, which the day reconcile
// asks for (server/sessions.ts), TripWorkouts, the walks and rides of the location
// history's (server/tripWorkouts.ts), and HealthWorkouts, the Apple Health workouts the iPhone recorder sent, which the
// location history hands it (server/healthWorkouts.ts); its answers for its calendar rows and every row for the calendar's
// rebuild (server/calendar.ts), its one-time repair of the record of edits as it is composed (server/recordRepair.ts), and its watch laying the workouts logged in Rituals on it (server/loggedActivities.ts); the Workouts table (server/workoutsTab.ts), which the Events
// page's Tables lists, and its editor (server/workoutEdits.ts: the captain's corrections, server/corrections.ts); its tools at the archive's MCP door (server/agents.ts: the activities over a range of days, and
// a week's five pillars); the Workouts kind on the Events calendar (calendarKind.ts, `calendar`: what the agents' door's
// calendar_day lists a day's workouts by, fifth among the kinds); its made-up workouts for the testing data (fixtures/polar.ts, fixtures/garmin.ts); and its lines of the privacy policy
// (server/privacy.ts). The core finds this file by its place (server/modules/loader.ts)
// and loads it while the module is on. Its page half is viewer.tsx, its command cli.ts (`npm run module -- exercise`);
// README.md says what the module is.

import { fileURLToPath } from "node:url";
import { defineModule, Layer, type ModuleConnectors } from "life-archive/sdk/server.ts";
import { WORKOUTS as WORKOUTS_KIND } from "./calendarKind.ts";
import { EXERCISE_KINDS, type WorkoutEvent } from "./events.ts";
import { manifest as polarExport } from "./connectors/polar-export/manifest.ts";
import { manifest as garmin } from "./connectors/garmin/manifest.ts";
import { manifest as polar } from "./connectors/polar/manifest.ts";
import { writeMadeUpGarmin } from "./fixtures/garmin.ts";
import { MADE_UP_ZONES, recentRuns, writeMadeUpPolar } from "./fixtures/polar.ts";
import { applyWorkouts, BROUGHT_NOUNS, broughtWorkouts, connectorSettings } from "./server/apply.ts";
import { exerciseAgents } from "./server/agents.ts";
import { exerciseEvents, exerciseRows } from "./server/calendar.ts";
import { blankDeletedRecordOnce } from "./server/recordRepair.ts";
import { exerciseWatch } from "./server/loggedActivities.ts";
import { EXERCISE, EXERCISE_DATABASE } from "./server/db.ts";
import { exerciseRoute } from "./server/http.ts";
import { EXERCISE_PRIVACY } from "./server/privacy.ts";
import { exerciseLayer } from "./server/service.ts";
import { tripWorkouts } from "./server/tripWorkouts.ts";
import { healthWorkouts } from "./server/healthWorkouts.ts";
import { HealthWorkouts } from "./services.ts";
import { settingsBefore, writeExerciseSettings } from "./server/settings.ts";
import { workoutEditor } from "./server/workoutEdits.ts";
import { WORKOUTS } from "./server/workoutsTab.ts";
import { recordExercise } from "./server/demoRecord.ts";
import { EXERCISE_DEPENDS_ON } from "./realDemo.ts";

/** A connector's main.ts, which the host runs in a process of its own. */
const main = (connector: string) => fileURLToPath(new URL(`./connectors/${connector}/main.ts`, import.meta.url));

/** Its connectors, the kind of event they write (events.ts's `workout`, with its check) and how their imports land. */
const connectors: ModuleConnectors<WorkoutEvent> = {
  connectors: [{ manifest: polar, main: main("polar") }, { manifest: polarExport, main: main("polar-export") }, { manifest: garmin, main: main("garmin") }],
  kinds: EXERCISE_KINDS,
  apply: applyWorkouts,
  settings: connectorSettings,
  brought: broughtWorkouts,
  broughtNouns: BROUGHT_NOUNS,
};

export default defineModule({
  id: EXERCISE,
  database: EXERCISE_DATABASE,
  connectors,
  // Refused as it loads while its settings are still at their place from before (server/settings.ts's settingsBefore).
  routes: (context) => {
    const before = settingsBefore(context.folder);
    if (before) throw new Error(before);
    return exerciseRoute(context);
  },
  services: ({ folder, db, calendar }) =>
    Layer.merge(exerciseLayer(folder, db, tripWorkouts(db, { calendar }, () => exerciseRows(db)), calendar), Layer.succeed(HealthWorkouts, healthWorkouts(db, folder, { calendar }, () => exerciseRows(db)))),
  // Its answers for its rows, asked of every start that opens the archive: the one-time repair of the record of edits
  // of the workouts deleted before a delete blanked it runs first (server/recordRepair.ts).
  events: (context) => {
    blankDeletedRecordOnce(context);
    return exerciseEvents(context.db);
  },
  // Lays the workouts logged in Rituals on the calendar as the Fitness page lays them (server/loggedActivities.ts).
  work: ({ db, calendar }) => exerciseWatch(db, { calendar }, () => exerciseRows(db)),
  agents: (context) => exerciseAgents(context),
  calendar: [WORKOUTS_KIND],
  tabs: [WORKOUTS],
  edits: (context) => [workoutEditor(context)],
  fixtures: {
    what: "made-up Polar workouts, some in the weeks to today, and a made-up Garmin watch's copies of two of them",
    // And the weekly targets (modules/exercise/exercise.json): zone 2's 300 minutes, three gym sessions and 20 minutes in
    // zones 4 and 5, so the testing folder's Fitness tabs count against them; and made-up zones to count by.
    write: async (dataDir, { db }) => {
      await writeMadeUpPolar(db, dataDir, { recent: recentRuns(Date.now()) });
      await writeMadeUpGarmin(db, dataDir);
      const settings = { zone2WeeklyMinutes: 300, liftWeeklySessions: 3, hiitWeeklyMinutes: 20, mobilityHabit: "yoga", heartRateZones: MADE_UP_ZONES };
      await writeExerciseSettings(dataDir, `${JSON.stringify(settings, null, 2)}\n`);
    },
  },
  // Its settings, exercise.json at the archive's folder's root before modules kept their files in theirs (server/settings.ts).
  privacy: EXERCISE_PRIVACY,
  // And what of it the rituals module's real data reaches, in a demo built for the captain's Mac alone (realDemo.ts).
  demo: { record: (recorder) => recordExercise(recorder), dependsOn: EXERCISE_DEPENDS_ON },
});
