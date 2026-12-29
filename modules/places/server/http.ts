// The places' routes (wire.ts says each), under the module's own address, for the archive's own pages alone: where an
// entry happened, what his words for a place find, and his hand setting or clearing an entry's Where in its drawer.
// Agents set and read them at the archive's MCP door (agents.ts).

import { Effect, fromOwnPage, InvalidInputError, NotFoundError, readJson, sendJson, UnavailableError, type ForbiddenError, type Route } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { PLACES_API, type FindAnswer, type PlacePick, type WhereAnswer } from "../wire.ts";
import { findPlaces } from "./find.ts";
import { Refused, type Where } from "./where.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

/** Who set a place from the archive's page: his own hand. */
export const BY_PAGE = "page";

/** An entry's key as the page sends it, or null. */
function entryOf(given: unknown): EntryKey | null {
  if (typeof given !== "object" || given === null) return null;
  const { module, origin, nativeId } = given as Record<string, unknown>;
  return typeof module === "string" && module !== "" && typeof origin === "string" && origin !== "" && typeof nativeId === "string" && nativeId !== "" ? { module, origin, nativeId } : null;
}

/** The place the page picked, or null. */
function pickOf(given: unknown): PlacePick | null {
  if (typeof given !== "object" || given === null) return null;
  const pick = given as Record<string, unknown>;
  if (typeof pick["book"] === "number" && Number.isInteger(pick["book"])) return { book: pick["book"] };
  if (typeof pick["overture"] === "string" && pick["overture"] !== "") return { overture: pick["overture"] };
  if (typeof pick["name"] === "string") return { name: pick["name"], area: typeof pick["area"] === "string" ? pick["area"] : null };
  return null;
}

/** The places' routes over `where`, with the time from `now`. */
export function placesRoute(where: Where, now: () => number = Date.now): Route<RouteErrors, never> {
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith(`${PLACES_API}/`)) return yield* new NotFoundError(`the places answer only under ${PLACES_API}`);
      yield* fromOwnPage(req);
      const step = url.pathname.slice(PLACES_API.length + 1);
      if (req.method === "GET" && step === "entry") {
        const [module, origin, nativeId] = ["module", "origin", "native_id"].map((name) => url.searchParams.get(name) ?? "");
        if (!module || !origin || !nativeId) return yield* new InvalidInputError("an entry is its module, origin and native_id");
        const answer: WhereAnswer = { where: yield* reading(() => where.book.whereOf({ module, origin, nativeId })) };
        return sendJson(res, 200, answer);
      }
      if (req.method === "GET" && step === "find") {
        const answer: FindAnswer = yield* reading(() => findPlaces(where.book, where.overture, url.searchParams.get("q") ?? ""));
        return sendJson(res, 200, answer);
      }
      if (req.method === "POST" && (step === "entry" || step === "entry/clear")) {
        const body = (yield* readJson(req)) as Record<string, unknown> | null;
        const entry = entryOf(body?.["entry"]);
        if (entry === null) return yield* new InvalidInputError("an entry is its module, origin and nativeId");
        if (step === "entry/clear") {
          yield* reading(() => where.clear(entry));
          const answer: WhereAnswer = { where: null };
          return sendJson(res, 200, answer);
        }
        const pick = pickOf(body?.["place"]);
        if (pick === null) return yield* new InvalidInputError("a place is one of his book (book), of the open list (overture), or a new one by its name (name)");
        // What he typed on the page is a search, not his words for the place: those come through an agent, quoting him.
        const set = yield* reading(() => where.set(entry, { pick, saidBy: "him", words: null }, BY_PAGE, now()));
        if (set instanceof Refused) return yield* new InvalidInputError(set.message);
        const answer: WhereAnswer = { where: set };
        return sendJson(res, 200, answer);
      }
      return yield* new NotFoundError(`no route ${req.method ?? "GET"} ${url.pathname}`);
    });
}
