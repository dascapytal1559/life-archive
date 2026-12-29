// What of the Fitness page's answers the rituals module's real data reaches in a demo built for the captain's Mac alone
// (module.ts's `demo.dependsOn`; sdk/server.ts's DemoDependence; docs/demo.md's "Real data, for this Mac only"), by
// the service of rituals' this module asks for (services.ts), so the demo's check compares them with the archive's:
//
//   RitualWorkouts  the workouts logged in Rituals, which this module lays on its activities, its calendar rows and its
//                   Workouts table, kept in its database; of the activities' pages and playbacks, only those of the
//                   activities the activities answer lists with their log (the others are the made-up runs', the same
//                   in any build)
//   RitualHabits    the habit days the pillars count (the Bryan Johnson tab's mobility)

import type { DemoDependence } from "life-archive/sdk/server.ts";
import { RitualHabits, RitualWorkouts } from "./services.ts";
import { ACTIVITIES_API, PILLARS_API, playbackUrl } from "./wire.ts";

/**
 * The paths of the pages and playbacks of the activities logged in Rituals (an activity logged there alone too), as
 * the recorded activities answer `recorded` (its status and ExerciseAnswer) lists them with their log; null when it is
 * no such answer.
 */
export function loggedActivityPaths(recorded: unknown): string[] | null {
  const activities = (recorded as { body?: { activities?: unknown } } | null)?.body?.activities;
  if (!Array.isArray(activities)) return null;
  const logged = (activities as Array<{ id: string; logged?: unknown } | null>).filter((activity) => activity?.logged != null);
  return logged.flatMap((activity) => [`${ACTIVITIES_API}/${encodeURIComponent(activity!.id)}`, playbackUrl(activity!.id)]);
}

export const EXERCISE_DEPENDS_ON: readonly DemoDependence[] = [
  {
    service: RitualWorkouts,
    database: true,
    tables: true,
    calendar: true,
    questions: [ACTIVITIES_API],
    listed: { under: ACTIVITIES_API, answer: ACTIVITIES_API, paths: loggedActivityPaths },
  },
  { service: RitualHabits, questions: [PILLARS_API] },
];
