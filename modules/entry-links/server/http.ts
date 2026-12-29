// The attached links' routes (wire.ts says each), under the module's own address, for the archive's own pages alone:
// the links of a day and of an entry, as facts. Agents attach them at the archive's MCP door (agents.ts).

import { Effect, fromOwnPage, InvalidInputError, isDay, NotFoundError, sendJson, UnavailableError, type ForbiddenError, type Route } from "life-archive/sdk/server.ts";
import { ENTRY_LINKS_API } from "../wire.ts";
import type { LinkStore } from "./store.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

/** The attached links' routes over `store`. */
export function entryLinksRoute(store: LinkStore): Route<RouteErrors, never> {
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith(`${ENTRY_LINKS_API}/`)) return yield* new NotFoundError(`the attached links answer only under ${ENTRY_LINKS_API}`);
      yield* fromOwnPage(req);
      if (req.method !== "GET") return sendJson(res, 405, { error: "the attached links are only looked at here; agents attach them at the archive's door" });
      const step = url.pathname.slice(ENTRY_LINKS_API.length + 1);
      if (step === "day") {
        const day = url.searchParams.get("day") ?? "";
        if (!isDay(day)) return yield* new InvalidInputError(`day is a date, YYYY-MM-DD, not ${JSON.stringify(day)}`);
        return sendJson(res, 200, { links: yield* reading(() => store.ofDay(day)) });
      }
      if (step === "entry") {
        const [module, origin, nativeId] = ["module", "origin", "native_id"].map((name) => url.searchParams.get(name) ?? "");
        if (!module || !origin || !nativeId) return yield* new InvalidInputError("an entry is its module, origin and native_id");
        return sendJson(res, 200, { links: yield* reading(() => store.of({ entry: { module, origin, nativeId } })) });
      }
      return yield* new NotFoundError(`no route GET ${url.pathname}`);
    });
}
