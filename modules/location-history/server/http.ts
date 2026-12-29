// The location history's route, under /life-archive/api/m/location-history (../wire.ts):
//
//   GET .../timeline                     -> every archive day the kept exports or the recorder reach, the gaps over a day, the exports, the maps
//   GET .../timeline/<YYYY-MM-DD>        -> one day's visits, trips and path points, and the recorder's (its trips' modes
//                                           read from the exercise module's workouts, ExerciseSessions, when it is on)
//   GET .../map/<region>/<z>/<x>/<y>.mvt -> a vector tile of a map kept on this Mac; 204 when it has none there
//   GET .../map/fonts/<font>/<range>.pbf -> a font's glyphs; 204 when there are none for the range
//   GET .../stops?walk=<walk>            -> a walk's stops, each with its name and the places it could be named for
//   POST .../stops, .../stops/clear      -> his word on one, from the walk's drawer at a desk, and its taking back
//   POST .../recorder/v4/events          -> the iPhone recorder's batches (and v3's), each device by its own token (recorderRoute.ts)
//
// The page's addresses answer only the archive's own page (fromOwnPage), as the Fitness page's routes; the recorder's
// door is the phone's, behind the same boundary and a device's token. The maps are the exercise
// module's, asked for through its LocalMaps service (../services.ts) at each request: with that module off the answer
// says there are none (`maps: null`) and a tile or a font is 404. No coordinate is ever written to a log.

import type { DatabaseSync } from "node:sqlite";
import type { ServerResponse } from "node:http";
import {
  addDays, answering, calendarDayStart, Clock, Effect, ForbiddenError, fromOwnPage, InvalidInputError, isDay, NotFoundError, Option, readJson, sendJson, UnavailableError, type Route,
} from "life-archive/sdk/server.ts";
import { LocalMaps } from "../services.ts";
import { LOCATION_API, MAP_API, RECORDER_EVENTS_API, STOPS_API, TIMELINE_API, type StopFacts, type StopsAnswer, type TimelineAnswer } from "../wire.ts";
import { recorderEvents } from "./recorderRoute.ts";
import { choicesAt, stopNameOf } from "./stopNames.ts";
import { dayOf, timeline } from "./timeline.ts";
import { recordNamed } from "./walksAndRides.ts";
import { tripWorkouts } from "./workoutsOver.ts";
import { nameStop } from "./writer.ts";

/** A tile or a font is kept by the page's browser for a day: a map is downloaded again seldom. */
const CACHE = "private, max-age=86400";

const TILE = /^\/([^/]+)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.mvt$/;
const GLYPHS = /^\/fonts\/([^/]+)\/(\d{1,5}-\d{1,5})\.pbf$/;

type RouteErrors = ForbiddenError | NotFoundError | InvalidInputError | UnavailableError;

const decoded = (text: string) => Effect.try({ try: () => decodeURIComponent(text), catch: () => new InvalidInputError("the address is not rightly percent-encoded") });

/** The module's route, over its database. */
export const locationRoute = (db: DatabaseSync): Route<RouteErrors, never> => (req, res) =>
  Effect.gen(function* () {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path.startsWith(`${LOCATION_API}/recorder/`)) return yield* recorderEvents(db, path, req, res);
    if (req.method === "POST" && (path === STOPS_API || path === `${STOPS_API}/clear`)) {
      yield* fromOwnPage(req);
      const { walk, from, name } = ((yield* readJson(req)) ?? {}) as Record<string, unknown>;
      if (typeof walk !== "string" || typeof from !== "number" || !Number.isFinite(from)) return yield* new InvalidInputError("a stop is its walk and when it began (from, ms)");
      if (path === STOPS_API) {
        const word = name === null ? { name: null } : stopNameOf(name);
        if (word === null) return yield* new InvalidInputError("a stop's name is some words, or null for no place with a name");
        yield* nameStop(db, walk, from, word);
      } else yield* nameStop(db, walk, from, null);
      return sendJson(res, 200, yield* stopsOf(db, walk));
    }
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "the location history is only read here" });
    yield* fromOwnPage(req);
    if (path === STOPS_API) return sendJson(res, 200, yield* stopsOf(db, new URL(req.url ?? "/", "http://localhost").searchParams.get("walk") ?? ""));
    const maps = yield* Effect.serviceOption(LocalMaps);
    if (path.startsWith(`${MAP_API}/`)) {
      if (Option.isNone(maps)) return yield* new NotFoundError("no maps are kept here while the exercise module, which keeps them, is off");
      const rest = path.slice(MAP_API.length);
      const glyphs = GLYPHS.exec(rest);
      if (glyphs) return send(res, req.method, yield* maps.value.glyphs(yield* decoded(glyphs[1]), glyphs[2]), "application/x-protobuf");
      const tile = TILE.exec(rest);
      if (tile) return send(res, req.method, yield* maps.value.tile(yield* decoded(tile[1]), Number(tile[2]), Number(tile[3]), Number(tile[4])), "application/x-protobuf");
      return yield* new NotFoundError("no such map address");
    }
    if (path === TIMELINE_API) {
      const regions = Option.isSome(maps) ? yield* maps.value.regions : null;
      return sendJson(res, 200, { ...timeline(db, yield* Clock.currentTimeMillis), maps: regions && regions.map(({ region, bbox, maxZoom }) => ({ region, bbox, maxZoom })) } satisfies TimelineAnswer);
    }
    if (path.startsWith(`${TIMELINE_API}/`)) {
      const day = yield* decoded(path.slice(TIMELINE_API.length + 1));
      if (!isDay(day)) return yield* new InvalidInputError("a day is YYYY-MM-DD");
      const now = yield* Clock.currentTimeMillis;
      const workouts = yield* tripWorkouts(db, now, calendarDayStart(day), calendarDayStart(addDays(day, 1)));
      return sendJson(res, 200, dayOf(db, day, now, workouts));
    }
    return yield* new NotFoundError(`the location history answers ${TIMELINE_API}, ${MAP_API}, ${STOPS_API} and ${RECORDER_EVENTS_API}, not ${path.slice(LOCATION_API.length) || "/"}`);
  }).pipe(answering(ForbiddenError, NotFoundError, InvalidInputError, UnavailableError));

/** The stops of the walk `walk`, as its drawer shows them; none of one there is no more. */
const stopsOf = (db: DatabaseSync, walk: string): Effect.Effect<StopsAnswer, UnavailableError> =>
  Effect.gen(function* () {
    const one = yield* recordNamed(db, yield* Clock.currentTimeMillis, walk);
    const stops: StopFacts[] = [];
    for (const stop of one?.stops ?? []) stops.push({ from: stop.from, to: stop.to, named: stop.named, by: stop.by, around: [...(yield* choicesAt(stop))] });
    return { stops };
  });

/** A tile's or a font's bytes; none, 204, which MapLibre draws as empty. */
function send(res: ServerResponse, method: string | undefined, bytes: Uint8Array | null, type: string): void {
  if (!bytes || bytes.length === 0) {
    res.writeHead(204, { "cache-control": CACHE });
    return void res.end();
  }
  res.writeHead(200, { "content-type": type, "content-length": bytes.length, "cache-control": CACHE });
  res.end(method === "HEAD" ? undefined : bytes);
}
