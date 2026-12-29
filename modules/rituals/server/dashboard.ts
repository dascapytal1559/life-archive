// Rituals' two tabs (its page's Daily and Weekly, viewer/HabitViews.tsx), as rituals' own dashboard
// served them: its /api/dashboard and /api/targets, made here from rituals' whole view (view.ts, which rituals' own
// dashboard code derives). `daily` is /api/dashboard's, its rows through today (below). The weekly targets are
// rituals' own /api/targets (src/dashboardWeb.ts's dashboardTargets): without each entry's note or who logged it, and with each
// target's entries in a line, `entries_text`, in rituals' own words. The temporary items and their marks go on as the
// view has them. Of the habit events, only those with a known time go on, as `times` (each one's date, habit, instant and
// how it is known), for a habit's time of day on the Daily tab (viewer/TimeOfDay.tsx). Unlike rituals' own dashboard, whose
// rows stop at the last report, the rows run through today (readView's `daysThroughActive`), so a day after the last
// report is drawn as rituals derives it: not asked where an exception covers it, else no answer.

import { existsSync } from "node:fs";
import { Effect } from "effect";
import { dashboardTargets } from "../src/dashboardWeb.ts";
import type { RitualsDashboard, RitualsDashboardAnswer, RitualsHabitTime, RitualsView } from "../wire.ts";
import { readRituals, ritualsRoot } from "./view.ts";

/**
 * What the dashboard tabs read of rituals' view: the habit list, the daily matrix whole, the targets without notes, the temporary items
 * with their marks (which the view already leaves without check ids, revisions, source text or audit), and each habit's
 * known times, nothing else.
 */
export const ritualsDashboard = (view: RitualsView): RitualsDashboard => ({
  habits: view.habits,
  daily: view.daily,
  targets: dashboardTargets(view.weekly_targets),
  attachments: view.attachments,
  times: view.events.flatMap((event): RitualsHabitTime[] =>
    event.done_at === null || event.basis === "unknown" ? [] : [{ date: event.date, habit: event.habit, done_at: event.done_at, basis: event.basis }],
  ),
});

/** The dashboard route's answer for the archive kept at `folder`. */
export const ritualsDashboardAnswer = (folder: string, asOf?: number): Effect.Effect<RitualsDashboardAnswer> =>
  readRituals(folder, asOf, { daysThroughActive: true }).pipe(
    Effect.map((view): RitualsDashboardAnswer => ({ state: "ok", dashboard: ritualsDashboard(view) })),
    Effect.catchTag("RitualsUnavailable", (error) =>
      Effect.succeed<RitualsDashboardAnswer>(error.state === "unset" && !existsSync(ritualsRoot(folder)) ? { state: "new" } : { state: error.state, reason: error.reason }),
    ),
  );
