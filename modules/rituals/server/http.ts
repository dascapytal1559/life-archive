// The module's route (module.ts's `routes`; ../wire.ts for the addresses), under /life-archive/api/m/rituals:
//
//   GET /life-archive/api/m/rituals             -> RitualsAnswer: rituals' whole view, which no tab reads
//   GET /life-archive/api/m/rituals/dashboard   -> RitualsDashboardAnswer: what rituals' own dashboard served, which
//                                                  Daily and Weekly read (dashboard.ts)
//   GET /life-archive/api/m/rituals/habits      -> HabitListAnswer: the habit list, each with its revision (habitList.ts)
//   POST /life-archive/api/m/rituals/habits     HabitListChange -> HabitListAnswer: the habit list changed
//   POST /life-archive/api/m/rituals/tick       {date, habit, done} -> the habit's standing that day after the tick
//
// Each read is afresh from the store each time it is asked (view.ts), or says why there is none; always 200. Each
// write is ritualctl's own request. Only from the page itself: the door's Host guard (server/allowedHosts.ts) and the
// tailnet's ACL decide who may ask, and another site's page may not.

import {
  answering, Context, Effect, ForbiddenError, fromOwnPage, InvalidInputError, NotFoundError, readJson, sendJson, serve, type ApiHandler, type ModuleContext, type ModuleLive, type Route,
} from "life-archive/sdk/server.ts";
import { RITUALS_API, RITUALS_DASHBOARD_API, RITUALS_HABITS_API, RITUALS_TICK_API } from "../wire.ts";
import { changeHabits, habitListAnswer, tickHabit } from "./habitList.ts";
import { ritualsDashboardAnswer } from "./dashboard.ts";
import { ritualsAnswer } from "./view.ts";

/** The module's route over what it is given (the archive's folder); `now`, for the tests, is the instant the view is read at. */
export const ritualsRoute = (context: ModuleContext & ModuleLive, { now }: { now?: () => number } = {}): Route<ForbiddenError | NotFoundError | InvalidInputError, never> => (req, res) =>
  Effect.gen(function* () {
    const { folder } = context;
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.method === "POST" && (path === RITUALS_HABITS_API || path === RITUALS_TICK_API)) {
      yield* fromOwnPage(req);
      const body = yield* readJson(req);
      if (path === RITUALS_HABITS_API) return sendJson(res, 200, yield* changeHabits(context, body));
      return sendJson(res, 200, yield* tickHabit(context, body, now?.() ?? Date.now()));
    }
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "rituals are read here; the habit list and ticks are posted" });
    yield* fromOwnPage(req);
    if (path === RITUALS_API) return sendJson(res, 200, yield* ritualsAnswer(folder, now?.()));
    if (path === RITUALS_DASHBOARD_API) return sendJson(res, 200, yield* ritualsDashboardAnswer(folder, now?.()));
    if (path === RITUALS_HABITS_API) return sendJson(res, 200, yield* habitListAnswer(folder));
    return yield* new NotFoundError(`the rituals module answers ${RITUALS_API} and ${RITUALS_DASHBOARD_API}, not ${path}`);
  }).pipe(answering(ForbiddenError, NotFoundError, InvalidInputError));

/** The route as node:http's handler, for the tests: over `context` (a testing life archive's module, sdk/testing.ts). */
export function createRitualsApi(context: ModuleContext & ModuleLive, options: { now?: () => number } = {}): ApiHandler {
  return serve(Context.empty(), ritualsRoute(context, options));
}
