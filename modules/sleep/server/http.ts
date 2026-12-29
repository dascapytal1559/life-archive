// The sleep module's one route, GET /life-archive/api/m/sleep (../wire.ts's SLEEP_API: the module's address, where the
// core mounts it, server/modules/loader.ts): the Sleep page's nights, from the module's database (sleeps.ts), read
// afresh each time, with what he did in them of the calendar's and friend map's (activity.ts). It is under the viewer's /life-archive/, which Tailscale Serve passes on to the tailnet, so the
// captain's phone reaches it; the core's door (its Host guard) and the tailnet's ACL decide who may ask, and another
// site's page may not. It only reads.

import type { DatabaseSync } from "node:sqlite";
import { answering, Context, Effect, ForbiddenError, fromOwnPage, NotFoundError, sendJson, serve, type ApiHandler, type ModuleLive, type Route } from "life-archive/sdk/server.ts";
import { SLEEP_API } from "../wire.ts";
import { activityInBed } from "./activity.ts";
import { nights, sleepAnswer } from "./sleeps.ts";

type Calendar = Pick<ModuleLive["calendar"], "rowsBetween">;

/** The route, over the module's database `db` and the archive's calendar. */
export const sleepRoute = (db: DatabaseSync, calendar: Calendar): Route<ForbiddenError | NotFoundError, never> => (req, res) =>
  Effect.gen(function* () {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "the nights are only read" });
    yield* fromOwnPage(req);
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path !== SLEEP_API) return yield* new NotFoundError(`the sleep module answers only ${SLEEP_API}`);
    sendJson(res, 200, sleepAnswer(db, yield* activityInBed(calendar, nights(db))));
  }).pipe(answering(ForbiddenError, NotFoundError));

/** The route as node:http's handler, over the module's database `db` and `calendar`, with the services `offered` (none unless given), for the tests. */
export const createSleepApi = (db: DatabaseSync, calendar: Calendar, offered: Context.Context<never> = Context.empty()): ApiHandler => serve(offered, sleepRoute(db, calendar));
