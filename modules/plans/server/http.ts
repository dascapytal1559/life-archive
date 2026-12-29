// The plans' routes (../wire.ts says each), under the module's own address, for the archive's own pages alone: whether he
// went to a plan, and his saying so in its drawer, its row on the calendar made again (went.ts). Agents keep his word at
// the archive's MCP door (agents.ts).

import { Clock, Effect, fromOwnPage, InvalidInputError, NotFoundError, readJson, sendJson, UnavailableError, type ForbiddenError, type ModuleCalendar, type Route } from "life-archive/sdk/server.ts";
import { PLANS_API } from "../wire.ts";
import { rowsOf, type PlanRows } from "./plans.ts";
import { press, takeBack, wentOf } from "./went.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

/** The plans' routes over `rows`, whose changed rows are pushed into `calendar`. */
export function plansRoute(rows: PlanRows, calendar: Pick<ModuleCalendar, "push">): Route<RouteErrors, never> {
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  const { db } = rows;
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith(`${PLANS_API}/`)) return yield* new NotFoundError(`the plans answer only under ${PLANS_API}`);
      yield* fromOwnPage(req);
      const step = url.pathname.slice(PLANS_API.length + 1);
      const now = yield* Clock.currentTimeMillis;
      if (req.method === "GET" && step === "went") {
        const plan = Number(url.searchParams.get("plan") || Number.NaN);
        if (!Number.isInteger(plan)) return yield* new InvalidInputError("plan is a plan's number");
        return sendJson(res, 200, yield* reading(() => wentOf(db, plan, now)));
      }
      if (req.method === "POST" && (step === "went" || step === "went/undo")) {
        const body = (yield* readJson(req)) as Record<string, unknown> | null;
        const plan = body?.["plan"];
        if (typeof plan !== "number" || !Number.isInteger(plan)) return yield* new InvalidInputError("plan is a plan's number");
        if (step === "went") {
          const went = body?.["went"];
          if (went !== "yes" && went !== "no") return yield* new InvalidInputError("went is yes or no");
          if (!(yield* reading(() => press(db, plan, went, now)))) return yield* new InvalidInputError("that plan has not begun, or is not on his calendar");
        } else if (!(yield* reading(() => takeBack(db, plan)))) return yield* new InvalidInputError("nothing he pressed here to take back");
        yield* reading(() => calendar.push(rowsOf(rows, [plan])));
        return sendJson(res, 200, yield* reading(() => wentOf(db, plan, now)));
      }
      return yield* new NotFoundError(`no route ${req.method ?? "GET"} ${url.pathname}`);
    });
}
