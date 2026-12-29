// The Rankings page's routes (module.ts's `routes`; ../wire.ts), under the module's own address: the boards as the page
// draws them, and the page's three writes (an item placed in a ranking, an item added to a board, a person's ranking
// begun), each answered with the boards as they now stand, so the page draws what was kept. Who may ask is who may ask
// the viewer's other routes, as the Inspirations page's are: a Host the door admits, the console's own page
// (fromOwnPage), and on the tailnet the devices its ACL admits; a write must be the page's own besides, as Inspirations'
// are (mayWrite): a JSON body, and an Origin naming this server. The page offers the writes on a desk alone; the
// static demo refuses every one (docs/demo.md).

import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import { answering, calendarDayOf, ForbiddenError, fromOwnPage, InvalidInputError, NotFoundError, readJson, sendJson, type Route } from "life-archive/sdk/server.ts";
import { ITEMS_URL, PLACE_URL, RANKINGS_API, RANKINGS_URL, type ItemBody, type PlaceBody, type RankingBody } from "../wire.ts";
import { Rankings } from "./store.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError;

const isText = (value: unknown): value is string => typeof value === "string";
const textOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** A body read as a PlaceBody, or why it is not one. */
export function placeBody(body: unknown): PlaceBody {
  const { board, ranker, item, tier, between, note } = (body ?? {}) as Record<string, unknown>;
  if (!isText(board) || !isId(ranker) || !isId(item) || !textOrNull(tier) || !textOrNull(between ?? null) || !textOrNull(note ?? null)) {
    throw new InvalidInputError("say the board, the ranker's and the item's ids, and the tier (null takes it out), with what it was torn with and a note, each or null");
  }
  return { board, ranker, item, tier, between: (between ?? null) as string | null, note: (note ?? null) as string | null };
}

/** A body read as an ItemBody, or why it is not one. */
export function itemBody(body: unknown): ItemBody {
  const { board, name } = (body ?? {}) as Record<string, unknown>;
  if (!isText(board) || !isText(name)) throw new InvalidInputError("say the board and the item's name");
  return { board, name };
}

/** A body read as a RankingBody, or why it is not one. */
export function rankingBody(body: unknown): RankingBody {
  const { board, name } = (body ?? {}) as Record<string, unknown>;
  if (!isText(board) || !textOrNull(name)) throw new InvalidInputError("say the board and whose ranking it is (null for yours)");
  return { board, name };
}

/** Refuses a write that is not the page's own: a JSON body, and an Origin (which fromOwnPage has held to this server's). */
const mayWrite = (req: IncomingMessage): Effect.Effect<void, ForbiddenError | InvalidInputError> =>
  Effect.gen(function* () {
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return yield* new InvalidInputError("the body must be JSON (content-type: application/json)");
    if (req.headers.origin === undefined) return yield* new ForbiddenError("a change to rankings comes from the Rankings page itself");
  });

/** The Rankings page's routes over the module's database `db`, each new ranking begun on the archive's day (calendarDayOf) at `now`. */
export function rankingsRoute(db: DatabaseSync, now: () => number = Date.now): Route<RouteErrors, never> {
  const rankings = new Rankings(db);
  const today = () => calendarDayOf(now());
  return (req, res) =>
    Effect.gen(function* () {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      const write = path === PLACE_URL || path === ITEMS_URL || path === RANKINGS_URL;
      if (path !== RANKINGS_API && !write) return yield* new NotFoundError(`no route ${req.method} ${path}`);
      yield* fromOwnPage(req);
      if (!write) {
        if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "the boards are read here; a write goes to its own address" });
        return sendJson(res, 200, rankings.answer());
      }
      if (req.method !== "POST") return sendJson(res, 405, { error: `${path} is written with a POST` });
      yield* mayWrite(req);
      const body = yield* readJson(req);
      yield* Effect.sync(() => {
        if (path === PLACE_URL) rankings.place(placeBody(body), today());
        else if (path === ITEMS_URL) {
          const { board, name } = itemBody(body);
          rankings.addItem(board, name);
        } else {
          const { board, name } = rankingBody(body);
          rankings.beginBy(board, name, today());
        }
      }).pipe(answering(InvalidInputError, NotFoundError));
      return sendJson(res, 200, rankings.answer());
    });
}
